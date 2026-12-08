const mongoose = require('mongoose');
const ApiError = require('../../utils/apiError');
const Plot = require('../../models/Plot');
const PlotSeriesMaster = require('../../models/PlotSeriesMaster');
const PlotBooking = require('../../models/PlotBooking');
const PlotCustomer = require('../../models/PlotCustomer');
const PlotInstallment = require('../../models/PlotInstallment');
const PlotPayment = require('../../models/PlotPayment');
const PlotReceipt = require('../../models/PlotReceipt');
const PlotProductBooking = require('../../models/PlotProductBooking');
const PlotSponsorCommission = require('../../models/PlotSponsorCommission');
const PlotAuditLog = require('../../models/PlotAuditLog');
const PlotRateConfiguration = require('../../models/PlotRateConfiguration');
const PlotPayoutSchedule = require('../../models/PlotPayoutSchedule');
const Counter = require('../../models/Counter');
const Entry = require('../../models/entry');
const Ledger = require('../../models/ledger');
const User = require('../../models/user');
const Employee = require('../../models/employee');
const Branch = require('../../models/branch');
const accountingService = require('../accountingService');
const plotDeveloperService = require('./plotDeveloper.service');

class PlotCollectionService {
  async rebuildBookingInstallmentsState(bookingId, session = null) {
    if (!bookingId) return;
    const query = PlotBooking.findById(bookingId);
    if (session) query.session(session);
    const booking = await query;
    if (!booking) return;

    // 1. Fetch installments for this booking; if none exist, initialize/generate the schedule first
    let instQuery = PlotInstallment.find({ bookingId }).sort({ installmentNumber: 1 });
    if (session) instQuery.session(session);
    let installments = await instQuery;

    if (installments.length === 0 && booking.status !== 'HOLD') {
      const bookingDateObj = booking.bookingDate || new Date();
      const remainingAmount = Math.max(0, (booking.plotValue || 0) - (booking.discount || 0));
      const resolvedDpDays = Number(booking.downpaymentDays) || (Number(booking.downpaymentMonths) ? Number(booking.downpaymentMonths) * 30 : 90);

      if (booking.scheme === 'FULL_PAYMENT') {
        const dueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);

        installments = [{
          installmentNumber: 1,
          bookingId: booking._id,
          dueDate,
          dueAmount: remainingAmount,
          paidAmount: 0,
          status: 'PENDING',
        }];
        if (session) {
          await PlotInstallment.insertMany(installments, { session });
        } else {
          await PlotInstallment.insertMany(installments);
        }
      } else {
        const newInsts = [];
        const downpaymentAmount = booking.bookingAmount || booking.downpaymentAmount || 0;
        const dpDueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);

        if (downpaymentAmount > 0) {
          newInsts.push({
            installmentNumber: 0,
            bookingId: booking._id,
            dueDate: dpDueDate,
            dueAmount: downpaymentAmount,
            paidAmount: 0,
            status: 'PENDING',
          });
        }

        const emiFreq = booking.emiFrequency || 'MONTHLY';
        const freqMultiplier = emiFreq === 'QUARTERLY' ? 3 : emiFreq === 'HALF_YEARLY' ? 6 : emiFreq === 'YEARLY' ? 12 : 1;
        const count = Number(booking.installmentCount) || (Number(booking.tenureMonths) ? Math.round(Number(booking.tenureMonths) / freqMultiplier) : 6);
        let principalToDistribute = booking.emiPrincipalAmount !== undefined ? booking.emiPrincipalAmount : Math.max(0, remainingAmount - downpaymentAmount);

        for (let i = 1; i <= count; i++) {
          let dueForThisInst = 0;
          if (i === count) {
            dueForThisInst = Math.round(principalToDistribute * 100) / 100;
          } else {
            dueForThisInst = booking.emiMonthlyAmount ? booking.emiMonthlyAmount : Math.floor(principalToDistribute / count);
            dueForThisInst = Math.min(dueForThisInst, principalToDistribute);
          }
          dueForThisInst = Math.round(dueForThisInst * 100) / 100;
          principalToDistribute -= dueForThisInst;

          if (dueForThisInst > 0) {
            newInsts.push({
              installmentNumber: i,
              bookingId: booking._id,
              dueDate: downpaymentAmount > 0 ? null : new Date(new Date(dpDueDate).setMonth(new Date(dpDueDate).getMonth() + (i * freqMultiplier))),
              dueAmount: dueForThisInst,
              paidAmount: 0,
              status: 'PENDING',
            });
          }
        }

        if (newInsts.length > 0) {
          if (session) {
            await PlotInstallment.insertMany(newInsts, { session });
          } else {
            await PlotInstallment.insertMany(newInsts);
          }
        }
      }

