const mongoose = require('mongoose');
const PlotBooking = require('../../models/PlotBooking');
const Plot = require('../../models/Plot');
const PlotProject = require('../../models/PlotProject');
const PlotCustomer = require('../../models/PlotCustomer');
const User = require('../../models/user');
const Counter = require('../../models/Counter');
const PlotRateConfiguration = require('../../models/PlotRateConfiguration');
const PlotInstallment = require('../../models/PlotInstallment');
const PlotPayment = require('../../models/PlotPayment');
const PlotPayoutSchedule = require('../../models/PlotPayoutSchedule');
const PlotReceipt = require('../../models/PlotReceipt');
const PlotSponsorCommission = require('../../models/PlotSponsorCommission');
const PlotBookingRevision = require('../../models/PlotBookingRevision');
const KisanLandAgreement = require('../../models/KisanLandAgreement');
const LandStockLedger = require('../../models/LandStockLedger');
const Voucher = require('../../models/voucher');
const Entry = require('../../models/entry');
const PlotAuditLog = require('../../models/PlotAuditLog');
const ApiError = require('../../utils/apiError');
const Branch = require('../../models/branch');
const accountingService = require('../accountingService');
const plotConfigService = require('./plotConfig.service');
const plotDeveloperService = require('./plotDeveloper.service');
const { disburseRefundTransaction } = require('./plotRefundHelper');

function getBookingPlotIds(b) {
  if (!b) return [];
  if (Array.isArray(b.plotIds) && b.plotIds.length > 0) {
    return b.plotIds.map((p) => p?._id || p).filter(Boolean);
  }
  return b.plotId ? [b.plotId?._id || b.plotId] : [];
}

function formatBookingPlotNumbers(b) {
  if (!b) return 'N/A';
  if (Array.isArray(b.plotIds) && b.plotIds.length > 0) {
    const nums = b.plotIds.map((p) => p?.plotNumber).filter(Boolean);
    if (nums.length > 0) return nums.join(', ');
  }
  return b.plotId?.plotNumber || 'N/A';
}

/**
 * Keep agreement.landParcels parcel-level stock in sync on allocation (+delta) or release (-delta).
 */
function syncAgreementParcelStock(agr, src, deltaSqFt) {
  if (!agr || !Array.isArray(agr.landParcels) || agr.landParcels.length === 0) return null;
  const parcel =
    (src.parcelId && agr.landParcels.find((p) => String(p._id) === String(src.parcelId))) ||
    (src.khesraNumber && agr.landParcels.find((p) => p.khesraNumber === src.khesraNumber)) ||
    (agr.landParcels.length === 1 ? agr.landParcels[0] : null);
  if (!parcel) return null;

  parcel.allocatedSqFt = Math.max(0, Math.round(((parcel.allocatedSqFt || 0) + deltaSqFt) * 100) / 100);
  if (src.sourceType !== 'REGISTRY_DEED') {
    parcel.unregisteredAllocatedSqFt = Math.max(
      0,
      Math.round(((parcel.unregisteredAllocatedSqFt || 0) + deltaSqFt) * 100) / 100
    );
    const unregAgreed =
      parcel.unregisteredAgreedSqFt !== undefined
        ? parcel.unregisteredAgreedSqFt
        : Math.max(0, (parcel.totalSqFt || 0) - (parcel.registeredSqFt || 0));
    parcel.unregisteredAvailableSqFt = Math.max(
      0,
      Math.round((unregAgreed - parcel.unregisteredAllocatedSqFt) * 100) / 100
    );
  }
  parcel.availableSqFt = Math.max(0, Math.round(((parcel.totalSqFt || 0) - parcel.allocatedSqFt) * 100) / 100);
  return parcel;
}

/**
 * Returns true only if the land sourcing allocations actually changed (agreement, parcel, deed, or SqFt).
 */
function hasLandSourcingChanged(oldList = [], newList = []) {
  const normalize = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((s) => (Number(s?.allocatedSqFt) || 0) > 0)
      .map((s) => ({
        sourceType: s.sourceType || 'AGREEMENT',
        agreementId: String(s.agreementId?._id || s.agreementId || ''),
        parcelId: s.parcelId ? String(s.parcelId) : '',
        deedId: s.deedId ? String(s.deedId) : '',
        khesraNumber: String(s.khesraNumber || '').trim(),
        allocatedSqFt: Math.round((Number(s.allocatedSqFt) || 0) * 100) / 100,
      }))
      .sort((a, b) =>
        `${a.agreementId}:${a.parcelId}:${a.khesraNumber}`.localeCompare(
          `${b.agreementId}:${b.parcelId}:${b.khesraNumber}`
        )
      );

  return JSON.stringify(normalize(oldList)) !== JSON.stringify(normalize(newList));
}

/**
 * Pre-validate all new landSourcing allocations BEFORE mutating old agreements or writing LandStockLedger.
 * Accounts for stock that will be released from oldSourcing on the same agreement/deed.
 */
async function preValidateNewLandSourcing(oldSourcing = [], newSourcing = [], session = null) {
  const releasedAgrMap = new Map();
  const releasedDeedMap = new Map();

  for (const oldSrc of oldSourcing) {
    const oldSqFt = Number(oldSrc?.allocatedSqFt) || 0;
    if (oldSqFt <= 0 || !oldSrc?.agreementId) continue;
    const agrId = String(oldSrc.agreementId?._id || oldSrc.agreementId);
    if (oldSrc.sourceType === 'REGISTRY_DEED' && oldSrc.deedId) {
      const deedKey = `${agrId}:${String(oldSrc.deedId)}`;
      releasedDeedMap.set(deedKey, (releasedDeedMap.get(deedKey) || 0) + oldSqFt);
    } else {
      releasedAgrMap.set(agrId, (releasedAgrMap.get(agrId) || 0) + oldSqFt);
    }
  }

  for (const newSrc of newSourcing) {
    const newSqFt = Number(newSrc?.allocatedSqFt) || 0;
    if (newSqFt <= 0) continue;
    const agrQuery = KisanLandAgreement.findById(newSrc.agreementId);
    if (session) agrQuery.session(session);
    const newAgr = await agrQuery;
    if (!newAgr) throw ApiError.badRequest(`Land Agreement ${newSrc.agreementId} not found`);

    const agrId = String(newAgr._id);
    if (newSrc.sourceType === 'REGISTRY_DEED') {
      const deed = newAgr.registryDeeds.find(
        (d) => String(d._id) === String(newSrc.deedId) || d.deedNumber === newSrc.deedNumber
      );
      if (!deed) throw ApiError.badRequest(`Registry Deed ${newSrc.deedNumber} not found in Agreement ${newAgr.agreementNumber}`);
      const effectiveAvail = (deed.availableSqFt || 0) + (releasedDeedMap.get(`${agrId}:${String(deed._id)}`) || 0);
      if (effectiveAvail < newSqFt) {
        throw ApiError.badRequest(
          `Insufficient stock in Registry Deed ${deed.deedNumber}. Available: ${deed.availableSqFt} SqFt, Requested: ${newSqFt} SqFt`
        );
      }
    } else {
      const currentTotalAvail =
        newAgr.totalAvailableSqFt !== undefined && newAgr.totalAvailableSqFt !== null
          ? newAgr.totalAvailableSqFt
          : Math.max(0, (newAgr.totalSqFt || 0) - (newAgr.totalAllocatedSqFt || 0));
      const effectiveAvail = currentTotalAvail + (releasedAgrMap.get(agrId) || 0);
      if (effectiveAvail < newSqFt) {
        throw ApiError.badRequest(
          `Insufficient stock in Agreement ${newAgr.agreementNumber}. Available: ${currentTotalAvail} SqFt, Requested: ${newSqFt} SqFt`
        );
      }
    }
  }
}

class PlotBookingService {
  // ── BOOKING & HOLD ENGINE ───────────────────────────────────────
  async createBookingOrHold(data, processedBy) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const {
        plotId: singlePlotId,
        plotIds: inputPlotIds,
        customerId,
        customerName,
        customerMobile,
        customerEmail,
        sponsorId,
        scheme,
        bookingAmount,
        paymentMode = 'cash',
        transactionReference = '',
        notes,
        bookingType = 'BOOKING',
        holdExpiryDays = 7,
        discount = 0,
        installmentCount,
        installmentAmount,
        bookingDate,
        oneTimeMonths = 1,
        tenureMonths,
        downpaymentMonths = 3,
        downpaymentDays = 90,
        landSourcing = [],
        planName = '',
        promoterCommissionPercent,
        developerCommissionPercent,
        bpCommissionPercent,
        branchCommissionPercent,
        rdMaturityPercent,
        fdMaturityPercent,
        annualInterestRate,
      } = data;

      if (!planName || !String(planName).trim()) {
        throw ApiError.badRequest('Scheme Plan is mandatory. Please select a valid Scheme Plan to lock in tenure and commission rates.');
      }

      const rawPlotIds = Array.isArray(inputPlotIds) && inputPlotIds.length > 0
        ? inputPlotIds
        : (singlePlotId ? [singlePlotId] : []);
      const resolvedPlotIds = [...new Set(rawPlotIds.map((id) => String(id)).filter(Boolean))];
      if (resolvedPlotIds.length === 0) {
        throw ApiError.badRequest('Please select at least one plot');
      }

      const plots = await Plot.find({ _id: { $in: resolvedPlotIds } }).session(session);
      if (plots.length !== resolvedPlotIds.length) {
        throw ApiError.notFound('One or more selected plots were not found');
      }

      const PlotProject = require('../../models/PlotProject');
      for (const p of plots) {
        if (p.status !== 'AVAILABLE') {
          throw ApiError.badRequest(`Plot ${p.plotNumber} is not available (Status: ${p.status})`);
        }
        if (p.isHidden) {
          throw ApiError.badRequest(`Plot ${p.plotNumber} is hidden and cannot be booked`);
        }
        if (p.projectId) {
          const proj = await PlotProject.findById(p.projectId).session(session);
          if (proj?.isHidden) {
            throw ApiError.badRequest(`Project "${proj.name}" is currently hidden and its plots cannot be booked`);
          }
        }
      }

      const plot = plots[0];
      const plotId = plot._id;
      const plotNumbersLabel = plots.map((p) => p.plotNumber).filter(Boolean).join(', ');

      // Resolve branchId and branchPartnerId
      let resolvedBranchId = data.branchId || null;
      let resolvedBranchPartnerId = data.branchPartnerId || null;
      if (sponsorId && (!resolvedBranchId || !resolvedBranchPartnerId)) {
        const spUser = await User.findById(sponsorId).select('branchIds sponsorId isBranchPartner sponsorCode').session(session);
        if (spUser) {
          if (spUser.isBranchPartner || spUser.sponsorCode?.startsWith('BRP-')) {
            resolvedBranchPartnerId = spUser._id;
          } else if (spUser.sponsorId) {
            const parentSp = await User.findById(spUser.sponsorId).select('branchIds sponsorId isBranchPartner sponsorCode').session(session);
            if (parentSp) {
              if (parentSp.isBranchPartner || parentSp.sponsorCode?.startsWith('BRP-')) {
                resolvedBranchPartnerId = parentSp._id;
              } else if (parentSp.sponsorId) {
                const grandParent = await User.findById(parentSp.sponsorId).select('branchIds isBranchPartner sponsorCode').session(session);
                if (grandParent && (grandParent.isBranchPartner || grandParent.sponsorCode?.startsWith('BRP-'))) {
                  resolvedBranchPartnerId = grandParent._id;
                }
              }
              if (!resolvedBranchId && parentSp.branchIds?.length > 0) {
                resolvedBranchId = parentSp.branchIds[0];
              }
            }
          }
          if (!resolvedBranchId && spUser.branchIds?.length > 0) {
            resolvedBranchId = spUser.branchIds[0];
          }
        }
      }
      if (resolvedBranchId && !resolvedBranchPartnerId) {
        const bDoc = await Branch.findById(resolvedBranchId).select('branchPartnerId branchPartnerIds').session(session);
        if (bDoc?.branchPartnerId) resolvedBranchPartnerId = bDoc.branchPartnerId;
        else if (bDoc?.branchPartnerIds?.length > 0) resolvedBranchPartnerId = bDoc.branchPartnerIds[0];
      }

      const requiredPlotArea = plots.reduce((sum, p) => sum + Number(p.plotSize || p.area || 0), 0);

      // 1b. Process & Validate Mandatory Land Stock Sourcing
      if (!Array.isArray(landSourcing) || landSourcing.filter((item) => Number(item.allocatedSqFt) > 0).length === 0) {
        throw ApiError.badRequest(
          `Land Acquisition Sourcing is mandatory. Please link and allocate ${requiredPlotArea} Sq.Ft. from an active Kisan Land Agreement or Registry Deed.`
        );
      }

      const processedSourcing = [];
      let totalSourcedSqFt = 0;
      for (const item of landSourcing) {
        const numSqFt = Number(item.allocatedSqFt) || 0;
        if (numSqFt <= 0) continue;
        totalSourcedSqFt += numSqFt;

        const agr = await KisanLandAgreement.findById(item.agreementId).session(session);
        if (!agr) throw ApiError.badRequest(`Land Agreement ${item.agreementId} not found`);

        const availSqFt =
          agr.totalAvailableSqFt !== undefined && agr.totalAvailableSqFt !== null
            ? agr.totalAvailableSqFt
            : Math.max(0, (agr.totalSqFt || 0) - (agr.totalAllocatedSqFt || 0));

        if (availSqFt < numSqFt) {
          throw ApiError.badRequest(
            `Insufficient stock in Agreement ${agr.agreementNumber}. Available: ${availSqFt} SqFt, Requested: ${numSqFt} SqFt`
          );
        }

        let selectedParcel = null;
        if (item.parcelId && Array.isArray(agr.landParcels)) {
          selectedParcel = agr.landParcels.find((p) => String(p._id) === String(item.parcelId));
        } else if (item.khesraNumber && Array.isArray(agr.landParcels)) {
          selectedParcel = agr.landParcels.find((p) => p.khesraNumber === item.khesraNumber);
        }

        if (selectedParcel) {
          selectedParcel.allocatedSqFt = (selectedParcel.allocatedSqFt || 0) + numSqFt;
          selectedParcel.availableSqFt = Math.max(0, (selectedParcel.totalSqFt || 0) - selectedParcel.allocatedSqFt);
        }

        agr.totalAllocatedSqFt = (agr.totalAllocatedSqFt || 0) + numSqFt;
        agr.totalAvailableSqFt = Math.max(0, (agr.totalSqFt || 0) - agr.totalAllocatedSqFt);
        if (agr.unregisteredAgreedSqFt) {
          agr.unregisteredAllocatedSqFt = Math.min(
            agr.unregisteredAgreedSqFt,
            (agr.unregisteredAllocatedSqFt || 0) + numSqFt
          );
          agr.unregisteredAvailableSqFt = Math.max(0, agr.unregisteredAgreedSqFt - agr.unregisteredAllocatedSqFt);
        }
        await agr.save({ session });

        processedSourcing.push({
          sourceType: 'AGREEMENT',
          agreementId: agr._id,
          agreementNumber: agr.agreementNumber,
          parcelId: selectedParcel ? selectedParcel._id : (item.parcelId || null),
          deedId: null,
          deedNumber: '',
          mauja: selectedParcel?.mauja || item.mauja || agr.mauja || agr.landParcels?.[0]?.mauja || '',
          thanaNumber: selectedParcel?.thanaNumber || item.thanaNumber || agr.thanaNumber || agr.landParcels?.[0]?.thanaNumber || '',
          khataNumber: selectedParcel?.khataNumber || item.khataNumber || agr.khataNumber || agr.landParcels?.[0]?.khataNumber || '',
          khesraNumber: selectedParcel?.khesraNumber || item.khesraNumber || agr.khesraNumber || agr.landParcels?.[0]?.khesraNumber || '',
          allocatedSqFt: numSqFt,
          allocatedDismil: Math.round((numSqFt / 435.6) * 1000) / 1000,
        });
      }

      if (Math.abs(totalSourcedSqFt - requiredPlotArea) > 0.5) {
        throw ApiError.badRequest(
          `Total allocated land source (${totalSourcedSqFt} Sq.Ft.) does not match plot area (${requiredPlotArea} Sq.Ft.). Please adjust the allocated area.`
        );
      }

      // 2. Resolve/Register Customer in PlotCustomer
      let finalCustomerId = customerId;
      if (!finalCustomerId) {
        if (!customerName || !customerMobile) {
          throw ApiError.badRequest('Either Customer ID or Name & Mobile is required');
        }
        let customerDoc = await PlotCustomer.findOne({ mobile: customerMobile }).session(session);
        if (!customerDoc) {
          const cDate = new Date();
          const cDay = String(cDate.getDate()).padStart(2, '0');
          const cMonthNum = String(cDate.getMonth() + 1).padStart(2, '0');
          const cMonth = cDate.getMonth();
          const cYear = cDate.getFullYear();
          const startYr = cMonth >= 3 ? cYear : cYear - 1;
          const endYr = startYr + 1;
          const fyStr = `${String(startYr).slice(-2)}${String(endYr).slice(-2)}`;
          const custSeq = await Counter.getNextSequence(`PLOT_CUST_FY_${fyStr}`, session, 3);
          const customerId = `PC-${cDay}/${cMonthNum}/${fyStr}/${custSeq}`;
          customerDoc = new PlotCustomer({
            customerId,
            name: customerName,
            mobile: customerMobile,
            email: customerEmail || '',
          });
          await customerDoc.save({ session });
        }
        finalCustomerId = customerDoc._id;
      }

      const customer = await PlotCustomer.findById(finalCustomerId).session(session);
      if (!customer) throw ApiError.badRequest('Customer not found');

      const finalSponsorId = sponsorId !== undefined
        ? (sponsorId || null)
        : (customer.sponsorId ? customer.sponsorId : null);

      if (!resolvedBranchId && finalSponsorId) {
        const spUser = await User.findById(finalSponsorId).select('branchIds sponsorId').session(session);
        if (spUser?.branchIds?.length > 0) {
          resolvedBranchId = spUser.branchIds[0];
        } else if (spUser?.sponsorId) {
          const parentSp = await User.findById(spUser.sponsorId).select('branchIds').session(session);
          if (parentSp?.branchIds?.length > 0) resolvedBranchId = parentSp.branchIds[0];
        }
      }
      if (!resolvedBranchId) {
        const defB = await Branch.findOne({}).session(session);
        if (defB) resolvedBranchId = defB._id;
      }
      if (resolvedBranchId && !resolvedBranchPartnerId) {
        const bDoc = await Branch.findById(resolvedBranchId).select('branchPartnerId branchPartnerIds').session(session);
        if (bDoc?.branchPartnerId) resolvedBranchPartnerId = bDoc.branchPartnerId;
        else if (bDoc?.branchPartnerIds?.length > 0) resolvedBranchPartnerId = bDoc.branchPartnerIds[0];
      }