      // Re-query generated installments
      instQuery = PlotInstallment.find({ bookingId }).sort({ installmentNumber: 1 });
      if (session) instQuery.session(session);
      installments = await instQuery;
    }

    const resolvedDpDays = Number(booking.downpaymentDays) || (Number(booking.downpaymentMonths) ? Number(booking.downpaymentMonths) * 30 : 90);
    const bookingDateObj = booking.bookingDate || new Date();
    const dpDueDate = new Date(bookingDateObj.getTime() + resolvedDpDays * 24 * 60 * 60 * 1000);
    const hasDpInst = installments.some(i => i.installmentNumber === 0);

    for (const inst of installments) {
      if (inst.installmentNumber === 0) {
        inst.dueDate = dpDueDate;
      } else if (booking.scheme === 'MONTHLY_INSTALLMENT' && hasDpInst) {
        inst.dueDate = null; // Deferred until DP is completed
      }
      inst.paidAmount = 0;
      inst.lateFine = 0;
      inst.lateFinePaid = 0;
      inst.lateFineRebate = 0;
      inst.paidDate = null;
      inst.paymentMode = null;
      inst.receiptNumber = null;
      inst.status = 'PENDING';
      if (session) await inst.save({ session });
      else await inst.save();
    }

    // 2. Fetch all realized / approved receipts for this booking sorted by createdAt ascending
    const receiptQuery = PlotReceipt.find({
      bookingId,
      status: { $in: ['APPROVED', undefined, null] }
    }).sort({ createdAt: 1, _id: 1 });
    if (session) receiptQuery.session(session);
    const receipts = await receiptQuery;

    let dpGracePeriod = 15;
    let emiGracePeriod = 15;
    let lateFineDailyPercent = 24 / 365;

    const rateConfig = await PlotRateConfiguration.findOne({ status: 'active' });
    if (rateConfig) {
      if (rateConfig.dpGracePeriodDays !== undefined && rateConfig.dpGracePeriodDays !== null) {
        dpGracePeriod = rateConfig.dpGracePeriodDays;
      } else if (rateConfig.lateFineGraceDays !== undefined && rateConfig.lateFineGraceDays !== null) {
        dpGracePeriod = rateConfig.lateFineGraceDays;
      }
      if (rateConfig.emiGracePeriodDays !== undefined && rateConfig.emiGracePeriodDays !== null) {
        emiGracePeriod = rateConfig.emiGracePeriodDays;
      } else if (rateConfig.lateFineGraceDays !== undefined && rateConfig.lateFineGraceDays !== null) {
        emiGracePeriod = rateConfig.lateFineGraceDays;
      }
      if (rateConfig.lateFineRate !== undefined && rateConfig.lateFineRate !== null) {
        const freq = rateConfig.lateFineFrequency || 'YEARLY';
        if (freq === 'YEARLY') lateFineDailyPercent = rateConfig.lateFineRate / 365;
        else if (freq === 'MONTHLY') lateFineDailyPercent = rateConfig.lateFineRate / 30;
        else lateFineDailyPercent = rateConfig.lateFineRate;
      } else if (rateConfig.lateFineDailyPercent !== undefined && rateConfig.lateFineDailyPercent !== null) {
        lateFineDailyPercent = rateConfig.lateFineDailyPercent;
      }
    }

    if (booking.plotId) {
      const plotDoc = await Plot.findById(booking.plotId);
      if (plotDoc && plotDoc.seriesId) {
        const seriesDoc = await PlotSeriesMaster.findById(plotDoc.seriesId);
        if (seriesDoc) {
          if (seriesDoc.dpGracePeriodDays !== undefined && seriesDoc.dpGracePeriodDays !== null && seriesDoc.dpGracePeriodDays !== '') {
            dpGracePeriod = seriesDoc.dpGracePeriodDays;
          }
          if (seriesDoc.emiGracePeriodDays !== undefined && seriesDoc.emiGracePeriodDays !== null && seriesDoc.emiGracePeriodDays !== '') {
            emiGracePeriod = seriesDoc.emiGracePeriodDays;
          }
          if (seriesDoc.lateFineRate !== undefined && seriesDoc.lateFineRate !== null && seriesDoc.lateFineRate !== '') {
            const freq = seriesDoc.lateFineFrequency || rateConfig?.lateFineFrequency || 'YEARLY';
            if (freq === 'YEARLY') lateFineDailyPercent = seriesDoc.lateFineRate / 365;
            else if (freq === 'MONTHLY') lateFineDailyPercent = seriesDoc.lateFineRate / 30;
            else lateFineDailyPercent = seriesDoc.lateFineRate;
          }
        }
      }
    }

    const dailyRateMultiplier = (Number(lateFineDailyPercent) || (24 / 365)) / 100;
    const emiFreq = booking.emiFrequency || 'MONTHLY';
    const freqMultiplier = emiFreq === 'QUARTERLY' ? 3 : emiFreq === 'HALF_YEARLY' ? 6 : emiFreq === 'YEARLY' ? 12 : 1;

    let dpPaidDate = null;

    // If there is no downpayment installment, EMIs are active from booking date
    if (!hasDpInst && booking.scheme === 'MONTHLY_INSTALLMENT') {
      dpPaidDate = bookingDateObj;
      for (const emiInst of installments) {
        if (emiInst.installmentNumber > 0) {
          const emiDueDate = new Date(dpPaidDate);
          emiDueDate.setMonth(emiDueDate.getMonth() + (emiInst.installmentNumber * freqMultiplier));
          emiDueDate.setHours(0, 0, 0, 0);
          emiInst.dueDate = emiDueDate;
        }
      }
    }

    // 4. Re-apply each receipt in chronological order
    for (const receipt of receipts) {
      let remainingPaid = Number(receipt.amount) || 0;
      let remainingRebate = Number(receipt.lateFineRebate) || 0;
      const paymentDate = new Date(receipt.createdAt);

      let totalLateFinePaidForReceipt = 0;

      for (const inst of installments) {
        if (remainingPaid <= 0 && remainingRebate <= 0) break;
        if (inst.status === 'PAID') continue;

        // DOWNPAYMENT receipts must only apply to downpayment installment (inst #0) and never to regular EMIs
        if (receipt.receiptType === 'DOWNPAYMENT' && inst.installmentNumber > 0) {
          continue;
        }

        // INSTALLMENT receipts must only apply to regular EMIs (inst # > 0) and never to downpayment (inst #0)
        if (receipt.receiptType === 'INSTALLMENT' && inst.installmentNumber === 0) {
          continue;
        }

        // Calculate late fine accrued for this period
        let newlyAccruedFine = 0;
        if (inst.dueDate) {
          const effectiveGrace = (inst.installmentNumber === 0 || booking.scheme === 'FULL_PAYMENT') ? dpGracePeriod : emiGracePeriod;
          const unpaidPrincipal = Math.max(0, inst.dueAmount - (inst.paidAmount || 0));
          const due = new Date(inst.dueDate);
          const dDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
          const d2 = new Date(paymentDate.getFullYear(), paymentDate.getMonth(), paymentDate.getDate());
          const daysPastDue = Math.floor((d2 - dDue) / (1000 * 60 * 60 * 24));

          if (!inst.paidDate) {
            // First payment on this installment: calculate fine from dueDate (subject to grace period)
            if (daysPastDue > effectiveGrace) {
              newlyAccruedFine = Math.round(unpaidPrincipal * dailyRateMultiplier * daysPastDue);
            }
          } else if (daysPastDue > effectiveGrace) {
            // Subsequent partial payment: accrue only after dueDate + gracePeriod, from max(lastPaid, dueDate)
            const lastPaid = new Date(inst.paidDate);
            const dLastPaid = new Date(lastPaid.getFullYear(), lastPaid.getMonth(), lastPaid.getDate());
            const d1 = dLastPaid > dDue ? dLastPaid : dDue;
            const diffDays = Math.floor((d2 - d1) / (1000 * 60 * 60 * 24));

            if (diffDays > 0) {
              newlyAccruedFine = Math.round(unpaidPrincipal * dailyRateMultiplier * diffDays);
            }
          }
        }

        inst.lateFine = (inst.lateFine || 0) + newlyAccruedFine;
        const effectiveFine = inst.lateFine;

        // 1. Rebate
        const unpaidFineBeforeRebate = Math.max(0, effectiveFine - (inst.lateFinePaid || 0) - (inst.lateFineRebate || 0));
        const fineRebateThisTime = Math.min(unpaidFineBeforeRebate, remainingRebate);
        inst.lateFineRebate = (inst.lateFineRebate || 0) + fineRebateThisTime;
        remainingRebate -= fineRebateThisTime;

        // 2. Late Fine First (from Amount Paid)
        const unpaidFineAfterRebate = Math.max(0, effectiveFine - (inst.lateFinePaid || 0) - (inst.lateFineRebate || 0));
        const finePaidThisTime = Math.min(unpaidFineAfterRebate, remainingPaid);
        inst.lateFinePaid += finePaidThisTime;
        totalLateFinePaidForReceipt += finePaidThisTime;
        remainingPaid -= finePaidThisTime;

        // 3. Principal Second (from Remaining Amount Paid)
        const unpaidPrincipal = Math.max(0, inst.dueAmount - inst.paidAmount);
        const principalPaidThisTime = Math.min(unpaidPrincipal, remainingPaid);
        inst.paidAmount += principalPaidThisTime;
        remainingPaid -= principalPaidThisTime;

        inst.paidDate = paymentDate;
        inst.paymentMode = receipt.paymentMode;
        inst.receiptNumber = receipt.receiptNumber;
        inst.status = (inst.paidAmount >= inst.dueAmount && (inst.lateFinePaid + (inst.lateFineRebate || 0)) >= inst.lateFine) ? 'PAID' : 'PARTIAL';

        // When Downpayment (Inst #0) becomes fully PAID, activate all EMI due dates!
        if (inst.installmentNumber === 0 && inst.status === 'PAID' && !dpPaidDate) {
          dpPaidDate = paymentDate;
          for (const emiInst of installments) {
            if (emiInst.installmentNumber > 0) {
              const emiDueDate = new Date(dpPaidDate);
              emiDueDate.setMonth(emiDueDate.getMonth() + (emiInst.installmentNumber * freqMultiplier));
              emiDueDate.setHours(0, 0, 0, 0);
              emiInst.dueDate = emiDueDate;
            }
          }
        }

        if (session) await inst.save({ session });
        else await inst.save();
      }

      // Sync lateFinePaid back to receipt
      receipt.lateFinePaid = totalLateFinePaidForReceipt;
      if (session) await receipt.save({ session });
      else await receipt.save();
    }

    // Persist all installments in final state (including updated dueDates)
    for (const inst of installments) {
      if (session) await inst.save({ session });
      else await inst.save();
    }

    // 5. Recalculate remainingAmount on Booking
    await this.recalculateBookingBalance(bookingId, session);

    // 6. Re-sync sponsor commissions accurately with locked rate matrix & hierarchy
    await plotDeveloperService.syncBookingSponsorCommissions(bookingId, session);
  }

  async recalculateBookingBalance(bookingId, session = null) {
    if (!bookingId) return null;
    const query = PlotBooking.findById(bookingId);
    if (session) query.session(session);
    const booking = await query;
    if (!booking) return null;

    const instQuery = PlotInstallment.find({ bookingId });
    if (session) instQuery.session(session);
    const installments = await instQuery;

    const totalPrincipalPaid = installments.reduce((sum, inst) => sum + (Number(inst.paidAmount) || 0), 0);
    const netPlotValue = Math.max(0, (Number(booking.plotValue) || 0) - (Number(booking.discount) || 0));

    booking.remainingAmount = Math.max(0, netPlotValue - totalPrincipalPaid);

    if (booking.remainingAmount === 0 && netPlotValue > 0) {
      booking.status = 'COMPLETED';
    } else if (booking.status === 'COMPLETED' && booking.remainingAmount > 0) {
      booking.status = 'ACTIVE';
    }

    if (session) {
      await booking.save({ session });
    } else {
      await booking.save();
    }
    return booking;
  }

  // ── INSTALLMENT / COLLECTIONS PAYMENTS ──────────────────────────
  async collectInstallment(bookingId, installmentIds, amountPaid, paymentMode, transactionReference, processedBy, lateFineRebate = 0, remarks = '', customDate = null, bankDetails = null, ledgerId = null) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const booking = await PlotBooking.findById(bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');
      if (booking.status !== 'ACTIVE') {
        throw ApiError.badRequest(`Booking status is ${booking.status}. Can only collect on active bookings.`);
      }

      // Resolve target Bank or Cash Ledger
      const isCash = String(paymentMode).toLowerCase() === 'cash';
      let resolvedLedgerId = null;
      if (isCash) {
        // Cash receipts ALWAYS enter the physical custody of the collecting cashier
        const userCashLedger = await Ledger.findOne({ assignedUserId: processedBy, ledgerType: 'user_cash' }).session(session);
        resolvedLedgerId = userCashLedger?._id || ledgerId || null;
      } else {
        if (processedBy) {
          const User = mongoose.model('user');
          const collector = await User.findById(processedBy).select('bankPermissions role').lean();
          if (collector && collector.role !== 'developer') {
            const bPerm = collector.bankPermissions;
            if (bPerm) {
              if (bPerm.accessScope === 'none' || bPerm.allowReceipts === false) {
                throw ApiError.badRequest('You do not have authorization to collect payments into corporate bank accounts. Please collect in cash.');
              }
              if (bPerm.accessScope === 'selected' && ledgerId) {
                const allowedIds = (bPerm.allowedBankIds || []).map(id => id.toString());
                if (!allowedIds.includes(ledgerId.toString())) {
                  throw ApiError.badRequest('You are not authorized to collect payments into this designated bank account.');
                }
              }
            }
          }
        }
        resolvedLedgerId = ledgerId || null;
        if (!resolvedLedgerId) {
          const defaultBank = await Ledger.findOne({ ledgerType: 'bank', status: 'active' }).session(session);
          if (defaultBank) resolvedLedgerId = defaultBank._id;
        }
      }

      // If bank details are provided for cheque/bank payment, also update PlotCustomer profile
      if (bankDetails && (bankDetails.bankName || bankDetails.accountNumber) && booking.customerId) {
        const custUpdate = {};
        if (bankDetails.bankName) custUpdate.bankName = bankDetails.bankName.trim();
        if (bankDetails.bankBranch) custUpdate.bankBranch = bankDetails.bankBranch.trim();
        if (bankDetails.accountNumber) custUpdate.accountNumber = bankDetails.accountNumber.trim();
        if (bankDetails.accountHolderName) custUpdate.accountHolderName = bankDetails.accountHolderName.trim();
        if (bankDetails.ifscCode) custUpdate.ifscCode = bankDetails.ifscCode.trim();

        if (Object.keys(custUpdate).length > 0) {
          await PlotCustomer.findByIdAndUpdate(booking.customerId, { $set: custUpdate }, { session });
        }
      }

      let paymentDate = new Date();
      if (customDate) {
        const parsed = new Date(customDate);
        if (!isNaN(parsed.getTime())) {
          if (parsed.getUTCHours() === 0 && parsed.getUTCMinutes() === 0 && parsed.getUTCSeconds() === 0) {
            const now = new Date();
            if (
              parsed.getUTCFullYear() === now.getUTCFullYear() &&
              parsed.getUTCMonth() === now.getUTCMonth() &&
              parsed.getUTCDate() === now.getUTCDate()
            ) {
              paymentDate = now;
            } else {
              paymentDate = new Date(parsed);
              paymentDate.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
            }
          } else {
            paymentDate = parsed;
          }
        }
      }

      // Record PlotPayment transaction
      const payment = new PlotPayment({
        bookingId: booking._id,
        ledgerId: resolvedLedgerId,
        amount: Number(amountPaid),
        paymentDate,
        paymentMode,
        transactionReference,
        processedBy,
        status: 'active',
        remarks,
      });
      if (customDate) {
        payment.createdAt = paymentDate;
      }
      await payment.save({ session });

      // Generate Receipt Number (e.g. REC-PLT-2627-00004) - removed RO prefix
      const pMonth = paymentDate.getMonth();
      const pYear = paymentDate.getFullYear();
      const startYr = pMonth >= 3 ? pYear : pYear - 1;
      const endYr = startYr + 1;
      const fyStr = `${String(startYr).slice(-2)}${String(endYr).slice(-2)}`;
      const receiptPrefix = `REC-PLT-${fyStr}`;
      const legacyPrefix = `RO-REC-PLT-${fyStr}`;

      // Seamlessly inherit sequence from legacy counter if present
      const legacyCounter = await Counter.findById(legacyPrefix).session(session);
      if (legacyCounter && legacyCounter.sequence > 0) {
        await Counter.findByIdAndUpdate(
          receiptPrefix,
          { $max: { sequence: legacyCounter.sequence } },
          { upsert: true, session }
        );
      }

      const seq = await Counter.getNextSequence(receiptPrefix, session, 5);
      const receiptNumber = `${receiptPrefix}-${seq}`;

      let remainingPaid = Number(amountPaid);
      let remainingRebate = Number(lateFineRebate);

      // Resolve series and rate configuration for grace period and daily fine rate
      let dpGracePeriod = 15;
      let emiGracePeriod = 15;
      let lateFineDailyPercent = 24 / 365;

      const rateConfig = await PlotRateConfiguration.findOne({ status: 'active' }).session(session);
      if (rateConfig) {
        if (rateConfig.dpGracePeriodDays !== undefined && rateConfig.dpGracePeriodDays !== null) {
          dpGracePeriod = rateConfig.dpGracePeriodDays;
        } else if (rateConfig.lateFineGraceDays !== undefined && rateConfig.lateFineGraceDays !== null) {
          dpGracePeriod = rateConfig.lateFineGraceDays;
        }
        if (rateConfig.emiGracePeriodDays !== undefined && rateConfig.emiGracePeriodDays !== null) {
          emiGracePeriod = rateConfig.emiGracePeriodDays;
        } else if (rateConfig.lateFineGraceDays !== undefined && rateConfig.lateFineGraceDays !== null) {
          emiGracePeriod = rateConfig.lateFineGraceDays;
        }
        if (rateConfig.lateFineRate !== undefined && rateConfig.lateFineRate !== null) {
          const freq = rateConfig.lateFineFrequency || 'YEARLY';
          if (freq === 'YEARLY') lateFineDailyPercent = rateConfig.lateFineRate / 365;
          else if (freq === 'MONTHLY') lateFineDailyPercent = rateConfig.lateFineRate / 30;
          else lateFineDailyPercent = rateConfig.lateFineRate;
        } else if (rateConfig.lateFineDailyPercent !== undefined && rateConfig.lateFineDailyPercent !== null) {
          lateFineDailyPercent = rateConfig.lateFineDailyPercent;
        }
      }

      if (booking.plotId) {
        const plotDoc = await Plot.findById(booking.plotId).session(session);
        if (plotDoc && plotDoc.seriesId) {
          const seriesDoc = await PlotSeriesMaster.findById(plotDoc.seriesId).session(session);
          if (seriesDoc) {
            if (seriesDoc.dpGracePeriodDays !== undefined && seriesDoc.dpGracePeriodDays !== null && seriesDoc.dpGracePeriodDays !== '') {
              dpGracePeriod = seriesDoc.dpGracePeriodDays;
            }
            if (seriesDoc.emiGracePeriodDays !== undefined && seriesDoc.emiGracePeriodDays !== null && seriesDoc.emiGracePeriodDays !== '') {
              emiGracePeriod = seriesDoc.emiGracePeriodDays;
            }
            if (seriesDoc.lateFineRate !== undefined && seriesDoc.lateFineRate !== null && seriesDoc.lateFineRate !== '') {
              const freq = seriesDoc.lateFineFrequency || rateConfig?.lateFineFrequency || 'YEARLY';
              if (freq === 'YEARLY') lateFineDailyPercent = seriesDoc.lateFineRate / 365;
              else if (freq === 'MONTHLY') lateFineDailyPercent = seriesDoc.lateFineRate / 30;
              else lateFineDailyPercent = seriesDoc.lateFineRate;
            }
          }
        }
      }

      const dailyRateMultiplier = (Number(lateFineDailyPercent) || (24 / 365)) / 100;

      // ── STRICT DOWNPAYMENT VS EMI ISOLATION (NON-SPILL ENFORCEMENT) ──
      const dpInst = await PlotInstallment.findOne({
        bookingId: booking._id,
        installmentNumber: 0,
      }).session(session);
      const isDpUnpaid = dpInst && dpInst.status !== 'PAID' && (dpInst.dueAmount - (dpInst.paidAmount || 0)) > 0;

      let isDownpaymentCollection = false;
      let targetInstIds = [];

      if (Array.isArray(installmentIds) && installmentIds.length > 0) {
        const targetedDocs = await PlotInstallment.find({
          _id: { $in: installmentIds },
          bookingId: booking._id,
        }).session(session);

        const hasDp = targetedDocs.some((i) => i.installmentNumber === 0);
        const hasEmi = targetedDocs.some((i) => i.installmentNumber > 0);

        if (hasDp && hasEmi) {
          throw ApiError.badRequest('Downpayment and EMI installments cannot be collected together in the same transaction. Downpayment must be paid separately.');
        }

        if (hasDp) {
          isDownpaymentCollection = true;
          targetInstIds = [dpInst._id];
        } else {
          if (isDpUnpaid) {
            throw ApiError.badRequest('Downpayment is not completed yet. Please clear the downpayment collection before receiving monthly EMIs.');
          }
          targetInstIds = targetedDocs.filter((i) => i.installmentNumber > 0).map((i) => i._id);
        }
      } else {
        if (booking.scheme === 'FULL_PAYMENT') {
          isDownpaymentCollection = true;
          const unpaid = await PlotInstallment.find({
            bookingId: booking._id,
            status: { $ne: 'PAID' },
          }).sort({ installmentNumber: 1 }).session(session);
          targetInstIds = unpaid.map((i) => i._id);
        } else if (isDpUnpaid) {
          isDownpaymentCollection = true;
          targetInstIds = [dpInst._id];
        } else {
          const unpaidEmis = await PlotInstallment.find({
            bookingId: booking._id,
            installmentNumber: { $gt: 0 },
            status: { $ne: 'PAID' },
          }).sort({ installmentNumber: 1 }).session(session);
          targetInstIds = unpaidEmis.map((i) => i._id);
        }
      }

      // Strict Downpayment limit check: Downpayment collections must never exceed remaining downpayment due
      if (isDownpaymentCollection && dpInst && booking.scheme !== 'FULL_PAYMENT') {
        const unpaidDpPrincipal = Math.max(0, dpInst.dueAmount - (dpInst.paidAmount || 0));

        let newlyAccruedDpFine = 0;
        if (dpInst.dueDate) {
          const due = new Date(dpInst.dueDate);
          const dDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
          const d2 = new Date(paymentDate.getFullYear(), paymentDate.getMonth(), paymentDate.getDate());
          const daysPastDue = Math.floor((d2 - dDue) / (1000 * 60 * 60 * 24));
          if (daysPastDue > dpGracePeriod) {
            if (!dpInst.paidDate || !dpInst.paidAmount) {
              newlyAccruedDpFine = Math.round(unpaidDpPrincipal * dailyRateMultiplier * daysPastDue);
            } else {
              const lastPaid = new Date(dpInst.paidDate);
              const dLastPaid = new Date(lastPaid.getFullYear(), lastPaid.getMonth(), lastPaid.getDate());
              const d1 = dLastPaid > dDue ? dLastPaid : dDue;
              const diffDays = Math.max(0, Math.floor((d2 - d1) / (1000 * 60 * 60 * 24)));
              if (diffDays > 0) {
                newlyAccruedDpFine = Math.round(unpaidDpPrincipal * dailyRateMultiplier * diffDays);
              }
            }
          }
        }
        const effectiveDpFine = (dpInst.lateFine || 0) + newlyAccruedDpFine;
        const unpaidDpFine = Math.max(0, effectiveDpFine - (dpInst.lateFinePaid || 0) - (dpInst.lateFineRebate || 0));
        const netDpFine = Math.max(0, unpaidDpFine - Number(lateFineRebate || 0));
        const maxDpAllowed = unpaidDpPrincipal + netDpFine;

        if (Number(amountPaid) > maxDpAllowed && maxDpAllowed > 0) {
          throw ApiError.badRequest(
            `Cannot collect ₹${Number(amountPaid).toLocaleString('en-IN')}. The maximum remaining downpayment due is ₹${maxDpAllowed.toLocaleString('en-IN')}. Downpayment collections cannot exceed downpayment balance or spill into EMI installments.`
          );
        }
      }

      const updatedInstallments = [];
      let totalPrincipalPaid = 0;
      let totalLateFinePaid = 0;

      for (const instId of targetInstIds) {
        if (remainingPaid <= 0 && remainingRebate <= 0) break;
        const installment = await PlotInstallment.findById(instId).session(session);
        if (!installment) continue;

        // Strict non-spill guard: Downpayment collections must never touch EMI installments (> 0)
        if (isDownpaymentCollection && installment.installmentNumber > 0 && booking.scheme !== 'FULL_PAYMENT') {
          break;
        }
        // Strict non-spill guard: EMI collections must never touch downpayment installment (0)
        if (!isDownpaymentCollection && installment.installmentNumber === 0) {
          continue;
        }

        // Calculate late fine (applicable to both downpayment and EMIs when past due + grace period)
        let newlyAccruedFine = 0;
        if (installment.dueDate) {
          const due = new Date(installment.dueDate);
          const dDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
          const d2 = new Date(paymentDate.getFullYear(), paymentDate.getMonth(), paymentDate.getDate());
          const daysPastDue = Math.floor((d2 - dDue) / (1000 * 60 * 60 * 24));

          const effectiveGrace = (installment.installmentNumber === 0 || booking.scheme === 'FULL_PAYMENT') ? dpGracePeriod : emiGracePeriod;

          if (daysPastDue > effectiveGrace) {
            const unpaidPrincipal = Math.max(0, installment.dueAmount - (installment.paidAmount || 0));
            if (!installment.paidDate || !installment.paidAmount) {
              newlyAccruedFine = Math.round(unpaidPrincipal * dailyRateMultiplier * daysPastDue);
            } else {
              const lastPaid = new Date(installment.paidDate);
              const dLastPaid = new Date(lastPaid.getFullYear(), lastPaid.getMonth(), lastPaid.getDate());
              const d1 = dLastPaid > dDue ? dLastPaid : dDue;
              const diffDays = Math.max(0, Math.floor((d2 - d1) / (1000 * 60 * 60 * 24)));
              if (diffDays > 0) {
                newlyAccruedFine = Math.round(unpaidPrincipal * dailyRateMultiplier * diffDays);
              }
            }
          }
        }
        const effectiveFine = (installment.lateFine || 0) + newlyAccruedFine;
        installment.lateFine = effectiveFine;

        // 1. Distribute rebate first to the unpaid fine
        const unpaidFineBeforeRebate = Math.max(0, effectiveFine - (installment.lateFinePaid || 0) - (installment.lateFineRebate || 0));
        const fineRebateThisTime = Math.min(unpaidFineBeforeRebate, remainingRebate);
        installment.lateFineRebate = (installment.lateFineRebate || 0) + fineRebateThisTime;
        remainingRebate -= fineRebateThisTime;

        // 2. Distribute payment: FIRST to remaining late fine
        const unpaidFineAfterRebate = Math.max(0, effectiveFine - (installment.lateFinePaid || 0) - (installment.lateFineRebate || 0));
        const finePaidThisTime = Math.min(unpaidFineAfterRebate, remainingPaid);
        installment.lateFinePaid += finePaidThisTime;
        totalLateFinePaid += finePaidThisTime;
        remainingPaid -= finePaidThisTime;

        // 3. Distribute payment: SECOND to remaining principal
        const unpaidPrincipal = Math.max(0, installment.dueAmount - installment.paidAmount);
        const principalPaidThisTime = Math.min(unpaidPrincipal, remainingPaid);
        installment.paidAmount += principalPaidThisTime;
        remainingPaid -= principalPaidThisTime;
        totalPrincipalPaid += principalPaidThisTime;

        updatedInstallments.push(installment);
      }

      // Scheme 1: For FULL_PAYMENT, if we pay the principal and there is a reversed commission, set it to 'active'
      if (booking.scheme === 'FULL_PAYMENT' && totalPrincipalPaid > 0) {
        await PlotSponsorCommission.updateMany(
          { bookingId: booking._id, status: 'reversed' },
          { $set: { status: 'active' } }
        ).session(session);
      }

      // Determine receipt type: DOWNPAYMENT, FULL_PAYMENT, or INSTALLMENT
      let resolvedReceiptType = 'INSTALLMENT';
      if (booking.scheme === 'FULL_PAYMENT') {
        resolvedReceiptType = 'FULL_PAYMENT';
      } else if (isDownpaymentCollection) {
        resolvedReceiptType = 'DOWNPAYMENT';
      }

      // Non-cash collections require admin approval before realizing into ledger
      const initialStatus = isCash ? 'APPROVED' : 'PENDING';

      // Resolve branch for the receipt from the collecting user
      let receiptBranchId = null;
      if (processedBy) {
        const collectingUser = await User.findById(processedBy).session(session);
        if (collectingUser?.branchIds && collectingUser.branchIds.length > 0) {
          receiptBranchId = collectingUser.branchIds[0];
        } else if (collectingUser?.employeeId) {
          const emp = await Employee.findById(collectingUser.employeeId).session(session);
          if (emp?.branchId) receiptBranchId = emp.branchId;
        }
      }
      if (!receiptBranchId) {
        const defaultBranch = await Branch.findOne().session(session);
        if (defaultBranch) receiptBranchId = defaultBranch._id;
      }

      // Create Receipt
      const receipt = new PlotReceipt({
        receiptNumber,
        receiptType: resolvedReceiptType,
        bookingId: booking._id,
        branchId: receiptBranchId,
        ledgerId: resolvedLedgerId,
        amount: Number(amountPaid),
        lateFinePaid: isCash ? totalLateFinePaid : 0,
        lateFineRebate: Number(lateFineRebate),
        paymentMode,
        transactionReference,
        bankName: !isCash ? (bankDetails?.bankName || '') : '',
        bankBranch: !isCash ? (bankDetails?.bankBranch || '') : '',
        accountNumber: !isCash ? (bankDetails?.accountNumber || '') : '',
        accountHolderName: !isCash ? (bankDetails?.accountHolderName || '') : '',
        ifscCode: !isCash ? (bankDetails?.ifscCode || '') : '',
        remarks,
        status: initialStatus,
        createdBy: processedBy || undefined,
        approvedBy: isCash ? processedBy : undefined,
        approvedAt: isCash ? (customDate ? paymentDate : new Date()) : undefined,
      });
      if (customDate) {
        receipt.createdAt = paymentDate;
      }
      await receipt.save({ session });

      // If approved (e.g. cash collection), immediately record CREDIT entry in Treasury / Cash Ledger
      if (isCash && resolvedLedgerId) {
        await accountingService.recordLedgerEntry({
          ledgerId: resolvedLedgerId,
          date: customDate ? paymentDate : new Date(),
          type: 'CREDIT',
          amount: Number(amountPaid),
          source: 'receipt',
          referenceId: receipt._id,
          remarks: `Collection Receipt #${receiptNumber} - Booking #${booking.bookingNumber || ''} (${resolvedReceiptType})`
        }, session);
      }

      // Rebuild entire ledger state for 100% accuracy (only processes APPROVED receipts)
      await this.rebuildBookingInstallmentsState(booking._id, session);

      // Log event
      await new PlotAuditLog({
        action: isCash ? 'COLLECT_INSTALLMENTS' : 'SUBMIT_PENDING_COLLECTION',
        modelName: 'PlotReceipt',
        documentId: receipt._id,
        userId: processedBy,
        details: { amountPaid, receiptNumber, paymentMode, status: initialStatus },
      }).save({ session });

      await session.commitTransaction();
      return { booking, receipt };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // Edit Receipt details
  async updateReceipt(receiptId, updateData, userOrId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const receipt = await PlotReceipt.findById(receiptId).session(session);
      if (!receipt) throw ApiError.notFound('Receipt not found');

      const processedBy = userOrId?._id || userOrId?.id || userOrId;

      if (userOrId && typeof userOrId === 'object' && userOrId.role) {
        const userRole = userOrId.role;
        const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
        const isBranchManager = userRole === 'manager';
        const userId = (userOrId._id || userOrId.id)?.toString();

        if (!isGlobalAdmin) {
          if (isBranchManager) {
            const managerBranchIds = (userOrId.branchIds || []).map(b => b.toString());
            const receiptBranch = receipt.branchId?._id?.toString() || receipt.branchId?.toString();
            if (!managerBranchIds.includes(receiptBranch)) {
              throw ApiError.forbidden('Permission denied: Receipt belongs to another branch');
            }
          } else {
            const creatorId = receipt.createdBy?._id?.toString() || receipt.createdBy?.toString();
            if (creatorId !== userId) {
              throw ApiError.forbidden('Permission denied: You can only modify your own generated receipts');
            }
          }
        }
      }

      const booking = await PlotBooking.findById(receipt.bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');

      const oldMode = receipt.paymentMode;
      const oldRef = receipt.transactionReference;
      const oldAmount = receipt.amount;
      const newAmount = updateData.amount !== undefined ? Number(updateData.amount) : oldAmount;
      const newRebate = updateData.lateFineRebate !== undefined ? Number(updateData.lateFineRebate) : (receipt.lateFineRebate || 0);

      if (newAmount !== oldAmount) {
        const lockedCommission = await PlotSponsorCommission.findOne({
          receiptId: receipt._id,
          closingId: { $ne: null },
        }).session(session);
        if (lockedCommission) {
          throw ApiError.badRequest(
            'Cannot change receipt amount: Commission for this receipt is already locked in a Monthly Payout Closing.'
          );
        }
      }

      // 1. Update receipt and payment fields
      receipt.paymentMode = updateData.paymentMode || receipt.paymentMode;
      receipt.transactionReference = updateData.transactionReference !== undefined ? updateData.transactionReference : receipt.transactionReference;
      if (updateData.bankName !== undefined) receipt.bankName = updateData.bankName;
      if (updateData.bankBranch !== undefined) receipt.bankBranch = updateData.bankBranch;
      if (updateData.accountNumber !== undefined) receipt.accountNumber = updateData.accountNumber;
      if (updateData.accountHolderName !== undefined) receipt.accountHolderName = updateData.accountHolderName;
      if (updateData.ifscCode !== undefined) receipt.ifscCode = updateData.ifscCode;
      receipt.remarks = updateData.remarks !== undefined ? updateData.remarks : receipt.remarks;
      receipt.amount = newAmount;
      receipt.lateFineRebate = newRebate;
      if (updateData.createdAt) receipt.createdAt = new Date(updateData.createdAt);
      await receipt.save({ session });

      const payment = await PlotPayment.findOne({
        bookingId: receipt.bookingId,
        amount: oldAmount,
        paymentMode: oldMode,
        transactionReference: oldRef,
      }).session(session);
      if (payment) {
        payment.paymentMode = receipt.paymentMode;
        payment.transactionReference = receipt.transactionReference;
        payment.remarks = receipt.remarks;
        payment.amount = newAmount;
        if (updateData.createdAt) {
          payment.paymentDate = new Date(updateData.createdAt);
          payment.createdAt = new Date(updateData.createdAt);
        }
        await payment.save({ session });
      }

      // 2. Re-allocate payment amount to the installments
      const installments = await PlotInstallment.find({ receiptNumber: receipt.receiptNumber })
        .sort({ installmentNumber: 1 })
        .session(session);

      // Revert contributions to booking outstanding balance first
      let totalPrincipalReverted = 0;
      for (const inst of installments) {
        totalPrincipalReverted += inst.paidAmount;
      }
      booking.remainingAmount += totalPrincipalReverted;

      // Clean existing sponsor commission and reset installments state first
      for (const inst of installments) {
        await PlotSponsorCommission.deleteMany({ bookingId: booking._id, installmentId: inst._id }).session(session);
        inst.paidAmount = 0;
        inst.lateFine = 0;
        inst.lateFinePaid = 0;
        inst.lateFineRebate = 0;
        inst.status = 'PENDING';
        inst.paymentMode = null;
        inst.paidDate = null;
      }

      const paymentDate = updateData.createdAt ? new Date(updateData.createdAt) : new Date(receipt.createdAt);

      let remainingPaid = newAmount;
      let remainingRebate = newRebate;
      let totalPrincipalPaid = 0;
      let totalLateFinePaid = 0;

      for (const inst of installments) {
        if (remainingPaid <= 0 && remainingRebate <= 0) {
          await inst.save({ session });
          continue;
        }

        const effectiveFine = inst.lateFine || 0;

        // 1. Distribute rebate first to the unpaid fine
        const unpaidFineBeforeRebate = Math.max(0, effectiveFine - (inst.lateFinePaid || 0) - (inst.lateFineRebate || 0));
        const fineRebateThisTime = Math.min(unpaidFineBeforeRebate, remainingRebate);
        inst.lateFineRebate = (inst.lateFineRebate || 0) + fineRebateThisTime;
        remainingRebate -= fineRebateThisTime;

        // 2. Distribute payment: FIRST to principal, then to remaining late fine
        const unpaidPrincipal = Math.max(0, inst.dueAmount - inst.paidAmount);
        const principalPaidThisTime = Math.min(unpaidPrincipal, remainingPaid);
        inst.paidAmount += principalPaidThisTime;
        remainingPaid -= principalPaidThisTime;
        totalPrincipalPaid += principalPaidThisTime;

        const unpaidFineAfterRebate = Math.max(0, effectiveFine - (inst.lateFinePaid || 0) - (inst.lateFineRebate || 0));
        const finePaidThisTime = Math.min(unpaidFineAfterRebate, remainingPaid);
        inst.lateFinePaid += finePaidThisTime;
        totalLateFinePaid += finePaidThisTime;
        remainingPaid -= finePaidThisTime;

        inst.paidDate = paymentDate;
        inst.paymentMode = receipt.paymentMode;
        inst.receiptNumber = receipt.receiptNumber;
        inst.status = (inst.paidAmount >= inst.dueAmount && (inst.lateFinePaid + (inst.lateFineRebate || 0)) >= inst.lateFine) ? 'PAID' : 'PARTIAL';
        await inst.save({ session });
      }

      // Recalculate remaining balance on booking dynamically
      await this.recalculateBookingBalance(booking._id, session);

      // Re-sync sponsor commissions accurately with locked rate matrix & hierarchy
      await plotDeveloperService.syncBookingSponsorCommissions(booking._id, session);

      // Save lateFinePaid to receipt
      receipt.lateFinePaid = totalLateFinePaid;
      await receipt.save({ session });

      // Sync Treasury Bank/Cash Ledger Entry if receipt is approved and amount/date changed
      if (receipt.status === 'APPROVED' && (newAmount !== oldAmount || updateData.createdAt)) {
        const treasuryEntry = await Entry.findOne({
          source: 'receipt',
          referenceId: receipt._id,
          status: 'active',
        }).session(session);
        if (treasuryEntry) {
          await accountingService.updateLedgerEntry(
            treasuryEntry._id,
            {
              credit: newAmount,
              ...(updateData.createdAt ? { date: new Date(updateData.createdAt) } : {}),
            },
            session
          );
        }
      }

      // Rebuild entire ledger state for 100% accuracy
      await this.rebuildBookingInstallmentsState(receipt.bookingId, session);

      // Log event
      await new PlotAuditLog({
        action: 'UPDATE_RECEIPT',
        modelName: 'PlotReceipt',
        documentId: receipt._id,
        userId: processedBy,
        details: { oldMode, newMode: receipt.paymentMode, oldAmount, newAmount },
      }).save({ session });

      await session.commitTransaction();
      return receipt;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // Delete/Reverse Receipt
  async deleteReceipt(receiptId, userOrId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const receipt = await PlotReceipt.findById(receiptId).session(session);
      if (!receipt) throw ApiError.notFound('Receipt not found');

      const processedBy = userOrId?._id || userOrId?.id || userOrId;

      if (userOrId && typeof userOrId === 'object' && userOrId.role) {
        const userRole = userOrId.role;
        const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
        const isBranchManager = userRole === 'manager';
        const userId = (userOrId._id || userOrId.id)?.toString();

        if (!isGlobalAdmin) {
          if (isBranchManager) {
            const managerBranchIds = (userOrId.branchIds || []).map(b => b.toString());
            const receiptBranch = receipt.branchId?._id?.toString() || receipt.branchId?.toString();
            if (!managerBranchIds.includes(receiptBranch)) {
              throw ApiError.forbidden('Permission denied: Receipt belongs to another branch');
            }
          } else {
            const creatorId = receipt.createdBy?._id?.toString() || receipt.createdBy?.toString();
            if (creatorId !== userId) {
              throw ApiError.forbidden('Permission denied: You can only delete your own generated receipts');
            }
          }
        }
      }

      const booking = await PlotBooking.findById(receipt.bookingId).session(session);
      if (!booking) throw ApiError.notFound('Booking not found');

      // Prevent deleting a receipt whose commission is already locked in a Monthly Payout Closing
      const lockedCommission = await PlotSponsorCommission.findOne({
        receiptId: receipt._id,
        closingId: { $ne: null },
      }).session(session);
      if (lockedCommission) {
        throw ApiError.badRequest(
          'Cannot delete receipt: Commission for this receipt is already locked in a Monthly Payout Closing.'
        );
      }

      // 1. Delete corresponding PlotPayment record (single match to avoid deleting duplicate-amount cash rows)
      await PlotPayment.findOneAndDelete({
        bookingId: receipt.bookingId,
        amount: receipt.amount,
        paymentMode: receipt.paymentMode,
        transactionReference: receipt.transactionReference,
      })
        .sort({ createdAt: -1 })
        .session(session);

      // 2. Clean up any ledger entries for this deleted receipt (treasury, sponsor commission, branch override)
      const existingEntries = await Entry.find({
        source: { $in: ['commission_fixed', 'commission_branch', 'receipt'] },
        referenceId: receipt._id,
      }).session(session);
      for (const e of existingEntries) {
        await accountingService.deleteLedgerEntry(e._id, session);
      }
      await PlotSponsorCommission.deleteMany({ receiptId: receipt._id }).session(session);

      // 3. Delete the receipt document itself
      await receipt.deleteOne({ session });

      // 4. Rebuild the entire installment ledger, balance, and commission state from remaining active receipts
      await this.rebuildBookingInstallmentsState(booking._id, session);

      // For FULL_PAYMENT, reverse any PlotSponsorCommission for this booking if no receipts left
      if (booking.scheme === 'FULL_PAYMENT') {
        const remainingCount = await PlotReceipt.countDocuments({ bookingId: booking._id }).session(session);
        if (remainingCount === 0) {
          await PlotSponsorCommission.updateMany(
            { bookingId: booking._id },
            { $set: { status: 'reversed' } }
          ).session(session);
        }
      }

      // Log event
      await new PlotAuditLog({
        action: 'DELETE_RECEIPT',
        modelName: 'PlotReceipt',
        documentId: receiptId,
        userId: processedBy,
        details: { receiptNumber: receipt.receiptNumber, amount: receipt.amount },
      }).save({ session });

      await session.commitTransaction();
      return { success: true };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // Approve Pending Collection Receipt (Admin Action)
  async approveReceipt(receiptId, userOrId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const receipt = await PlotReceipt.findById(receiptId).session(session);
      if (!receipt) throw ApiError.notFound('Receipt not found');
      if (receipt.status === 'APPROVED') {
        throw ApiError.badRequest('Receipt is already approved');
      }

      const adminUserId = userOrId?._id || userOrId?.id || userOrId;

      if (userOrId && typeof userOrId === 'object' && userOrId.role) {
        const userRole = userOrId.role;
        const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
        const isBranchManager = userRole === 'manager';

        if (!isGlobalAdmin) {
          if (isBranchManager) {
            const managerBranchIds = (userOrId.branchIds || []).map(b => b.toString());
            const receiptBranch = receipt.branchId?._id?.toString() || receipt.branchId?.toString();
            if (!managerBranchIds.includes(receiptBranch)) {
              throw ApiError.forbidden('Permission denied: Receipt belongs to another branch');
            }
          } else {
            throw ApiError.forbidden('Permission denied: Only branch managers or administrators can approve receipts');
          }
        }
      }

      receipt.status = 'APPROVED';
      receipt.approvedBy = adminUserId;
      receipt.approvedAt = new Date();
      receipt.rejectionReason = '';

      // Realize collection into ledger
      let targetLedgerId = receipt.ledgerId;
      if (!targetLedgerId) {
        const defaultBank = await Ledger.findOne({ ledgerType: 'bank', status: 'active' }).session(session);
        if (defaultBank) {
          targetLedgerId = defaultBank._id;
          receipt.ledgerId = defaultBank._id;
        }
      }

      if (targetLedgerId) {
        const existingBankEntry = await Entry.findOne({
          ledgerId: targetLedgerId,
          referenceId: receipt._id,
          source: 'receipt',
          status: 'active'
        }).session(session);

        if (!existingBankEntry) {
          await accountingService.recordLedgerEntry({
            ledgerId: targetLedgerId,
            date: receipt.createdAt || new Date(),
            type: 'CREDIT',
            amount: Number(receipt.amount),
            source: 'receipt',
            referenceId: receipt._id,
            remarks: `Collection Receipt #${receipt.receiptNumber} (${receipt.receiptType})`
          }, session);
        }
      }

      await receipt.save({ session });

      // Rebuild ledger and sync commissions with approved receipt included
      await this.rebuildBookingInstallmentsState(receipt.bookingId, session);

      // Audit log
      await new PlotAuditLog({
        action: 'APPROVE_RECEIPT',
        modelName: 'PlotReceipt',
        documentId: receipt._id,
        userId: adminUserId,
        details: { receiptNumber: receipt.receiptNumber, amount: receipt.amount, paymentMode: receipt.paymentMode },
      }).save({ session });

      await session.commitTransaction();
      return receipt;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  // Reject Pending Collection Receipt (Admin Action)
  async rejectReceipt(receiptId, rejectionReason, userOrId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const receipt = await PlotReceipt.findById(receiptId).session(session);
      if (!receipt) throw ApiError.notFound('Receipt not found');
      if (receipt.status === 'REJECTED') {
        throw ApiError.badRequest('Receipt is already rejected');
      }

      const adminUserId = userOrId?._id || userOrId?.id || userOrId;

      if (userOrId && typeof userOrId === 'object' && userOrId.role) {
        const userRole = userOrId.role;
        const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
        const isBranchManager = userRole === 'manager';

        if (!isGlobalAdmin) {
          if (isBranchManager) {
            const managerBranchIds = (userOrId.branchIds || []).map(b => b.toString());
            const receiptBranch = receipt.branchId?._id?.toString() || receipt.branchId?.toString();
            if (!managerBranchIds.includes(receiptBranch)) {
              throw ApiError.forbidden('Permission denied: Receipt belongs to another branch');
            }
          } else {
            throw ApiError.forbidden('Permission denied: Only branch managers or administrators can reject receipts');
          }
        }
      }

      receipt.status = 'REJECTED';
      receipt.rejectionReason = rejectionReason || 'Rejected by Admin';
      receipt.approvedBy = adminUserId;
      receipt.approvedAt = new Date();
      await receipt.save({ session });

      // Clean up any ledger entries (treasury, sponsor commission, branch override) and commissions created for this receipt
      const existingEntries = await Entry.find({
        source: { $in: ['receipt', 'commission_fixed', 'commission_branch'] },
        referenceId: receipt._id,
      }).session(session);
      for (const e of existingEntries) {
        await accountingService.deleteLedgerEntry(e._id, session);
      }
      await PlotSponsorCommission.deleteMany({ receiptId: receipt._id }).session(session);

      // Rebuild ledger and re-sync commissions to completely revert effects
      await this.rebuildBookingInstallmentsState(receipt.bookingId, session);


      // Audit log
      await new PlotAuditLog({
        action: 'REJECT_RECEIPT',
        modelName: 'PlotReceipt',
        documentId: receipt._id,
        userId: adminUserId,
        details: { receiptNumber: receipt.receiptNumber, amount: receipt.amount, rejectionReason },
      }).save({ session });

      await session.commitTransaction();
      return receipt;
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async getInstallments(bookingId) {
    await this.rebuildBookingInstallmentsState(bookingId);
    return PlotInstallment.find({ bookingId }).sort({ installmentNumber: 1 });
  }

  async getPayoutSchedules(bookingId) {
    return PlotPayoutSchedule.find({ bookingId }).sort({ weekNumber: 1 });
  }

  async getReceipts(filters = {}, user = null) {
    const query = {};
    if (filters.bookingId) query.bookingId = filters.bookingId;
    if (filters.receiptType) query.receiptType = filters.receiptType;

    // Role-based visibility scoping:
    if (user) {
      const userRole = user.role;
      const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
      const isBranchManager = userRole === 'manager';
      const userId = user._id || user.id;

      if (isGlobalAdmin) {
        // Global admins/superadmins can see all receipts, with optional branchId filter from query
        if (filters.branchId && filters.branchId !== 'all') {
          query.branchId = filters.branchId;
        }
      } else if (isBranchManager) {
        // Branch Manager: See all receipts generated within their assigned branch(es)
        if (Array.isArray(user.branchIds) && user.branchIds.length > 0) {
          query.branchId = { $in: user.branchIds };
        } else {
          query.createdBy = userId;
        }
      } else {
        // Cashier, Accountant, Operator, Sales, Staff:
        // STRICTLY see ONLY receipts generated by their own user ID!
        query.createdBy = userId;
      }
    }

    if (user) {
      const { getUserTransactionPermissions } = require('../../utils/transactionPermission');
      const { canViewCash, canViewBank } = await getUserTransactionPermissions(user);
      if (!canViewCash && canViewBank) {
        query.paymentMode = { $ne: 'CASH' };
      } else if (canViewCash && !canViewBank) {
        query.paymentMode = 'CASH';
      } else if (!canViewCash && !canViewBank) {
        query._id = null;
      }
    }

    if (filters.startDate || filters.endDate) {
      query.createdAt = {};
      if (filters.startDate) query.createdAt.$gte = new Date(filters.startDate);
      if (filters.endDate) {
        const eDate = new Date(filters.endDate);
        eDate.setHours(23, 59, 59, 999);
        query.createdAt.$lte = eDate;
      }
    }

    const page = parseInt(filters.page) || 1;
    const limit = parseInt(filters.limit) || 20;
    const skip = (page - 1) * limit;

    const [receipts, total] = await Promise.all([
      PlotReceipt.find(query)
        .populate('branchId', 'name branchCode')
        .populate('createdBy', 'name email role')
        .populate('ledgerId', 'name ledgerType bankName accountNumber ifscCode branchName accountType')
        .populate({
          path: 'bookingId',
          populate: [
            { path: 'customerId', select: 'name customerId mobile address' },
            { path: 'plotId', populate: { path: 'seriesId' } },
            { path: 'plotIds', populate: { path: 'seriesId' } }
          ],
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      PlotReceipt.countDocuments(query),
    ]);

    return {
      receipts,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async getReceiptById(id, user = null) {
    let receipt = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      receipt = await PlotReceipt.findById(id)
        .populate('branchId', 'name branchCode')
        .populate('createdBy', 'name email role')
        .populate('ledgerId', 'name ledgerType bankName accountNumber ifscCode branchName accountType')
        .populate({
          path: 'bookingId',
          populate: [
            { path: 'customerId', select: 'name customerId mobile address email fatherOrHusbandName relationType guardianName' },
            { path: 'sponsorId', select: 'name customerId' },
            { path: 'plotId', populate: { path: 'seriesId' } },
            { path: 'plotIds', populate: { path: 'seriesId' } }
          ],
        });
    } else if (typeof id === 'string') {
      const cleanId = id.replace(/^RO-/, '');
      receipt = await PlotReceipt.findOne({
        $or: [
          { receiptNumber: id },
          { receiptNumber: cleanId },
          { receiptNumber: `RO-${cleanId}` },
        ],
      })
        .populate('branchId', 'name branchCode')
        .populate('createdBy', 'name email role')
        .populate('ledgerId', 'name ledgerType bankName accountNumber ifscCode branchName accountType')
        .populate({
          path: 'bookingId',
          populate: [
            { path: 'customerId', select: 'name customerId mobile address email fatherOrHusbandName relationType guardianName' },
            { path: 'sponsorId', select: 'name customerId' },
            { path: 'plotId', populate: { path: 'seriesId' } },
            { path: 'plotIds', populate: { path: 'seriesId' } },
          ],
        });
    }

    if (!receipt) {
      // Check if this is a product collection receipt
      const plotProductService = require('./plotProduct.service');
      try {
        return await plotProductService.getProductReceiptById(id, user);
      } catch (err) {
        if (!receipt) throw ApiError.notFound('Receipt not found');
      }
    }

    if (user) {
      const userRole = user.role;
      const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
      const isBranchManager = userRole === 'manager';
      const userId = (user._id || user.id)?.toString();

      if (!isGlobalAdmin) {
        if (isBranchManager) {
          const managerBranchIds = (user.branchIds || []).map(b => b.toString());
          const receiptBranch = receipt.branchId?._id?.toString() || receipt.branchId?.toString();
          if (!managerBranchIds.includes(receiptBranch)) {
            throw ApiError.forbidden('Permission denied: Receipt belongs to another branch');
          }
        } else {
          const creatorId = receipt.createdBy?._id?.toString() || receipt.createdBy?.toString();
          if (creatorId !== userId) {
            throw ApiError.forbidden('Permission denied: You can only view your own generated receipts');
          }
        }
      }
    }

    const receiptObj = receipt.toObject();

    if (receipt.bookingId) {
      const allReceipts = await PlotReceipt.find({ bookingId: receipt.bookingId._id })
        .sort({ createdAt: 1, _id: 1 });

      const netPlotCost = (receipt.bookingId.plotValue || 0) - (receipt.bookingId.discount || 0);
      let cumulativePrincipalPaid = 0;
      let cumulativeDownpaymentPaid = 0;

      for (const r of allReceipts) {
        const principalPaid = (r.amount || 0) - (r.lateFinePaid || 0);
        cumulativePrincipalPaid += principalPaid;
        if (r.receiptType === 'DOWNPAYMENT' || r.receiptType === 'BOOKING') {
          cumulativeDownpaymentPaid += principalPaid;
        }
        if (r._id.toString() === receipt._id.toString()) {
          break;
        }
      }

      // Check downpayment installment if exists
      const dpInstallment = await PlotInstallment.findOne({
        bookingId: receipt.bookingId._id,
        installmentNumber: 0,
      });

      const targetDpAmount = dpInstallment
        ? (dpInstallment.dueAmount || 0)
        : (receipt.bookingId.downpaymentAmount !== undefined ? receipt.bookingId.downpaymentAmount : (receipt.bookingId.bookingAmount || 0));

      receiptObj.asOfRemainingAmount = Math.max(0, netPlotCost - cumulativePrincipalPaid);
      receiptObj.totalDownpaymentAmount = targetDpAmount;
      receiptObj.asOfRemainingDownpayment = Math.max(0, targetDpAmount - cumulativeDownpaymentPaid);
    }

    return receiptObj;
  }
}

module.exports = new PlotCollectionService();