      // 3. Rate Slab Lookup & Dynamic Plot Pricing
      const emiFreq = data.emiFrequency || 'MONTHLY';
      const freqMultiplier = emiFreq === 'QUARTERLY' ? 3 : emiFreq === 'HALF_YEARLY' ? 6 : emiFreq === 'YEARLY' ? 12 : 1;
      const numInstallments = Number(data.installmentCount) || 0;
      const resolvedTenure = tenureMonths !== undefined
        ? Number(tenureMonths)
        : (scheme === 'FULL_PAYMENT' ? 0 : (numInstallments > 0 ? numInstallments * freqMultiplier : 6));

      const rateConfig = await plotConfigService.getRateConfig();
      const slabs = rateConfig.rateSlabs || PlotRateConfiguration.getDefaultRateSlabs();
      const slab = slabs.find(s => Number(s.tenureMonths) === resolvedTenure) || slabs[0];

      const basePlotRate = data.customSqFtRate !== undefined && Number(data.customSqFtRate) > 0
        ? Number(data.customSqFtRate)
        : (data.basePlotRate !== undefined && Number(data.basePlotRate) > 0
          ? Number(data.basePlotRate)
          : (slab.plotRate || rateConfig.baseSqFtRate || 1000));

      let appliedPremiumHeads = [];
      let totalPremiumPercent = 0;
      let baseCalculatedValue = 0;

      if (data.appliedPremiumHeads !== undefined && Array.isArray(data.appliedPremiumHeads)) {
        appliedPremiumHeads = data.appliedPremiumHeads.filter(h => h && h.name && Number(h.extraPercent) > 0);
        totalPremiumPercent = appliedPremiumHeads.reduce((sum, h) => sum + (Number(h.extraPercent) || 0), 0);
        baseCalculatedValue = Math.round(requiredPlotArea * basePlotRate * (1 + totalPremiumPercent / 100));
      } else {
        for (const p of plots) {
          const pPct = plotConfigService.calculatePlotTotalPremiumPercent(p, rateConfig);
          const pSize = Number(p.plotSize || p.area || 0);
          baseCalculatedValue += Math.round(pSize * basePlotRate * (1 + pPct / 100));
        }
        totalPremiumPercent = plotConfigService.calculatePlotTotalPremiumPercent(plot, rateConfig);
        if (plot?.premiumHeads && Array.isArray(plot.premiumHeads) && plot.premiumHeads.length > 0) {
          appliedPremiumHeads = plot.premiumHeads;
        } else if (plot?.plotType === 'CORNER') {
          appliedPremiumHeads = [{ name: 'Corner Plot', extraPercent: rateConfig?.cornerExtraPercent || 20 }];
        }
      }

      // Tenure Rate Slabs Adjustment (e.g. 20 months -> 20% Add/Deduct)
      let tenureAdjPercent = 0;
      let tenureAdjAction = 'NONE';
      let tenureAdjAmount = 0;

      if (resolvedTenure >= 0 && Array.isArray(rateConfig.emiTenureAdjustments) && rateConfig.emiTenureAdjustments.length > 0) {
        const matchingSlab = rateConfig.emiTenureAdjustments.find((s) => Number(s.tenureMonths) === Number(resolvedTenure));
        if (matchingSlab && Number(matchingSlab.percentage) > 0) {
          tenureAdjPercent = Number(matchingSlab.percentage);
          tenureAdjAction = matchingSlab.action === 'DEDUCT' ? 'DEDUCT' : 'ADD';
          tenureAdjAmount = Math.round((baseCalculatedValue * tenureAdjPercent) / 100);
        }
      }

      const effectiveSqFtRate = basePlotRate * (1 + totalPremiumPercent / 100);
      let plotValue = baseCalculatedValue;
      if (tenureAdjAction === 'ADD') {
        plotValue += tenureAdjAmount;
      } else if (tenureAdjAction === 'DEDUCT') {
        plotValue = Math.max(0, plotValue - tenureAdjAmount);
      }

      // 4. Generate Booking number (PB-DD/MM/YY(YY+1)/XXX) and Agreement number (AG-DD/MM/YY(YY+1)/XXX)
      const bookingDateObj = bookingDate ? new Date(bookingDate) : new Date();
      const bDay = String(bookingDateObj.getDate()).padStart(2, '0');
      const bMonthNum = String(bookingDateObj.getMonth() + 1).padStart(2, '0');
      const month = bookingDateObj.getMonth();
      const fullYear = bookingDateObj.getFullYear();
      let startYearVal, endYearVal;
      if (month >= 3) {
        startYearVal = fullYear;
        endYearVal = fullYear + 1;
      } else {
        startYearVal = fullYear - 1;
        endYearVal = fullYear;
      }
      const fyStr = `${String(startYearVal).slice(-2)}${String(endYearVal).slice(-2)}`;
      const prefix = `BOOKING_FY_${fyStr}`;
      const counter = await Counter.findByIdAndUpdate(
        prefix,
        { $inc: { sequence: 1 } },
        { new: true, upsert: true, session }
      );
      const seqStr = String(counter.sequence).padStart(3, '0');
      const bookingNumber = `PB-${bDay}/${bMonthNum}/${fyStr}/${seqStr}`;
      const agreementNumber = `AG-${bDay}/${bMonthNum}/${fyStr}/${seqStr}`;

      // Calculate Downpayment & EMI Breakdown
      const discountVal = Number(discount) || 0;
      const resolvedScheme = resolvedTenure === 0 ? 'FULL_PAYMENT' : 'MONTHLY_INSTALLMENT';
      const resolvedDpDays = Number(downpaymentDays) || (Number(downpaymentMonths) ? Number(downpaymentMonths) * 30 : 90);
      const resolvedDpMonths = Math.max(1, Math.round(resolvedDpDays / 30));

      let resolvedDpRate = 0;
      let downpaymentAmt = 0;
      let emiPrincipalAmt = 0;
      let emiMonthlyAmt = 0;
      let emiRatePerSqFt = 0;
      let remainingAmount = 0;

      if (resolvedTenure === 0) {
        resolvedDpRate = basePlotRate;
        downpaymentAmt = Math.max(0, plotValue - discountVal);
        emiPrincipalAmt = 0;
        emiMonthlyAmt = 0;
        emiRatePerSqFt = 0;
        remainingAmount = downpaymentAmt;
      } else {
        resolvedDpRate = data.customDownpaymentRate !== undefined && Number(data.customDownpaymentRate) >= 0
          ? Number(data.customDownpaymentRate)
          : (data.downpaymentRate !== undefined && Number(data.downpaymentRate) >= 0
            ? Number(data.downpaymentRate)
            : (Number(slab.downpaymentRate) || 500));

        downpaymentAmt = data.downpaymentAmount !== undefined && Number(data.downpaymentAmount) >= 0
          ? Number(data.downpaymentAmount)
          : Math.round(plot.plotSize * resolvedDpRate);

        const grossEmiBalance = Math.max(0, plotValue - downpaymentAmt);
        emiPrincipalAmt = Math.max(0, grossEmiBalance - discountVal);
        remainingAmount = downpaymentAmt + emiPrincipalAmt;
        const totalInstallmentCount = numInstallments > 0 ? numInstallments : resolvedTenure;
        emiMonthlyAmt = totalInstallmentCount > 0 ? Math.round(emiPrincipalAmt / totalInstallmentCount) : 0;
        emiRatePerSqFt = plot.plotSize > 0 ? Math.round((emiPrincipalAmt / plot.plotSize) * 100) / 100 : 0;
      }

      const resolvedProjectId = data.projectId || plot.projectId || null;
      let resolvedProjectName = data.projectName || plot.projectName || '';
      if (resolvedProjectId && !resolvedProjectName) {
        const proj = await PlotProject.findById(resolvedProjectId).session(session);
        if (proj) resolvedProjectName = proj.name;
      }

      // 3c. Hierarchy Commission Snapshot Locking (Fixed for Contract Lifetime)
      const InvestmentSchemeConfig = mongoose.model('InvestmentSchemeConfig');
      let schemeConfig = null;
      try {
        schemeConfig = await InvestmentSchemeConfig.findOne({ status: 'active' }).session(session) ||
          await InvestmentSchemeConfig.findOne().sort({ createdAt: -1 }).session(session);
      } catch (err) {
        console.warn('Could not load InvestmentSchemeConfig for booking snapshot:', err.message);
      }

      let matchedSchemeSlab = null;
      if (schemeConfig && Array.isArray(schemeConfig.slabs) && schemeConfig.slabs.length > 0) {
        if (planName) {
          matchedSchemeSlab = schemeConfig.slabs.find((s) => s.planName === planName);
        }
        if (!matchedSchemeSlab) {
          matchedSchemeSlab = schemeConfig.slabs.find((s) => Number(s.tenureMonths) === resolvedTenure);
        }
        if (!matchedSchemeSlab) {
          const sorted = [...schemeConfig.slabs].sort((a, b) => Number(a.tenureMonths) - Number(b.tenureMonths));
          matchedSchemeSlab = sorted.find((s) => Number(s.tenureMonths) >= resolvedTenure) || sorted[sorted.length - 1];
        }
      }

      const lockedDpBaPct = Number(
        data.downpaymentPromoterCommissionPercent ??
        matchedSchemeSlab?.fdPromoterCommissionPercent ??
        promoterCommissionPercent ??
        5.0
      );
      const lockedEmiBaPct = Number(
        data.emiPromoterCommissionPercent ??
        matchedSchemeSlab?.rdPromoterCommissionPercent ??
        promoterCommissionPercent ??
        4.0
      );
      const lockedDpBpPct = Number(
        data.downpaymentBpCommissionPercent ??
        matchedSchemeSlab?.bpFdCommissionPercent ??
        bpCommissionPercent ??
        developerCommissionPercent ??
        1.0
      );
      const lockedEmiBpPct = Number(
        data.emiBpCommissionPercent ??
        matchedSchemeSlab?.bpRdCommissionPercent ??
        bpCommissionPercent ??
        developerCommissionPercent ??
        1.0
      );
      const lockedDpBranchPct = Number(
        data.downpaymentBranchCommissionPercent ??
        matchedSchemeSlab?.branchFdCommissionPercent ??
        branchCommissionPercent ??
        0.5
      );
      const lockedEmiBranchPct = Number(
        data.emiBranchCommissionPercent ??
        matchedSchemeSlab?.branchRdCommissionPercent ??
        branchCommissionPercent ??
        0.5
      );

      const booking = new PlotBooking({
        bookingNumber,
        agreementNumber,
        bookingDate: bookingDateObj,
        customerId: finalCustomerId,
        sponsorId: finalSponsorId,
        branchId: resolvedBranchId || null,
        branchPartnerId: resolvedBranchPartnerId || null,
        plotId,
        plotIds: resolvedPlotIds,
        projectId: resolvedProjectId,
        projectName: resolvedProjectName,
        plotValue,
        scheme: resolvedScheme,
        bookingAmount: 0,
        remainingAmount,
        status: bookingType === 'HOLD' ? 'HOLD' : 'PENDING',
        holdExpiryDate: bookingType === 'HOLD' ? new Date(bookingDateObj.getTime() + holdExpiryDays * 24 * 60 * 60 * 1000) : undefined,
        notes,
        discount: discountVal,
        oneTimeMonths: resolvedTenure === 0 ? Number(oneTimeMonths) || 1 : undefined,
        tenureMonths: resolvedTenure,
        emiFrequency: emiFreq,
        installmentCount: numInstallments > 0 ? numInstallments : resolvedTenure,
        basePlotRate,
        downpaymentRate: resolvedDpRate,
        appliedPremiumHeads,
        effectivePlotRate: effectiveSqFtRate,
        emiRate: emiRatePerSqFt,
        planName: planName || '',
        promoterCommissionPercent: resolvedScheme === 'FULL_PAYMENT' ? lockedDpBaPct : lockedEmiBaPct,
        developerCommissionPercent: resolvedScheme === 'FULL_PAYMENT' ? lockedDpBpPct : lockedEmiBpPct,
        bpCommissionPercent: resolvedScheme === 'FULL_PAYMENT' ? lockedDpBpPct : lockedEmiBpPct,
        branchCommissionPercent: resolvedScheme === 'FULL_PAYMENT' ? lockedDpBranchPct : lockedEmiBranchPct,
        downpaymentPromoterCommissionPercent: lockedDpBaPct,
        emiPromoterCommissionPercent: lockedEmiBaPct,
        downpaymentBpCommissionPercent: lockedDpBpPct,
        emiBpCommissionPercent: lockedEmiBpPct,
        downpaymentBranchCommissionPercent: lockedDpBranchPct,
        emiBranchCommissionPercent: lockedEmiBranchPct,
        rdMaturityPercent: Number(rdMaturityPercent || 0),
        fdMaturityPercent: Number(fdMaturityPercent || 0),
        annualInterestRate: Number(annualInterestRate || 0),
        downpaymentMonths: resolvedDpMonths,
        downpaymentDays: resolvedDpDays,
        downpaymentAmount: downpaymentAmt,
        emiPrincipalAmount: emiPrincipalAmt,
        emiMonthlyAmount: emiMonthlyAmt,
        downpaymentCalculationBase: 'AFTER_DISCOUNT_EMI',
        emiTenureAdjustmentPercent: tenureAdjPercent,
        emiTenureAdjustmentAction: tenureAdjAction,
        emiTenureAdjustmentAmount: tenureAdjAmount,
        landSourcing: processedSourcing,
      });
      await booking.save({ session });

      // Log Land Stock Ledger consolidated per agreement source
      const sourcingByAgreement = {};
      for (const src of processedSourcing) {
        const key = String(src.agreementId);
        if (!sourcingByAgreement[key]) {
          sourcingByAgreement[key] = {
            agreementId: src.agreementId,
            sourceType: src.sourceType,
            deedId: src.deedId || null,
            deedNumber: src.deedNumber || '',
            allocatedSqFt: 0,
            allocatedDismil: 0,
            breakdown: [],
          };
        }
        sourcingByAgreement[key].allocatedSqFt += Number(src.allocatedSqFt) || 0;
        sourcingByAgreement[key].allocatedDismil += Number(src.allocatedDismil) || 0;
        sourcingByAgreement[key].breakdown.push(`Plot #${src.khesraNumber || 'N/A'}: ${src.allocatedSqFt} SqFt`);
      }

      for (const key of Object.keys(sourcingByAgreement)) {
        const grp = sourcingByAgreement[key];
        const remarksDetails = grp.breakdown.length > 1
          ? ` [Breakdown: ${grp.breakdown.join(', ')}]`
          : (grp.breakdown[0] ? ` (${grp.breakdown[0]})` : '');

        const stockLog = new LandStockLedger({
          agreementId: grp.agreementId,
          sourceType: grp.sourceType,
          deedId: grp.deedId || null,
          deedNumber: grp.deedNumber || '',
          bookingId: booking._id,
          bookingNumber: booking.bookingNumber,
          customerName: customer.name,
          plotNumber: plot.plotNumber,
          transactionType: 'BOOKING_ALLOCATION',
          entryType: 'DEBIT',
          dismil: Math.round((grp.allocatedSqFt / 435.6) * 1000) / 1000,
          sqFt: grp.allocatedSqFt,
          runningAvailableSqFt: 0,
          date: booking.bookingDate,
          remarks: `Allocated ${grp.allocatedSqFt.toLocaleString('en-IN')} SqFt (${(grp.allocatedSqFt / 435.6).toFixed(3)} Dismil) to Booking #${booking.bookingNumber} (${customer.name}, Plot ${plotNumbersLabel})${remarksDetails}`,
          performedBy: processedBy,
        });
        await stockLog.save({ session });
      }

      await Plot.updateMany(
        { _id: { $in: resolvedPlotIds } },
        { $set: { status: bookingType === 'HOLD' ? 'HOLD' : 'BOOKED' } }
      ).session(session);

      // Scheme Engine & Installment Schedule
      if (bookingType === 'BOOKING') {
        if (resolvedTenure === 0) {
          const dueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);
          const installments = [{
            installmentNumber: 1,
            bookingId: booking._id,
            dueDate,
            dueAmount: remainingAmount,
            paidAmount: 0,
            status: 'PENDING',
          }];
          await PlotInstallment.insertMany(installments, { session });
        } else {
          const installments = [];
          const dpDueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);
          if (downpaymentAmt > 0) {
            installments.push({
              installmentNumber: 0,
              bookingId: booking._id,
              dueDate: dpDueDate,
              dueAmount: downpaymentAmt,
              paidAmount: 0,
              status: 'PENDING',
            });
          }

          let principalToDistribute = emiPrincipalAmt;
          const count = numInstallments > 0 ? numInstallments : resolvedTenure;

          for (let i = 1; i <= count; i++) {
            let dueForThisInst = 0;
            if (i === count) {
              dueForThisInst = Math.round(principalToDistribute * 100) / 100;
            } else {
              dueForThisInst = Math.floor(emiPrincipalAmt / count);
              dueForThisInst = Math.min(dueForThisInst, principalToDistribute);
            }
            dueForThisInst = Math.round(dueForThisInst * 100) / 100;
            principalToDistribute -= dueForThisInst;

            if (dueForThisInst > 0) {
              installments.push({
                installmentNumber: i,
                bookingId: booking._id,
                dueDate: null,
                dueAmount: dueForThisInst,
                paidAmount: 0,
                status: 'PENDING',
              });
            }
          }
          await PlotInstallment.insertMany(installments, { session });
        }

        await plotDeveloperService.syncBookingSponsorCommissions(booking._id, session);
      }

      await new PlotAuditLog({
        action: bookingType === 'HOLD' ? 'CREATE_HOLD' : 'CREATE_BOOKING',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId: processedBy,
        details: { plotNumber: plot.plotNumber, scheme, bookingAmount: 0, customerId: finalCustomerId },
      }).save({ session });

      await session.commitTransaction();
      return { booking, receipt: null };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // ── DYNAMIC BOOKING RESTRUCTURING ENGINE ──────────────────────────
  async restructureBooking(bookingId, updateData, userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');
      if (['CANCELLED'].includes(booking.status)) {
        throw ApiError.badRequest(`Cannot restructure a booking with status: ${booking.status}`);
      }

      const plot = await Plot.findById(booking.plotId).session(session);
      if (!plot) throw ApiError.notFound('Plot not found');

      const receipts = await PlotReceipt.find({ bookingId: booking._id, status: 'APPROVED' }).session(session);
      const totalPaidSoFar = receipts.reduce((sum, r) => sum + (r.amount || 0), 0);

      const existingInstallments = await PlotInstallment.find({ bookingId: booking._id }).sort({ installmentNumber: 1 }).session(session);
      const paidInstCount = existingInstallments.filter((i) => i.status === 'PAID').length;

      const customerBefore = await PlotCustomer.findById(booking.customerId).session(session);
      const sponsorBefore = booking.sponsorId ? await User.findById(booking.sponsorId).session(session) : null;
      const rateConfigObj = await PlotRateConfiguration.findOne({ status: 'active' }).session(session);
      const prevCornerExtra = plot?.plotType === 'CORNER' ? (rateConfigObj?.cornerExtraPercent || 20) : 0;
      const prevBaseRate = booking.basePlotRate || 1000;
      const prevEffectiveRate = Math.round(prevBaseRate * (1 + prevCornerExtra / 100));

      const previousSnapshot = {
        customerId: booking.customerId,
        customerName: customerBefore?.name || booking.customerName || 'N/A',
        customerMobile: customerBefore?.mobile || booking.customerMobile || '',
        sponsorId: booking.sponsorId || null,
        sponsorName: sponsorBefore?.name || 'Direct / Company',
        plotId: booking.plotId,
        plotNumber: plot?.plotNumber || '',
        plotSize: plot.plotSize,
        scheme: booking.scheme,
        tenureMonths: booking.tenureMonths,
        basePlotRate: prevBaseRate,
        effectiveRate: prevEffectiveRate,
        govtRate: booking.govtRate || 100,
        plotValue: booking.plotValue,
        discount: booking.discount || 0,
        remainingAmount: booking.remainingAmount,
        downpaymentAmount: booking.downpaymentAmount || 0,
        downpaymentMonths: booking.downpaymentMonths || 1,
        oneTimeMonths: booking.oneTimeMonths || 1,
        emiMonthlyAmount: booking.emiMonthlyAmount || 0,
        promoterCommissionPercent: booking.promoterCommissionPercent,
        developerCommissionPercent: booking.developerCommissionPercent,
        agreementNumber: booking.agreementNumber || '',
        agreementDate: booking.agreementDate || null,
        bookingDate: booking.bookingDate,
        bookingType: booking.bookingType || (booking.status === 'HOLD' ? 'HOLD' : 'BOOKING'),
        status: booking.status,
        paymentMode: booking.paymentMode || 'cash',
        transactionReference: booking.transactionReference || '',
        landSourcing: JSON.parse(JSON.stringify(booking.landSourcing || [])),
        paidInstallmentsCount: paidInstCount,
        totalPaidAmount: totalPaidSoFar,
      };

      const newPlotSize = updateData.plotSize !== undefined ? Number(updateData.plotSize) : plot.plotSize;
      const newTenureMonths = updateData.tenureMonths !== undefined ? Number(updateData.tenureMonths) : booking.tenureMonths;
      const newDiscount = updateData.discount !== undefined ? Number(updateData.discount) : (booking.discount || 0);
      const newOneTimeMonths = updateData.oneTimeMonths !== undefined ? Number(updateData.oneTimeMonths) : (booking.oneTimeMonths || 1);
      const newDpBase = updateData.downpaymentCalculationBase || booking.downpaymentCalculationBase || 'BEFORE_DISCOUNT';

      const deltaSqFt = newPlotSize - (plot.plotSize || 0);

      const rateConfig = await plotConfigService.getRateConfig();
      const slabs = rateConfig.rateSlabs || PlotRateConfiguration.getDefaultRateSlabs();
      const slab = slabs.find((s) => Number(s.tenureMonths) === newTenureMonths) || slabs[0];

      const basePlotRate = slab.plotRate || rateConfig.baseSqFtRate || 1000;
      const totalPremiumPercent = plotConfigService.calculatePlotTotalPremiumPercent(plot, rateConfig);
      const effectiveSqFtRate = basePlotRate * (1 + totalPremiumPercent / 100);
      const newPlotValue = Math.round(newPlotSize * effectiveSqFtRate);
      const newNetContractValue = Math.max(0, newPlotValue - newDiscount);

      let newLandSourcing = Array.isArray(updateData.landSourcing) && updateData.landSourcing.length > 0
        ? updateData.landSourcing
        : (booking.landSourcing || []);

      const isSourcingProvided = Array.isArray(updateData.landSourcing) && updateData.landSourcing.length > 0;
      const isSourcingChanged = isSourcingProvided && hasLandSourcingChanged(booking.landSourcing, updateData.landSourcing);
      if (deltaSqFt !== 0 || isSourcingChanged) {
        if (deltaSqFt !== 0) {
          plot.plotSize = newPlotSize;
          plot.effectiveRate = effectiveSqFtRate;
          plot.totalPlotValue = newPlotValue;
          await plot.save({ session });
        }

        const oldSourcing = Array.isArray(booking.landSourcing) ? booking.landSourcing : [];
        await preValidateNewLandSourcing(oldSourcing, newLandSourcing, session);
        for (const oldSrc of oldSourcing) {
          const oldSqFt = Number(oldSrc.allocatedSqFt) || 0;
          if (oldSqFt <= 0) continue;

          const oldAgr = await KisanLandAgreement.findById(oldSrc.agreementId).session(session);
          if (oldAgr) {
            if (oldSrc.sourceType === 'REGISTRY_DEED') {
              const deed = oldAgr.registryDeeds.find((d) => String(d._id) === String(oldSrc.deedId) || d.deedNumber === oldSrc.deedNumber);
              if (deed) {
                deed.allocatedSqFt = Math.max(0, (deed.allocatedSqFt || 0) - oldSqFt);
                deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
                deed.status = 'ACTIVE';
              }
            } else {
              oldAgr.unregisteredAllocatedSqFt = Math.max(0, (oldAgr.unregisteredAllocatedSqFt || 0) - oldSqFt);
              oldAgr.unregisteredAvailableSqFt = Math.max(0, oldAgr.unregisteredAgreedSqFt - oldAgr.unregisteredAllocatedSqFt);
            }
            oldAgr.totalAllocatedSqFt = Math.max(0, (oldAgr.totalAllocatedSqFt || 0) - oldSqFt);
            oldAgr.totalAvailableSqFt = Math.max(0, oldAgr.totalSqFt - oldAgr.totalAllocatedSqFt);
            syncAgreementParcelStock(oldAgr, oldSrc, -oldSqFt);
            await oldAgr.save({ session });

            await new LandStockLedger({
              agreementId: oldAgr._id,
              sourceType: oldSrc.sourceType,
              deedId: oldSrc.deedId || null,
              deedNumber: oldSrc.deedNumber || '',
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              customerName: customerBefore?.name || booking.customerId?.name || booking.customerName || '',
              plotNumber: plot.plotNumber || '',
              transactionType: 'BOOKING_RESTRUCTURING_DELTA',
              entryType: 'CREDIT',
              dismil: oldSrc.allocatedDismil || Math.round((oldSqFt / 435.6) * 1000) / 1000,
              sqFt: oldSqFt,
              runningAvailableSqFt: oldAgr.totalAvailableSqFt,
              date: new Date(),
              remarks: `Released ${oldSqFt} SqFt allocation in Restructuring for Booking #${booking.bookingNumber}`,
              performedBy: userId,
            }).save({ session });
          }
        }

        const processedNewSourcing = [];
        for (const newSrc of newLandSourcing) {
          const newSqFt = Number(newSrc.allocatedSqFt) || 0;
          if (newSqFt <= 0) continue;

          const newAgr = await KisanLandAgreement.findById(newSrc.agreementId).session(session);
          if (!newAgr) throw ApiError.badRequest(`Land Agreement ${newSrc.agreementId} not found`);

          if (newSrc.sourceType === 'REGISTRY_DEED') {
            const deed = newAgr.registryDeeds.find((d) => String(d._id) === String(newSrc.deedId) || d.deedNumber === newSrc.deedNumber);
            if (!deed) throw ApiError.badRequest(`Registry Deed ${newSrc.deedNumber} not found in Agreement ${newAgr.agreementNumber}`);
            if ((deed.availableSqFt || 0) < newSqFt) {
              throw ApiError.badRequest(`Insufficient stock in Registry Deed ${deed.deedNumber}. Available: ${deed.availableSqFt} SqFt, Requested: ${newSqFt} SqFt`);
            }
            deed.allocatedSqFt = (deed.allocatedSqFt || 0) + newSqFt;
            deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
            if (deed.availableSqFt <= 0) deed.status = 'FULLY_ALLOCATED';

            newAgr.totalAllocatedSqFt = (newAgr.totalAllocatedSqFt || 0) + newSqFt;
            newAgr.totalAvailableSqFt = Math.max(0, newAgr.totalSqFt - newAgr.totalAllocatedSqFt);
            const matchedParcel = syncAgreementParcelStock(newAgr, newSrc, newSqFt);
            await newAgr.save({ session });

            processedNewSourcing.push({
              sourceType: 'REGISTRY_DEED',
              agreementId: newAgr._id,
              agreementNumber: newAgr.agreementNumber,
              parcelId: matchedParcel?._id || newSrc.parcelId || null,
              deedId: deed._id,
              deedNumber: deed.deedNumber,
              mauja: matchedParcel?.mauja || newSrc.mauja || newAgr.mauja,
              thanaNumber: matchedParcel?.thanaNumber || newSrc.thanaNumber || newAgr.thanaNumber || '',
              khataNumber: matchedParcel?.khataNumber || newSrc.khataNumber || newAgr.khataNumber,
              khesraNumber: matchedParcel?.khesraNumber || newSrc.khesraNumber || newAgr.khesraNumber,
              allocatedSqFt: newSqFt,
              allocatedDismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            });
          } else {
            const availSqFt =
              newAgr.totalAvailableSqFt !== undefined && newAgr.totalAvailableSqFt !== null
                ? newAgr.totalAvailableSqFt
                : Math.max(0, (newAgr.totalSqFt || 0) - (newAgr.totalAllocatedSqFt || 0));
            if (availSqFt < newSqFt) {
              throw ApiError.badRequest(`Insufficient stock in Agreement ${newAgr.agreementNumber}. Available: ${availSqFt} SqFt, Requested: ${newSqFt} SqFt`);
            }
            newAgr.totalAllocatedSqFt = (newAgr.totalAllocatedSqFt || 0) + newSqFt;
            newAgr.totalAvailableSqFt = Math.max(0, (newAgr.totalSqFt || 0) - newAgr.totalAllocatedSqFt);
            if (newAgr.unregisteredAgreedSqFt) {
              newAgr.unregisteredAllocatedSqFt = Math.min(
                newAgr.unregisteredAgreedSqFt,
                (newAgr.unregisteredAllocatedSqFt || 0) + newSqFt
              );
              newAgr.unregisteredAvailableSqFt = Math.max(0, newAgr.unregisteredAgreedSqFt - newAgr.unregisteredAllocatedSqFt);
            }
            const matchedParcel = syncAgreementParcelStock(newAgr, newSrc, newSqFt);
            await newAgr.save({ session });

            processedNewSourcing.push({
              sourceType: 'AGREEMENT',
              agreementId: newAgr._id,
              agreementNumber: newAgr.agreementNumber,
              parcelId: matchedParcel?._id || newSrc.parcelId || null,
              deedId: null,
              deedNumber: '',
              mauja: matchedParcel?.mauja || newSrc.mauja || newAgr.mauja,
              thanaNumber: matchedParcel?.thanaNumber || newSrc.thanaNumber || newAgr.thanaNumber || '',
              khataNumber: matchedParcel?.khataNumber || newSrc.khataNumber || newAgr.khataNumber,
              khesraNumber: matchedParcel?.khesraNumber || newSrc.khesraNumber || newAgr.khesraNumber,
              allocatedSqFt: newSqFt,
              allocatedDismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            });
          }

          await new LandStockLedger({
            agreementId: newAgr._id,
            sourceType: newSrc.sourceType,
            deedId: newSrc.deedId || null,
            deedNumber: newSrc.deedNumber || '',
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            customerName: customerBefore?.name || booking.customerId?.name || booking.customerName || '',
            plotNumber: plot.plotNumber || '',
            transactionType: 'BOOKING_RESTRUCTURING_DELTA',
            entryType: 'DEBIT',
            dismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            sqFt: newSqFt,
            runningAvailableSqFt: newAgr.totalAvailableSqFt,
            date: new Date(),
            remarks: `Allocated ${newSqFt} SqFt in Restructuring for Booking #${booking.bookingNumber}`,
            performedBy: userId,
          }).save({ session });
        }

        newLandSourcing = processedNewSourcing;
      }

      let newDpAmt = 0;
      let newEmiPrincipal = 0;
      let newEmiMonthly = 0;

      if (newTenureMonths === 0) {
        newDpAmt = newNetContractValue;
        newEmiPrincipal = 0;
        newEmiMonthly = 0;
      } else {
        const dpPercent = slab.downpaymentPercent ? slab.downpaymentPercent / 100 : 0.40;
        if (newDpBase === 'BEFORE_DISCOUNT') {
          newDpAmt = Math.round(newPlotValue * dpPercent);
          newEmiPrincipal = Math.max(0, newNetContractValue - newDpAmt);
        } else {
          newDpAmt = Math.round(newNetContractValue * dpPercent);
          newEmiPrincipal = newNetContractValue - newDpAmt;
        }
        newEmiMonthly = newTenureMonths > 0 ? Math.round(newEmiPrincipal / newTenureMonths) : 0;
      }

      const resolvedScheme = newTenureMonths === 0 ? 'FULL_PAYMENT' : 'MONTHLY_INSTALLMENT';
      booking.plotValue = newPlotValue;
      booking.discount = newDiscount;
      booking.tenureMonths = newTenureMonths;
      booking.scheme = resolvedScheme;
      booking.basePlotRate = basePlotRate;
      booking.promoterCommissionPercent = slab.promoterCommissionPercent;
      booking.developerCommissionPercent = slab.developerCommissionPercent;
      booking.downpaymentAmount = newDpAmt;
      booking.emiPrincipalAmount = newEmiPrincipal;
      booking.emiMonthlyAmount = newEmiMonthly;
      booking.downpaymentCalculationBase = newDpBase;
      booking.landSourcing = newLandSourcing;
      if (newTenureMonths === 0) booking.oneTimeMonths = newOneTimeMonths;
      booking.revisionCount = (booking.revisionCount || 0) + 1;
      booking.remainingAmount = Math.max(0, newNetContractValue - totalPaidSoFar);

      await booking.save({ session });

      const paidInstallments = existingInstallments.filter((i) => i.status === 'PAID');
      const unpaidInstallments = existingInstallments.filter((i) => i.status !== 'PAID');

      for (const unp of unpaidInstallments) {
        await unp.deleteOne({ session });
      }

      const remainingBalanceToSchedule = Math.max(0, newNetContractValue - totalPaidSoFar);

      if (remainingBalanceToSchedule > 0) {
        const remainingMonths = Math.max(1, newTenureMonths - paidInstCount);
        const newInstallmentsToInsert = [];
        let principalDist = remainingBalanceToSchedule;

        const startIdx = paidInstCount + 1;
        for (let i = 1; i <= remainingMonths; i++) {
          const instNum = paidInstCount === 0 && newTenureMonths > 0 && i === 1 && newDpAmt > totalPaidSoFar ? 0 : startIdx + i - 1;
          const dueDate = new Date(booking.bookingDate);
          const dpMonths = Number(booking.downpaymentMonths) || 1;
          if (instNum === 0) {
            dueDate.setMonth(dueDate.getMonth() + dpMonths);
          } else {
            dueDate.setMonth(dueDate.getMonth() + dpMonths + (instNum - 1) + 1);
            dueDate.setDate(1);
            dueDate.setHours(0, 0, 0, 0);
          }

          let dueAmt = 0;
          if (i === remainingMonths) {
            dueAmt = Math.round(principalDist * 100) / 100;
          } else {
            dueAmt = Math.floor(remainingBalanceToSchedule / remainingMonths);
            dueAmt = Math.min(dueAmt, principalDist);
          }
          dueAmt = Math.round(dueAmt * 100) / 100;
          principalDist -= dueAmt;

          if (dueAmt > 0) {
            newInstallmentsToInsert.push({
              installmentNumber: instNum,
              bookingId: booking._id,
              dueDate,
              dueAmount: dueAmt,
              paidAmount: 0,
              status: 'PENDING',
            });
          }
        }
        if (newInstallmentsToInsert.length > 0) {
          await PlotInstallment.insertMany(newInstallmentsToInsert, { session });
        }
      }

      await plotDeveloperService.syncBookingSponsorCommissions(booking._id, session);

      const customerAfter = await PlotCustomer.findById(booking.customerId).session(session);
      const sponsorAfter = booking.sponsorId ? await User.findById(booking.sponsorId).session(session) : null;

      const newSnapshot = {
        customerId: booking.customerId,
        customerName: customerAfter?.name || booking.customerName || 'N/A',
        customerMobile: customerAfter?.mobile || booking.customerMobile || '',
        sponsorId: booking.sponsorId || null,
        sponsorName: sponsorAfter?.name || 'Direct / Company',
        plotId: booking.plotId,
        plotNumber: plot?.plotNumber || '',
        plotSize: newPlotSize,
        scheme: resolvedScheme,
        tenureMonths: newTenureMonths,
        basePlotRate,
        effectiveRate: Math.round(effectiveSqFtRate),
        govtRate: booking.govtRate || 100,
        plotValue: newPlotValue,
        discount: newDiscount,
        remainingAmount: booking.remainingAmount,
        downpaymentAmount: newDpAmt,
        downpaymentMonths: booking.downpaymentMonths || 1,
        oneTimeMonths: booking.oneTimeMonths || 1,
        emiMonthlyAmount: newEmiMonthly,
        promoterCommissionPercent: slab.promoterCommissionPercent,
        developerCommissionPercent: slab.developerCommissionPercent,
        agreementNumber: booking.agreementNumber || '',
        agreementDate: booking.agreementDate || null,
        bookingDate: booking.bookingDate,
        bookingType: booking.bookingType || (booking.status === 'HOLD' ? 'HOLD' : 'BOOKING'),
        status: booking.status,
        paymentMode: booking.paymentMode || 'cash',
        transactionReference: booking.transactionReference || '',
        landSourcing: newLandSourcing,
        paidInstallmentsCount: paidInstCount,
        totalPaidAmount: totalPaidSoFar,
      };

      const changedFields = [];
      const fieldLabels = {
        customerName: 'Customer Name',
        plotNumber: 'Plot Number',
        plotSize: 'Plot Area (Sq.Ft.)',
        tenureMonths: 'Tenure / Scheme (Months)',
        basePlotRate: 'Base Rate (₹/SqFt)',
        effectiveRate: 'Effective Rate (₹/SqFt)',
        plotValue: 'Gross Plot Value',
        discount: 'Discount Applied',
        remainingAmount: 'Remaining / Outstanding Amount',
        downpaymentAmount: 'Downpayment Amount',
        downpaymentMonths: 'Downpayment Grace Period',
        oneTimeMonths: 'Payment Time Limit',
        emiMonthlyAmount: 'Monthly EMI Amount',
        promoterCommissionPercent: 'Promoter Commission %',
        developerCommissionPercent: 'Developer Commission %',
        agreementNumber: 'Agreement Number',
        bookingDate: 'Booking Date',
        bookingType: 'Booking Type',
        status: 'Status',
        paymentMode: 'Payment Mode',
        transactionReference: 'Transaction Reference',
        sponsorName: 'Sponsor / Promoter',
      };

      for (const [key, label] of Object.entries(fieldLabels)) {
        let oldVal = previousSnapshot[key];
        let newVal = newSnapshot[key];

        if (key === 'bookingDate') {
          oldVal = oldVal ? new Date(oldVal).toISOString().split('T')[0] : '';
          newVal = newVal ? new Date(newVal).toISOString().split('T')[0] : '';
        }

        if (String(oldVal ?? '') !== String(newVal ?? '')) {
          changedFields.push({
            field: key,
            label,
            oldValue: previousSnapshot[key],
            newValue: newSnapshot[key],
          });
        }
      }

      let systemLog = '';
      if (changedFields.length > 0) {
        systemLog = changedFields.map(f => `• ${f.label}: "${f.oldValue ?? 'None'}" → "${f.newValue ?? 'None'}"`).join('\n');
      } else {
        systemLog = '• Contract terms restructured with no detected field discrepancies.';
      }

      const userNarration = (updateData.adminNarration || updateData.reason || '').trim();
      const primaryReason = userNarration || (changedFields.length > 0 ? `Updated: ${changedFields.map(f => f.label).join(', ')}` : 'Terms restructured');

      const revision = new PlotBookingRevision({
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        revisionNumber: booking.revisionCount,
        revisionDate: new Date(),
        reason: primaryReason,
        adminNarration: userNarration,
        systemLog,
        previousSnapshot,
        newSnapshot,
        changedFields,
        deltas: {
          deltaPlotSize: deltaSqFt,
          deltaPlotValue: newPlotValue - previousSnapshot.plotValue,
          deltaDiscount: newDiscount - previousSnapshot.discount,
          deltaRemainingAmount: booking.remainingAmount - previousSnapshot.remainingAmount,
          deltaEmiMonthlyAmount: newEmiMonthly - previousSnapshot.emiMonthlyAmount,
          deltaDownpaymentAmount: newDpAmt - previousSnapshot.downpaymentAmount,
          deltaPromoterCommissionPercent: (slab.promoterCommissionPercent || 0) - (previousSnapshot.promoterCommissionPercent || 0),
        },
        editedBy: userId,
      });
      await revision.save({ session });

      await new PlotAuditLog({
        action: 'RESTRUCTURE_BOOKING',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId,
        details: { revisionNumber: booking.revisionCount, reason: primaryReason, deltas: revision.deltas },
      }).save({ session });

      await session.commitTransaction();
      return { booking, revision };
    } catch (err) {
      await session.abortTransaction();
      throw err;
    } finally {
      session.endSession();
    }
  }

  // ── CUSTOMER PLOT REFUND & CANCELLATION REIMBURSEMENT ──────────────
  async processCustomerRefund(bookingId, refundData, userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');
      if (booking.status === 'CANCELLED') {
        throw ApiError.badRequest('Booking is already cancelled');
      }

      const {
        settlementType = 'DEDUCTION_PENALTY', // 'DEDUCTION_PENALTY' or 'INTEREST_RETURN'
        deductionType = 'PERCENT', // 'PERCENT' or 'FLAT'
        deductionPercent = 0,
        deductionAmount = 0,
        interestRate = 0,
        interestAmount = 0,
        remarks = '',
        refundDate = new Date(),
        initialPaymentAmount = 0,
        paymentMode = 'BANK_TRANSFER',
        paymentLedgerId = null,
        transactionReference = '',
      } = refundData;

      const receipts = await PlotReceipt.find({ bookingId: booking._id, status: { $ne: 'REJECTED' } }).session(session);
      let totalPrincipalCollected = receipts.reduce(
        (sum, r) => sum + Math.max(0, (r.amount || 0) - (Number(r.lateFinePaid) || 0)),
        0
      );
      if (receipts.length === 0 && Number(booking.bookingAmount) > 0) {
        totalPrincipalCollected = Number(booking.bookingAmount) || 0;
      }
      const totalCollected = totalPrincipalCollected;

      let netRefund = totalCollected;
      let numDeduction = 0;
      let numInterest = 0;

      if (settlementType === 'INTEREST_RETURN') {
        numInterest = Number(interestAmount) || 0;
        netRefund = Math.round((totalCollected + numInterest) * 100) / 100;
        booking.refundSettlementType = 'INTEREST_RETURN';
        booking.refundInterestRate = Number(interestRate) || 0;
        booking.refundInterestAmount = numInterest;
        booking.refundDeduction = 0;
        booking.refundDeductionPercent = 0;
      } else {
        // DEDUCTION_PENALTY
        numDeduction = Number(deductionAmount) || 0;
        netRefund = Math.max(0, Math.round((totalCollected - numDeduction) * 100) / 100);
        booking.refundSettlementType = 'DEDUCTION_PENALTY';
        booking.refundDeductionType = deductionType;
        booking.refundDeductionPercent = Number(deductionPercent) || 0;
        booking.refundDeduction = numDeduction;
        booking.refundInterestRate = 0;
        booking.refundInterestAmount = 0;
      }

      if (Array.isArray(booking.landSourcing) && booking.landSourcing.length > 0) {
        for (const src of booking.landSourcing) {
          const numSqFt = Number(src.allocatedSqFt) || 0;
          if (numSqFt <= 0) continue;

          const agr = await KisanLandAgreement.findById(src.agreementId).session(session);
          if (agr) {
            if (src.sourceType === 'REGISTRY_DEED') {
              const deed = agr.registryDeeds.find((d) => String(d._id) === String(src.deedId) || d.deedNumber === src.deedNumber);
              if (deed) {
                deed.allocatedSqFt = Math.max(0, (deed.allocatedSqFt || 0) - numSqFt);
                deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
                deed.status = 'ACTIVE';
              }
            } else {
              agr.unregisteredAllocatedSqFt = Math.max(0, (agr.unregisteredAllocatedSqFt || 0) - numSqFt);
              agr.unregisteredAvailableSqFt = Math.max(0, agr.unregisteredAgreedSqFt - agr.unregisteredAllocatedSqFt);
            }
            agr.totalAllocatedSqFt = Math.max(0, (agr.totalAllocatedSqFt || 0) - numSqFt);
            agr.totalAvailableSqFt = Math.max(0, agr.totalSqFt - agr.totalAllocatedSqFt);
            syncAgreementParcelStock(agr, src, -numSqFt);
            await agr.save({ session });

            await new LandStockLedger({
              agreementId: agr._id,
              sourceType: src.sourceType,
              deedId: src.deedId || null,
              deedNumber: src.deedNumber || '',
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              transactionType: 'BOOKING_CANCELLATION_RESTORE',
              entryType: 'CREDIT',
              dismil: src.allocatedDismil || Math.round((numSqFt / 435.6) * 1000) / 1000,
              sqFt: numSqFt,
              runningAvailableSqFt: agr.totalAvailableSqFt,
              date: new Date(refundDate),
              remarks: `Restored ${numSqFt} SqFt due to Customer Refund & Cancellation of Booking #${booking.bookingNumber}`,
              performedBy: userId,
            }).save({ session });
          }
        }
      }

      const cancelPlotIds = getBookingPlotIds(booking);
      if (cancelPlotIds.length > 0) {
        await Plot.updateMany({ _id: { $in: cancelPlotIds } }, { $set: { status: 'AVAILABLE' } }).session(session);
      }

      // Commission Reversal to Associate / Partner / Branch Ledgers
      const shouldReverseCommission = Boolean(refundData.reverseCommission);
      let reversedCommissionCount = 0;
      let reversedCommissionTotal = 0;

      if (shouldReverseCommission) {
        const activeComms = await PlotSponsorCommission.find({
          bookingId: booking._id,
          status: 'active',
        }).session(session);

        for (const comm of activeComms) {
          const commAmt = Number(comm.fixedAmount || comm.amount || 0);
          if (commAmt > 0 && (comm.sponsorId || comm.branchId)) {
            const pct = comm.commissionPercent || comm.fixedPercent || 0;
            const colAmt = Number(comm.collectionAmount || comm.plotValue || 0);
            let rcNum = comm.receiptNumber;
            if (!rcNum && comm.receiptId) {
              const rc = await PlotReceipt.findById(comm.receiptId).session(session);
              if (rc) rcNum = rc.receiptNumber;
            }
            rcNum = rcNum || 'N/A';

            const roleLabel = comm.commissionRole === 'BRANCH_OVERRIDE'
              ? 'Branch Override'
              : comm.commissionRole === 'DEVELOPER_OVERRIDE'
              ? 'Partner Override'
              : comm.commissionRole === 'DIRECT_DEVELOPER'
              ? 'Direct Partner'
              : 'Business Associate';

            const reversalRemarks = `Reversal: Commission (${pct}%) on ₹${colAmt.toLocaleString('en-IN')} | Receipt #${rcNum} | Booking #${booking.bookingNumber} | ${roleLabel} | Cancellation Reversal`;

            const reversalEntry = await accountingService.recordLedgerEntry({
              sponsorId: comm.sponsorId || null,
              branchId: comm.branchId || null,
              date: new Date(refundDate),
              type: 'DEBIT',
              amount: commAmt,
              source: comm.commissionRole === 'BRANCH_OVERRIDE' ? 'commission_branch' : 'commission_fixed',
              referenceId: comm._id,
              remarks: reversalRemarks,
            }, session);

            comm.status = 'reversed';
            comm.reversedAt = new Date(refundDate);
            comm.reversalLedgerEntryId = reversalEntry._id;
            await comm.save({ session });

            reversedCommissionCount++;
            reversedCommissionTotal += commAmt;
          } else {
            comm.status = 'reversed';
            comm.reversedAt = new Date(refundDate);
            await comm.save({ session });
          }
        }

        booking.commissionReversed = true;
        booking.commissionReversalDate = new Date(refundDate);
        booking.commissionReversalCount = reversedCommissionCount;
        booking.commissionReversalAmount = reversedCommissionTotal;
      } else {
        booking.commissionReversed = false;
        booking.commissionReversalCount = 0;
        booking.commissionReversalAmount = 0;
      }

      booking.status = 'CANCELLED';
      booking.refundStatus = 'PROCESSED';
      booking.refundAmount = netRefund;
      booking.refundDate = new Date(refundDate);
      booking.refundNotes = remarks || '';
      booking.refundPayments = [];

      let createdVoucher = null;
      const initPay = Number(initialPaymentAmount) || 0;
      if (initPay > 0) {
        const { paymentEntry, voucher } = await disburseRefundTransaction({
          booking,
          isProduct: false,
          amount: initPay,
          paymentMode,
          paymentLedgerId,
          transactionReference,
          remarks: remarks || 'Initial refund payment at cancellation',
          paymentDate: refundDate,
          userId,
          session,
        });
        createdVoucher = voucher;
        booking.refundVoucherId = voucher._id;
        booking.refundPayments.push(paymentEntry);
      }

      await booking.save({ session });

      await new PlotAuditLog({
        action: 'PROCESS_CUSTOMER_REFUND',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId,
        details: { totalCollected, settlementType, deductionAmount: numDeduction, interestAmount: numInterest, netRefund, initPay },
      }).save({ session });

      await session.commitTransaction();
      return { booking, totalCollected, netRefund, voucher: createdVoucher };
    } catch (err) {
      await session.abortTransaction();
      throw err;
    } finally {
      session.endSession();
    }
  }

  // ── ADD REFUND PART PAYMENT (Disburse settlement in parts) ──────────
  async addRefundPartPayment(bookingId, paymentData, userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');
      if (booking.status !== 'CANCELLED') {
        throw ApiError.badRequest('Booking is not cancelled');
      }

      const {
        amount,
        paymentMode = 'BANK_TRANSFER',
        paymentLedgerId = null,
        transactionReference = '',
        remarks = '',
        date = new Date(),
        paymentDate = date,
      } = paymentData;

      const numAmount = Number(amount);
      if (!numAmount || numAmount <= 0) {
        throw ApiError.badRequest('Valid payment amount is required');
      }

      const netSettlement = Number(booking.refundAmount || 0);
      const alreadyPaid = (booking.refundPayments || []).reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
        + (booking.refundVoucherId && !booking.refundPayments?.length ? Number(booking.refundAmount || 0) : 0);
      const remainingSettlement = Math.max(0, netSettlement - alreadyPaid);

      if (numAmount > remainingSettlement + 0.01) {
        throw ApiError.badRequest(`Disbursement amount ₹${numAmount} exceeds remaining refund liability of ₹${remainingSettlement.toLocaleString('en-IN')}`);
      }

      const { paymentEntry, voucher } = await disburseRefundTransaction({
        booking,
        isProduct: false,
        amount: numAmount,
        paymentMode,
        paymentLedgerId,
        transactionReference,
        remarks,
        paymentDate: paymentDate || date,
        userId,
        session,
      });

      if (!Array.isArray(booking.refundPayments)) {
        booking.refundPayments = [];
      }
      booking.refundPayments.push(paymentEntry);
      await booking.save({ session });

      await new PlotAuditLog({
        action: 'ADD_REFUND_PART_PAYMENT',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId,
        details: {
          amount: numAmount,
          paymentMode,
          paymentLedgerId,
          transactionReference,
          voucherNumber: voucher.voucherNo,
        },
      }).save({ session });

      await session.commitTransaction();
      return { booking, payment: paymentEntry, voucher };
    } catch (err) {
      await session.abortTransaction();
      throw err;
    } finally {
      session.endSession();
    }
  }

  // ── GET BOOKING REVISIONS ──────────────────────────────────────────
  async getBookingRevisions(bookingId) {
    return PlotBookingRevision.find({ bookingId })
      .populate('editedBy', 'name email')
      .sort({ revisionNumber: -1 })
      .lean();
  }

  // ── UPDATE REVISION NARRATION ──────────────────────────────────────────
  async updateBookingRevisionNarration(revisionId, adminNarration, userId) {
    const revision = await PlotBookingRevision.findById(revisionId);
    if (!revision) throw ApiError.notFound('Revision record not found');

    revision.adminNarration = (adminNarration || '').trim();
    if (!revision.reason || revision.reason.trim() === '') {
      revision.reason = revision.adminNarration || 'Admin updated narration';
    }
    await revision.save();
    return revision;
  }

  // ── AUTO-EXPIRY FOR HOLDS ───────────────────────────────────────
  async expireHoldBookings() {
    const expiredHolds = await PlotBooking.find({
      status: 'HOLD',
      holdExpiryDate: { $lte: new Date() },
    });

    console.log(`[PlotHoldCron] Found ${expiredHolds.length} expired hold bookings.`);

    for (const hold of expiredHolds) {
      const session = await mongoose.startSession();
      session.startTransaction();
      try {
        hold.status = 'CANCELLED';
        await hold.save({ session });

        const holdPlotIds = getBookingPlotIds(hold);
        if (holdPlotIds.length > 0) {
          await Plot.updateMany({ _id: { $in: holdPlotIds } }, { $set: { status: 'AVAILABLE' } }).session(session);
        }

        await new PlotAuditLog({
          action: 'HOLD_EXPIRED',
          modelName: 'PlotBooking',
          documentId: hold._id,
          userId: hold.customerId,
          details: { plotId: hold.plotId, expiredDate: hold.holdExpiryDate },
        }).save({ session });

        await session.commitTransaction();
        console.log(`[PlotHoldCron] Expired hold booking ${hold.bookingNumber} successfully.`);
      } catch (error) {
        await session.abortTransaction();
        console.error(`[PlotHoldCron] Failed to expire hold booking ${hold.bookingNumber}:`, error);
      } finally {
        session.endSession();
      }
    }
  }

  // ── BOOKING QUERY, UPDATE & DELETE ─────────────────────────────
  async getBookings(filters = {}) {
    const query = {};
    if (filters.status) query.status = filters.status;
    if (filters.scheme) query.scheme = filters.scheme;
    if (filters.customerId) query.customerId = filters.customerId;

    if (filters.sponsorId) {
      const sponsorUser = await User.findById(filters.sponsorId).select('_id sponsorCode branchIds isBranchPartner').lean();
      const isExplicitBRP = Boolean(sponsorUser?.isBranchPartner) || Boolean(sponsorUser?.sponsorCode && (sponsorUser.sponsorCode.startsWith('BRP-') || sponsorUser.sponsorCode.startsWith('BR-')));

      // Traverse User.sponsorId hierarchy downward (up to 5 levels) without cross-BRP branch leakage
      const visited = new Set([String(filters.sponsorId)]);
      const subSponsorIds = [];
      let frontier = [filters.sponsorId];
      for (let depth = 0; depth < 5 && frontier.length > 0; depth++) {
        const children = await User.find({
          sponsorId: { $in: frontier },
          role: { $in: ['sponsor', 'agent'] },
        })
          .select('_id')
          .lean();
        const nextFrontier = [];
        for (const ch of children) {
          const idStr = String(ch._id);
          if (!visited.has(idStr)) {
            visited.add(idStr);
            subSponsorIds.push(ch._id);
            nextFrontier.push(ch._id);
          }
        }
        frontier = nextFrontier;
      }

      if (filters.associateId && filters.associateId !== 'all') {
        query.sponsorId = visited.has(String(filters.associateId)) ? filters.associateId : null;
      } else if (isExplicitBRP) {
        query.$or = [
          { branchPartnerId: filters.sponsorId },
          { sponsorId: filters.sponsorId },
          { parentSponsorId: filters.sponsorId },
          ...(subSponsorIds.length > 0 ? [{ sponsorId: { $in: subSponsorIds } }] : [])
        ];
      } else {
        query.$or = [
          { sponsorId: filters.sponsorId },
          { parentSponsorId: filters.sponsorId },
          ...(subSponsorIds.length > 0 ? [{ sponsorId: { $in: subSponsorIds } }] : [])
        ];
      }
    } else if (filters.associateId && filters.associateId !== 'all') {
      query.sponsorId = filters.associateId;
    }

    if (filters.fromDate || filters.toDate) {
      query.bookingDate = {};
      if (filters.fromDate) {
        query.bookingDate.$gte = new Date(filters.fromDate);
      }
      if (filters.toDate) {
        const toD = new Date(filters.toDate);
        toD.setHours(23, 59, 59, 999);
        query.bookingDate.$lte = toD;
      }
    }

    if (filters.search) {
      const s = filters.search.trim();
      const [matchingCustomers, matchingPlots] = await Promise.all([
        PlotCustomer.find({
          $or: [
            { name: { $regex: s, $options: 'i' } },
            { mobile: { $regex: s, $options: 'i' } },
            { customerId: { $regex: s, $options: 'i' } }
          ]
        }).select('_id').lean(),
        Plot.find({ plotNumber: { $regex: s, $options: 'i' } }).select('_id').lean()
      ]);
      const cIds = matchingCustomers.map(c => c._id);
      const pIds = matchingPlots.map(p => p._id);

      const searchConditions = [
        { bookingNumber: { $regex: s, $options: 'i' } },
        ...(cIds.length > 0 ? [{ customerId: { $in: cIds } }] : []),
        ...(pIds.length > 0 ? [{ $or: [{ plotId: { $in: pIds } }, { plotIds: { $in: pIds } }] }] : [])
      ];

      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: searchConditions }];
        delete query.$or;
      } else {
        query.$or = searchConditions;
      }
    }

    const page = parseInt(filters.page) || 1;
    const limit = parseInt(filters.limit) || 20;
    const skip = (page - 1) * limit;

    const [bookings, total] = await Promise.all([
      PlotBooking.find(query)
        .populate('customerId', 'name mobile customerId customerCode accountHolderName bankName bankBranch accountNumber ifscCode')
        .populate({
          path: 'sponsorId',
          select: 'name sponsorCode customerId mobile sponsorId',
          populate: { path: 'sponsorId', select: 'name sponsorCode customerId mobile' }
        })
        .populate({
          path: 'plotId',
          populate: { path: 'seriesId' }
        })
        .populate({
          path: 'plotIds',
          populate: { path: 'seriesId' }
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      PlotBooking.countDocuments(query),
    ]);

    return {
      bookings,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async getBookingById(id) {
    const plotCollectionService = require('./plotCollection.service');
    await plotCollectionService.rebuildBookingInstallmentsState(id);
    const booking = await PlotBooking.findById(id)
      .populate('customerId', 'name mobile email customerId customerCode address fatherOrHusbandName relationType gender age nominee accountHolderName bankName bankBranch accountNumber ifscCode sponsorId')
      .populate('sponsorId', 'name sponsorCode customerCode customerId mobile address email')
      .populate({
        path: 'plotId',
        populate: { path: 'seriesId' }
      })
      .populate({
        path: 'plotIds',
        populate: { path: 'seriesId' }
      })
      .populate('landSourcing.agreementId', 'agreementNumber mauja thanaNumber khataNumber khesraNumber jamabandiNumber landParcels');
    if (!booking) throw ApiError.notFound('Booking not found');

    // If agreementNumber is missing, auto-generate in standard AG-DD/MM/YY(YY+1)/XXX format
    if (!booking.agreementNumber || booking.agreementNumber.trim() === '' || booking.agreementNumber.includes('/2627001') || booking.agreementNumber.includes('/2627002')) {
      const bDate = booking.agreementDate || booking.bookingDate || booking.createdAt || new Date();
      const bDay = String(bDate.getDate()).padStart(2, '0');
      const bMonthNum = String(bDate.getMonth() + 1).padStart(2, '0');
      const bMonth = bDate.getMonth();
      const bFullYear = bDate.getFullYear();
      const startYearVal = bMonth >= 3 ? bFullYear : bFullYear - 1;
      const endYearVal = startYearVal + 1;
      const fyStr = `${String(startYearVal).slice(-2)}${String(endYearVal).slice(-2)}`;

      // Extract trailing sequence (take last 3 digits if bookingNumber ends with digits)
      let seqStr = '001';
      if (booking.bookingNumber) {
        const numPart = booking.bookingNumber.replace(/\D/g, '');
        if (numPart.length >= 3) {
          seqStr = numPart.slice(-3);
        } else if (numPart.length > 0) {
          seqStr = numPart.padStart(3, '0');
        }
      }
      booking.agreementNumber = `AG-${bDay}/${bMonthNum}/${fyStr}/${seqStr}`;
      await booking.save();
    }

    return booking;
  }

  async generateBookingAgreement(id, agreementDate, userId) {
    if (!agreementDate) {
      throw ApiError.badRequest('Agreement execution date is required');
    }
    const aDate = new Date(agreementDate);
    if (isNaN(aDate.getTime())) {
      throw ApiError.badRequest('Invalid agreement date provided');
    }

    const booking = await PlotBooking.findById(id).populate('plotId').populate('plotIds');
    if (!booking) throw ApiError.notFound('Booking not found');

    const bDate = new Date(booking.bookingDate || booking.createdAt);
    const bDateDay = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate());
    const aDateDay = new Date(aDate.getFullYear(), aDate.getMonth(), aDate.getDate());
    if (aDateDay < bDateDay) {
      const bFormatted = `${String(bDate.getDate()).padStart(2, '0')}/${String(bDate.getMonth() + 1).padStart(2, '0')}/${bDate.getFullYear()}`;
      throw ApiError.badRequest(`Agreement date cannot be earlier than booking date (${bFormatted})`);
    }

    // Check downpayment requirement
    const netVal = Math.max(0, (booking.plotValue || 0) - (booking.discount || 0));
    const paid = Math.max(0, netVal - (booking.remainingAmount || 0));
    const plotArea = Array.isArray(booking.plotIds) && booking.plotIds.length > 0
      ? booking.plotIds.reduce((sum, p) => sum + Number(p?.plotSize || p?.area || 0), 0)
      : Number(booking.plotId?.plotSize || booking.plotId?.area || 0);
    const dpReq = booking.scheme === 'FULL_PAYMENT'
      ? netVal
      : (booking.downpaymentAmount || booking.bookingAmount || (booking.downpaymentRate && plotArea > 0 ? booking.downpaymentRate * plotArea : Math.round(netVal * 0.4)));

    if (paid < (dpReq - 1)) {
      throw ApiError.badRequest(`Downpayment is not completed. Required: ₹${dpReq.toLocaleString('en-IN')}, Paid: ₹${paid.toLocaleString('en-IN')}`);
    }

    booking.agreementDate = aDate;

    // Generate / update agreementNumber based on agreementDate
    const bDay = String(aDate.getDate()).padStart(2, '0');
    const bMonthNum = String(aDate.getMonth() + 1).padStart(2, '0');
    const bMonth = aDate.getMonth();
    const bFullYear = aDate.getFullYear();
    const startYearVal = bMonth >= 3 ? bFullYear : bFullYear - 1;
    const endYearVal = startYearVal + 1;
    const fyStr = `${String(startYearVal).slice(-2)}${String(endYearVal).slice(-2)}`;

    let seqStr = '001';
    if (booking.bookingNumber) {
      const numPart = booking.bookingNumber.replace(/\D/g, '');
      if (numPart.length >= 3) {
        seqStr = numPart.slice(-3);
      } else if (numPart.length > 0) {
        seqStr = numPart.padStart(3, '0');
      }
    }
    booking.agreementNumber = `AG-${bDay}/${bMonthNum}/${fyStr}/${seqStr}`;
    await booking.save();

    return booking;
  }

  async getBookingLedger(id) {
    const plotCollectionService = require('./plotCollection.service');
    await plotCollectionService.rebuildBookingInstallmentsState(id);

    const booking = await PlotBooking.findById(id)
      .populate('customerId', 'name mobile email customerId customerCode address fatherOrHusbandName relationType gender age nominee accountHolderName bankName bankBranch accountNumber ifscCode pan aadhar')
      .populate('sponsorId', 'name customerId sponsorCode mobile address email')
      .populate({
        path: 'plotId',
        populate: { path: 'seriesId' },
      })
      .populate({
        path: 'plotIds',
        populate: { path: 'seriesId' },
      })
      .populate('projectId')
      .populate('landSourcing.agreementId', 'agreementNumber mauja thanaNumber khataNumber khesraNumber jamabandiNumber landParcels');

    if (!booking) throw ApiError.notFound('Booking not found');

    const [receipts, installments, revisions] = await Promise.all([
      PlotReceipt.find({ bookingId: id })
        .populate('branchId', 'name branchCode')
        .populate('createdBy', 'name email role')
        .sort({ createdAt: 1 })
        .lean(),
      PlotInstallment.find({ bookingId: id })
        .sort({ installmentNumber: 1 })
        .lean(),
      PlotBookingRevision.find({ bookingId: id })
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    const plotValue = Number(booking.plotValue || 0);
    const discount = Number(booking.discount || 0);
    const netPlotValue = Math.max(0, plotValue - discount);

    const ledgerEntries = [];
    let runningBalance = 0;

    // 1. Plot Purchase Consideration (Debit)
    runningBalance += netPlotValue;
    ledgerEntries.push({
      date: booking.bookingDate || booking.createdAt,
      type: 'DEBIT',
      category: 'BOOKING_CONSIDERATION',
      particulars: `Plot Consideration - Plot #${formatBookingPlotNumbers(booking)}${booking.projectId?.projectName ? ` (${booking.projectId.projectName})` : ''}`,
      referenceNumber: booking.bookingNumber,
      paymentMode: 'CONTRACT',
      debit: netPlotValue,
      credit: 0,
      balance: runningBalance,
      notes: booking.notes || 'Initial booking contract value',
    });

    // 2. Receipt Payments (Credit)
    let totalCollected = 0;
    let totalFineCollected = 0;
    receipts.forEach((rc) => {
      const grossAmt = Number(rc.amount || 0);
      const fine = Number(rc.lateFinePaid || 0);
      const principalAmt = Math.max(0, grossAmt - fine);
      totalCollected += principalAmt;
      totalFineCollected += fine;
      runningBalance -= principalAmt;

      const typeLabel =
        rc.receiptType === 'DOWNPAYMENT'
          ? 'Down Payment'
          : rc.receiptType === 'FULL_PAYMENT'
          ? 'Full Payment'
          : rc.receiptType === 'INSTALLMENT'
          ? 'Installment Collection'
          : 'Collection Payment';

      ledgerEntries.push({
        _id: rc._id,
        date: rc.createdAt,
        type: 'CREDIT',
        category: rc.receiptType || 'PAYMENT',
        particulars: `Payment Received - ${typeLabel}${rc.paymentMode ? ` via ${rc.paymentMode}` : ''}${rc.transactionReference ? ` (Ref: ${rc.transactionReference})` : ''}`,
        referenceNumber: rc.receiptNumber,
        paymentMode: rc.paymentMode,
        transactionReference: rc.transactionReference,
        bankName: rc.bankName,
        accountNumber: rc.accountNumber,
        debit: 0,
        credit: principalAmt,
        lateFinePaid: fine,
        balance: runningBalance,
        receiptId: rc._id,
        notes: rc.remarks || '',
      });
    });

    // 3. Processed Refund & Cancellation entries
    if (booking.status === 'CANCELLED' || booking.refundStatus === 'PROCESSED') {
      const cancelDate = booking.refundDate || booking.updatedAt;

      // A. Reversal of Plot Contract Consideration
      runningBalance -= netPlotValue;
      ledgerEntries.push({
        date: cancelDate,
        type: 'CREDIT',
        category: 'CONTRACT_CANCELLATION',
        particulars: `Plot Booking Contract Cancelled & Plot #${formatBookingPlotNumbers(booking)} Released to Inventory`,
        referenceNumber: booking.bookingNumber ? `CNCL-${booking.bookingNumber}` : 'CANCEL-CONTRACT',
        paymentMode: 'ADJUSTMENT',
        debit: 0,
        credit: netPlotValue,
        balance: runningBalance,
        notes: 'Unfulfilled contract consideration reversed upon cancellation',
      });

      // B. Settlement Adjustment (Deduction OR Interest/Return)
      if (booking.refundSettlementType === 'INTEREST_RETURN' || Number(booking.refundInterestAmount) > 0) {
        const intAmt = Number(booking.refundInterestAmount || 0);
        runningBalance -= intAmt;
        ledgerEntries.push({
          date: cancelDate,
          type: 'CREDIT',
          category: 'INTEREST_RETURN',
          particulars: `Scheme Buyback Appreciation / Annual Return (${booking.refundInterestRate || booking.annualInterestRate || 0}% P.A.)`,
          referenceNumber: 'RETURN-CREDIT',
          paymentMode: 'ADJUSTMENT',
          debit: 0,
          credit: intAmt,
          balance: runningBalance,
          notes: 'Customer growth & appreciation added to settlement amount',
        });
      } else if (booking.refundSettlementType === 'DEDUCTION_PENALTY' || Number(booking.refundDeduction) > 0) {
        const dedAmt = Number(booking.refundDeduction || 0);
        runningBalance += dedAmt;
        const dedLabel = booking.refundDeductionPercent > 0
          ? `Cancellation Administrative Penalty / Deduction (${booking.refundDeductionPercent}%)`
          : `Cancellation Administrative Deduction (Flat)`;
        ledgerEntries.push({
          date: cancelDate,
          type: 'DEBIT',
          category: 'CANCELLATION_DEDUCTION',
          particulars: dedLabel,
          referenceNumber: 'PENALTY-ADJ',
          paymentMode: 'ADJUSTMENT',
          debit: dedAmt,
          credit: 0,
          balance: runningBalance,
          notes: 'Deducted from customer deposit as per cancellation policy',
        });
      }

      // C. Refund Part-Payments to Customer
      if (Array.isArray(booking.refundPayments) && booking.refundPayments.length > 0) {
        booking.refundPayments.forEach((p, pIdx) => {
          const pAmt = Number(p.amount || 0);
          runningBalance += pAmt;
          ledgerEntries.push({
            _id: p._id,
            date: p.date || cancelDate,
            type: 'DEBIT',
            category: 'REFUND_PAYOUT',
            particulars: `Settlement Refund Paid to Customer (Part ${pIdx + 1})${p.paymentMode ? ` via ${p.paymentMode}` : ''}${p.paymentLedgerName || p.bankName ? ` [${p.paymentLedgerName || p.bankName}]` : ''}${p.transactionReference ? ` (Ref: ${p.transactionReference})` : ''}`,
            referenceNumber: p.voucherNumber || `REF-PART-${pIdx + 1}`,
            paymentMode: p.paymentMode || 'BANK_TRANSFER',
            transactionReference: p.transactionReference || '',
            debit: pAmt,
            credit: 0,
            balance: runningBalance,
            notes: p.remarks || 'Refund disbursement paid to customer',
          });
        });
      } else if (Number(booking.refundAmount) > 0 && booking.refundVoucherId && !booking.refundPayments?.length) {
        // Fallback for legacy single-voucher refunds
        const legacyAmt = Number(booking.refundAmount);
        runningBalance += legacyAmt;
        ledgerEntries.push({
          date: cancelDate,
          type: 'DEBIT',
          category: 'REFUND_PAYOUT',
          particulars: `Customer Cancellation Refund Paid via ${booking.refundNotes || 'Bank/Cash'}`,
          referenceNumber: 'REFUND-PAID',
          paymentMode: 'REFUND',
          debit: legacyAmt,
          credit: 0,
          balance: runningBalance,
          notes: 'Full refund disbursed to customer',
        });
      }
    }

    const lateFineAccrued = installments.reduce((sum, inst) => sum + (Number(inst.lateFine) || 0), 0);

    const totalRefundPaid = (booking.refundPayments || []).reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      + (booking.refundVoucherId && !booking.refundPayments?.length ? Number(booking.refundAmount || 0) : 0);
    const netSettlementAmount = Number(booking.refundAmount || 0);
    const pendingSettlementBalance = Math.max(0, netSettlementAmount - totalRefundPaid);

    const summary = {
      grossPlotValue: plotValue,
      discount,
      netPlotValue,
      totalPaid: totalCollected,
      totalLateFinePaid: totalFineCollected,
      lateFineAccrued,
      outstandingBalance: booking.status === 'CANCELLED' ? pendingSettlementBalance : Math.max(0, runningBalance),
      totalReceipts: receipts.length,
      installmentsCount: installments.length,
      paidInstallmentsCount: installments.filter((i) => i.status === 'PAID').length,
      pendingInstallmentsCount: installments.filter((i) => i.status !== 'PAID').length,
      status: booking.status,
      scheme: booking.scheme,
      // Cancellation & Settlement metrics
      isCancelled: booking.status === 'CANCELLED',
      refundSettlementType: booking.refundSettlementType || 'NONE',
      refundDeduction: Number(booking.refundDeduction || 0),
      refundDeductionPercent: Number(booking.refundDeductionPercent || 0),
      refundInterestRate: Number(booking.refundInterestRate || 0),
      refundInterestAmount: Number(booking.refundInterestAmount || 0),
      netSettlementAmount,
      totalRefundPaid,
      pendingSettlementBalance,
      isFullySettled: booking.status === 'CANCELLED' && pendingSettlementBalance <= 0,
    };

    return {
      booking,
      ledgerEntries,
      summary,
      installments,
      receipts,
      revisions,
    };
  }

  async updateBooking(id, data, userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(id).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');

      const plotBefore = await Plot.findById(booking.plotId).session(session);
      const customerBefore = await PlotCustomer.findById(booking.customerId).session(session);
      const sponsorBefore = booking.sponsorId ? await User.findById(booking.sponsorId).session(session) : null;
      const existingInstallments = await PlotInstallment.find({ bookingId: id }).session(session);
      const paidInstCount = existingInstallments.filter((i) => i.status === 'PAID').length;
      const receiptsBefore = await PlotReceipt.find({ bookingId: id, status: 'APPROVED' }).session(session);
      const totalPaidSoFar = receiptsBefore.reduce((sum, r) => sum + (r.amount || 0), 0);

      const prevRateConfig = await PlotRateConfiguration.findOne({ status: 'active' }).session(session);
      const prevCornerExtra = plotBefore?.plotType === 'CORNER' ? (prevRateConfig?.cornerExtraPercent || 20) : 0;
      const prevBaseRate = booking.basePlotRate || 1000;
      const prevEffectiveRate = Math.round(prevBaseRate * (1 + prevCornerExtra / 100));

      const previousSnapshot = {
        customerId: booking.customerId,
        customerName: customerBefore?.name || booking.customerName || 'N/A',
        customerMobile: customerBefore?.mobile || booking.customerMobile || '',
        sponsorId: booking.sponsorId || null,
        sponsorName: sponsorBefore?.name || 'Direct / Company',
        plotId: booking.plotId,
        plotNumber: plotBefore?.plotNumber || '',
        plotSize: plotBefore ? (plotBefore.plotSize || plotBefore.area || plotBefore.areaSqFt || 0) : 0,
        scheme: booking.scheme,
        tenureMonths: booking.tenureMonths,
        basePlotRate: prevBaseRate,
        effectiveRate: prevEffectiveRate,
        govtRate: booking.govtRate || 100,
        plotValue: booking.plotValue,
        discount: booking.discount || 0,
        remainingAmount: booking.remainingAmount,
        downpaymentAmount: booking.bookingAmount || booking.downpaymentAmount || 0,
        downpaymentMonths: booking.downpaymentMonths || 3,
        downpaymentDays: booking.downpaymentDays || 90,
        oneTimeMonths: booking.oneTimeMonths || 1,
        emiMonthlyAmount: booking.emiMonthlyAmount || 0,
        promoterCommissionPercent: booking.promoterCommissionPercent || 0,
        developerCommissionPercent: booking.developerCommissionPercent || 0,
        agreementNumber: booking.agreementNumber || '',
        agreementDate: booking.agreementDate || null,
        bookingDate: booking.bookingDate,
        bookingType: booking.bookingType || (booking.status === 'HOLD' ? 'HOLD' : 'BOOKING'),
        status: booking.status,
        paymentMode: booking.paymentMode || 'cash',
        transactionReference: booking.transactionReference || '',
        landSourcing: JSON.parse(JSON.stringify(booking.landSourcing || [])),
        paidInstallmentsCount: paidInstCount,
        totalPaidAmount: totalPaidSoFar,
      };

      const {
        notes, discount, bookingAmount, bookingDate, sponsorId, status, scheme,
        tenureMonths, govtRate,
        installmentCount, installmentAmount, oneTimeMonths, downpaymentMonths, downpaymentDays, agreementNumber, agreementDate,
        bookingType, holdExpiryDays, customerId, plotId, paymentMode, transactionReference,
        landSourcing,
        customSqFtRate, basePlotRate, customDownpaymentRate, downpaymentRate, emiRate,
        emiFrequency, discountType, discountValue, downpaymentAmount, emiMonthlyAmount
      } = data;

      if (notes !== undefined) booking.notes = notes;
      if (agreementNumber !== undefined) booking.agreementNumber = agreementNumber;
      if (agreementDate !== undefined) booking.agreementDate = agreementDate ? new Date(agreementDate) : null;
      if (paymentMode !== undefined) booking.paymentMode = paymentMode;
      if (transactionReference !== undefined) booking.transactionReference = transactionReference;
      if (govtRate !== undefined) booking.govtRate = Number(govtRate) || 100;
      if (emiFrequency !== undefined) booking.emiFrequency = emiFrequency;
      if (installmentCount !== undefined) booking.installmentCount = Number(installmentCount) || 0;
      if (discountType !== undefined) booking.discountType = discountType;
      if (discountValue !== undefined) booking.discountValue = Number(discountValue) || 0;
      if (data.planName !== undefined) booking.planName = data.planName;
      if (data.projectId !== undefined) booking.projectId = data.projectId || null;
      if (data.projectName !== undefined) booking.projectName = data.projectName || '';
      // Preserve locked commission rates set at booking creation; only backfill if missing on legacy bookings
      if (booking.downpaymentPromoterCommissionPercent == null && data.downpaymentPromoterCommissionPercent !== undefined) {
        booking.downpaymentPromoterCommissionPercent = Number(data.downpaymentPromoterCommissionPercent);
      }
      if (booking.emiPromoterCommissionPercent == null && data.emiPromoterCommissionPercent !== undefined) {
        booking.emiPromoterCommissionPercent = Number(data.emiPromoterCommissionPercent);
      }
      if (booking.downpaymentBpCommissionPercent == null && data.downpaymentBpCommissionPercent !== undefined) {
        booking.downpaymentBpCommissionPercent = Number(data.downpaymentBpCommissionPercent);
      }
      if (booking.emiBpCommissionPercent == null && data.emiBpCommissionPercent !== undefined) {
        booking.emiBpCommissionPercent = Number(data.emiBpCommissionPercent);
      }
      if (booking.downpaymentBranchCommissionPercent == null && data.downpaymentBranchCommissionPercent !== undefined) {
        booking.downpaymentBranchCommissionPercent = Number(data.downpaymentBranchCommissionPercent);
      }
      if (booking.emiBranchCommissionPercent == null && data.emiBranchCommissionPercent !== undefined) {
        booking.emiBranchCommissionPercent = Number(data.emiBranchCommissionPercent);
      }
      if (booking.promoterCommissionPercent == null && data.promoterCommissionPercent !== undefined) {
        booking.promoterCommissionPercent = Number(data.promoterCommissionPercent) || 0;
      }
      if (booking.developerCommissionPercent == null && data.developerCommissionPercent !== undefined) {
        booking.developerCommissionPercent = Number(data.developerCommissionPercent) || 0;
      }
      if (booking.bpCommissionPercent == null && data.bpCommissionPercent !== undefined) {
        booking.bpCommissionPercent = Number(data.bpCommissionPercent) || 0;
      }
      if (booking.branchCommissionPercent == null && data.branchCommissionPercent !== undefined) {
        booking.branchCommissionPercent = Number(data.branchCommissionPercent) || 0;
      }
      if (data.rdMaturityPercent !== undefined) booking.rdMaturityPercent = Number(data.rdMaturityPercent) || 0;
      if (data.fdMaturityPercent !== undefined) booking.fdMaturityPercent = Number(data.fdMaturityPercent) || 0;
      if (data.annualInterestRate !== undefined) booking.annualInterestRate = Number(data.annualInterestRate) || 0;
      if (downpaymentDays !== undefined) {
        booking.downpaymentDays = Number(downpaymentDays) || 90;
        booking.downpaymentMonths = Math.max(1, Math.round(booking.downpaymentDays / 30));
      } else if (downpaymentMonths !== undefined) {
        booking.downpaymentMonths = Number(downpaymentMonths) || 3;
        booking.downpaymentDays = booking.downpaymentMonths * 30;
      }

      if (Array.isArray(landSourcing) && landSourcing.length > 0 && hasLandSourcingChanged(booking.landSourcing, landSourcing)) {
        const oldSourcing = Array.isArray(booking.landSourcing) ? booking.landSourcing : [];
        await preValidateNewLandSourcing(oldSourcing, landSourcing, session);

        for (const oldSrc of oldSourcing) {
          const oldSqFt = Number(oldSrc.allocatedSqFt) || 0;
          if (oldSqFt <= 0) continue;

          const oldAgr = await KisanLandAgreement.findById(oldSrc.agreementId).session(session);
          if (oldAgr) {
            if (oldSrc.sourceType === 'REGISTRY_DEED') {
              const deed = oldAgr.registryDeeds.find((d) => String(d._id) === String(oldSrc.deedId) || d.deedNumber === oldSrc.deedNumber);
              if (deed) {
                deed.allocatedSqFt = Math.max(0, (deed.allocatedSqFt || 0) - oldSqFt);
                deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
                deed.status = 'ACTIVE';
              }
            } else {
              oldAgr.unregisteredAllocatedSqFt = Math.max(0, (oldAgr.unregisteredAllocatedSqFt || 0) - oldSqFt);
              oldAgr.unregisteredAvailableSqFt = Math.max(0, oldAgr.unregisteredAgreedSqFt - oldAgr.unregisteredAllocatedSqFt);
            }
            oldAgr.totalAllocatedSqFt = Math.max(0, (oldAgr.totalAllocatedSqFt || 0) - oldSqFt);
            oldAgr.totalAvailableSqFt = Math.max(0, oldAgr.totalSqFt - oldAgr.totalAllocatedSqFt);
            syncAgreementParcelStock(oldAgr, oldSrc, -oldSqFt);
            await oldAgr.save({ session });

            await new LandStockLedger({
              agreementId: oldAgr._id,
              sourceType: oldSrc.sourceType,
              deedId: oldSrc.deedId || null,
              deedNumber: oldSrc.deedNumber || '',
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              customerName: customerBefore?.name || booking.customerId?.name || booking.customerName || '',
              plotNumber: booking.plotId?.plotNumber || '',
              transactionType: 'MANUAL_ADJUSTMENT',
              entryType: 'CREDIT',
              dismil: oldSrc.allocatedDismil || Math.round((oldSqFt / 435.6) * 1000) / 1000,
              sqFt: oldSqFt,
              runningAvailableSqFt: oldAgr.totalAvailableSqFt,
              date: new Date(),
              remarks: `Released ${oldSqFt} SqFt previous allocation during contract edit for Booking #${booking.bookingNumber}`,
              performedBy: userId,
            }).save({ session });
          }
        }

        const processedNewSourcing = [];
        for (const newSrc of landSourcing) {
          const newSqFt = Number(newSrc.allocatedSqFt) || 0;
          if (newSqFt <= 0) continue;

          const newAgr = await KisanLandAgreement.findById(newSrc.agreementId).session(session);
          if (!newAgr) throw ApiError.badRequest(`Land Agreement ${newSrc.agreementId} not found`);

          if (newSrc.sourceType === 'REGISTRY_DEED') {
            const deed = newAgr.registryDeeds.find((d) => String(d._id) === String(newSrc.deedId) || d.deedNumber === newSrc.deedNumber);
            if (!deed) throw ApiError.badRequest(`Registry Deed ${newSrc.deedNumber} not found in Agreement ${newAgr.agreementNumber}`);
            if ((deed.availableSqFt || 0) < newSqFt) {
              throw ApiError.badRequest(`Insufficient stock in Registry Deed ${deed.deedNumber}. Available: ${deed.availableSqFt} SqFt, Requested: ${newSqFt} SqFt`);
            }
            deed.allocatedSqFt = (deed.allocatedSqFt || 0) + newSqFt;
            deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
            if (deed.availableSqFt <= 0) deed.status = 'FULLY_ALLOCATED';

            newAgr.totalAllocatedSqFt = (newAgr.totalAllocatedSqFt || 0) + newSqFt;
            newAgr.totalAvailableSqFt = Math.max(0, newAgr.totalSqFt - newAgr.totalAllocatedSqFt);
            const matchedParcel = syncAgreementParcelStock(newAgr, newSrc, newSqFt);
            await newAgr.save({ session });

            processedNewSourcing.push({
              sourceType: 'REGISTRY_DEED',
              agreementId: newAgr._id,
              agreementNumber: newAgr.agreementNumber,
              parcelId: matchedParcel?._id || newSrc.parcelId || null,
              deedId: deed._id,
              deedNumber: deed.deedNumber,
              mauja: matchedParcel?.mauja || newSrc.mauja || newAgr.mauja,
              thanaNumber: matchedParcel?.thanaNumber || newSrc.thanaNumber || newAgr.thanaNumber || '',
              khataNumber: matchedParcel?.khataNumber || newSrc.khataNumber || newAgr.khataNumber,
              khesraNumber: matchedParcel?.khesraNumber || newSrc.khesraNumber || newAgr.khesraNumber,
              allocatedSqFt: newSqFt,
              allocatedDismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            });
          } else {
            const availSqFt =
              newAgr.totalAvailableSqFt !== undefined && newAgr.totalAvailableSqFt !== null
                ? newAgr.totalAvailableSqFt
                : Math.max(0, (newAgr.totalSqFt || 0) - (newAgr.totalAllocatedSqFt || 0));
            if (availSqFt < newSqFt) {
              throw ApiError.badRequest(`Insufficient stock in Agreement ${newAgr.agreementNumber}. Available: ${availSqFt} SqFt, Requested: ${newSqFt} SqFt`);
            }
            newAgr.totalAllocatedSqFt = (newAgr.totalAllocatedSqFt || 0) + newSqFt;
            newAgr.totalAvailableSqFt = Math.max(0, (newAgr.totalSqFt || 0) - newAgr.totalAllocatedSqFt);
            if (newAgr.unregisteredAgreedSqFt) {
              newAgr.unregisteredAllocatedSqFt = Math.min(
                newAgr.unregisteredAgreedSqFt,
                (newAgr.unregisteredAllocatedSqFt || 0) + newSqFt
              );
              newAgr.unregisteredAvailableSqFt = Math.max(0, newAgr.unregisteredAgreedSqFt - newAgr.unregisteredAllocatedSqFt);
            }
            const matchedParcel = syncAgreementParcelStock(newAgr, newSrc, newSqFt);
            await newAgr.save({ session });

            processedNewSourcing.push({
              sourceType: 'AGREEMENT',
              agreementId: newAgr._id,
              agreementNumber: newAgr.agreementNumber,
              parcelId: matchedParcel?._id || newSrc.parcelId || null,
              deedId: null,
              deedNumber: '',
              mauja: matchedParcel?.mauja || newSrc.mauja || newAgr.mauja,
              thanaNumber: matchedParcel?.thanaNumber || newSrc.thanaNumber || newAgr.thanaNumber || '',
              khataNumber: matchedParcel?.khataNumber || newSrc.khataNumber || newAgr.khataNumber,
              khesraNumber: matchedParcel?.khesraNumber || newSrc.khesraNumber || newAgr.khesraNumber,
              allocatedSqFt: newSqFt,
              allocatedDismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            });
          }

          await new LandStockLedger({
            agreementId: newAgr._id,
            sourceType: newSrc.sourceType,
            deedId: newSrc.deedId || null,
            deedNumber: newSrc.deedNumber || '',
            bookingId: booking._id,
            bookingNumber: booking.bookingNumber,
            customerName: customerBefore?.name || booking.customerId?.name || booking.customerName || '',
            plotNumber: booking.plotId?.plotNumber || '',
            transactionType: 'MANUAL_ADJUSTMENT',
            entryType: 'DEBIT',
            dismil: Math.round((newSqFt / 435.6) * 1000) / 1000,
            sqFt: newSqFt,
            runningAvailableSqFt: newAgr.totalAvailableSqFt,
            date: new Date(),
            remarks: `Applied ${newSqFt} SqFt allocation during contract edit for Booking #${booking.bookingNumber}`,
            performedBy: userId,
          }).save({ session });
        }

        booking.landSourcing = processedNewSourcing;
      }

      if (bookingType !== undefined) {
        booking.bookingType = bookingType;
        if (bookingType === 'HOLD') {
          const expDays = Number(holdExpiryDays) || 7;
          const expiryDate = new Date();
          expiryDate.setDate(expiryDate.getDate() + expDays);
          booking.holdExpiryDate = expiryDate;
          booking.status = 'HOLD';
        }
      }

      if (customerId !== undefined && customerId && String(customerId) !== String(booking.customerId)) {
        booking.customerId = customerId;
      }

      let plotChanged = false;
      if (plotId !== undefined && plotId && String(plotId) !== String(booking.plotId)) {
        const oldPlot = await Plot.findById(booking.plotId).session(session);
        if (oldPlot) {
          oldPlot.status = 'AVAILABLE';
          await oldPlot.save({ session });
        }
        booking.plotId = plotId;
        plotChanged = true;
        const newPlot = await Plot.findById(plotId).session(session);
        if (newPlot) {
          newPlot.status = (booking.status === 'HOLD' || booking.bookingType === 'HOLD') ? 'HOLD' : 'BOOKED';
          booking.plotValue = newPlot.totalPlotValue || (newPlot.plotSize * newPlot.effectiveRate);
          await newPlot.save({ session });
        }
      }

      let installmentParamsChanged = false;
      const newBaseRate = customSqFtRate !== undefined ? Number(customSqFtRate) : basePlotRate !== undefined ? Number(basePlotRate) : undefined;
      const newDpRate = customDownpaymentRate !== undefined ? Number(customDownpaymentRate) : downpaymentRate !== undefined ? Number(downpaymentRate) : undefined;

      if (tenureMonths !== undefined || newBaseRate !== undefined) {
        const resolvedTenure = tenureMonths !== undefined ? Number(tenureMonths) : booking.tenureMonths;
        const tenureChanged = Number(resolvedTenure) !== Number(booking.tenureMonths);
        const baseRateChanged = newBaseRate !== undefined && Number(newBaseRate) !== Number(booking.basePlotRate || 1000);
        booking.tenureMonths = resolvedTenure;
        booking.scheme = resolvedTenure === 0 ? 'FULL_PAYMENT' : 'MONTHLY_INSTALLMENT';
        
        const rateConfig = await PlotRateConfiguration.findOne({ status: 'active' }).session(session);
        const slabs = rateConfig?.rateSlabs?.length > 0 ? rateConfig.rateSlabs : PlotRateConfiguration.getDefaultRateSlabs();
        const slab = slabs.find(s => Number(s.tenureMonths) === resolvedTenure) || slabs[0];

        const plot = await Plot.findById(booking.plotId).session(session);
        const plotArea = plot ? (plot.plotSize || plot.area || plot.areaSqFt || 0) : 0;
        const totalPremium = plotConfigService.calculatePlotTotalPremiumPercent(plot, rateConfig);
        
        const finalBaseRate = newBaseRate !== undefined ? newBaseRate : (tenureChanged ? (slab.plotRate || rateConfig?.baseSqFtRate || 1000) : (booking.basePlotRate || 1000));
        const effectiveRate = finalBaseRate * (1 + totalPremium / 100);

        booking.basePlotRate = finalBaseRate;
        if (newDpRate !== undefined) {
          booking.downpaymentRate = newDpRate;
        } else if (tenureChanged) {
          booking.downpaymentRate = slab.downpaymentRate || (resolvedTenure === 0 ? finalBaseRate : 500);
        }

        if (emiRate !== undefined) {
          booking.emiRate = Number(emiRate) || 0;
        }

        // Keep locked contract commission percentages immutable during booking edits
        if (booking.promoterCommissionPercent == null && data.promoterCommissionPercent !== undefined) {
          booking.promoterCommissionPercent = Number(data.promoterCommissionPercent) || 0;
        }
        if (booking.developerCommissionPercent == null && data.developerCommissionPercent !== undefined) {
          booking.developerCommissionPercent = Number(data.developerCommissionPercent) || 0;
        }
        if (booking.bpCommissionPercent == null && data.bpCommissionPercent !== undefined) {
          booking.bpCommissionPercent = Number(data.bpCommissionPercent) || 0;
        }
        if (booking.branchCommissionPercent == null && data.branchCommissionPercent !== undefined) {
          booking.branchCommissionPercent = Number(data.branchCommissionPercent) || 0;
        }

        if (plotArea > 0) {
          const baseCalculatedValue = Math.round(plotArea * effectiveRate);
          let tenureAdjPercent = 0;
          let tenureAdjAction = 'NONE';
          let tenureAdjAmount = 0;

          const matchingSlab = (resolvedTenure >= 0 && Array.isArray(rateConfig?.emiTenureAdjustments))
            ? rateConfig.emiTenureAdjustments.find((s) => Number(s.tenureMonths) === Number(resolvedTenure))
            : null;

          if (matchingSlab && Number(matchingSlab.percentage) > 0) {
            tenureAdjPercent = Number(matchingSlab.percentage);
            tenureAdjAction = matchingSlab.action === 'DEDUCT' ? 'DEDUCT' : 'ADD';
            tenureAdjAmount = Math.round((baseCalculatedValue * tenureAdjPercent) / 100);
          } else if (!plotChanged && !tenureChanged && !baseRateChanged && booking.emiTenureAdjustmentAction && booking.emiTenureAdjustmentAction !== 'NONE' && Number(booking.emiTenureAdjustmentPercent) > 0) {
            // Preserve historical tenure adjustment if rateConfig no longer has this slab and rate/tenure didn't change
            tenureAdjPercent = Number(booking.emiTenureAdjustmentPercent);
            tenureAdjAction = booking.emiTenureAdjustmentAction === 'DEDUCT' ? 'DEDUCT' : 'ADD';
            tenureAdjAmount = Math.round((baseCalculatedValue * tenureAdjPercent) / 100);
          }

          booking.emiTenureAdjustmentPercent = tenureAdjPercent;
          booking.emiTenureAdjustmentAction = tenureAdjAction;
          booking.emiTenureAdjustmentAmount = tenureAdjAmount;

          let finalPlotValue = baseCalculatedValue;
          if (tenureAdjAction === 'ADD') {
            finalPlotValue += tenureAdjAmount;
          } else if (tenureAdjAction === 'DEDUCT') {
            finalPlotValue = Math.max(0, finalPlotValue - tenureAdjAmount);
          }
          booking.plotValue = finalPlotValue;
        }

        if (plotChanged || tenureChanged || baseRateChanged || Number(booking.plotValue) !== Number(previousSnapshot.plotValue)) {
          installmentParamsChanged = true;
        }
      } else if (scheme !== undefined && scheme !== booking.scheme) {
        booking.scheme = scheme;
        installmentParamsChanged = true;
      }

      if (newDpRate !== undefined && newDpRate !== booking.downpaymentRate) {
        booking.downpaymentRate = newDpRate;
        installmentParamsChanged = true;
      }

      if (oneTimeMonths !== undefined && Number(oneTimeMonths) !== booking.oneTimeMonths) {
        booking.oneTimeMonths = Number(oneTimeMonths) || 1;
        installmentParamsChanged = true;
      }

      if (bookingDate !== undefined) {
        const newDateObj = new Date(bookingDate);
        if (newDateObj.getTime() !== new Date(booking.bookingDate).getTime()) {
          booking.bookingDate = newDateObj;
          installmentParamsChanged = true;
        }
      }

      if (sponsorId !== undefined) {
        booking.sponsorId = sponsorId || null;
        await PlotSponsorCommission.updateMany(
          { bookingId: id },
          { $set: { sponsorId: booking.sponsorId } }
        ).session(session);
      }

      if (status !== undefined && status !== booking.status) {
        booking.status = status;
        const plot = await Plot.findById(booking.plotId).session(session);
        if (plot) {
          if (status === 'CANCELLED') {
            plot.status = 'AVAILABLE';
          } else if (status === 'HOLD') {
            plot.status = 'HOLD';
          } else if (status === 'ACTIVE' || status === 'COMPLETED') {
            plot.status = 'BOOKED';
          }
          await plot.save({ session });
        }
      }

      let amountChanged = false;
      if (discount !== undefined && Number(discount) !== booking.discount) {
        booking.discount = Number(discount) || 0;
        amountChanged = true;
        installmentParamsChanged = true;
      }
      if (bookingAmount !== undefined && Number(bookingAmount) !== booking.bookingAmount) {
        booking.bookingAmount = Number(bookingAmount) || 0;
        amountChanged = true;
        installmentParamsChanged = true;
      }

      const currentPlot = await Plot.findById(booking.plotId).session(session);
      const currentArea = currentPlot ? (currentPlot.plotSize || currentPlot.area || currentPlot.areaSqFt || 0) : 0;
      const discountVal = Number(booking.discount) || 0;

      if (booking.tenureMonths === 0 || booking.scheme === 'FULL_PAYMENT') {
        booking.downpaymentAmount = Math.max(0, (booking.plotValue || 0) - discountVal);
        booking.bookingAmount = booking.downpaymentAmount;
        booking.emiPrincipalAmount = 0;
        booking.emiMonthlyAmount = 0;
        booking.remainingAmount = booking.downpaymentAmount;
      } else {
        if (downpaymentAmount !== undefined && Number(downpaymentAmount) > 0) {
          booking.downpaymentAmount = Number(downpaymentAmount);
        } else {
          const dpPerSqFt = booking.downpaymentRate || 500;
          booking.downpaymentAmount = currentArea > 0 ? Math.round(currentArea * dpPerSqFt) : (booking.downpaymentAmount || 0);
        }
        booking.bookingAmount = booking.downpaymentAmount;
        const grossEmi = Math.max(0, (booking.plotValue || 0) - booking.downpaymentAmount);
        booking.emiPrincipalAmount = Math.max(0, grossEmi - discountVal);

        const emiFreq = booking.emiFrequency || 'MONTHLY';
        const freqMultiplier = emiFreq === 'QUARTERLY' ? 3 : emiFreq === 'HALF_YEARLY' ? 6 : emiFreq === 'YEARLY' ? 12 : 1;
        const count = installmentCount ? Number(installmentCount) : (booking.installmentCount || (booking.tenureMonths ? Math.round(booking.tenureMonths / freqMultiplier) : 6));
        
        booking.emiMonthlyAmount = emiMonthlyAmount ? Number(emiMonthlyAmount) : (count > 0 ? Math.round(booking.emiPrincipalAmount / count) : 0);
        booking.remainingAmount = booking.downpaymentAmount + booking.emiPrincipalAmount;
        if (!booking.emiRate && currentArea > 0) {
          booking.emiRate = Math.round((booking.emiPrincipalAmount / currentArea) * 100) / 100;
        }
      }

      if (amountChanged) {
        const initialPayment = await PlotPayment.findOne({ bookingId: id, status: 'active' }).sort({ createdAt: 1 }).session(session);
        if (initialPayment) {
          initialPayment.amount = booking.bookingAmount;
          await initialPayment.save({ session });
        }

        const initialReceipt = await PlotReceipt.findOne({ bookingId: id, receiptType: 'BOOKING' }).session(session);
        if (initialReceipt) {
          initialReceipt.amount = booking.bookingAmount;
          await initialReceipt.save({ session });
        }
      }

      const emiFreq = booking.emiFrequency || 'MONTHLY';
      const freqMultiplier = emiFreq === 'QUARTERLY' ? 3 : emiFreq === 'HALF_YEARLY' ? 6 : emiFreq === 'YEARLY' ? 12 : 1;
      const targetCount = installmentCount !== undefined ? Number(installmentCount) : (booking.installmentCount || (Number(booking.tenureMonths) ? Math.round(Number(booking.tenureMonths) / freqMultiplier) : undefined));
      const targetAmount = installmentAmount !== undefined ? Number(installmentAmount) : undefined;

      if (installmentParamsChanged || targetCount !== undefined || targetAmount !== undefined) {
        await PlotInstallment.deleteMany({ bookingId: id }).session(session);

        const bookingDateObj = booking.bookingDate || new Date();
        const resolvedDpDays = Number(booking.downpaymentDays) || (Number(booking.downpaymentMonths) ? Number(booking.downpaymentMonths) * 30 : 90);

        if (booking.scheme === 'FULL_PAYMENT') {
          const dueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);
          const installments = [{
            installmentNumber: 1,
            bookingId: booking._id,
            dueDate,
            dueAmount: booking.remainingAmount,
            paidAmount: 0,
            status: 'PENDING',
          }];
          await PlotInstallment.insertMany(installments, { session });
        } else if (booking.scheme === 'MONTHLY_INSTALLMENT') {
          const installments = [];
          const dpDueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);

          if (booking.downpaymentAmount > 0) {
            installments.push({
              installmentNumber: 0,
              bookingId: booking._id,
              dueDate: dpDueDate,
              dueAmount: booking.downpaymentAmount,
              paidAmount: 0,
              status: 'PENDING',
            });
          }

          const count = targetCount !== undefined && targetCount > 0 ? targetCount : (booking.installmentCount || (Number(booking.tenureMonths) ? Math.round(Number(booking.tenureMonths) / freqMultiplier) : 6));
          let principalToDistribute = booking.emiPrincipalAmount;

          for (let i = 1; i <= count; i++) {
            const dueDate = new Date(dpDueDate);
            dueDate.setMonth(dueDate.getMonth() + (i * freqMultiplier));
            dueDate.setDate(1);
            dueDate.setHours(0, 0, 0, 0);

            let dueForThisInst = 0;
            if (i === count) {
              dueForThisInst = Math.round(principalToDistribute * 100) / 100;
            } else {
              dueForThisInst = targetAmount ? targetAmount : (booking.emiMonthlyAmount ? booking.emiMonthlyAmount : Math.floor(booking.emiPrincipalAmount / count));
              dueForThisInst = Math.min(dueForThisInst, principalToDistribute);
            }
            dueForThisInst = Math.round(dueForThisInst * 100) / 100;
            principalToDistribute -= dueForThisInst;

            if (dueForThisInst > 0) {
              installments.push({
                installmentNumber: i,
                bookingId: booking._id,
                dueDate: booking.downpaymentAmount > 0 ? null : dueDate,
                dueAmount: dueForThisInst,
                paidAmount: 0,
                status: 'PENDING',
              });
            }
          }
          if (installments.length > 0) {
            await PlotInstallment.insertMany(installments, { session });
          }
        }
      }

      await booking.save({ session });

      const plotCollectionService = require('./plotCollection.service');
      if (installmentParamsChanged || targetCount !== undefined || targetAmount !== undefined) {
        await plotCollectionService.rebuildBookingInstallmentsState(id, session);
      }

      await plotDeveloperService.syncBookingSponsorCommissions(booking._id, session);

      const plotAfter = await Plot.findById(booking.plotId).session(session);
      const customerAfter = await PlotCustomer.findById(booking.customerId).session(session);
      const sponsorAfter = booking.sponsorId ? await User.findById(booking.sponsorId).session(session) : null;
      const updatedInstallments = await PlotInstallment.find({ bookingId: id }).session(session);
      const updatedPaidCount = updatedInstallments.filter((i) => i.status === 'PAID').length;
      const updatedReceipts = await PlotReceipt.find({ bookingId: id, status: 'APPROVED' }).session(session);
      const updatedTotalPaid = updatedReceipts.reduce((sum, r) => sum + (r.amount || 0), 0);

      const postRateConfig = await PlotRateConfiguration.findOne({ status: 'active' }).session(session);
      const postCornerExtra = plotAfter?.plotType === 'CORNER' ? (postRateConfig?.cornerExtraPercent || 20) : 0;
      const postBaseRate = booking.basePlotRate || 1000;
      const postEffectiveRate = Math.round(postBaseRate * (1 + postCornerExtra / 100));

      const newSnapshot = {
        customerId: booking.customerId,
        customerName: customerAfter?.name || booking.customerName || 'N/A',
        customerMobile: customerAfter?.mobile || booking.customerMobile || '',
        sponsorId: booking.sponsorId || null,
        sponsorName: sponsorAfter?.name || 'Direct / Company',
        plotId: booking.plotId,
        plotNumber: plotAfter?.plotNumber || '',
        plotSize: plotAfter ? (plotAfter.plotSize || plotAfter.area || plotAfter.areaSqFt || 0) : 0,
        scheme: booking.scheme,
        tenureMonths: booking.tenureMonths,
        basePlotRate: postBaseRate,
        effectiveRate: postEffectiveRate,
        govtRate: booking.govtRate || 100,
        plotValue: booking.plotValue,
        discount: booking.discount || 0,
        remainingAmount: booking.remainingAmount,
        downpaymentAmount: booking.bookingAmount || booking.downpaymentAmount || 0,
        downpaymentMonths: booking.downpaymentMonths || 3,
        downpaymentDays: booking.downpaymentDays || 90,
        oneTimeMonths: booking.oneTimeMonths || 1,
        emiMonthlyAmount: booking.emiMonthlyAmount || 0,
        promoterCommissionPercent: booking.promoterCommissionPercent || 0,
        developerCommissionPercent: booking.developerCommissionPercent || 0,
        agreementNumber: booking.agreementNumber || '',
        agreementDate: booking.agreementDate || null,
        bookingDate: booking.bookingDate,
        bookingType: booking.bookingType || (booking.status === 'HOLD' ? 'HOLD' : 'BOOKING'),
        status: booking.status,
        paymentMode: booking.paymentMode || 'cash',
        transactionReference: booking.transactionReference || '',
        landSourcing: JSON.parse(JSON.stringify(booking.landSourcing || [])),
        paidInstallmentsCount: updatedPaidCount,
        totalPaidAmount: updatedTotalPaid,
      };

      const changedFields = [];
      const fieldLabels = {
        customerName: 'Customer Name',
        plotNumber: 'Plot Number',
        plotSize: 'Plot Area (Sq.Ft.)',
        tenureMonths: 'Tenure / Scheme (Months)',
        basePlotRate: 'Base Rate (₹/SqFt)',
        effectiveRate: 'Effective Rate (₹/SqFt)',
        plotValue: 'Gross Plot Value',
        discount: 'Discount Applied',
        remainingAmount: 'Remaining / Outstanding Amount',
        downpaymentAmount: 'Downpayment Amount',
        downpaymentMonths: 'Downpayment Grace Period',
        oneTimeMonths: 'Payment Time Limit',
        emiMonthlyAmount: 'Monthly EMI Amount',
        promoterCommissionPercent: 'Promoter Commission %',
        developerCommissionPercent: 'Developer Commission %',
        agreementNumber: 'Agreement Number',
        bookingDate: 'Booking Date',
        bookingType: 'Booking Type',
        status: 'Status',
        paymentMode: 'Payment Mode',
        transactionReference: 'Transaction Reference',
        sponsorName: 'Sponsor / Promoter',
      };

      for (const [key, label] of Object.entries(fieldLabels)) {
        let oldVal = previousSnapshot[key];
        let newVal = newSnapshot[key];

        if (key === 'bookingDate') {
          oldVal = oldVal ? new Date(oldVal).toISOString().split('T')[0] : '';
          newVal = newVal ? new Date(newVal).toISOString().split('T')[0] : '';
        }

        if (String(oldVal ?? '') !== String(newVal ?? '')) {
          changedFields.push({
            field: key,
            label,
            oldValue: previousSnapshot[key],
            newValue: newSnapshot[key],
          });
        }
      }

      let systemLog = '';
      if (changedFields.length > 0) {
        systemLog = changedFields.map(f => `• ${f.label}: "${f.oldValue ?? 'None'}" → "${f.newValue ?? 'None'}"`).join('\n');
      } else {
        systemLog = '• Contract saved with no detected field discrepancies.';
      }

      const userNarration = (data.adminNarration || data.reason || '').trim();
      const primaryReason = userNarration || (changedFields.length > 0 ? `Updated: ${changedFields.map(f => f.label).join(', ')}` : 'Contract edited via Edit Booking Contract');

      booking.revisionCount = (booking.revisionCount || 0) + 1;
      await booking.save({ session });

      const revision = new PlotBookingRevision({
        bookingId: booking._id,
        bookingNumber: booking.bookingNumber,
        revisionNumber: booking.revisionCount,
        revisionDate: new Date(),
        reason: primaryReason,
        adminNarration: userNarration,
        systemLog,
        previousSnapshot,
        newSnapshot,
        changedFields,
        deltas: {
          deltaPlotSize: (newSnapshot.plotSize || 0) - (previousSnapshot.plotSize || 0),
          deltaPlotValue: (newSnapshot.plotValue || 0) - (previousSnapshot.plotValue || 0),
          deltaDiscount: (newSnapshot.discount || 0) - (previousSnapshot.discount || 0),
          deltaRemainingAmount: (newSnapshot.remainingAmount || 0) - (previousSnapshot.remainingAmount || 0),
          deltaEmiMonthlyAmount: (newSnapshot.emiMonthlyAmount || 0) - (previousSnapshot.emiMonthlyAmount || 0),
          deltaDownpaymentAmount: (newSnapshot.downpaymentAmount || 0) - (previousSnapshot.downpaymentAmount || 0),
          deltaPromoterCommissionPercent: (newSnapshot.promoterCommissionPercent || 0) - (previousSnapshot.promoterCommissionPercent || 0),
        },
        editedBy: userId,
      });
      await revision.save({ session });

      await new PlotAuditLog({
        action: 'UPDATE_BOOKING',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId,
        details: { bookingNumber: booking.bookingNumber, revisionNumber: booking.revisionCount, updatedFields: data },
      }).save({ session });

      await session.commitTransaction();
      session.endSession();
      return booking;
    } catch (error) {
      await session.abortTransaction();
      session.endSession();
      throw error;
    }
  }

  async deleteBooking(id, userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(id).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');

      // Guard: prevent deleting if any commission is already locked in a Monthly Payout Closing
      const lockedCommission = await PlotSponsorCommission.findOne({
        bookingId: id,
        $or: [{ closingId: { $ne: null } }, { extraClosingId: { $ne: null } }],
      }).session(session);
      if (lockedCommission) {
        throw ApiError.badRequest(
          `Cannot delete booking #${booking.bookingNumber}: One or more commissions are already locked in a Monthly Payout Closing.`
        );
      }

      // 1. Reverse all receipts, payments, commissions, and their ledger entries (cash/bank/sponsor/branch)
      const receipts = await PlotReceipt.find({ bookingId: id }).select('_id').session(session);
      const receiptIds = receipts.map((r) => r._id);

      const commissions = await PlotSponsorCommission.find({ bookingId: id }).select('_id ledgerEntryId').session(session);
      const entryIdsToDelete = new Set();
      for (const c of commissions) {
        if (c.ledgerEntryId) entryIdsToDelete.add(String(c.ledgerEntryId));
      }

      if (receiptIds.length > 0) {
        const receiptEntries = await Entry.find({
          source: { $in: ['commission_fixed', 'commission_branch', 'receipt'] },
          referenceId: { $in: receiptIds },
        })
          .select('_id')
          .session(session);
        for (const e of receiptEntries) {
          entryIdsToDelete.add(String(e._id));
        }
      }

      for (const entryId of entryIdsToDelete) {
        await accountingService.deleteLedgerEntry(entryId, session);
      }

      const deletedPayments = await PlotPayment.deleteMany({ bookingId: id }).session(session);
      const deletedReceipts = await PlotReceipt.deleteMany({ bookingId: id }).session(session);
      const deletedCommissions = await PlotSponsorCommission.deleteMany({ bookingId: id }).session(session);

      if (Array.isArray(booking.landSourcing) && booking.landSourcing.length > 0) {
        for (const src of booking.landSourcing) {
          const numSqFt = Number(src.allocatedSqFt) || 0;
          if (numSqFt <= 0) continue;

          const agr = await KisanLandAgreement.findById(src.agreementId).session(session);
          if (agr) {
            if (src.sourceType === 'REGISTRY_DEED') {
              const deed = agr.registryDeeds.find((d) => String(d._id) === String(src.deedId) || d.deedNumber === src.deedNumber);
              if (deed) {
                deed.allocatedSqFt = Math.max(0, (deed.allocatedSqFt || 0) - numSqFt);
                deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
                deed.status = 'ACTIVE';
              }
            } else {
              agr.unregisteredAllocatedSqFt = Math.max(0, (agr.unregisteredAllocatedSqFt || 0) - numSqFt);
              agr.unregisteredAvailableSqFt = Math.max(0, agr.unregisteredAgreedSqFt - agr.unregisteredAllocatedSqFt);
            }
            agr.totalAllocatedSqFt = Math.max(0, (agr.totalAllocatedSqFt || 0) - numSqFt);
            agr.totalAvailableSqFt = Math.max(0, agr.totalSqFt - agr.totalAllocatedSqFt);
            syncAgreementParcelStock(agr, src, -numSqFt);
            await agr.save({ session });

            await new LandStockLedger({
              agreementId: agr._id,
              sourceType: src.sourceType,
              deedId: src.deedId || null,
              deedNumber: src.deedNumber || '',
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              customerName: booking.customerName || '',
              plotNumber: booking.plotId?.plotNumber || '',
              transactionType: 'BOOKING_CANCELLATION_RESTORE',
              entryType: 'CREDIT',
              dismil: src.allocatedDismil || Math.round((numSqFt / 435.6) * 1000) / 1000,
              sqFt: numSqFt,
              runningAvailableSqFt: agr.totalAvailableSqFt,
              date: new Date(),
              remarks: `Restored ${numSqFt} SqFt due to Deletion of Booking #${booking.bookingNumber}`,
              performedBy: userId,
            }).save({ session });
          }
        }
      }

      await PlotInstallment.deleteMany({ bookingId: id }).session(session);
      await PlotPayoutSchedule.deleteMany({ bookingId: id }).session(session);
      await PlotSponsorCommission.deleteMany({ bookingId: id }).session(session);
      await PlotBookingRevision.deleteMany({ bookingId: id }).session(session);

      const deletePlotIds = getBookingPlotIds(booking);
      if (deletePlotIds.length > 0) {
        await Plot.updateMany({ _id: { $in: deletePlotIds } }, { $set: { status: 'AVAILABLE' } }).session(session);
      }

      await PlotBooking.findByIdAndDelete(id).session(session);

      await new PlotAuditLog({
        action: 'DELETE_BOOKING',
        modelName: 'PlotBooking',
        documentId: id,
        userId,
        details: {
          bookingNumber: booking.bookingNumber,
          plotId: booking.plotId,
          reversedReceipts: deletedReceipts.deletedCount || 0,
          reversedPayments: deletedPayments.deletedCount || 0,
          reversedCommissions: deletedCommissions.deletedCount || 0,
          reversedLedgerEntries: entryIdsToDelete.size,
        },
      }).save({ session });

      await session.commitTransaction();
      session.endSession();
      return { success: true };
    } catch (error) {
      await session.abortTransaction();
      session.endSession();
      throw error;
    }
  }

  // ── APPROVE PENDING BOOKING ───────────────────────────────────────
  async approveBooking(bookingId, userId) {
    const booking = await PlotBooking.findById(bookingId).populate('plotId customerId');
    if (!booking) throw ApiError.notFound('Plot booking not found');
    if (booking.status !== 'PENDING') {
      throw ApiError.badRequest(`Cannot approve booking with status "${booking.status}". Only PENDING bookings can be approved.`);
    }

    booking.status = 'ACTIVE';
    booking.approvedBy = userId;
    booking.approvedAt = new Date();
    await booking.save();

    await new PlotAuditLog({
      action: 'APPROVE_BOOKING',
      modelName: 'PlotBooking',
      documentId: booking._id,
      userId,
      details: { bookingNumber: booking.bookingNumber, approvedAt: booking.approvedAt },
    }).save();

    return booking;
  }

  // ── REJECT PENDING BOOKING ───────────────────────────────────────
  async rejectBooking(bookingId, reason = '', userId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(bookingId).populate('plotId customerId').session(session);
      if (!booking) throw ApiError.notFound('Plot booking not found');
      if (booking.status !== 'PENDING') {
        throw ApiError.badRequest(`Cannot reject booking with status "${booking.status}". Only PENDING bookings can be rejected.`);
      }

      booking.status = 'REJECTED';
      booking.rejectedBy = userId;
      booking.rejectedAt = new Date();
      booking.rejectionReason = reason || 'Booking rejected by administrator';
      await booking.save({ session });

      // Release Plot back to AVAILABLE
      if (booking.plotId) {
        await Plot.findByIdAndUpdate(booking.plotId._id || booking.plotId, { status: 'AVAILABLE' }).session(session);
      }

      // Revert Land Acquisition Sourcing Allocations
      if (Array.isArray(booking.landSourcing) && booking.landSourcing.length > 0) {
        for (const src of booking.landSourcing) {
          const numSqFt = Number(src.allocatedSqFt) || 0;
          if (numSqFt <= 0 || !src.agreementId) continue;

          const agr = await KisanLandAgreement.findById(src.agreementId).session(session);
          if (agr) {
            const resolvedSourceType = src.sourceType || (src.deedId ? 'REGISTRY_DEED' : 'AGREEMENT');
            if (resolvedSourceType === 'REGISTRY_DEED') {
              const deed = agr.registryDeeds.find(
                (d) => String(d._id) === String(src.deedId) || d.deedNumber === src.deedNumber
              );
              if (deed) {
                deed.allocatedSqFt = Math.max(0, (deed.allocatedSqFt || 0) - numSqFt);
                deed.availableSqFt = Math.max(0, deed.registeredSqFt - deed.allocatedSqFt);
                deed.status = 'ACTIVE';
              }
            } else if (agr.unregisteredAgreedSqFt) {
              agr.unregisteredAllocatedSqFt = Math.max(0, (agr.unregisteredAllocatedSqFt || 0) - numSqFt);
              agr.unregisteredAvailableSqFt = Math.max(0, agr.unregisteredAgreedSqFt - agr.unregisteredAllocatedSqFt);
            }
            agr.totalAllocatedSqFt = Math.max(0, (agr.totalAllocatedSqFt || 0) - numSqFt);
            agr.totalAvailableSqFt = Math.max(0, (agr.totalSqFt || 0) - agr.totalAllocatedSqFt);
            syncAgreementParcelStock(agr, src, -numSqFt);
            await agr.save({ session });

            await new LandStockLedger({
              agreementId: src.agreementId,
              sourceType: resolvedSourceType,
              deedId: src.deedId || null,
              deedNumber: src.deedNumber || '',
              bookingId: booking._id,
              bookingNumber: booking.bookingNumber,
              customerName: booking.customerId?.name || '',
              plotNumber: booking.plotId?.plotNumber || '',
              transactionType: 'BOOKING_REJECTION_RESTORE',
              entryType: 'CREDIT',
              dismil: src.allocatedDismil || Math.round((numSqFt / 435.6) * 1000) / 1000,
              sqFt: numSqFt,
              runningAvailableSqFt: agr.totalAvailableSqFt,
              date: new Date(),
              remarks: `Restored ${numSqFt} SqFt due to Rejection of Booking #${booking.bookingNumber}`,
              performedBy: userId,
            }).save({ session });
          }
        }
      }

      await new PlotAuditLog({
        action: 'REJECT_BOOKING',
        modelName: 'PlotBooking',
        documentId: booking._id,
        userId,
        details: { bookingNumber: booking.bookingNumber, reason: booking.rejectionReason },
      }).save({ session });

      await session.commitTransaction();
      session.endSession();
      return booking;
    } catch (error) {
      await session.abortTransaction();
      session.endSession();
      throw error;
    }
  }

  /**
   * Update Bihar post-sale legal lifecycle records (Registration / Kewala, Mutation / Dakhil-Kharij, Possession & Site Position).
   */
  async updateBookingLegalRecords(bookingId, data, userId) {
    const booking = await PlotBooking.findById(bookingId);
    if (!booking) throw ApiError.notFound('Plot booking not found');

    if (['CANCELLED', 'REJECTED', 'PENDING'].includes(booking.status)) {
      throw ApiError.badRequest(`Legal records cannot be updated for a ${booking.status} booking.`);
    }

    const now = new Date();

    if (data.registration && typeof data.registration === 'object') {
      const r = data.registration;
      const validRegStatuses = ['NOT_REGISTERED', 'IN_PROGRESS', 'REGISTERED'];
      const nextRegStatus = validRegStatuses.includes(r.status)
        ? r.status
        : (booking.registration?.status || 'NOT_REGISTERED');

      booking.registration = {
        ...(booking.registration?.toObject ? booking.registration.toObject() : (booking.registration || {})),
        status: nextRegStatus,
        deedNumber: r.deedNumber !== undefined ? String(r.deedNumber).trim().toUpperCase() : (booking.registration?.deedNumber || ''),
        deedDate: r.deedDate ? new Date(r.deedDate) : (r.deedDate === '' || r.deedDate === null ? null : booking.registration?.deedDate || null),
        serialNumber: r.serialNumber !== undefined ? String(r.serialNumber).trim() : (booking.registration?.serialNumber || ''),
        bookNumber: r.bookNumber !== undefined ? String(r.bookNumber).trim() : (booking.registration?.bookNumber || ''),
        volumeNumber: r.volumeNumber !== undefined ? String(r.volumeNumber).trim() : (booking.registration?.volumeNumber || ''),
        pageNumber: r.pageNumber !== undefined ? String(r.pageNumber).trim() : (booking.registration?.pageNumber || ''),
        registryOffice: r.registryOffice !== undefined ? String(r.registryOffice).trim() : (booking.registration?.registryOffice || ''),
        stampDuty: r.stampDuty !== undefined ? Math.max(0, Number(r.stampDuty) || 0) : (booking.registration?.stampDuty || 0),
        registrationFee: r.registrationFee !== undefined ? Math.max(0, Number(r.registrationFee) || 0) : (booking.registration?.registrationFee || 0),
        executantName: r.executantName !== undefined ? String(r.executantName).trim() : (booking.registration?.executantName || ''),
        claimantName: r.claimantName !== undefined ? String(r.claimantName).trim() : (booking.registration?.claimantName || ''),
        deedDocumentUrl: r.deedDocumentUrl !== undefined ? String(r.deedDocumentUrl).trim() : (booking.registration?.deedDocumentUrl || ''),
        remarks: r.remarks !== undefined ? String(r.remarks).trim() : (booking.registration?.remarks || ''),
        updatedAt: now,
        updatedBy: userId || null,
      };

      // Sync linked Plot status between BOOKED and REGISTERED
      const linkedPlotIds = getBookingPlotIds(booking);
      if (linkedPlotIds.length > 0) {
        if (nextRegStatus === 'REGISTERED') {
          await Plot.updateMany(
            { _id: { $in: linkedPlotIds }, status: { $in: ['BOOKED', 'REGISTERED'] } },
            { $set: { status: 'REGISTERED' } }
          );
        } else {
          await Plot.updateMany(
            { _id: { $in: linkedPlotIds }, status: 'REGISTERED' },
            { $set: { status: 'BOOKED' } }
          );
        }
      }
    }

    if (data.mutation && typeof data.mutation === 'object') {
      const m = data.mutation;
      const validMutStatuses = ['NOT_APPLIED', 'APPLIED_PENDING', 'OBJECTION', 'MUTATED', 'REJECTED'];
      const nextMutStatus = validMutStatuses.includes(m.status)
        ? m.status
        : (booking.mutation?.status || 'NOT_APPLIED');

      booking.mutation = {
        ...(booking.mutation?.toObject ? booking.mutation.toObject() : (booking.mutation || {})),
        status: nextMutStatus,
        caseNumber: m.caseNumber !== undefined ? String(m.caseNumber).trim().toUpperCase() : (booking.mutation?.caseNumber || ''),
        appliedDate: m.appliedDate ? new Date(m.appliedDate) : (m.appliedDate === '' || m.appliedDate === null ? null : booking.mutation?.appliedDate || null),
        mutatedDate: m.mutatedDate ? new Date(m.mutatedDate) : (m.mutatedDate === '' || m.mutatedDate === null ? null : booking.mutation?.mutatedDate || null),
        circleOffice: m.circleOffice !== undefined ? String(m.circleOffice).trim() : (booking.mutation?.circleOffice || ''),
        halkaName: m.halkaName !== undefined ? String(m.halkaName).trim() : (booking.mutation?.halkaName || ''),
        thanaNumber: m.thanaNumber !== undefined ? String(m.thanaNumber).trim() : (booking.mutation?.thanaNumber || ''),
        khataNumber: m.khataNumber !== undefined ? String(m.khataNumber).trim() : (booking.mutation?.khataNumber || ''),
        khesraNumber: m.khesraNumber !== undefined ? String(m.khesraNumber).trim() : (booking.mutation?.khesraNumber || ''),
        newJamabandiNumber: m.newJamabandiNumber !== undefined ? String(m.newJamabandiNumber).trim() : (booking.mutation?.newJamabandiNumber || ''),
        bhagNumber: m.bhagNumber !== undefined ? String(m.bhagNumber).trim() : (booking.mutation?.bhagNumber || ''),
        pageNumber: m.pageNumber !== undefined ? String(m.pageNumber).trim() : (booking.mutation?.pageNumber || ''),
        correctionSlipNo: m.correctionSlipNo !== undefined ? String(m.correctionSlipNo).trim() : (booking.mutation?.correctionSlipNo || ''),
        currentStage: m.currentStage !== undefined ? String(m.currentStage).trim() : (booking.mutation?.currentStage || ''),
        remarks: m.remarks !== undefined ? String(m.remarks).trim() : (booking.mutation?.remarks || ''),
        updatedAt: now,
        updatedBy: userId || null,
      };
    }

    if (data.possession && typeof data.possession === 'object') {
      const p = data.possession;
      const validPosStatuses = ['NOT_HANDED_OVER', 'DEMARCATION_DONE', 'HANDED_OVER'];
      const validBoundaryStatuses = ['NONE', 'PILLAR_DEMARCATION', 'FENCED', 'BOUNDARY_WALL'];
      const validLandNatures = ['RESIDENTIAL', 'COMMERCIAL', 'AGRICULTURAL', 'MIXED'];

      const prevBoundaries = booking.possession?.boundaries || {};
      const nextBoundaries = p.boundaries && typeof p.boundaries === 'object'
        ? {
            north: p.boundaries.north !== undefined ? String(p.boundaries.north).trim() : (prevBoundaries.north || ''),
            south: p.boundaries.south !== undefined ? String(p.boundaries.south).trim() : (prevBoundaries.south || ''),
            east: p.boundaries.east !== undefined ? String(p.boundaries.east).trim() : (prevBoundaries.east || ''),
            west: p.boundaries.west !== undefined ? String(p.boundaries.west).trim() : (prevBoundaries.west || ''),
          }
        : prevBoundaries;

      booking.possession = {
        ...(booking.possession?.toObject ? booking.possession.toObject() : (booking.possession || {})),
        status: validPosStatuses.includes(p.status) ? p.status : (booking.possession?.status || 'NOT_HANDED_OVER'),
        possessionDate: p.possessionDate ? new Date(p.possessionDate) : (p.possessionDate === '' || p.possessionDate === null ? null : booking.possession?.possessionDate || null),
        boundaryStatus: validBoundaryStatuses.includes(p.boundaryStatus) ? p.boundaryStatus : (booking.possession?.boundaryStatus || 'NONE'),
        landNature: validLandNatures.includes(p.landNature) ? p.landNature : (booking.possession?.landNature || 'RESIDENTIAL'),
        roadWidth: p.roadWidth !== undefined ? String(p.roadWidth).trim() : (booking.possession?.roadWidth || ''),
        siteLocation: p.siteLocation !== undefined ? String(p.siteLocation).trim() : (booking.possession?.siteLocation || ''),
        boundaries: nextBoundaries,
        mapLocationUrl: p.mapLocationUrl !== undefined ? String(p.mapLocationUrl).trim() : (booking.possession?.mapLocationUrl || ''),
        remarks: p.remarks !== undefined ? String(p.remarks).trim() : (booking.possession?.remarks || ''),
        updatedAt: now,
        updatedBy: userId || null,
      };
    }

    await booking.save();

    await PlotAuditLog.create({
      action: 'UPDATE_BOOKING_LEGAL_RECORDS',
      modelName: 'PlotBooking',
      documentId: booking._id,
      userId: userId || null,
      details: {
        bookingNumber: booking.bookingNumber,
        registrationStatus: booking.registration?.status,
        deedNumber: booking.registration?.deedNumber,
        mutationStatus: booking.mutation?.status,
        caseNumber: booking.mutation?.caseNumber,
        possessionStatus: booking.possession?.status,
      },
    });

    return this.getBookingById(booking._id);
  }
}

module.exports = new PlotBookingService();
