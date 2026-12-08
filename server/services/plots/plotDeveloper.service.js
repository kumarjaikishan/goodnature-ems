const mongoose = require('mongoose');
const User = require('../../models/user');
const PlotCustomer = require('../../models/PlotCustomer');
const PlotBooking = require('../../models/PlotBooking');
const PlotProductBooking = require('../../models/PlotProductBooking');
const PlotReceipt = require('../../models/PlotReceipt');
const PlotSponsorCommission = require('../../models/PlotSponsorCommission');
const PlotPayoutVoucher = require('../../models/PlotPayoutVoucher');
const InvestmentCommission = require('../../models/InvestmentCommission');
const Ledger = require('../../models/ledger');
const Entry = require('../../models/entry');
const accountingService = require('../accountingService');
const CommissionPolicyConfig = require('../../models/CommissionPolicyConfig');
const InvestmentSchemeConfig = require('../../models/InvestmentSchemeConfig');
const Counter = require('../../models/Counter');
const Branch = require('../../models/branch');
const PlotClosing = require('../../models/PlotClosing');
const ApiError = require('../../utils/apiError');
const plotConfigService = require('./plotConfig.service');

class PlotDeveloperService {
  async _resolveBranchPartnerFromHierarchy(sponsorDoc, session = null) {
    if (!sponsorDoc) return null;
    const isBRP = (u) => Boolean(u && (u.isBranchPartner || u.sponsorCode?.startsWith('BRP-') || u.sponsorCode?.startsWith('BR-')));
    if (isBRP(sponsorDoc)) return sponsorDoc._id;
    if (sponsorDoc.sponsorId) {
      const q1 = User.findById(sponsorDoc.sponsorId).select('_id sponsorId isBranchPartner sponsorCode');
      if (session) q1.session(session);
      const parentBp = await q1;
      if (parentBp) {
        if (isBRP(parentBp)) return parentBp._id;
        if (parentBp.sponsorId) {
          const q2 = User.findById(parentBp.sponsorId).select('_id isBranchPartner sponsorCode');
          if (session) q2.session(session);
          const grandParent = await q2;
          if (isBRP(grandParent)) return grandParent._id;
        }
      }
    }
    return null;
  }

  // ── SPONSOR PERIOD BUSINESS VOLUME CALCULATOR ──────────────────
  async getSponsorPeriodVolume(sponsorId, date = new Date(), isTeam = false, session = null) {
    if (!sponsorId) return 0;
    const d = new Date(date);
    const startOfMonth = new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999));

    let sponsorIds = [new mongoose.Types.ObjectId(sponsorId.toString())];
    if (isTeam) {
      const subQuery = User.find({
        role: 'sponsor',
        sponsorId: sponsorId,
      }).select('_id');
      if (session) subQuery.session(session);
      const subSponsors = await subQuery.lean();
      sponsorIds = [...sponsorIds, ...subSponsors.map(s => s._id)];
    }

    const bookingQuery = PlotBooking.find({
      sponsorId: { $in: sponsorIds },
      status: { $ne: 'CANCELLED' }
    }).select('_id');
    if (session) bookingQuery.session(session);
    const bookings = await bookingQuery.lean();

    let total = 0;

    if (bookings.length > 0) {
      const bookingIds = bookings.map(b => b._id);
      const receiptQuery = PlotReceipt.find({
        bookingId: { $in: bookingIds },
        createdAt: { $gte: startOfMonth, $lte: endOfMonth },
        status: { $ne: 'CANCELLED' }
      }).select('amount lateFinePaid');
      if (session) receiptQuery.session(session);
      const receipts = await receiptQuery.lean();

      total += receipts.reduce((acc, r) => {
        const principal = Math.max(0, Number(r.amount || 0) - Number(r.lateFinePaid || 0));
        return acc + principal;
      }, 0);
    }

    // Also include PlotProductBooking collections in volume
    const prdQuery = PlotProductBooking.find({
      sponsorId: { $in: sponsorIds },
      status: { $ne: 'CANCELLED' }
    }).select('downPayment bookingDate collections createdAt');
    if (session) prdQuery.session(session);
    const prdBookings = await prdQuery.lean();

    for (const pb of prdBookings) {
      if (pb.downPayment > 0) {
        const dpDate = new Date(pb.bookingDate || pb.createdAt);
        if (dpDate >= startOfMonth && dpDate <= endOfMonth) {
          total += Number(pb.downPayment);
        }
      }
      if (Array.isArray(pb.collections)) {
        for (const col of pb.collections) {
          const colDate = new Date(col.paymentDate || col.createdAt);
          if (colDate >= startOfMonth && colDate <= endOfMonth) {
            const principal = Number(col.principalPaid || col.amountPaid || 0);
            total += principal;
          }
        }
      }
    }

    return Math.round(total * 100) / 100;

  }

  // ── SPONSOR COMMISSION SYNCHRONIZATION ENGINE ────────────────────
  async syncBookingSponsorCommissions(bookingId, session = null) {
    if (!bookingId) return;
    const query = PlotBooking.findById(bookingId);
    if (session) query.session(session);
    const booking = await query;
    if (!booking) return;

    // Cancelled bookings preserve their commission and reversal audit history
    if (booking.status === 'CANCELLED') {
      return;
    }

    if (!booking.sponsorId || booking.status === 'HOLD') {
      const delQuery = PlotSponsorCommission.deleteMany({ bookingId: booking._id });
      if (session) delQuery.session(session);
      await delQuery;

      const receiptsForBkQuery = PlotReceipt.find({ bookingId: booking._id }).select('_id');
      if (session) receiptsForBkQuery.session(session);
      const receiptsForBk = await receiptsForBkQuery;
      const rcIds = receiptsForBk.map(r => r._id);
      if (rcIds.length > 0) {
        const orphanQuery = Entry.find({
          source: { $in: ['commission_fixed', 'commission_branch'] },
          referenceId: { $in: rcIds }
        });
        if (session) orphanQuery.session(session);
        const orphanEntries = await orphanQuery;
        for (const e of orphanEntries) {
          await accountingService.deleteLedgerEntry(e._id, session);
        }
      }
      return;
    }

    const sponsorQuery = User.findById(booking.sponsorId);
    if (session) sponsorQuery.session(session);
    const sponsorDoc = await sponsorQuery;
    if (!sponsorDoc) return;

    // Fetch all approved receipts for this booking
    const receiptQuery = PlotReceipt.find({ bookingId: booking._id, status: { $ne: 'REJECTED' } }).sort({ createdAt: 1 });
    if (session) receiptQuery.session(session);
    const receipts = await receiptQuery;

    const validReceiptIdSet = new Set(receipts.map(r => r._id.toString()));
    const validEntryIds = new Set();
    const trackedReceiptIds = [];
    receipts.forEach(r => trackedReceiptIds.push(r._id));

    // Find existing commissions for this booking
    const existingQuery = PlotSponsorCommission.find({ bookingId: booking._id });
    if (session) existingQuery.session(session);
    const existingComms = await existingQuery;

    // Purge only orphaned commissions whose receipt was deleted or rejected
    for (const c of existingComms) {
      if (c.receiptId) {
        trackedReceiptIds.push(c.receiptId);
        if (!validReceiptIdSet.has(c.receiptId.toString())) {
          if (c.ledgerEntryId) {
            try {
              await accountingService.deleteLedgerEntry(c.ledgerEntryId, session);
            } catch (err) {
              console.warn('Failed deleting ledger entry during commission sync:', err.message);
            }
          }
          const delDoc = PlotSponsorCommission.deleteOne({ _id: c._id });
          if (session) delDoc.session(session);
          await delDoc;
        }
      }
    }

    // Map remaining valid commissions by receiptId
    const activeExistingComms = existingComms.filter(c => c.receiptId && validReceiptIdSet.has(c.receiptId.toString()));
    const commsByReceiptId = new Map();
    const closingTagMap = {};
    for (const c of activeExistingComms) {
      const rIdStr = c.receiptId.toString();
      if (!commsByReceiptId.has(rIdStr)) {
        commsByReceiptId.set(rIdStr, []);
      }
      commsByReceiptId.get(rIdStr).push(c);

      if (c.closingId || c.extraClosingId) {
        const entityIdStr = (c.sponsorId || c.branchId || '').toString();
        const key = `${rIdStr}_${entityIdStr}_${c.commissionRole}`;
        closingTagMap[key] = {
          closingId: c.closingId || null,
          extraClosingId: c.extraClosingId || null,
          incentivePercent: c.incentivePercent || 0,
          incentiveAmount: c.incentiveAmount || 0,
          extraIncentivePercent: c.extraIncentivePercent || 0,
          extraIncentiveAmount: c.extraIncentiveAmount || 0,
          slabLabel: c.slabLabel || ''
        };
      }
    }

    // Load Active Plot Policy (Dynamic from database)
    const policyConfig = await plotConfigService.getCommissionPolicy('PLOT_SALE');

    // Fetch active InvestmentSchemeConfig to dynamically match tenure slabs (BA, BP, Branch Partner)
    let schemeConfig = null;

    for (const receipt of receipts) {
      const collectionPrincipal = Math.max(0, Number(receipt.amount || 0) - Number(receipt.lateFinePaid || 0));
      if (collectionPrincipal <= 0) continue;

      const receiptDate = receipt.createdAt ? new Date(receipt.createdAt) : new Date();

      const receiptTypeFormatted = (
        receipt.receiptType === 'DOWNPAYMENT' ||
        receipt.receiptType === 'FULL_PAYMENT' ||
        receipt.receiptType === 'BOOKING'
      )
        ? 'Downpayment'
        : receipt.receiptType === 'INSTALLMENT'
        ? 'EMI'
        : (receipt.receiptType || 'Collection');

      const colAmtFormatted = collectionPrincipal.toLocaleString('en-IN');

      const existingReceiptComms = commsByReceiptId.get(receipt._id.toString()) || [];

      // ── IMMUTABILITY: PRESERVE HISTORICAL COMMISSIONS FOR ALREADY BILLED RECEIPTS ──
      if (existingReceiptComms.length > 0) {
        for (const c of existingReceiptComms) {
          if (c.ledgerEntryId) {
            validEntryIds.add(c.ledgerEntryId.toString());
          }

          // If collection principal was adjusted on the receipt, recalculate using the LOCKED rate on this commission
          if (Number(c.collectionAmount) !== collectionPrincipal) {
            const lockedFixedPct = Number(c.fixedPercent || 0);
            const newFixedAmt = Math.round(collectionPrincipal * (lockedFixedPct / 100) * 100) / 100;
            const incAmt = Number(c.incentiveAmount || 0);
            const newTotalAmt = Math.round((newFixedAmt + incAmt) * 100) / 100;

            c.collectionAmount = collectionPrincipal;
            c.plotValue = collectionPrincipal;
            c.fixedAmount = newFixedAmt;
            c.amount = newTotalAmt;
            if (session) await c.save({ session });
            else await c.save();

            if (c.ledgerEntryId) {
              await accountingService.updateLedgerEntry(c.ledgerEntryId, {
                credit: newFixedAmt
              }, session);
            }
          }

          // ── REALIZATION: Credit sponsor ledger if receipt is approved but ledgerEntryId is missing (e.g. approved bank/online receipt) ──
          if (!c.ledgerEntryId && receipt.status === 'APPROVED' && Number(c.fixedAmount || c.amount || 0) > 0) {
            const fixedAmt = Number(c.fixedAmount || c.amount);
            const targetLedgerSponsorId = c.sponsorId;
            const targetBranchId = c.branchId;
            const isBranchRole = c.commissionRole === 'BRANCH_OVERRIDE';
            const source = isBranchRole ? 'commission_branch' : 'commission_fixed';
            let remarks = '';

            if (c.commissionRole === 'DIRECT_DEVELOPER') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | ${receiptTypeFormatted} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;
            } else if (c.commissionRole === 'PROMOTER') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | ${receiptTypeFormatted} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;
            } else if (c.commissionRole === 'DEVELOPER_OVERRIDE') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | ${receiptTypeFormatted} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''} | BA: ${sponsorDoc.name}`;
            } else if (c.commissionRole === 'BRANCH_OVERRIDE') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | Plot Sale (${receiptTypeFormatted}) | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;
            }

            const sponsorLedger = targetBranchId
              ? await Ledger.findOne({ branchId: targetBranchId }).session(session)
              : await Ledger.findOne({ sponsorId: targetLedgerSponsorId }).session(session);

            let existingEntry = sponsorLedger ? await Entry.findOne({
              ledgerId: sponsorLedger._id,
              referenceId: receipt._id,
              source,
              status: 'active'
            }).session(session) : null;

            if (existingEntry) {
              if (existingEntry.credit !== fixedAmt || existingEntry.particular !== remarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
                await accountingService.updateLedgerEntry(existingEntry._id, {
                  credit: fixedAmt,
                  particular: remarks,
                  date: receiptDate
                }, session);
              }
              c.ledgerEntryId = existingEntry._id;
            } else {
              const entry = await accountingService.recordLedgerEntry({
                branchId: targetBranchId || null,
                sponsorId: targetLedgerSponsorId || null,
                date: receiptDate,
                type: 'CREDIT',
                amount: fixedAmt,
                source,
                referenceId: receipt._id,
                remarks
              }, session);
              c.ledgerEntryId = entry._id;
            }

            if (c.ledgerEntryId) {
              validEntryIds.add(c.ledgerEntryId.toString());
            }
            if (session) await c.save({ session });
            else await c.save();
          }
        }
        // If this receipt is missing a BRANCH_OVERRIDE commission, let it create the branch override below
        const hasBranchOverride = existingReceiptComms.some(c => c.commissionRole === 'BRANCH_OVERRIDE');
        if (hasBranchOverride) {
          continue;
        }
      }

      // ── NEW RECEIPT: CALCULATE USING CURRENT ACTIVE SCHEME CONFIG ──
      if (!schemeConfig) {
        try {
          schemeConfig = await InvestmentSchemeConfig.findOne({ status: 'active' });
          if (!schemeConfig) {
            schemeConfig = await InvestmentSchemeConfig.findOne().sort({ createdAt: -1 });
          }
        } catch (err) {
          console.error('Error fetching InvestmentSchemeConfig in syncBookingSponsorCommissions:', err);
        }
      }

      const bookingTenure = Number(booking.tenureMonths) || 0;
      let matchedSlab = null;
      if (schemeConfig && Array.isArray(schemeConfig.slabs) && schemeConfig.slabs.length > 0) {
        if (booking.planName) {
          matchedSlab = schemeConfig.slabs.find(s => s.planName === booking.planName);
        }
        if (!matchedSlab) {
          matchedSlab = schemeConfig.slabs.find(s => Number(s.tenureMonths) === bookingTenure);
        }
        if (!matchedSlab) {
          const sorted = [...schemeConfig.slabs].sort((a, b) => Number(a.tenureMonths) - Number(b.tenureMonths));
          matchedSlab = sorted.find(s => Number(s.tenureMonths) >= bookingTenure) || sorted[sorted.length - 1];
        }
      }

      // Check whether this deposit is Downpayment or regular monthly EMI
      const isReceiptDownpayment =
        receipt.receiptType === 'DOWNPAYMENT' ||
        receipt.receiptType === 'BOOKING' ||
        receipt.receiptType === 'FULL_PAYMENT' ||
        booking.scheme === 'FULL_PAYMENT' ||
        booking.paymentType === 'FULL_PAYMENT' ||
        booking.paymentType === 'ONE_TIME';

      // ── PERMANENT RATE LOCK: ALWAYS PRIORITIZE THE BOOKING'S LOCKED RATES ──
      // This guarantees that even if scheme matrix rates change 3-4 months later, 
      // or a customer deposits 2 years later, the booking uses its original locked rates!
      let slabBaPct;
      let slabBpPct;
      let slabBranchPct;

      if (isReceiptDownpayment) {
        slabBaPct = booking.downpaymentPromoterCommissionPercent !== undefined && booking.downpaymentPromoterCommissionPercent !== null
          ? Number(booking.downpaymentPromoterCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.fdPromoterCommissionPercent ?? matchedSlab.rdPromoterCommissionPercent ?? 5.0) : Number(booking.promoterCommissionPercent ?? 5.0));

        slabBpPct = booking.downpaymentBpCommissionPercent !== undefined && booking.downpaymentBpCommissionPercent !== null
          ? Number(booking.downpaymentBpCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.bpFdCommissionPercent ?? matchedSlab.bpRdCommissionPercent ?? 1.0) : Number(booking.bpCommissionPercent ?? (booking.developerCommissionPercent ?? 1.0)));

        slabBranchPct = booking.downpaymentBranchCommissionPercent !== undefined && booking.downpaymentBranchCommissionPercent !== null
          ? Number(booking.downpaymentBranchCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.branchFdCommissionPercent ?? matchedSlab.branchRdCommissionPercent ?? 0.5) : Number(booking.branchCommissionPercent ?? 0.5));
      } else {
        slabBaPct = booking.emiPromoterCommissionPercent !== undefined && booking.emiPromoterCommissionPercent !== null
          ? Number(booking.emiPromoterCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.rdPromoterCommissionPercent ?? 4.0) : Number(booking.promoterCommissionPercent ?? 4.0));

        slabBpPct = booking.emiBpCommissionPercent !== undefined && booking.emiBpCommissionPercent !== null
          ? Number(booking.emiBpCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.bpRdCommissionPercent ?? 1.0) : Number(booking.bpCommissionPercent ?? (booking.developerCommissionPercent ?? 1.0)));

        slabBranchPct = booking.emiBranchCommissionPercent !== undefined && booking.emiBranchCommissionPercent !== null
          ? Number(booking.emiBranchCommissionPercent)
          : (matchedSlab ? Number(matchedSlab.branchRdCommissionPercent ?? 0.5) : Number(booking.branchCommissionPercent ?? 0.5));
      }

      const baFixedPct = slabBaPct;
      const bpFixedPct = slabBpPct;
      const branchFixedPct = slabBranchPct;
      const combinedFixedPct = +(baFixedPct + bpFixedPct).toFixed(3);
      const paymentCategory = isReceiptDownpayment ? 'Downpayment' : 'EMI';
      const receiptTypeLabel = paymentCategory === receiptTypeFormatted
        ? paymentCategory
        : `${paymentCategory} (${receiptTypeFormatted})`;

      const alreadyHasBa = existingReceiptComms.some(c => c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER');
      const alreadyHasBp = existingReceiptComms.some(c => c.commissionRole === 'DEVELOPER_OVERRIDE');

      if (!sponsorDoc.sponsorId) {
        // ── BUSINESS PARTNER DIRECT SALE ───────────────────────────────
        // Fixed: BA + BP combined instant commission
        const fixedAmt = Math.round(collectionPrincipal * (combinedFixedPct / 100) * 100) / 100;

        const key = `${receipt._id.toString()}_${sponsorDoc._id.toString()}_DIRECT_DEVELOPER`;
        const closedInfo = closingTagMap[key] || null;

        const incentivePct = closedInfo ? closedInfo.incentivePercent : 0;
        const incentiveAmt = closedInfo ? closedInfo.incentiveAmount : 0;
        const totalPct = +(combinedFixedPct + incentivePct).toFixed(3);
        const totalAmt = Math.round((fixedAmt + incentiveAmt) * 100) / 100;

        // Idempotent instant ledger posting
        let ledgerEntryId = null;
        const directRemarks = `F.Comm (${combinedFixedPct}%) on ₹${colAmtFormatted} | ${receiptTypeLabel} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;
        if (fixedAmt > 0 && receipt.status !== 'PENDING') {
          const sponsorLedger = await Ledger.findOne({ sponsorId: sponsorDoc._id }).session(session);
          let existingEntry = sponsorLedger ? await Entry.findOne({
            ledgerId: sponsorLedger._id,
            referenceId: receipt._id,
            source: 'commission_fixed',
            status: 'active'
          }).session(session) : null;

          if (existingEntry) {
            if (existingEntry.credit !== fixedAmt || existingEntry.particular !== directRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingEntry._id, {
                credit: fixedAmt,
                particular: directRemarks,
                date: receiptDate
              }, session);
            }
            ledgerEntryId = existingEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: sponsorDoc._id,
              date: receiptDate,
              type: 'CREDIT',
              amount: fixedAmt,
              source: 'commission_fixed',
              referenceId: receipt._id,
              remarks: directRemarks
            }, session);
            ledgerEntryId = entry._id;
          }
          if (ledgerEntryId) validEntryIds.add(ledgerEntryId.toString());
        }

        if (!alreadyHasBa) {
          const commDoc = new PlotSponsorCommission({
            bookingId: booking._id,
            receiptId: receipt._id,
            sponsorId: sponsorDoc._id,
            customerId: booking.customerId,
            collectionAmount: collectionPrincipal,
            plotValue: collectionPrincipal,
            amount: totalAmt,
            commissionPercent: totalPct,
            commissionRole: 'DIRECT_DEVELOPER',
            fixedPercent: combinedFixedPct,
            incentivePercent: incentivePct,
            fixedAmount: fixedAmt,
            incentiveAmount: incentiveAmt,
            businessType: 'PLOT_SALE',
            periodVolume: 0,
            slabLabel: closedInfo
              ? closedInfo.slabLabel
              : booking.planName
              ? `${booking.planName} (${combinedFixedPct}% Direct Partner ${paymentCategory})`
              : `Plot Sale Fixed ${combinedFixedPct}% (Direct Partner ${paymentCategory})`,
            tierTenureMonths: Number(booking.tenureMonths) || 0,
            status: 'active',
            closingId: closedInfo ? closedInfo.closingId : null,
            extraClosingId: closedInfo ? closedInfo.extraClosingId : null,
            extraIncentivePercent: closedInfo ? closedInfo.extraIncentivePercent : 0,
            extraIncentiveAmount: closedInfo ? closedInfo.extraIncentiveAmount : 0,
            ledgerEntryId,
            createdAt: receiptDate,
          });
          if (session) await commDoc.save({ session });
          else await commDoc.save();
        }
      } else {
        // ── BUSINESS ASSOCIATE + PARENT PARTNER ──
        if (!alreadyHasBa) {
          // 1. Business Associate Commission
          const baFixedAmt = Math.round(collectionPrincipal * (baFixedPct / 100) * 100) / 100;

          const promoterKey = `${receipt._id.toString()}_${sponsorDoc._id.toString()}_PROMOTER`;
          const baClosedInfo = closingTagMap[promoterKey] || null;

        const baIncentivePct = baClosedInfo ? baClosedInfo.incentivePercent : 0;
        const baIncentiveAmt = baClosedInfo ? baClosedInfo.incentiveAmount : 0;
        const baTotalPct = +(baFixedPct + baIncentivePct).toFixed(3);
        const baTotalAmt = Math.round((baFixedAmt + baIncentiveAmt) * 100) / 100;

        let baLedgerEntryId = null;
        const baRemarks = `F.Comm (${baFixedPct}%) on ₹${colAmtFormatted} | ${receiptTypeLabel} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;
        if (baFixedAmt > 0 && receipt.status !== 'PENDING') {
          const baLedger = await Ledger.findOne({ sponsorId: sponsorDoc._id }).session(session);
          let existingEntry = baLedger ? await Entry.findOne({
            ledgerId: baLedger._id,
            referenceId: receipt._id,
            source: 'commission_fixed',
            status: 'active'
          }).session(session) : null;

          if (existingEntry) {
            if (existingEntry.credit !== baFixedAmt || existingEntry.particular !== baRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingEntry._id, {
                credit: baFixedAmt,
                particular: baRemarks,
                date: receiptDate
              }, session);
            }
            baLedgerEntryId = existingEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: sponsorDoc._id,
              date: receiptDate,
              type: 'CREDIT',
              amount: baFixedAmt,
              source: 'commission_fixed',
              referenceId: receipt._id,
              remarks: baRemarks
            }, session);
            baLedgerEntryId = entry._id;
          }
          if (baLedgerEntryId) validEntryIds.add(baLedgerEntryId.toString());
        }

        const subCommission = new PlotSponsorCommission({
          bookingId: booking._id,
          receiptId: receipt._id,
          sponsorId: sponsorDoc._id,
          customerId: booking.customerId,
          collectionAmount: collectionPrincipal,
          plotValue: collectionPrincipal,
          amount: baTotalAmt,
          commissionPercent: baTotalPct,
          commissionRole: 'PROMOTER',
          fixedPercent: baFixedPct,
          incentivePercent: baIncentivePct,
          fixedAmount: baFixedAmt,
          incentiveAmount: baIncentiveAmt,
          businessType: 'PLOT_SALE',
          periodVolume: 0,
          slabLabel: baClosedInfo
            ? baClosedInfo.slabLabel
            : booking.planName
            ? `${booking.planName} (${baFixedPct}% Business Associate ${paymentCategory})`
            : `Plot Sale Fixed ${baFixedPct}% (Business Associate ${paymentCategory})`,
          tierTenureMonths: Number(booking.tenureMonths) || 0,
          status: 'active',
          closingId: baClosedInfo ? baClosedInfo.closingId : null,
          extraClosingId: baClosedInfo ? baClosedInfo.extraClosingId : null,
          extraIncentivePercent: baClosedInfo ? baClosedInfo.extraIncentivePercent : 0,
          extraIncentiveAmount: baClosedInfo ? baClosedInfo.extraIncentiveAmount : 0,
            ledgerEntryId: baLedgerEntryId,
            createdAt: receiptDate,
          });
          if (session) await subCommission.save({ session });
          else await subCommission.save();
        }

        // 2. Parent Partner Developer Override
        const parentDevId = sponsorDoc.sponsorId._id || sponsorDoc.sponsorId;
        if (parentDevId && !alreadyHasBp) {
          const bpFixedAmt = Math.round(collectionPrincipal * (bpFixedPct / 100) * 100) / 100;

          const devKey = `${receipt._id.toString()}_${parentDevId.toString()}_DEVELOPER_OVERRIDE`;
          const bpClosedInfo = closingTagMap[devKey] || null;

          const bpIncentivePct = bpClosedInfo ? bpClosedInfo.incentivePercent : 0;
          const bpIncentiveAmt = bpClosedInfo ? bpClosedInfo.incentiveAmount : 0;
          const bpTotalPct = +(bpFixedPct + bpIncentivePct).toFixed(3);
          const bpTotalAmt = Math.round((bpFixedAmt + bpIncentiveAmt) * 100) / 100;

          let bpLedgerEntryId = null;
          const bpRemarks = `F.Comm (${bpFixedPct}%) on ₹${colAmtFormatted} | ${receiptTypeLabel} | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''} | BA: ${sponsorDoc.name}`;
          if (bpFixedAmt > 0 && receipt.status !== 'PENDING') {
            const bpLedger = await Ledger.findOne({ sponsorId: parentDevId }).session(session);
            let existingEntry = bpLedger ? await Entry.findOne({
              ledgerId: bpLedger._id,
              referenceId: receipt._id,
              source: 'commission_fixed',
              status: 'active'
            }).session(session) : null;

            if (existingEntry) {
              if (existingEntry.credit !== bpFixedAmt || existingEntry.particular !== bpRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
                await accountingService.updateLedgerEntry(existingEntry._id, {
                  credit: bpFixedAmt,
                  particular: bpRemarks,
                  date: receiptDate
                }, session);
              }
              bpLedgerEntryId = existingEntry._id;
            } else {
              const entry = await accountingService.recordLedgerEntry({
                sponsorId: parentDevId,
                date: receiptDate,
                type: 'CREDIT',
                amount: bpFixedAmt,
                source: 'commission_fixed',
                referenceId: receipt._id,
                remarks: bpRemarks
              }, session);
              bpLedgerEntryId = entry._id;
            }
            if (bpLedgerEntryId) validEntryIds.add(bpLedgerEntryId.toString());
          }

          const devCommission = new PlotSponsorCommission({
            bookingId: booking._id,
            receiptId: receipt._id,
            sponsorId: parentDevId,
            customerId: booking.customerId,
            collectionAmount: collectionPrincipal,
            plotValue: collectionPrincipal,
            amount: bpTotalAmt,
            commissionPercent: bpTotalPct,
            commissionRole: 'DEVELOPER_OVERRIDE',
            fixedPercent: bpFixedPct,
            incentivePercent: bpIncentivePct,
            fixedAmount: bpFixedAmt,
            incentiveAmount: bpIncentiveAmt,
            businessType: 'PLOT_SALE',
            periodVolume: 0,
            slabLabel: bpClosedInfo
              ? bpClosedInfo.slabLabel
              : booking.planName
              ? `${booking.planName} (${bpFixedPct}% Business Partner ${paymentCategory})`
              : `Plot Sale Fixed ${bpFixedPct}% (Business Partner ${paymentCategory})`,
            tierTenureMonths: Number(booking.tenureMonths) || 0,
            status: 'active',
            closingId: bpClosedInfo ? bpClosedInfo.closingId : null,
            extraClosingId: bpClosedInfo ? bpClosedInfo.extraClosingId : null,
            extraIncentivePercent: bpClosedInfo ? bpClosedInfo.extraIncentivePercent : 0,
            extraIncentiveAmount: bpClosedInfo ? bpClosedInfo.extraIncentiveAmount : 0,
            ledgerEntryId: bpLedgerEntryId,
            createdAt: receiptDate,
          });
          if (session) await devCommission.save({ session });
          else await devCommission.save();
        }
      }

      // ── 3. BRANCH PARTNER COMMISSION OVERRIDE ──
      let targetBranchId = booking.branchId;
      if (!targetBranchId && sponsorDoc.branchIds && sponsorDoc.branchIds.length > 0) {
        targetBranchId = sponsorDoc.branchIds[0];
      }
      if (!targetBranchId && sponsorDoc.sponsorId) {
        const parentSp = await User.findById(sponsorDoc.sponsorId).select('branchIds').session(session);
        if (parentSp?.branchIds && parentSp.branchIds.length > 0) {
          targetBranchId = parentSp.branchIds[0];
        }
      }
      if (!targetBranchId) {
        const defB = await Branch.findOne({}).session(session);
        if (defB) targetBranchId = defB._id;
      }

      // Resolve Branch Partner through live 3-tier hierarchy first: BA -> BP -> BRP
      let targetBranchPartnerId = await this._resolveBranchPartnerFromHierarchy(sponsorDoc, session);
      if (!targetBranchPartnerId) {
        targetBranchPartnerId = booking.branchPartnerId || null;
      }
      // Fallback: If still null, check branch's designated branch partners
      if (targetBranchId && !targetBranchPartnerId) {
        const bDoc = await Branch.findById(targetBranchId).select('branchPartnerId branchPartnerIds').session(session);
        if (bDoc?.branchPartnerId) targetBranchPartnerId = bDoc.branchPartnerId;
        else if (bDoc?.branchPartnerIds?.length > 0) targetBranchPartnerId = bDoc.branchPartnerIds[0];
      }
      if (targetBranchPartnerId && String(booking.branchPartnerId || '') !== String(targetBranchPartnerId)) {
        booking.branchPartnerId = targetBranchPartnerId;
        if (session) await booking.save({ session });
        else await booking.save();
      }

      if (targetBranchPartnerId || targetBranchId) {
        const branchFixedAmt = Math.round(collectionPrincipal * (branchFixedPct / 100) * 100) / 100;
        let branchLedgerEntryId = null;
        const branchRemarks = `F.Comm (${branchFixedPct}%) on ₹${colAmtFormatted} | Plot Sale (${receiptTypeFormatted}) | Receipt #${receipt.receiptNumber || ''} | Booking #${booking.bookingNumber || ''}`;

        if (branchFixedAmt > 0 && receipt.status !== 'PENDING') {
          // Priority to Branch Partner's personal sponsor ledger!
          const branchPartnerLedger = targetBranchPartnerId
            ? await Ledger.findOne({ sponsorId: targetBranchPartnerId }).session(session)
            : await Ledger.findOne({ branchId: targetBranchId }).session(session);

          let existingBranchEntry = branchPartnerLedger ? await Entry.findOne({
            ledgerId: branchPartnerLedger._id,
            referenceId: receipt._id,
            source: 'commission_branch',
            status: 'active'
          }).session(session) : null;

          if (existingBranchEntry) {
            if (existingBranchEntry.credit !== branchFixedAmt || existingBranchEntry.particular !== branchRemarks || (existingBranchEntry.date && new Date(existingBranchEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingBranchEntry._id, {
                credit: branchFixedAmt,
                particular: branchRemarks,
                date: receiptDate
              }, session);
            }
            branchLedgerEntryId = existingBranchEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: targetBranchPartnerId || null,
              branchId: targetBranchPartnerId ? null : (targetBranchId || null),
              date: receiptDate,
              type: 'CREDIT',
              amount: branchFixedAmt,
              source: 'commission_branch',
              referenceId: receipt._id,
              remarks: branchRemarks
            }, session);
            branchLedgerEntryId = entry._id;
          }
          if (branchLedgerEntryId) validEntryIds.add(branchLedgerEntryId.toString());
        }

        const branchCommission = new PlotSponsorCommission({
          bookingId: booking._id,
          receiptId: receipt._id,
          branchId: targetBranchId || null,
          sponsorId: targetBranchPartnerId || null,
          customerId: booking.customerId,
          collectionAmount: collectionPrincipal,
          plotValue: collectionPrincipal,
          amount: branchFixedAmt,
          commissionPercent: branchFixedPct,
          commissionRole: 'BRANCH_OVERRIDE',
          fixedPercent: branchFixedPct,
          incentivePercent: 0,
          fixedAmount: branchFixedAmt,
          incentiveAmount: 0,
          businessType: 'PLOT_SALE',
          periodVolume: 0,
          slabLabel: `Plot Sale Branch Override Fixed ${branchFixedPct}% (${paymentCategory})`,
          tierTenureMonths: Number(booking.tenureMonths) || 0,
          status: 'active',
          closingId: null,
          ledgerEntryId: branchLedgerEntryId,
          createdAt: receiptDate,
        });
        if (session) await branchCommission.save({ session });
        else await branchCommission.save();
      }
    }

    // Clean up any orphan commission_fixed / commission_branch entries for deleted/rejected receipts
    if (trackedReceiptIds.length > 0) {
      const orphanEntriesQuery = Entry.find({
        source: { $in: ['commission_fixed', 'commission_branch'] },
        referenceId: { $in: trackedReceiptIds }
      });
      if (session) orphanEntriesQuery.session(session);
      const orphanEntries = await orphanEntriesQuery;
      for (const e of orphanEntries) {
        if (!validEntryIds.has(e._id.toString())) {
          await accountingService.deleteLedgerEntry(e._id, session);
        }
      }
    }
  }

  // ── PRODUCT BOOKING SPONSOR COMMISSION SYNCHRONIZATION ENGINE ──
  async syncProductBookingSponsorCommissions(productBookingId, session = null) {
    if (!productBookingId) return;
    const query = PlotProductBooking.findById(productBookingId);
    if (session) query.session(session);
    const booking = await query;
    if (!booking) return;

    // Cancelled product bookings preserve their commission and reversal audit history
    if (booking.status === 'CANCELLED') {
      return;
    }

    // If no sponsor, clean up commissions and ledger entries
    if (!booking.sponsorId) {
      const delQuery = PlotSponsorCommission.deleteMany({ productBookingId: booking._id });
      if (session) delQuery.session(session);
      await delQuery;

      const orphanQuery = Entry.find({
        source: { $in: ['commission_fixed', 'commission_branch'] },
        referenceId: booking._id,
      });
      if (session) orphanQuery.session(session);
      const orphanEntries = await orphanQuery;
      for (const e of orphanEntries) {
        await accountingService.deleteLedgerEntry(e._id, session);
      }
      return;
    }

    const sponsorQuery = User.findById(booking.sponsorId);
    if (session) sponsorQuery.session(session);
    const sponsorDoc = await sponsorQuery;
    if (!sponsorDoc) return;

    // Collect all receipts / collections for this product booking
    const collectionsList = [];
    const seenReceipts = new Set();

    if (Array.isArray(booking.collections) && booking.collections.length > 0) {
      for (const col of booking.collections) {
        if (!col.receiptNumber || seenReceipts.has(col.receiptNumber)) continue;
        const isApproved = col.status ? col.status === 'APPROVED' : String(col.paymentMode).toLowerCase() === 'cash';
        if (!isApproved) continue;
        seenReceipts.add(col.receiptNumber);
        collectionsList.push({
          receiptNumber: col.receiptNumber,
          amountPaid: Number(col.amountPaid || 0),
          principalPaid: Number(col.principalPaid || col.amountPaid || 0),
          downpaymentPrincipalPaid: Number(col.downpaymentPrincipalPaid || 0),
          emiPrincipalPaid: Number(col.emiPrincipalPaid || 0),
          lateFinePaid: Number(col.lateFinePaid || 0),
          paymentDate: col.paymentDate || col.createdAt || booking.createdAt,
          receiptType: col.receiptType || (col.installmentNumbers?.includes(0) ? 'DOWNPAYMENT' : 'INSTALLMENT'),
          installmentNumbers: col.installmentNumbers || [],
        });
      }
    }

    const validReceiptNumberSet = new Set(collectionsList.map(c => c.receiptNumber));
    const validEntryIds = new Set();

    // Find existing commissions for this product booking
    const existingQuery = PlotSponsorCommission.find({ productBookingId: booking._id });
    if (session) existingQuery.session(session);
    const existingComms = await existingQuery;

    // Purge only orphaned commissions whose receiptNumber is no longer in valid collections
    for (const c of existingComms) {
      if (c.receiptNumber && !validReceiptNumberSet.has(c.receiptNumber)) {
        if (c.ledgerEntryId) {
          try {
            await accountingService.deleteLedgerEntry(c.ledgerEntryId, session);
          } catch (err) {
            console.warn('Failed deleting ledger entry during product commission sync:', err.message);
          }
        }
        const delDoc = PlotSponsorCommission.deleteOne({ _id: c._id });
        if (session) delDoc.session(session);
        await delDoc;
      }
    }

    // Map remaining active commissions by receiptNumber
    const activeExistingComms = existingComms.filter(c => c.receiptNumber && validReceiptNumberSet.has(c.receiptNumber));
    const commsByReceiptNumber = new Map();
    const closingTagMap = {};
    for (const c of activeExistingComms) {
      const rNum = c.receiptNumber;
      if (!commsByReceiptNumber.has(rNum)) {
        commsByReceiptNumber.set(rNum, []);
      }
      commsByReceiptNumber.get(rNum).push(c);

      if ((c.closingId || c.extraClosingId) && (c.receiptNumber || c._id)) {
        const entityIdStr = (c.sponsorId || c.branchId || '').toString();
        const key = `${c.receiptNumber || c._id.toString()}_${entityIdStr}_${c.commissionRole}`;
        closingTagMap[key] = {
          closingId: c.closingId || null,
          extraClosingId: c.extraClosingId || null,
          incentivePercent: c.incentivePercent || 0,
          incentiveAmount: c.incentiveAmount || 0,
          extraIncentivePercent: c.extraIncentivePercent || 0,
          extraIncentiveAmount: c.extraIncentiveAmount || 0,
          slabLabel: c.slabLabel || '',
        };
      }
    }

    // Scheme config loaded lazily only if there are new collections to calculate
    let schemeConfig = null;

    for (const col of collectionsList) {
      const collectionPrincipal = col.principalPaid > 0 ? col.principalPaid : Math.max(0, col.amountPaid - col.lateFinePaid);
      if (collectionPrincipal <= 0) continue;

      const receiptDate = col.paymentDate ? new Date(col.paymentDate) : new Date();
      const colAmtFormatted = collectionPrincipal.toLocaleString('en-IN');
      const dpPartInit = Number(col.downpaymentPrincipalPaid || 0);
      const emiPartInit = Number(col.emiPrincipalPaid || 0);
      let receiptTypeFormatted = booking.paymentType === 'FULL_PAYMENT'
        ? 'Full Payment'
        : dpPartInit > 0 && emiPartInit === 0
          ? 'Downpayment'
          : emiPartInit > 0 && dpPartInit === 0
            ? 'EMI'
            : dpPartInit > 0 && emiPartInit > 0
              ? 'Downpayment + EMI'
              : (col.receiptType || 'Collection');

      const existingColComms = commsByReceiptNumber.get(col.receiptNumber) || [];

      // ── IMMUTABILITY: PRESERVE HISTORICAL COMMISSIONS FOR ALREADY BILLED PRODUCT COLLECTIONS ──
      if (existingColComms.length > 0) {
        for (const c of existingColComms) {
          if (c.ledgerEntryId) {
            validEntryIds.add(c.ledgerEntryId.toString());
          }

          const dpPart = Number(col.downpaymentPrincipalPaid || 0);
          const emiPart = Number(col.emiPrincipalPaid || 0);

          let dpPct = 0;
          let emiPct = 0;
          if (c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER') {
            dpPct = Number(booking.downpaymentPromoterCommissionPercent ?? 5.0);
            emiPct = Number(booking.emiPromoterCommissionPercent ?? 4.0);
          } else if (c.commissionRole === 'DEVELOPER_OVERRIDE') {
            dpPct = Number(booking.downpaymentBpCommissionPercent ?? 1.0);
            emiPct = Number(booking.emiBpCommissionPercent ?? 1.0);
          } else if (c.commissionRole === 'BRANCH_OVERRIDE') {
            dpPct = Number(booking.downpaymentBranchCommissionPercent ?? 0.5);
            emiPct = Number(booking.emiBranchCommissionPercent ?? 0.5);
          } else {
            dpPct = Number(c.fixedPercent || 0);
            emiPct = Number(c.fixedPercent || 0);
          }

          let newFixedAmt = 0;
          let effectivePct = Number(c.fixedPercent || 0);
          if (dpPart > 0 || emiPart > 0) {
            newFixedAmt = Math.round((dpPart * (dpPct / 100) + emiPart * (emiPct / 100)) * 100) / 100;
            effectivePct = collectionPrincipal > 0 ? +(newFixedAmt / collectionPrincipal * 100).toFixed(3) : dpPct;
          } else {
            newFixedAmt = Math.round(collectionPrincipal * (effectivePct / 100) * 100) / 100;
          }

          if (Number(c.collectionAmount) !== collectionPrincipal || Number(c.fixedAmount) !== newFixedAmt) {
            const incAmt = Number(c.incentiveAmount || 0);
            const newTotalAmt = Math.round((newFixedAmt + incAmt) * 100) / 100;

            c.collectionAmount = collectionPrincipal;
            c.plotValue = collectionPrincipal;
            c.fixedPercent = effectivePct;
            c.fixedAmount = newFixedAmt;
            c.amount = newTotalAmt;
            if (session) await c.save({ session });
            else await c.save();

            if (c.ledgerEntryId) {
              await accountingService.updateLedgerEntry(c.ledgerEntryId, {
                credit: newFixedAmt
              }, session);
            }
          }

          // ── REALIZATION: Credit sponsor ledger for product collection if ledgerEntryId is missing ──
          if (!c.ledgerEntryId && Number(c.fixedAmount || c.amount || 0) > 0) {
            const fixedAmt = Number(c.fixedAmount || c.amount);
            const targetLedgerSponsorId = c.sponsorId;
            const targetBranchId = c.branchId;
            const isBranchRole = c.commissionRole === 'BRANCH_OVERRIDE';
            const source = isBranchRole ? 'commission_branch' : 'commission_fixed';
            let remarks = '';

            if (c.commissionRole === 'DIRECT_DEVELOPER') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;
            } else if (c.commissionRole === 'PROMOTER') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;
            } else if (c.commissionRole === 'DEVELOPER_OVERRIDE') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber} | BA: ${sponsorDoc.name}`;
            } else if (c.commissionRole === 'BRANCH_OVERRIDE') {
              remarks = `F.Comm (${c.fixedPercent}%) on ₹${colAmtFormatted} | Investment (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;
            }

            const sponsorLedger = targetBranchId
              ? await Ledger.findOne({ branchId: targetBranchId }).session(session)
              : await Ledger.findOne({ sponsorId: targetLedgerSponsorId }).session(session);

            let existingEntry = sponsorLedger ? await Entry.findOne({
              ledgerId: sponsorLedger._id,
              referenceId: booking._id,
              particular: { $regex: col.receiptNumber },
              source,
              status: 'active'
            }).session(session) : null;

            if (existingEntry) {
              c.ledgerEntryId = existingEntry._id;
            } else {
              const entry = await accountingService.recordLedgerEntry({
                branchId: targetBranchId || null,
                sponsorId: targetLedgerSponsorId || null,
                date: receiptDate,
                type: 'CREDIT',
                amount: fixedAmt,
                source,
                referenceId: booking._id,
                remarks
              }, session);
              c.ledgerEntryId = entry._id;
            }

            if (c.ledgerEntryId) {
              validEntryIds.add(c.ledgerEntryId.toString());
            }
            if (session) await c.save({ session });
            else await c.save();
          }
        }
        continue;
      }

      // ── NEW COLLECTION: CALCULATE USING CURRENT ACTIVE SCHEME CONFIG ──
      if (!schemeConfig) {
        try {
          schemeConfig = await InvestmentSchemeConfig.findOne({ status: 'active' });
          if (!schemeConfig) {
            schemeConfig = await InvestmentSchemeConfig.findOne().sort({ createdAt: -1 });
          }
        } catch (err) {
          console.error('Error fetching InvestmentSchemeConfig for product commission:', err);
        }
      }

      // Match slab by planName first, then by tenureMonths
      const bookingTenure = Number(booking.tenureMonths) || 0;
      let matchedSlab = null;
      if (schemeConfig && Array.isArray(schemeConfig.slabs) && schemeConfig.slabs.length > 0) {
        if (booking.planName) {
          matchedSlab = schemeConfig.slabs.find((s) => s.planName === booking.planName);
        }
        if (!matchedSlab) {
          matchedSlab = schemeConfig.slabs.find((s) => Number(s.tenureMonths) === bookingTenure);
        }
        if (!matchedSlab) {
          const sortedSlabs = [...schemeConfig.slabs].sort((a, b) => Number(a.tenureMonths) - Number(b.tenureMonths));
          matchedSlab = sortedSlabs.find((s) => Number(s.tenureMonths) >= bookingTenure) || sortedSlabs[sortedSlabs.length - 1];
        }
      }

      // Calculate exact Downpayment principal vs EMI principal for this collection
      let dpPrincipal = 0;
      let emiPrincipal = 0;

      if (booking.paymentType === 'FULL_PAYMENT') {
        dpPrincipal = collectionPrincipal;
        emiPrincipal = 0;
      } else if (col.downpaymentPrincipalPaid > 0 || col.emiPrincipalPaid > 0) {
        dpPrincipal = Number(col.downpaymentPrincipalPaid || 0);
        emiPrincipal = Number(col.emiPrincipalPaid || 0);
        if (dpPrincipal + emiPrincipal < collectionPrincipal) {
          if (col.installmentNumbers?.includes(0)) dpPrincipal = collectionPrincipal - emiPrincipal;
          else emiPrincipal = collectionPrincipal - dpPrincipal;
        }
      } else if (col.receiptType === 'DOWNPAYMENT' || col.installmentNumbers?.includes(0)) {
        dpPrincipal = collectionPrincipal;
        emiPrincipal = 0;
      } else {
        dpPrincipal = 0;
        emiPrincipal = collectionPrincipal;
      }

      // ── PERMANENT RATE LOCK: ALWAYS PRIORITIZE THE PRODUCT BOOKING'S LOCKED RATES ──
      const baDpPct = booking.downpaymentPromoterCommissionPercent !== undefined && booking.downpaymentPromoterCommissionPercent !== null
        ? Number(booking.downpaymentPromoterCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.fdPromoterCommissionPercent ?? matchedSlab.rdPromoterCommissionPercent ?? 5.0) : Number(booking.promoterCommissionPercent ?? 5.0));

      const baEmiPct = booking.emiPromoterCommissionPercent !== undefined && booking.emiPromoterCommissionPercent !== null
        ? Number(booking.emiPromoterCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.rdPromoterCommissionPercent ?? 4.0) : Number(booking.promoterCommissionPercent ?? 4.0));

      const bpDpPct = booking.downpaymentBpCommissionPercent !== undefined && booking.downpaymentBpCommissionPercent !== null
        ? Number(booking.downpaymentBpCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.bpFdCommissionPercent ?? matchedSlab.bpRdCommissionPercent ?? matchedSlab.developerCommissionPercent ?? 1.0) : Number(booking.bpCommissionPercent ?? (booking.developerCommissionPercent ?? 1.0)));

      const bpEmiPct = booking.emiBpCommissionPercent !== undefined && booking.emiBpCommissionPercent !== null
        ? Number(booking.emiBpCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.bpRdCommissionPercent ?? matchedSlab.developerCommissionPercent ?? 1.0) : Number(booking.bpCommissionPercent ?? (booking.developerCommissionPercent ?? 1.0)));

      const branchDpPct = booking.downpaymentBranchCommissionPercent !== undefined && booking.downpaymentBranchCommissionPercent !== null
        ? Number(booking.downpaymentBranchCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.branchFdCommissionPercent ?? matchedSlab.branchRdCommissionPercent ?? 0.5) : Number(booking.branchCommissionPercent ?? 0.5));

      const branchEmiPct = booking.emiBranchCommissionPercent !== undefined && booking.emiBranchCommissionPercent !== null
        ? Number(booking.emiBranchCommissionPercent)
        : (matchedSlab ? Number(matchedSlab.branchRdCommissionPercent ?? 0.5) : Number(booking.branchCommissionPercent ?? 0.5));

      const baFixedAmt = Math.round((dpPrincipal * (baDpPct / 100) + emiPrincipal * (baEmiPct / 100)) * 100) / 100;
      const bpFixedAmt = Math.round((dpPrincipal * (bpDpPct / 100) + emiPrincipal * (bpEmiPct / 100)) * 100) / 100;
      const branchFixedAmt = Math.round((dpPrincipal * (branchDpPct / 100) + emiPrincipal * (branchEmiPct / 100)) * 100) / 100;

      const combinedFixedPct = collectionPrincipal > 0 ? +(baFixedAmt / collectionPrincipal * 100).toFixed(3) : baDpPct;
      const bpFixedPct = collectionPrincipal > 0 ? +(bpFixedAmt / collectionPrincipal * 100).toFixed(3) : bpDpPct;
      const branchFixedPct = collectionPrincipal > 0 ? +(branchFixedAmt / collectionPrincipal * 100).toFixed(3) : branchDpPct;
      const baFixedPct = combinedFixedPct;

      if (booking.paymentType === 'FULL_PAYMENT') receiptTypeFormatted = 'Full Payment';
      else if (dpPrincipal > 0 && emiPrincipal === 0) receiptTypeFormatted = 'Downpayment';
      else if (emiPrincipal > 0 && dpPrincipal === 0) receiptTypeFormatted = 'EMI';
      else if (dpPrincipal > 0 && emiPrincipal > 0) receiptTypeFormatted = 'Downpayment + EMI';
      else receiptTypeFormatted = 'Collection';

      if (!sponsorDoc.sponsorId) {
        // ── BUSINESS PARTNER DIRECT SALE ──
        const fixedAmt = Math.round(collectionPrincipal * (combinedFixedPct / 100) * 100) / 100;

        const key = `${col.receiptNumber}_${sponsorDoc._id.toString()}_DIRECT_DEVELOPER`;
        const closedInfo = closingTagMap[key] || null;

        const incentivePct = closedInfo ? closedInfo.incentivePercent : 0;
        const incentiveAmt = closedInfo ? closedInfo.incentiveAmount : 0;
        const totalPct = +(combinedFixedPct + incentivePct).toFixed(3);
        const totalAmt = Math.round((fixedAmt + incentiveAmt) * 100) / 100;

        let ledgerEntryId = null;
        const directRemarks = `F.Comm (${combinedFixedPct}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;
        if (fixedAmt > 0) {
          const sponsorLedger = await Ledger.findOne({ sponsorId: sponsorDoc._id }).session(session);
          let existingEntry = sponsorLedger ? await Entry.findOne({
            ledgerId: sponsorLedger._id,
            referenceId: booking._id,
            particular: { $regex: col.receiptNumber },
            source: 'commission_fixed',
            status: 'active'
          }).session(session) : null;

          if (existingEntry) {
            if (existingEntry.credit !== fixedAmt || existingEntry.particular !== directRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingEntry._id, {
                credit: fixedAmt,
                particular: directRemarks,
                date: receiptDate
              }, session);
            }
            ledgerEntryId = existingEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: sponsorDoc._id,
              date: receiptDate,
              type: 'CREDIT',
              amount: fixedAmt,
              source: 'commission_fixed',
              referenceId: booking._id,
              remarks: directRemarks
            }, session);
            ledgerEntryId = entry._id;
          }
          if (ledgerEntryId) validEntryIds.add(ledgerEntryId.toString());
        }

        const commDoc = new PlotSponsorCommission({
          productBookingId: booking._id,
          receiptNumber: col.receiptNumber,
          sponsorId: sponsorDoc._id,
          customerId: booking.customerId,
          collectionAmount: collectionPrincipal,
          plotValue: collectionPrincipal,
          amount: totalAmt,
          commissionPercent: totalPct,
          commissionRole: 'DIRECT_DEVELOPER',
          fixedPercent: combinedFixedPct,
          incentivePercent: incentivePct,
          fixedAmount: fixedAmt,
          incentiveAmount: incentiveAmt,
          businessType: 'PLOT_PRODUCT',
          periodVolume: 0,
          slabLabel: closedInfo ? closedInfo.slabLabel : `Product Collection Fixed ${combinedFixedPct}% (${bookingTenure}M Direct Partner)`,
          tierTenureMonths: Number(booking.tenureMonths) || 0,
          status: 'active',
          closingId: closedInfo ? closedInfo.closingId : null,
          extraClosingId: closedInfo ? closedInfo.extraClosingId : null,
          extraIncentivePercent: closedInfo ? closedInfo.extraIncentivePercent : 0,
          extraIncentiveAmount: closedInfo ? closedInfo.extraIncentiveAmount : 0,
          ledgerEntryId,
          createdAt: receiptDate,
        });
        if (session) await commDoc.save({ session });
        else await commDoc.save();
      } else {
        // ── BUSINESS ASSOCIATE (Fixed per tenure) + PARENT PARTNER (Fixed override) ──
        // 1. Business Associate Commission
        const baFixedAmt = Math.round(collectionPrincipal * (baFixedPct / 100) * 100) / 100;

        const promoterKey = `${col.receiptNumber}_${sponsorDoc._id.toString()}_PROMOTER`;
        const baClosedInfo = closingTagMap[promoterKey] || null;

        const baIncentivePct = baClosedInfo ? baClosedInfo.incentivePercent : 0;
        const baIncentiveAmt = baClosedInfo ? baClosedInfo.incentiveAmount : 0;
        const baTotalPct = +(baFixedPct + baIncentivePct).toFixed(3);
        const baTotalAmt = Math.round((baFixedAmt + baIncentiveAmt) * 100) / 100;

        let baLedgerEntryId = null;
        const baRemarks = `F.Comm (${baFixedPct}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;
        if (baFixedAmt > 0) {
          const baLedger = await Ledger.findOne({ sponsorId: sponsorDoc._id }).session(session);
          let existingEntry = baLedger ? await Entry.findOne({
            ledgerId: baLedger._id,
            referenceId: booking._id,
            particular: { $regex: col.receiptNumber },
            source: 'commission_fixed',
            status: 'active'
          }).session(session) : null;

          if (existingEntry) {
            if (existingEntry.credit !== baFixedAmt || existingEntry.particular !== baRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingEntry._id, {
                credit: baFixedAmt,
                particular: baRemarks,
                date: receiptDate
              }, session);
            }
            baLedgerEntryId = existingEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: sponsorDoc._id,
              date: receiptDate,
              type: 'CREDIT',
              amount: baFixedAmt,
              source: 'commission_fixed',
              referenceId: booking._id,
              remarks: baRemarks
            }, session);
            baLedgerEntryId = entry._id;
          }
          if (baLedgerEntryId) validEntryIds.add(baLedgerEntryId.toString());
        }

        const subCommission = new PlotSponsorCommission({
          productBookingId: booking._id,
          receiptNumber: col.receiptNumber,
          sponsorId: sponsorDoc._id,
          customerId: booking.customerId,
          collectionAmount: collectionPrincipal,
          plotValue: collectionPrincipal,
          amount: baTotalAmt,
          commissionPercent: baTotalPct,
          commissionRole: 'PROMOTER',
          fixedPercent: baFixedPct,
          incentivePercent: baIncentivePct,
          fixedAmount: baFixedAmt,
          incentiveAmount: baIncentiveAmt,
          businessType: 'PLOT_PRODUCT',
          periodVolume: 0,
          slabLabel: baClosedInfo ? baClosedInfo.slabLabel : `Product Collection Fixed ${baFixedPct}% (${bookingTenure}M BA)`,
          tierTenureMonths: Number(booking.tenureMonths) || 0,
          status: 'active',
          closingId: baClosedInfo ? baClosedInfo.closingId : null,
          extraClosingId: baClosedInfo ? baClosedInfo.extraClosingId : null,
          extraIncentivePercent: baClosedInfo ? baClosedInfo.extraIncentivePercent : 0,
          extraIncentiveAmount: baClosedInfo ? baClosedInfo.extraIncentiveAmount : 0,
          ledgerEntryId: baLedgerEntryId,
          createdAt: receiptDate,
        });
        if (session) await subCommission.save({ session });
        else await subCommission.save();

        // 2. Parent Partner Developer Override (Fixed Immediate)
        const parentDevId = sponsorDoc.sponsorId._id || sponsorDoc.sponsorId;
        if (parentDevId) {
          const bpFixedAmt = Math.round(collectionPrincipal * (bpFixedPct / 100) * 100) / 100;

          const devKey = `${col.receiptNumber}_${parentDevId.toString()}_DEVELOPER_OVERRIDE`;
          const bpClosedInfo = closingTagMap[devKey] || null;

          const bpIncentivePct = bpClosedInfo ? bpClosedInfo.incentivePercent : 0;
          const bpIncentiveAmt = bpClosedInfo ? bpClosedInfo.incentiveAmount : 0;
          const bpTotalPct = +(bpFixedPct + bpIncentivePct).toFixed(3);
          const bpTotalAmt = Math.round((bpFixedAmt + bpIncentiveAmt) * 100) / 100;

          let bpLedgerEntryId = null;
          const bpRemarks = `F.Comm (${bpFixedPct}%) on ₹${colAmtFormatted} | Plot Product (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber} | BA: ${sponsorDoc.name}`;
          if (bpFixedAmt > 0) {
            const bpLedger = await Ledger.findOne({ sponsorId: parentDevId }).session(session);
            let existingEntry = bpLedger ? await Entry.findOne({
              ledgerId: bpLedger._id,
              referenceId: booking._id,
              particular: { $regex: col.receiptNumber },
              source: 'commission_fixed',
              status: 'active'
            }).session(session) : null;

            if (existingEntry) {
              if (existingEntry.credit !== bpFixedAmt || existingEntry.particular !== bpRemarks || (existingEntry.date && new Date(existingEntry.date).getTime() !== new Date(receiptDate).getTime())) {
                await accountingService.updateLedgerEntry(existingEntry._id, {
                  credit: bpFixedAmt,
                  particular: bpRemarks,
                  date: receiptDate
                }, session);
              }
              bpLedgerEntryId = existingEntry._id;
            } else {
              const entry = await accountingService.recordLedgerEntry({
                sponsorId: parentDevId,
                date: receiptDate,
                type: 'CREDIT',
                amount: bpFixedAmt,
                source: 'commission_fixed',
                referenceId: booking._id,
                remarks: bpRemarks
              }, session);
              bpLedgerEntryId = entry._id;
            }
            if (bpLedgerEntryId) validEntryIds.add(bpLedgerEntryId.toString());
          }

          const devCommission = new PlotSponsorCommission({
            productBookingId: booking._id,
            receiptNumber: col.receiptNumber,
            sponsorId: parentDevId,
            customerId: booking.customerId,
            collectionAmount: collectionPrincipal,
            plotValue: collectionPrincipal,
            amount: bpTotalAmt,
            commissionPercent: bpTotalPct,
            commissionRole: 'DEVELOPER_OVERRIDE',
            fixedPercent: bpFixedPct,
            incentivePercent: bpIncentivePct,
            fixedAmount: bpFixedAmt,
            incentiveAmount: bpIncentiveAmt,
            businessType: 'PLOT_PRODUCT',
            periodVolume: 0,
            slabLabel: bpClosedInfo ? bpClosedInfo.slabLabel : `Product Collection Fixed ${bpFixedPct}% (${bookingTenure}M BP Override)`,
            tierTenureMonths: Number(booking.tenureMonths) || 0,
            status: 'active',
            closingId: bpClosedInfo ? bpClosedInfo.closingId : null,
            extraClosingId: bpClosedInfo ? bpClosedInfo.extraClosingId : null,
            extraIncentivePercent: bpClosedInfo ? bpClosedInfo.extraIncentivePercent : 0,
            extraIncentiveAmount: bpClosedInfo ? bpClosedInfo.extraIncentiveAmount : 0,
            ledgerEntryId: bpLedgerEntryId,
            createdAt: receiptDate,
          });
          if (session) await devCommission.save({ session });
          else await devCommission.save();
        }
      }

      // ── 3. BRANCH COMMISSION OVERRIDE (PRODUCT BOOKINGS) ──
      let prodBranchId = booking.branchId;
      if (!prodBranchId && sponsorDoc.branchIds && sponsorDoc.branchIds.length > 0) {
        prodBranchId = sponsorDoc.branchIds[0];
      }
      if (!prodBranchId && sponsorDoc.sponsorId) {
        const parentSp = await User.findById(sponsorDoc.sponsorId).select('branchIds').session(session);
        if (parentSp?.branchIds && parentSp.branchIds.length > 0) {
          prodBranchId = parentSp.branchIds[0];
        }
      }
      if (!prodBranchId) {
        const defB = await Branch.findOne({}).session(session);
        if (defB) prodBranchId = defB._id;
      }

      // Resolve Branch Partner through live 3-tier hierarchy first: BA -> BP -> BRP
      let targetBranchPartnerId = await this._resolveBranchPartnerFromHierarchy(sponsorDoc, session);
      if (!targetBranchPartnerId) {
        targetBranchPartnerId = booking.branchPartnerId || null;
      }
      if (prodBranchId && !targetBranchPartnerId) {
        const bDoc = await Branch.findById(prodBranchId).select('branchPartnerId branchPartnerIds').session(session);
        if (bDoc?.branchPartnerId) targetBranchPartnerId = bDoc.branchPartnerId;
        else if (bDoc?.branchPartnerIds?.length > 0) targetBranchPartnerId = bDoc.branchPartnerIds[0];
      }
      if (targetBranchPartnerId && String(booking.branchPartnerId || '') !== String(targetBranchPartnerId)) {
        booking.branchPartnerId = targetBranchPartnerId;
        if (session) await booking.save({ session });
        else await booking.save();
      }

      if (prodBranchId || targetBranchPartnerId) {
        const branchFixedAmt = Math.round(collectionPrincipal * (branchFixedPct / 100) * 100) / 100;
        let branchLedgerEntryId = null;
        const branchRemarks = `F.Comm (${branchFixedPct}%) on ₹${colAmtFormatted} | Investment (${receiptTypeFormatted}) | Receipt #${col.receiptNumber} | Booking #${booking.bookingNumber}`;

        if (branchFixedAmt > 0) {
          // Priority to Branch Partner's personal sponsor ledger!
          const branchPartnerLedger = targetBranchPartnerId
            ? await Ledger.findOne({ sponsorId: targetBranchPartnerId }).session(session)
            : await Ledger.findOne({ branchId: prodBranchId }).session(session);

          let existingBranchEntry = branchPartnerLedger ? await Entry.findOne({
            ledgerId: branchPartnerLedger._id,
            referenceId: booking._id,
            particular: { $regex: col.receiptNumber },
            source: 'commission_branch',
            status: 'active'
          }).session(session) : null;

          if (existingBranchEntry) {
            if (existingBranchEntry.credit !== branchFixedAmt || existingBranchEntry.particular !== branchRemarks || (existingBranchEntry.date && new Date(existingBranchEntry.date).getTime() !== new Date(receiptDate).getTime())) {
              await accountingService.updateLedgerEntry(existingBranchEntry._id, {
                credit: branchFixedAmt,
                particular: branchRemarks,
                date: receiptDate
              }, session);
            }
            branchLedgerEntryId = existingBranchEntry._id;
          } else {
            const entry = await accountingService.recordLedgerEntry({
              sponsorId: targetBranchPartnerId || null,
              branchId: targetBranchPartnerId ? null : (prodBranchId || null),
              date: receiptDate,
              type: 'CREDIT',
              amount: branchFixedAmt,
              source: 'commission_branch',
              referenceId: booking._id,
              remarks: branchRemarks
            }, session);
            branchLedgerEntryId = entry._id;
          }
          if (branchLedgerEntryId) validEntryIds.add(branchLedgerEntryId.toString());
        }

        const branchCommission = new PlotSponsorCommission({
          productBookingId: booking._id,
          receiptNumber: col.receiptNumber,
          branchId: prodBranchId || null,
          sponsorId: targetBranchPartnerId || null,
          customerId: booking.customerId,
          collectionAmount: collectionPrincipal,
          plotValue: collectionPrincipal,
          amount: branchFixedAmt,
          commissionPercent: branchFixedPct,
          commissionRole: 'BRANCH_OVERRIDE',
          fixedPercent: branchFixedPct,
          incentivePercent: 0,
          fixedAmount: branchFixedAmt,
          incentiveAmount: 0,
          businessType: 'PLOT_PRODUCT',
          periodVolume: 0,
          slabLabel: `Product Collection Branch Override Fixed ${branchFixedPct}% (${bookingTenure}M)`,
          tierTenureMonths: Number(booking.tenureMonths) || 0,
          status: 'active',
          closingId: null,
          ledgerEntryId: branchLedgerEntryId,
          createdAt: receiptDate,
        });
        if (session) await branchCommission.save({ session });
        else await branchCommission.save();
      }
    }

    // Clean up any orphan commission entries if collections were removed
    if (collectionsList.length > 0) {
      const orphanEntriesQuery = Entry.find({
        source: { $in: ['commission_fixed', 'commission_branch'] },
        referenceId: booking._id,
      });
      if (session) orphanEntriesQuery.session(session);
      const orphanEntries = await orphanEntriesQuery;
      for (const e of orphanEntries) {
        if (!validEntryIds.has(e._id.toString())) {
          await accountingService.deleteLedgerEntry(e._id, session);
        }
      }
    }
  }

  // ── SPONSOR PORTAL DASHBOARD ───────────────────────────────
  /**
   * Traverse User.sponsorId hierarchy downward (up to 5 levels) without branch-wide leakage.
   */
  async getHierarchySubordinateIds(rootSponsorId) {
    if (!rootSponsorId) return [];
    const visited = new Set([String(rootSponsorId)]);
    const allIds = [];
    let frontier = [rootSponsorId];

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
          allIds.push(ch._id);
          nextFrontier.push(ch._id);
        }
      }
      frontier = nextFrontier;
    }

    return allIds;
  }

  async getSponsorDashboardStats(sponsorId) {
    const sponsor = await User.findById(sponsorId)
      .populate('sponsorId', 'name sponsorCode customerId email mobile')
      .lean();
    if (!sponsor) {
      const err = new Error('Sponsor not found');
      err.status = 404;
      throw err;
    }

    // Check if this sponsor is a designated Branch Partner
    const isExplicitBRP = Boolean(sponsor.isBranchPartner) || Boolean(sponsor.sponsorCode && (sponsor.sponsorCode.startsWith('BRP-') || sponsor.sponsorCode.startsWith('BR-')));

    // Find branch where this sponsor is the designated Branch Partner
    let branchPartnerDoc = await Branch.findOne({
      $or: [
        { branchPartnerId: sponsor._id },
        { branchPartnerIds: sponsor._id }
      ]
    }).lean();

    // If explicitly marked as BRP but branch doesn't have them in branchPartnerId/branchPartnerIds yet, link with assigned branch
    if (!branchPartnerDoc && isExplicitBRP && sponsor.branchIds?.length > 0) {
      branchPartnerDoc = await Branch.findOne({ _id: { $in: sponsor.branchIds } }).lean();
    }

    const isBranchPartner = isExplicitBRP || Boolean(branchPartnerDoc);

    // Assigned branch (for display and branchName, whether BRP, BP, or BA)
    let assignedBranch = branchPartnerDoc;
    if (!assignedBranch && sponsor.branchIds?.length > 0) {
      assignedBranch = await Branch.findOne({ _id: { $in: sponsor.branchIds } }).lean();
    }

    const relevantBranchIds = [
      ...(branchPartnerDoc ? [branchPartnerDoc._id] : []),
      ...(isBranchPartner && sponsor.branchIds ? sponsor.branchIds : [])
    ].map(id => id.toString());
    const uniqueBranchIds = Array.from(new Set(relevantBranchIds));

    // 1. Fetch Subordinates / Team Network strictly by sponsor hierarchy (no cross-BRP branch leakage)
    const hierarchySubIds = await this.getHierarchySubordinateIds(sponsor._id);
    const subordinates = hierarchySubIds.length > 0
      ? await User.find({ _id: { $in: hierarchySubIds } })
          .select('_id name sponsorCode customerId mobile email createdAt profileImage isBlocked sponsorId')
          .lean()
      : [];

    const subordinateIds = subordinates.map(s => s._id);

    // Auto-sync active bookings strictly for this sponsor's own hierarchy
    const activeBookingFilter = isBranchPartner
      ? {
          status: { $in: ['ACTIVE', 'COMPLETED'] },
          $or: [
            { branchPartnerId: sponsor._id },
            { sponsorId: sponsor._id },
            { parentSponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        }
      : {
          status: { $in: ['ACTIVE', 'COMPLETED'] },
          $or: [
            { sponsorId: sponsor._id },
            { parentSponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        };

    const activeBookings = await PlotBooking.find(activeBookingFilter).select('_id').lean();

    for (const b of activeBookings) {
      await this.syncBookingSponsorCommissions(b._id);
    }

    const activeProductBookingFilter = isBranchPartner
      ? {
          status: { $in: ['ACTIVE', 'COMPLETED'] },
          $or: [
            { branchPartnerId: sponsor._id },
            { sponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        }
      : {
          status: { $in: ['ACTIVE', 'COMPLETED'] },
          $or: [
            { sponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        };

    const activeProductBookings = await PlotProductBooking.find(activeProductBookingFilter).select('_id').lean();

    for (const pb of activeProductBookings) {
      await this.syncProductBookingSponsorCommissions(pb._id);
    }

    // 2. Fetch Direct Bookings and Team Bookings strictly within this sponsor's hierarchy
    const bookingQuery = isBranchPartner
      ? {
          $or: [
            { branchPartnerId: sponsor._id },
            { sponsorId: sponsor._id },
            { parentSponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        }
      : {
          $or: [
            { sponsorId: sponsor._id },
            { parentSponsorId: sponsor._id },
            ...(subordinateIds.length > 0 ? [{ sponsorId: { $in: subordinateIds } }] : [])
          ]
        };

    const allRelevantBookings = await PlotBooking.find(bookingQuery)
      .populate('customerId', 'name customerId customerCode mobile email')
      .populate('plotId', 'plotNumber plotSize plotType seriesId')
      .populate('sponsorId', 'name sponsorCode customerId mobile')
      .sort({ createdAt: -1 })
      .lean();

    let directBookingsCount = 0;
    let teamBookingsCount = 0;
    let directPlotValue = 0;
    let teamPlotValue = 0;
    let activeBookingsCount = 0;
    let completedBookingsCount = 0;

    const recentBookings = [];

    allRelevantBookings.forEach((b, idx) => {
      const isDirect = String(b.sponsorId?._id || b.sponsorId) === String(sponsor._id);
      const val = Number(b.netValue || b.plotValue || 0);

      if (isDirect) {
        directBookingsCount++;
        directPlotValue += val;
      } else {
        teamBookingsCount++;
        teamPlotValue += val;
      }

      if (b.status === 'ACTIVE') activeBookingsCount++;
      if (b.status === 'COMPLETED') completedBookingsCount++;

      if (idx < 5) {
        recentBookings.push({
          _id: b._id,
          bookingNumber: b.bookingNumber,
          bookingDate: b.bookingDate || b.createdAt,
          customerName: b.customerId?.name || 'Unknown',
          customerMobile: b.customerId?.mobile || '',
          plotNumber: b.plotId?.plotNumber || '-',
          plotSize: b.plotId?.plotSize || 0,
          plotValue: b.plotValue,
          netValue: b.netValue,
          status: b.status,
          isDirect,
          sponsorName: b.sponsorId?.name || 'Self',
          sponsorCode: b.sponsorId?.sponsorCode || ''
        });
      }
    });

    // 3. Commissions Breakdown & Financial Stats
    const commissions = await PlotSponsorCommission.find({
      sponsorId: sponsor._id,
      status: 'active'
    })
      .populate('customerId', 'name customerId customerCode')
      .populate('closingId', 'closingName closingNumber startDate endDate')
      .populate('receiptId', 'receiptNumber amount paymentMode transactionReference createdAt receiptType')
      .populate({
        path: 'bookingId',
        select: 'bookingNumber plotId',
        populate: { path: 'plotId', select: 'plotNumber' }
      })
      .sort({ createdAt: -1 })
      .lean();

    let totalCommissionEarned = 0;
    let directCommissionEarned = 0;
    let teamCommissionEarned = 0;
    let totalCollectionVolume = 0;
    let closedCommission = 0;
    let unclosedCommission = 0;
    let fixedCommissionEarned = 0;
    let incentiveEarned = 0;

    const monthlyTrendsMap = {};
    const recentCommissions = [];

    commissions.forEach((c, idx) => {
      const colAmt = Number(c.collectionAmount || 0);
      const earnAmt = Number(c.amount || 0);
      const isDirect = c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER';
      const fAmt = Number(c.fixedAmount || 0) || Math.round(earnAmt * (c.fixedPercent && c.commissionPercent ? (c.fixedPercent / c.commissionPercent) : 0.7));
      const iAmt = Number(c.incentiveAmount || 0) || Math.max(0, earnAmt - fAmt);

      totalCollectionVolume += colAmt;
      totalCommissionEarned += earnAmt;
      fixedCommissionEarned += fAmt;
      incentiveEarned += iAmt;

      if (isDirect) {
        directCommissionEarned += earnAmt;
      } else {
        teamCommissionEarned += earnAmt;
      }

      if (c.closingId) {
        closedCommission += earnAmt;
      } else {
        unclosedCommission += earnAmt;
      }

      // Group by Month for Charts/Trends
      const d = new Date(c.receiptId?.createdAt || c.createdAt);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!monthlyTrendsMap[monthKey]) {
        monthlyTrendsMap[monthKey] = {
          month: monthKey,
          label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
          collection: 0,
          commission: 0,
          count: 0
        };
      }
      monthlyTrendsMap[monthKey].collection += colAmt;
      monthlyTrendsMap[monthKey].commission += earnAmt;
      monthlyTrendsMap[monthKey].count++;

      if (idx < 6) {
        recentCommissions.push({
          _id: c._id,
          date: c.receiptId?.createdAt || c.createdAt,
          receiptNumber: c.receiptId?.receiptNumber || '-',
          bookingNumber: c.bookingId?.bookingNumber || '-',
          plotNumber: c.bookingId?.plotId?.plotNumber || '-',
          customerName: c.customerId?.name || '-',
          collectionAmount: colAmt,
          commissionPercent: c.commissionPercent,
          fixedPercent: c.fixedPercent || 0,
          incentivePercent: c.incentivePercent || 0,
          slabLabel: c.slabLabel || '',
          commissionEarned: earnAmt,
          commissionRole: c.commissionRole,
          isClosed: Boolean(c.closingId),
          closingNumber: c.closingId?.closingNumber || null
        });
      }
    });

    // 4. Payout Vouchers and Running Balance
    const vouchers = await PlotPayoutVoucher.find({
      $or: [{ customerId: sponsor._id }, { sponsorId: sponsor._id }]
    }).sort({ payoutDate: -1 }).lean().catch(() => []);

    let totalDisbursedPayouts = 0;
    vouchers.forEach(v => {
      totalDisbursedPayouts += Number(v.amountPaid || 0);
    });

    const availableBalance = Math.max(0, closedCommission - totalDisbursedPayouts);
    const monthlyTrends = Object.values(monthlyTrendsMap).sort((a, b) => a.month.localeCompare(b.month)).slice(-6);

    const now = new Date();
    const currentMonthDirectVol = await this.getSponsorPeriodVolume(sponsor._id, now, false);
    const currentMonthTeamVol = await this.getSponsorPeriodVolume(sponsor._id, now, true);
    const activePolicy = await plotConfigService.getCommissionPolicy();
    const roleName = isBranchPartner ? 'BRANCH_PARTNER' : (sponsor.sponsorId ? 'BUSINESS_ASSOCIATE' : 'BUSINESS_PARTNER');
    const roleDisplay = isBranchPartner ? `Branch Partner (${branchPartnerDoc?.name || assignedBranch?.name || 'Branch'})` : (sponsor.sponsorId ? 'Business Associate' : 'Business Partner');
    const evalVolume = isBranchPartner ? (directPlotValue + teamPlotValue) : (sponsor.sponsorId ? currentMonthDirectVol : currentMonthTeamVol);
    const slabInfo = CommissionPolicyConfig.resolveSlab(activePolicy, roleName, evalVolume);

    const targetTierInfo = {
      roleName,
      roleDisplay,
      isBranchPartner,
      branchName: assignedBranch ? assignedBranch.name : '',
      periodLabel: now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      currentMonthVolume: evalVolume,
      directVolume: currentMonthDirectVol,
      teamVolume: currentMonthTeamVol,
      currentSlab: slabInfo.slabLabel,
      fixedPercent: slabInfo.fixedPercent,
      incentivePercent: slabInfo.incentivePercent,
      totalPercent: slabInfo.totalPercent,
      nextSlabLabel: slabInfo.nextSlab ? slabInfo.nextSlab.label : null,
      nextSlabIncentive: slabInfo.nextSlab ? slabInfo.nextSlab.targetIncentivePercent : null,
      distanceToNextSlab: slabInfo.distanceToNextSlab,
    };

    return {
      sponsor: {
        _id: sponsor._id,
        name: sponsor.name,
        sponsorCode: sponsor.sponsorCode || sponsor.customerId || '',
        email: sponsor.email || '',
        mobile: sponsor.mobile || '',
        profileImage: sponsor.profileImage || '',
        isDeveloperSponsor: !sponsor.sponsorId,
        isBranchPartner,
        branchId: branchPartnerDoc?._id || assignedBranch?._id || (sponsor.branchIds?.[0]) || null,
        branchIds: uniqueBranchIds,
        branchName: assignedBranch ? assignedBranch.name : '',
        parentSponsor: sponsor.sponsorId || null,
        joinedDate: sponsor.createdAt
      },
      metrics: {
        totalCommissionEarned: Math.round(totalCommissionEarned * 100) / 100,
        directCommissionEarned: Math.round(directCommissionEarned * 100) / 100,
        teamCommissionEarned: Math.round(teamCommissionEarned * 100) / 100,
        fixedCommissionEarned: Math.round(fixedCommissionEarned * 100) / 100,
        incentiveEarned: Math.round(incentiveEarned * 100) / 100,
        closedCommission: Math.round(closedCommission * 100) / 100,
        unclosedCommission: Math.round(unclosedCommission * 100) / 100,
        totalDisbursedPayouts: Math.round(totalDisbursedPayouts * 100) / 100,
        availableBalance: Math.round(availableBalance * 100) / 100,
        totalCollectionVolume: Math.round(totalCollectionVolume * 100) / 100,
        totalBookingsCount: allRelevantBookings.length,
        directBookingsCount,
        teamBookingsCount,
        activeBookingsCount,
        completedBookingsCount,
        totalBusinessValue: directPlotValue + teamPlotValue,
        directPlotValue,
        teamPlotValue,
        subordinatesCount: subordinates.length,
        targetTierInfo
      },
      subordinates: subordinates.slice(0, 10),
      monthlyTrends,
      recentBookings,
      recentCommissions,
      recentVouchers: vouchers.slice(0, 5)
    };
  }

  // ── SPONSOR & CUSTOMER MANAGEMENT ───────────────────────────
  async getSponsorBusinessReport(sponsorId, filters = {}) {
    const sponsor = await User.findById(sponsorId)
      .populate('sponsorId', 'name sponsorCode customerId email mobile')
      .lean();
    if (!sponsor) {
      const err = new Error('Sponsor not found');
      err.status = 404;
      throw err;
    }

    // Auto-sync active bookings for this sponsor
    const activeBookings = await PlotBooking.find({
      status: { $in: ['ACTIVE', 'COMPLETED'] },
      $or: [{ sponsorId: sponsor._id }, { parentSponsorId: sponsor._id }]
    }).select('_id').lean();

    for (const b of activeBookings) {
      await this.syncBookingSponsorCommissions(b._id);
    }

    const activeProductBookings = await PlotProductBooking.find({
      status: { $in: ['ACTIVE', 'COMPLETED'] },
      sponsorId: sponsor._id,
    }).select('_id').lean();

    for (const pb of activeProductBookings) {
      await this.syncProductBookingSponsorCommissions(pb._id);
    }

    const subordinates = await User.find({
      role: 'sponsor',
      sponsorId: sponsor._id
    }).select('_id name sponsorCode customerId mobile email createdAt').lean();

    const commQuery = {
      sponsorId: sponsor._id,
      status: 'active'
    };

    const commissions = await PlotSponsorCommission.find(commQuery)
      .populate('customerId', 'name customerId customerCode mobile')
      .populate('closingId', 'closingName closingNumber startDate endDate')
      .populate('receiptId', 'receiptNumber amount paymentMode transactionReference createdAt receiptType')
      .populate({
        path: 'bookingId',
        select: 'bookingNumber tenureMonths plotValue netValue discount plotId bookingDate createdAt sponsorId parentSponsorId',
        populate: [
          { path: 'plotId', select: 'plotNumber seriesId' },
          { path: 'sponsorId', select: 'name sponsorCode' }
        ]
      })
      .populate({
        path: 'productBookingId',
        select: 'bookingNumber tenureMonths totalAmount remainingAmount productId bookingDate createdAt sponsorId',
        populate: [
          { path: 'productId', select: 'productName productCode dimensionLabel' },
          { path: 'sponsorId', select: 'name sponsorCode' }
        ]
      })
      .sort({ createdAt: -1 })
      .lean();


    let filteredCommissions = commissions;
    const { fromDate, toDate, typeFilter, search } = filters;

    if (fromDate || toDate) {
      filteredCommissions = filteredCommissions.filter(c => {
        const itemDate = c.receiptId?.createdAt || c.createdAt;
        const dStr = new Date(itemDate).toISOString().slice(0, 10);
        if (fromDate && dStr < fromDate) return false;
        if (toDate && dStr > toDate) return false;
        return true;
      });
    }

    if (typeFilter === 'SELF') {
      filteredCommissions = filteredCommissions.filter(c => c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER');
    } else if (typeFilter === 'SUBORDINATE') {
      filteredCommissions = filteredCommissions.filter(c => c.commissionRole === 'DEVELOPER_OVERRIDE');
    }

    if (search && search.trim()) {
      const q = search.toLowerCase().trim();
      filteredCommissions = filteredCommissions.filter(c => {
        const custName = (c.customerId?.name || '').toLowerCase();
        const custCode = (c.customerId?.customerCode || c.customerId?.customerId || '').toLowerCase();
        const bkNo = (c.bookingId?.bookingNumber || '').toLowerCase();
        const rcNo = (c.receiptId?.receiptNumber || '').toLowerCase();
        const subSpName = (c.bookingId?.sponsorId?.name || '').toLowerCase();
        const subSpCode = (c.bookingId?.sponsorId?.sponsorCode || '').toLowerCase();
        const plotNo = (c.bookingId?.plotId?.plotNumber || '').toLowerCase();
        return custName.includes(q) || custCode.includes(q) || bkNo.includes(q) || rcNo.includes(q) || subSpName.includes(q) || subSpCode.includes(q) || plotNo.includes(q);
      });
    }

    let selfCollection = 0;
    let selfCommission = 0;
    let subCollection = 0;
    let subCommission = 0;
    let fixedCommissionTotal = 0;
    let incentiveCommissionTotal = 0;
    let plotCollectionTotal = 0;
    let plotCommissionTotal = 0;

    const items = filteredCommissions.map(c => {
      const isDirect = c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER';
      const colAmt = Number(c.collectionAmount || 0);
      const earnAmt = Number(c.amount || 0);
      const fAmt = Number(c.fixedAmount || 0) || Math.round(earnAmt * (c.fixedPercent && c.commissionPercent ? (c.fixedPercent / c.commissionPercent) : 0.7));
      const iAmt = Number(c.incentiveAmount || 0) || Math.max(0, earnAmt - fAmt);

      if (isDirect) {
        selfCollection += colAmt;
        selfCommission += earnAmt;
      } else {
        subCollection += colAmt;
        subCommission += earnAmt;
      }

      fixedCommissionTotal += fAmt;
      incentiveCommissionTotal += iAmt;
      plotCollectionTotal += colAmt;
      plotCommissionTotal += earnAmt;

      const bookingSponsor = c.bookingId?.sponsorId;
      const isSubordinateSale = c.commissionRole === 'DEVELOPER_OVERRIDE';
      const isDirectDeveloper = c.commissionRole === 'DIRECT_DEVELOPER';

      let percentFormula = `${c.commissionPercent}%`;
      if (c.fixedPercent && c.incentivePercent) {
        percentFormula = `${c.fixedPercent}% Fix + ${c.incentivePercent}% Incentive`;
      } else if (isDirectDeveloper) {
        const promoterPart = +(c.commissionPercent - 2).toFixed(2);
        percentFormula = `${promoterPart}% + 2%`;
      }

      return {
        _id: c._id,
        date: c.receiptId?.createdAt || c.createdAt,
        receiptNumber: c.receiptId?.receiptNumber || '-',
        receiptType: c.receiptId?.receiptType || 'PAYMENT',
        paymentMode: c.receiptId?.paymentMode || 'cash',
        bookingNumber: c.bookingId?.bookingNumber || '-',
        plotNumber: c.bookingId?.plotId?.plotNumber || '-',
        customerName: c.customerId?.name || '-',
        customerCode: c.customerId?.customerCode || c.customerId?.customerId || '-',
        customerMobile: c.customerId?.mobile || '-',
        sourceType: isDirect ? 'SELF' : 'SUBORDINATE',
        subordinateName: isSubordinateSale ? (bookingSponsor?.name || 'Sub-Sponsor') : null,
        subordinateCode: isSubordinateSale ? (bookingSponsor?.sponsorCode || '') : null,
        commissionRole: c.commissionRole,
        collectionAmount: colAmt,
        commissionPercent: c.commissionPercent,
        fixedPercent: c.fixedPercent || 0,
        incentivePercent: c.incentivePercent || 0,
        fixedAmount: fAmt,
        incentiveAmount: iAmt,
        slabLabel: c.slabLabel || '',
        businessType: c.businessType || 'PLOT_SALE',
        percentFormula,
        commissionEarned: earnAmt,
        isClosed: Boolean(c.closingId),
        closingNumber: c.closingId?.closingNumber || null,
        closingName: c.closingId?.closingName || null
      };
    });

    // Also fetch Investment Commissions (RD / FD) for this sponsor
    let investmentCollectionTotal = 0;
    let investmentCommissionTotal = 0;
    try {
      const invComms = await InvestmentCommission.find({
        sponsorId: sponsor._id,
        status: { $ne: 'CANCELLED' }
      })
        .populate('accountId', 'accountNumber customerName customerMobile schemeType')
        .populate('receiptId', 'receiptNumber paymentMode paymentDate amount')
        .lean();

      invComms.forEach(ic => {
        const iDate = ic.earnedDate || ic.createdAt;
        const dStr = new Date(iDate).toISOString().slice(0, 10);
        if (fromDate && dStr < fromDate) return;
        if (toDate && dStr > toDate) return;

        const isDirect = ic.sponsorRole === 'DIRECT_DEVELOPER' || ic.sponsorRole === 'PROMOTER';
        if (typeFilter === 'SELF' && !isDirect) return;
        if (typeFilter === 'SUBORDINATE' && isDirect) return;

        const col = Number(ic.collectedAmount || 0);
        const comm = Number(ic.commissionAmount || 0);
        const fAmt = Number(ic.fixedAmount || 0) || Math.round(comm * 0.7);
        const iAmt = Number(ic.incentiveAmount || 0) || Math.max(0, comm - fAmt);

        investmentCollectionTotal += col;
        investmentCommissionTotal += comm;
        fixedCommissionTotal += fAmt;
        incentiveCommissionTotal += iAmt;

        if (isDirect) {
          selfCollection += col;
          selfCommission += comm;
        } else {
          subCollection += col;
          subCommission += comm;
        }

        items.push({
          _id: ic._id,
          date: iDate,
          receiptNumber: ic.receiptId?.receiptNumber || '-',
          receiptType: 'INVESTMENT',
          paymentMode: ic.receiptId?.paymentMode || 'cash',
          bookingNumber: ic.accountId?.accountNumber || '-',
          plotNumber: `RD/FD (${ic.accountId?.schemeType || 'Deposit'})`,
          customerName: ic.accountId?.customerName || '-',
          customerCode: '-',
          customerMobile: ic.accountId?.customerMobile || '-',
          sourceType: isDirect ? 'SELF' : 'SUBORDINATE',
          subordinateName: null,
          subordinateCode: null,
          commissionRole: ic.sponsorRole,
          collectionAmount: col,
          commissionPercent: ic.commissionPercent,
          fixedPercent: ic.fixedPercent || 0,
          incentivePercent: ic.incentivePercent || 0,
          fixedAmount: fAmt,
          incentiveAmount: iAmt,
          slabLabel: ic.slabLabel || 'RD/FD Policy',
          businessType: 'INVESTMENT_RD_FD',
          percentFormula: `${ic.commissionPercent}% (RD/FD)`,
          commissionEarned: comm,
          isClosed: Boolean(ic.closingId),
          closingNumber: null,
          closingName: null
        });
      });
    } catch (e) {
      // Ignore if investment collection fails
    }

    items.sort((a, b) => new Date(b.date) - new Date(a.date));

    const totalCollection = selfCollection + subCollection;
    const totalCommission = selfCommission + subCommission;

    const now = new Date();
    const currentMonthDirectVol = await this.getSponsorPeriodVolume(sponsor._id, now, false);
    const currentMonthTeamVol = await this.getSponsorPeriodVolume(sponsor._id, now, true);
    const activePolicy = await plotConfigService.getCommissionPolicy();
    const roleName = sponsor.sponsorId ? 'BUSINESS_ASSOCIATE' : 'BUSINESS_PARTNER';
    const evalVolume = sponsor.sponsorId ? currentMonthDirectVol : currentMonthTeamVol;
    const slabInfo = CommissionPolicyConfig.resolveSlab(activePolicy, roleName, evalVolume);

    const targetTierInfo = {
      roleName,
      roleDisplay: sponsor.sponsorId ? 'Business Associate' : 'Business Partner',
      periodLabel: now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      currentMonthVolume: evalVolume,
      directVolume: currentMonthDirectVol,
      teamVolume: currentMonthTeamVol,
      currentSlab: slabInfo.slabLabel,
      fixedPercent: slabInfo.fixedPercent,
      incentivePercent: slabInfo.incentivePercent,
      totalPercent: slabInfo.totalPercent,
      nextSlabLabel: slabInfo.nextSlab ? slabInfo.nextSlab.label : null,
      nextSlabIncentive: slabInfo.nextSlab ? slabInfo.nextSlab.targetIncentivePercent : null,
      distanceToNextSlab: slabInfo.distanceToNextSlab,
    };

    return {
      sponsor: {
        _id: sponsor._id,
        name: sponsor.name,
        sponsorCode: sponsor.sponsorCode || sponsor.customerId || '',
        email: sponsor.email || '',
        mobile: sponsor.mobile || '',
        isDeveloperSponsor: !sponsor.sponsorId,
        parentSponsor: sponsor.sponsorId || null
      },
      subordinatesCount: subordinates.length,
      subordinatesList: subordinates,
      summary: {
        totalCollection: Math.round(totalCollection * 100) / 100,
        totalCommission: Math.round(totalCommission * 100) / 100,
        selfCollection: Math.round(selfCollection * 100) / 100,
        selfCommission: Math.round(selfCommission * 100) / 100,
        subordinateCollection: Math.round(subCollection * 100) / 100,
        subordinateCommission: Math.round(subCommission * 100) / 100,
        fixedCommissionTotal: Math.round(fixedCommissionTotal * 100) / 100,
        incentiveCommissionTotal: Math.round(incentiveCommissionTotal * 100) / 100,
        plotCollectionTotal: Math.round(plotCollectionTotal * 100) / 100,
        plotCommissionTotal: Math.round(plotCommissionTotal * 100) / 100,
        investmentCollectionTotal: Math.round(investmentCollectionTotal * 100) / 100,
        investmentCommissionTotal: Math.round(investmentCommissionTotal * 100) / 100,
        transactionsCount: items.length,
        targetTierInfo
      },
      items
    };
  }

  async getSponsorLedger(sponsorId) {
    const sponsor = await User.findById(sponsorId)
      .populate('sponsorId', 'name sponsorCode customerId email mobile')
      .lean();
    if (!sponsor) {
      const err = new Error('Sponsor not found');
      err.status = 404;
      throw err;
    }

    const isBranchPartner = Boolean(
      sponsor.isBranchPartner ||
      sponsor.sponsorCode?.startsWith('BRP-') ||
      sponsor.sponsorCode?.startsWith('BR-')
    );

    let bpBranches = [];
    if (isBranchPartner) {
      bpBranches = await Branch.find({
        $or: [
          { branchPartnerId: sponsor._id },
          { branchPartnerIds: sponsor._id },
          ...(sponsor.branchIds?.length > 0 ? [{ _id: { $in: sponsor.branchIds } }] : [])
        ]
      }).select('_id name branchCode').lean();
    }
    const bpBranchIds = bpBranches.map(b => b._id);

    let branchLedger = null;
    if (isBranchPartner && bpBranchIds.length > 0) {
      branchLedger = await Ledger.findOne({
        branchId: { $in: bpBranchIds },
        ledgerType: 'branch'
      }).lean();
    }

    let personalLedger = await Ledger.findOne({
      sponsorId: sponsor._id,
      ledgerType: 'sponsor'
    }).lean();
    if (!personalLedger) {
      const createdLedger = await new Ledger({
        name: sponsor.name || (isBranchPartner ? 'Branch Partner' : 'Sponsor'),
        sponsorId: sponsor._id,
        empId: sponsor.sponsorCode || sponsor.customerId || '',
        profileImage: sponsor.profileImage,
        ledgerType: 'sponsor',
        isVoucherLedger: true,
        advance: 0
      }).save();
      personalLedger = createdLedger.toObject();
    }

    const activeBookings = await PlotBooking.find(
      isBranchPartner && bpBranchIds.length > 0
        ? {
            status: { $in: ['ACTIVE', 'COMPLETED'] },
            $or: [
              { branchId: { $in: bpBranchIds } },
              { branchPartnerId: sponsor._id },
              { sponsorId: sponsor._id },
              { parentSponsorId: sponsor._id }
            ]
          }
        : {
            status: { $in: ['ACTIVE', 'COMPLETED'] },
            $or: [{ sponsorId: sponsor._id }, { parentSponsorId: sponsor._id }]
          }
    ).select('_id').lean();

    for (const b of activeBookings) {
      await this.syncBookingSponsorCommissions(b._id);
    }

    const activeProductBookings = await PlotProductBooking.find(
      isBranchPartner && bpBranchIds.length > 0
        ? {
            status: { $in: ['ACTIVE', 'COMPLETED'] },
            $or: [
              { branchId: { $in: bpBranchIds } },
              { branchPartnerId: sponsor._id },
              { sponsorId: sponsor._id }
            ]
          }
        : {
            status: { $in: ['ACTIVE', 'COMPLETED'] },
            sponsorId: sponsor._id,
          }
    ).select('_id').lean();

    for (const pb of activeProductBookings) {
      await this.syncProductBookingSponsorCommissions(pb._id);
    }

    const commissions = await PlotSponsorCommission.find(
      isBranchPartner && bpBranchIds.length > 0
        ? {
            $or: [
              { sponsorId: sponsor._id },
              { branchId: { $in: bpBranchIds }, commissionRole: 'BRANCH_OVERRIDE' },
              { branchPartnerId: sponsor._id }
            ],
            status: 'active'
          }
        : {
            sponsorId: sponsor._id,
            status: 'active'
          }
    )
      .populate('customerId', 'name customerId customerCode mobile')
      .populate('closingId', 'closingName closingNumber startDate endDate')
      .populate('receiptId', 'receiptNumber amount paymentMode transactionReference createdAt receiptType')
      .populate({
        path: 'bookingId',
        select: 'bookingNumber tenureMonths plotValue netValue discount plotId',
        populate: { path: 'plotId', select: 'plotNumber seriesId' }
      })
      .populate({
        path: 'productBookingId',
        select: 'bookingNumber tenureMonths totalAmount remainingAmount productId',
        populate: { path: 'productId', select: 'productName productCode dimensionLabel' }
      })
      .sort({ createdAt: 1 })
      .lean();


    const rawTransactions = [];
    let totalCredits = 0;
    let totalDebits = 0;
    let totalCollectionsBase = 0;
    let totalFixedCredited = 0;
    let totalIncentiveCredited = 0;

    // 1. Instant Fixed Commissions from collections
    commissions.forEach(c => {
      const colAmt = Number(c.collectionAmount || 0);
      const fAmt = Number(c.fixedAmount || 0) || Math.round(colAmt * ((c.fixedPercent || 5) / 100) * 100) / 100;
      if (fAmt <= 0) return;

      totalCredits += fAmt;
      totalFixedCredited += fAmt;
      totalCollectionsBase += colAmt;

      const rNum = c.receiptId?.receiptNumber || c.receiptNumber || '-';
      const bNum = c.bookingId?.bookingNumber || c.productBookingId?.bookingNumber || '-';
      const cName = c.customerId?.name || '-';
      let rType = 'Collection';
      if (c.businessType === 'PLOT_PRODUCT') {
        rType = 'Product Collection';
      } else if (c.receiptId?.receiptType === 'DOWNPAYMENT' || c.receiptId?.receiptType === 'FULL_PAYMENT' || c.receiptId?.receiptType === 'BOOKING') {
        rType = 'Downpayment';
      } else if (c.receiptId?.receiptType === 'INSTALLMENT') {
        rType = 'EMI';
      } else if (c.receiptId?.receiptType) {
        rType = c.receiptId.receiptType;
      }

      const isBranch = c.commissionRole === 'BRANCH_OVERRIDE';
      const isDirect = c.commissionRole === 'DIRECT_DEVELOPER' || c.commissionRole === 'PROMOTER';
      const isProduct = c.businessType === 'PLOT_PRODUCT';
      const roleStr = isBranch
        ? `Branch Override (${c.fixedPercent || 0}%)`
        : (isDirect
          ? (c.commissionRole === 'DIRECT_DEVELOPER' ? (isProduct ? 'Direct Partner (3.5%)' : 'Direct Partner (7%)') : (isProduct ? 'Associate (2.5%)' : 'Associate (5%)'))
          : (isProduct ? 'Partner Override (1%)' : 'Partner Override (2%)'));

      const desc = `F.Comm on ₹${colAmt.toLocaleString('en-IN')} (${c.fixedPercent !== undefined ? c.fixedPercent : (isBranch ? 0 : (isDirect ? (c.commissionRole === 'DIRECT_DEVELOPER' ? (isProduct ? 3.5 : 7) : (isProduct ? 2.5 : 5)) : (isProduct ? 1 : 2)))}%) [${rType}] Receipt #${rNum} (Booking #${bNum})`;

      rawTransactions.push({
        id: c._id,
        date: c.receiptId?.createdAt || c.createdAt,
        type: 'CREDIT',
        category: 'COMMISSION_FIXED',
        role: c.commissionRole,
        roleLabel: roleStr,
        description: desc,
        bookingNumber: bNum,
        receiptNumber: rNum,
        customerName: cName,
        collectionAmount: colAmt,
        ratePercent: c.fixedPercent,
        credit: fAmt,
        debit: 0,
        status: 'CREDITED',
        businessType: c.businessType || 'PLOT_SALE'
      });

    });

    // 2. Periodic Target Incentive Closings
    const closingGroups = {};
    commissions.forEach(c => {
      if (!c.closingId || !c.closingId._id) return;
      const clsId = c.closingId._id.toString();
      const iAmt = Number(c.incentiveAmount || 0);
      if (iAmt <= 0) return;

      if (!closingGroups[clsId]) {
        closingGroups[clsId] = {
          closingId: c.closingId._id,
          closingName: c.closingId.closingName,
          closingNumber: c.closingId.closingNumber,
          startDate: c.closingId.startDate,
          endDate: c.closingId.endDate,
          incentiveCommission: 0,
          totalBusiness: 0,
          slabLabel: c.slabLabel || '',
          entries: [],
          latestDate: c.closingId.endDate || c.createdAt,
        };
      }

      closingGroups[clsId].incentiveCommission += iAmt;
      closingGroups[clsId].totalBusiness += Number(c.collectionAmount || 0);
      closingGroups[clsId].entries.push(c);
    });

    Object.values(closingGroups).forEach(cg => {
      totalCredits += cg.incentiveCommission;
      totalIncentiveCredited += cg.incentiveCommission;

      const desc = `Target Incentive for ${cg.closingName} [${cg.closingNumber}] — Period: ${new Date(cg.startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} to ${new Date(cg.endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}. Achieved Target Incentive: ₹${cg.incentiveCommission.toLocaleString('en-IN')} (${cg.slabLabel || 'Periodic Slab'})`;

      rawTransactions.push({
        id: cg.closingId,
        date: cg.latestDate,
        type: 'CREDIT',
        category: 'COMMISSION_CLOSING',
        role: 'TARGET_INCENTIVE',
        roleLabel: cg.closingNumber,
        description: desc,
        closingId: cg.closingId,
        closingNumber: cg.closingNumber,
        closingName: cg.closingName,
        slabLabel: cg.slabLabel,
        collectionAmount: cg.totalBusiness,
        credit: cg.incentiveCommission,
        debit: 0,
        status: 'CLOSED',
        entriesCount: cg.entries.length,
      });
    });

    // 3. Payout Vouchers (Debits)
    const vouchers = await PlotPayoutVoucher.find(
      isBranchPartner && bpBranchIds.length > 0
        ? {
            $or: [
              { customerId: sponsor._id },
              { sponsorId: sponsor._id },
              { branchId: { $in: bpBranchIds } }
            ]
          }
        : {
            $or: [{ customerId: sponsor._id }, { sponsorId: sponsor._id }]
          }
    ).sort({ payoutDate: 1 }).lean().catch(() => []);

    vouchers.forEach(v => {
      const debitAmt = Number(v.amountPaid || 0);
      totalDebits += debitAmt;

      const vchNum = v.voucherNumber ? `Voucher #${v.voucherNumber}` : 'Payout Voucher';
      const mode = (v.paymentMode || 'cash').toUpperCase();
      const ref = v.transactionReference ? ` (Ref: ${v.transactionReference})` : '';
      const remarks = v.remarks ? ` - Note: ${v.remarks}` : '';
      const desc = `Commission Payout Disbursed via ${mode}${ref}${remarks} [${vchNum}]`;

      rawTransactions.push({
        id: v._id,
        date: v.payoutDate || v.createdAt,
        type: 'DEBIT',
        category: 'PAYOUT',
        role: 'PAYOUT',
        roleLabel: 'Commission Payout',
        description: desc,
        voucherId: v._id,
        voucherNumber: v.voucherNumber,
        paymentMode: v.paymentMode,
        transactionReference: v.transactionReference,
        remarks: v.remarks,
        credit: 0,
        debit: debitAmt,
        status: 'PAID'
      });
    });

    rawTransactions.sort((a, b) => new Date(a.date) - new Date(b.date));

    let runningBalance = 0;
    const computedTransactions = rawTransactions.map(tx => {
      runningBalance += (tx.credit - tx.debit);
      return {
        ...tx,
        balance: Math.round(runningBalance * 100) / 100
      };
    });

    computedTransactions.reverse();

    return {
      sponsor: {
        ...sponsor,
        isBranchPartner,
        ledgerId: personalLedger?._id || null,
        branchLedgerId: branchLedger?._id || null,
        branchName: bpBranches[0]?.name || '',
        branchCode: bpBranches[0]?.branchCode || '',
      },
      ledgerId: personalLedger?._id || null,
      branchLedgerId: branchLedger?._id || null,
      isBranchPartner,
      summary: {
        totalCredits: Math.round(totalCredits * 100) / 100,
        totalDebits: Math.round(totalDebits * 100) / 100,
        availableBalance: Math.round((totalCredits - totalDebits) * 100) / 100,
        totalFixedCredited: Math.round(totalFixedCredited * 100) / 100,
        totalIncentiveCredited: Math.round(totalIncentiveCredited * 100) / 100,
        totalCollectionsBase: Math.round(totalCollectionsBase * 100) / 100,
        totalTransactions: computedTransactions.length
      },
      transactions: computedTransactions
    };
  }

  async getSponsors(query = {}) {
    const { search, branchId, roleType, parentSponsorId, branchPartnerScopeId, page = 1, limit = 50 } = query;
    const filter = { role: { $in: ['sponsor', 'agent'] } };

    if (branchPartnerScopeId) {
      const subIds = await this.getHierarchySubordinateIds(branchPartnerScopeId);
      if (parentSponsorId && parentSponsorId !== 'all') {
        const allowed = new Set([String(branchPartnerScopeId), ...subIds.map((id) => String(id))]);
        filter.sponsorId = allowed.has(String(parentSponsorId)) ? parentSponsorId : null;
      } else {
        filter._id = { $in: subIds };
      }
    }

    if (branchId && branchId !== 'all' && !branchPartnerScopeId) {
      const bIds = Array.isArray(branchId) ? branchId : branchId.split(',').filter(Boolean);
      const branchQuery = bIds.length > 1 ? { $in: bIds } : bIds[0];

      if (roleType === 'associate') {
        const branchPartners = await User.find({
          role: { $in: ['sponsor', 'agent'] },
          branchIds: branchQuery
        }).select('_id').lean();
        const partnerIds = branchPartners.map(p => p._id);

        filter.sponsorId = { $ne: null, $exists: true };
        filter.$or = [
          { branchIds: branchQuery },
          ...(partnerIds.length > 0 ? [{ sponsorId: { $in: partnerIds } }] : [])
        ];
      } else {
        filter.branchIds = branchQuery;
      }
    }
    if (parentSponsorId && !branchPartnerScopeId) {
      filter.sponsorId = parentSponsorId;
    } else if (roleType === 'branch_partner') {
      const branchesWithPartners = await Branch.find({
        $or: [
          { branchPartnerId: { $ne: null } },
          { 'branchPartnerIds.0': { $exists: true } }
        ]
      }).select('branchPartnerId branchPartnerIds').lean();
      const bpPartnerIds = new Set();
      branchesWithPartners.forEach(b => {
        if (b.branchPartnerId) bpPartnerIds.add(b.branchPartnerId.toString());
        if (Array.isArray(b.branchPartnerIds)) {
          b.branchPartnerIds.forEach(id => id && bpPartnerIds.add(id.toString()));
        }
      });
      filter.$or = [
        { _id: { $in: Array.from(bpPartnerIds) } },
        { sponsorCode: { $regex: '^BRP-', $options: 'i' } }
      ];
    } else if (roleType === 'partner') {
      const branchesWithPartners = await Branch.find({
        $or: [
          { branchPartnerId: { $ne: null } },
          { 'branchPartnerIds.0': { $exists: true } }
        ]
      }).select('branchPartnerId branchPartnerIds').lean();
      const bpPartnerIds = new Set();
      branchesWithPartners.forEach(b => {
        if (b.branchPartnerId) bpPartnerIds.add(b.branchPartnerId.toString());
        if (Array.isArray(b.branchPartnerIds)) {
          b.branchPartnerIds.forEach(id => id && bpPartnerIds.add(id.toString()));
        }
      });
      const brpUsers = await User.find({
        role: { $in: ['sponsor', 'agent'] },
        $or: [{ isBranchPartner: true }, { sponsorCode: { $regex: '^(BRP-|BR-)', $options: 'i' } }]
      }).select('_id').lean();
      brpUsers.forEach(u => bpPartnerIds.add(u._id.toString()));

      const partnerOr = [
        { sponsorCode: { $regex: '^(BP-|P/)', $options: 'i' } },
        { sponsorId: null },
        { sponsorId: { $exists: false } },
        ...(bpPartnerIds.size > 0 ? [{ sponsorId: { $in: Array.from(bpPartnerIds) } }] : [])
      ];
      const bpExclusions = [
        { isBranchPartner: { $ne: true } },
        { sponsorCode: { $not: { $regex: '^(BRP-|BR-)', $options: 'i' } } }
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: partnerOr }, ...bpExclusions];
        delete filter.$or;
      } else {
        filter.$or = partnerOr;
        filter.$and = bpExclusions;
      }
    } else if (roleType === 'associate' && !filter.sponsorId) {
      filter.sponsorId = { $ne: null, $exists: true };
      filter.isBranchPartner = { $ne: true };
      filter.sponsorCode = { $regex: '^(BA-|A/)', $options: 'i' };
    }
    if (search) {
      const searchOr = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { mobile: { $regex: search, $options: 'i' } },
        { sponsorCode: { $regex: search, $options: 'i' } }
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
        delete filter.$or;
      } else {
        filter.$or = searchOr;
      }
    }
    const skip = (Number(page) - 1) * Number(limit);
    const total = await User.countDocuments(filter);
    const rawSponsors = await User.find(filter)
      .populate('sponsorId', 'name sponsorCode mobile email branchIds')
      .populate('branchIds', 'name location')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit))
      .lean();

    const sponsorIds = rawSponsors.map(s => s._id);
    const ledgers = await Ledger.find({ sponsorId: { $in: sponsorIds } }).lean();
    const ledgerMap = new Map(ledgers.map(l => [l.sponsorId.toString(), l._id.toString()]));

    const [customerCounts, bookingStats, branchesWithPartners] = await Promise.all([
      PlotCustomer.aggregate([
        { $match: { sponsorId: { $in: sponsorIds } } },
        { $group: { _id: '$sponsorId', count: { $sum: 1 } } }
      ]),
      PlotBooking.aggregate([
        { $match: { sponsorId: { $in: sponsorIds }, status: { $ne: 'CANCELLED' } } },
        {
          $group: {
            _id: '$sponsorId',
            bookingCount: { $sum: 1 },
            totalValue: { $sum: { $ifNull: ['$plotValue', 0] } },
            totalDue: { $sum: { $ifNull: ['$remainingAmount', 0] } }
          }
        }
      ]),
      Branch.find({
        $or: [
          { branchPartnerId: { $in: sponsorIds } },
          { branchPartnerIds: { $in: sponsorIds } }
        ]
      }).select('_id name branchCode branchPartnerId branchPartnerIds').lean()
    ]);

    const branchPartnerMap = new Map();
    branchesWithPartners.forEach(b => {
      if (b.branchPartnerId) {
        branchPartnerMap.set(b.branchPartnerId.toString(), b);
      }
      if (Array.isArray(b.branchPartnerIds)) {
        b.branchPartnerIds.forEach(bpId => {
          if (bpId) branchPartnerMap.set(bpId.toString(), b);
        });
      }
    });
    const custCountMap = new Map(customerCounts.map(c => [c._id.toString(), c.count]));
    const bkStatsMap = new Map(bookingStats.map(b => [b._id.toString(), b]));

    const sponsors = await Promise.all(
      rawSponsors.map(async (s) => {
        const partnerBranch = branchPartnerMap.get(s._id.toString()) || null;
        const codeUpper = String(s.sponsorCode || '').trim().toUpperCase();
        const isBRP = Boolean(partnerBranch) || codeUpper.startsWith('BRP-') || codeUpper.startsWith('BR-') || s.isBranchPartner === true;

        let ledgerId = ledgerMap.get(s._id.toString());
        if (!ledgerId) {
          const newLedger = new Ledger({
            name: s.name || (isBRP ? 'Branch Partner' : 'Sponsor'),
            sponsorId: s._id,
            empId: s.sponsorCode || s.customerId || '',
            profileImage: s.profileImage,
            ledgerType: 'sponsor',
            isVoucherLedger: true,
            advance: 0
          });
          await newLedger.save();
          ledgerId = newLedger._id.toString();
        }
        const bStats = bkStatsMap.get(s._id.toString()) || {};
        return {
          ...s,
          isBranchPartner: isBRP,
          branchPartnerBranch: partnerBranch,
          ledgerId: ledgerId || null,
          customerCount: custCountMap.get(s._id.toString()) || 0,
          bookingCount: bStats.bookingCount || 0,
          totalValue: bStats.totalValue || 0,
          totalDue: bStats.totalDue || 0,
        };
      })
    );

    return { sponsors, pagination: { total, page: Number(page), pages: Math.ceil(total / Number(limit)) } };
  }

  async createSponsor(data) {
    const {
      name,
      email,
      mobile,
      password,
      address,
      currentAddress,
      permanentAddress,
      sameAsCurrentAddress,
      dob,
      occupation,
      gender,
      nomineeName,
      nomineeRelation,
      nomineeAge,
      panCard,
      aadhaarCard,
      relationType,
      fatherOrHusbandName,
      commissionRate,
      sponsorId,
      branchId,
      branchIds,
    } = data;

    if (!sponsorId) {
      throw new Error('Referring Sponsor / Direct Company selection is required');
    }

    const userEmail = email && typeof email === 'string' && email.trim() ? email.trim() : undefined;
    
    if (userEmail) {
      const existing = await User.findOne({ email: userEmail });
      if (existing) {
        throw new Error('User with this email already exists');
      }
    }

    const resolvedParentId = sponsorId === 'company' || sponsorId === 'direct' ? null : sponsorId;

    const now = new Date();
    const sDay = String(now.getDate()).padStart(2, '0');
    const sMonthNum = String(now.getMonth() + 1).padStart(2, '0');
    const month = now.getMonth(); // 0-indexed: 0 = Jan, 3 = Apr
    const fullYear = now.getFullYear();
    let startYear = month >= 3 ? fullYear : fullYear - 1;
    let endYear = startYear + 1;
    const fyStr = `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;

    let resolvedBranchIds = [];
    if (branchId) {
      resolvedBranchIds = [branchId];
    } else if (branchIds && Array.isArray(branchIds) && branchIds.length > 0) {
      resolvedBranchIds = branchIds;
    }

    const isBranchPartnerRole = data.roleType === 'branch_partner' || data.isBranchPartner === true;
    const isPartnerRole = data.roleType === 'partner';
    const isAssociateRole = data.roleType === 'associate';

    if (isBranchPartnerRole && resolvedBranchIds.length === 0) {
      throw new Error('A valid Branch must be selected for a Branch Partner');
    }

    if (resolvedParentId && !isBranchPartnerRole) {
      const parentSponsor = await User.findById(resolvedParentId);
      if (!parentSponsor) {
        throw new Error('Referring sponsor not found');
      }

      const parentCodeUpper = String(parentSponsor.sponsorCode || '').trim().toUpperCase();
      const parentIsBRP = parentSponsor.isBranchPartner || parentCodeUpper.startsWith('BRP-') || parentCodeUpper.startsWith('BR-');
      const parentIsBA = parentCodeUpper.startsWith('BA-') || parentCodeUpper.startsWith('A/');

      if (isPartnerRole) {
        // Business Partner can be under a Branch Partner or Direct to Company
        if (!parentIsBRP && parentSponsor.sponsorId) {
          throw new Error('A Business Partner can only be created under a Branch Partner or Direct to Branch.');
        }
      } else if (isAssociateRole) {
        // Business Associate must be under a Business Partner
        if (parentIsBA) {
          throw new Error('Hierarchy limit reached: Sub-associates cannot have child associates under them. Referring sponsor must be a Business Partner.');
        }
      }

      if (resolvedBranchIds.length === 0 && parentSponsor.branchIds && parentSponsor.branchIds.length > 0) {
        resolvedBranchIds = parentSponsor.branchIds;
      }
    }

    // Explicit 3-Tier ID sequence: BRP for Branch Partner, BP for Business Partner, BA for Business Associate
    const prefixType = isBranchPartnerRole ? 'BRP' : (isPartnerRole ? 'BP' : (isAssociateRole ? 'BA' : (resolvedParentId ? 'BA' : 'BP')));
    const counterKey = `GNE-${prefixType}-${fyStr}`;
    const seqNum = await Counter.getNextSequence(counterKey, null, 3);
    const sponsorCode = `${prefixType}-${sDay}/${sMonthNum}/${fyStr}/${seqNum}`;

    const sponsorData = {
      name,
      sponsorCode,
      sponsorId: isBranchPartnerRole ? null : resolvedParentId,
      branchIds: resolvedBranchIds,
      isBranchPartner: isBranchPartnerRole,
      password: password || '123456',
      mobile: mobile || '',
      role: 'sponsor',
      address: address || currentAddress || '',
      currentAddress: currentAddress || address || '',
      permanentAddress: permanentAddress || '',
      sameAsCurrentAddress: Boolean(sameAsCurrentAddress),
      dob: dob || '',
      occupation: occupation || '',
      gender: gender || 'Male',
      nomineeName: nomineeName || '',
      nomineeRelation: nomineeRelation || '',
      nomineeAge: nomineeAge ? Number(nomineeAge) : undefined,
      panCard: panCard || '',
      aadhaarCard: aadhaarCard || '',
      relationType: relationType || data.guardianRelation || 'S/o',
      fatherOrHusbandName: fatherOrHusbandName || data.guardianName || '',
      photo: data.photo || data.profileImage || '',
      profileImage: data.profileImage || data.photo || '',
      signature: data.signature || '',
      commissionRate: Number(commissionRate) || 0,
    };

    if (userEmail) {
      sponsorData.email = userEmail;
    }

    const sponsor = new User(sponsorData);
    await sponsor.save();

    // Dedicated Personal Ledger for Every Developer (BRP, BP, and BA all have personal ledgers for earned commissions)
    let personalLedger = await Ledger.findOne({ sponsorId: sponsor._id });
    if (!personalLedger) {
      personalLedger = new Ledger({
        name: sponsor.name || 'Business Developer',
        sponsorId: sponsor._id,
        empId: sponsor.sponsorCode || '',
        profileImage: sponsor.profileImage,
        ledgerType: 'sponsor',
        isVoucherLedger: true,
        advance: 0
      });
      await personalLedger.save();
    }
    sponsor.ledgerId = personalLedger._id;
    await sponsor.save();

    // If created as Branch Partner, automatically link to the branch's branchPartnerIds array
    if (isBranchPartnerRole && resolvedBranchIds.length > 0) {
      await Branch.updateMany(
        { _id: { $in: resolvedBranchIds } },
        {
          $addToSet: { branchPartnerIds: sponsor._id }
        }
      );
      // If branch has no legacy single branchPartnerId set, set it as default
      await Branch.updateMany(
        { _id: { $in: resolvedBranchIds }, $or: [{ branchPartnerId: null }, { branchPartnerId: { $exists: false } }] },
        { $set: { branchPartnerId: sponsor._id } }
      );
    }

    return sponsor;
  }

  async updateSponsor(id, data) {
    const updateData = { ...data };
    const unsetData = {};

    if (updateData.branchId) {
      updateData.branchIds = [updateData.branchId];
      delete updateData.branchId;
    }

    // Clean up and validate email
    if (updateData.email !== undefined) {
      const trimmedEmail = typeof updateData.email === 'string' ? updateData.email.trim() : '';
      if (!trimmedEmail) {
        delete updateData.email;
        unsetData.email = 1;
      } else {
        updateData.email = trimmedEmail;
        const existing = await User.findOne({ email: trimmedEmail, _id: { $ne: id } });
        if (existing) {
          throw new Error('A user with this email address is already registered. Please choose another email.');
        }
      }
    }

    const isBranchPartnerRole = updateData.roleType === 'branch_partner' || updateData.isBranchPartner === true;
    if (isBranchPartnerRole) {
      updateData.isBranchPartner = true;
      updateData.sponsorId = null;
    } else if (updateData.roleType === 'partner' || updateData.roleType === 'associate') {
      updateData.isBranchPartner = false;
    }

    if (updateData.sponsorId !== undefined) {
      if (updateData.sponsorId === 'company' || updateData.sponsorId === 'direct' || !updateData.sponsorId) {
        updateData.sponsorId = null;
      } else if (updateData.sponsorId) {
        const parentSponsor = await User.findById(updateData.sponsorId);
        if (!parentSponsor) {
          throw new Error('Referring sponsor not found');
        }

        const parentCodeUpper = String(parentSponsor.sponsorCode || '').trim().toUpperCase();
        const parentIsBRP = parentSponsor.isBranchPartner === true || parentCodeUpper.startsWith('BRP-') || parentCodeUpper.startsWith('BR-');
        const parentIsBA = parentCodeUpper.startsWith('BA-') || parentCodeUpper.startsWith('A/');

        // In 3-tier hierarchy:
        // Level 1: Branch Partner (BRP)
        // Level 2: Business Partner (BP) -> Reports to Branch Partner or Direct
        // Level 3: Business Associate (BA) -> Reports to Business Partner
        //
        // If assigning under a Branch Partner, this developer is a Business Partner (Level 2).
        // Business Partners CAN have child sub-sponsors (Business Associates), so having children is 100% allowed!
        // Only if assigning under a regular Business Partner (making this developer a Level 3 Business Associate)
        // do we verify they don't have children, because Level 3 associates cannot have sub-developers!
        if (!parentIsBRP) {
          if (parentIsBA) {
            throw new Error('Hierarchy limit reached: Business Associates cannot have child developers under them. Referring sponsor must be a Business Partner.');
          }
          const hasChildren = await User.countDocuments({ sponsorId: id, role: { $in: ['sponsor', 'agent'] } });
          if (hasChildren > 0) {
            throw new Error('This Business Partner already has Business Associates registered under them and cannot be converted into an Associate under another Partner.');
          }
          if (parentSponsor.sponsorId) {
            const grandParent = await User.findById(parentSponsor.sponsorId);
            const isGrandParentBRP = grandParent && (grandParent.isBranchPartner === true || String(grandParent.sponsorCode || '').trim().toUpperCase().startsWith('BRP-'));
            if (!isGrandParentBRP) {
              throw new Error('Hierarchy limit reached: Maximum 3 levels allowed (Branch Partner -> Business Partner -> Business Associate).');
            }
          }
        }
      }
    }

    if (updateData.password && updateData.password.trim()) {
      const bcrypt = require('bcrypt');
      const salt = await bcrypt.genSalt(10);
      updateData.password = await bcrypt.hash(updateData.password.trim(), salt);
    } else {
      delete updateData.password;
    }

    if (updateData.photo !== undefined) {
      updateData.profileImage = updateData.photo || '';
    } else if (updateData.profileImage !== undefined) {
      updateData.photo = updateData.profileImage || '';
    }

    const updateOps = { $set: updateData };
    if (Object.keys(unsetData).length > 0) {
      updateOps.$unset = unsetData;
    }

    const sponsor = await User.findByIdAndUpdate(id, updateOps, { new: true })
      .populate('sponsorId', 'name sponsorCode mobile email branchIds')
      .populate('branchIds', 'name location');

    if (sponsor) {
      const ledgerUpdate = {
        name: sponsor.name || 'Business Developer',
        empId: sponsor.sponsorCode || sponsor.customerId || '',
        profileImage: sponsor.profileImage || sponsor.photo || '',
      };
      const ledgerFilter = sponsor.ledgerId
        ? { $or: [{ sponsorId: sponsor._id }, { _id: sponsor.ledgerId }] }
        : { sponsorId: sponsor._id };
      await Ledger.updateMany(ledgerFilter, { $set: ledgerUpdate });

      if (updateData.sponsorId !== undefined || isBranchPartnerRole) {
        const resolvedBrpId = await this._resolveBranchPartnerFromHierarchy(sponsor);
        if (resolvedBrpId) {
          const childDevs = await User.find({ sponsorId: sponsor._id, role: { $in: ['sponsor', 'agent'] } })
            .select('_id')
            .lean();
          const affectedSponsorIds = [sponsor._id, ...childDevs.map((c) => c._id)];
          await Promise.all([
            PlotBooking.updateMany(
              { sponsorId: { $in: affectedSponsorIds } },
              { $set: { branchPartnerId: resolvedBrpId } }
            ),
            PlotProductBooking.updateMany(
              { sponsorId: { $in: affectedSponsorIds } },
              { $set: { branchPartnerId: resolvedBrpId } }
            ),
          ]);
        }
      }
    }

    return sponsor;
  }

  async resetSponsorPassword(id, newPassword) {
    const sponsor = await User.findById(id);
    if (!sponsor) {
      throw new Error('Sponsor not found');
    }
    const pwd = newPassword && newPassword.trim() ? newPassword.trim() : '123456';
    // User schema has a pre("save") hook that automatically hashes sponsor.password with bcrypt.genSalt(10).
    // Setting plain password ensures it is hashed exactly once.
    sponsor.password = pwd;
    await sponsor.save();
    return { message: `Password reset successfully for sponsor ${sponsor.name}`, defaultPassword: pwd };
  }

  async deleteSponsor(id) {
    const customerCount = await User.countDocuments({ sponsorId: id });
    if (customerCount > 0) {
      throw ApiError.badRequest(`Cannot delete business developer. ${customerCount} customer(s) are assigned to this developer.`);
    }
    const bookingCount = await PlotBooking.countDocuments({ sponsorId: id });
    if (bookingCount > 0) {
      throw ApiError.badRequest(`Cannot delete business developer. ${bookingCount} plot booking(s) are associated with this developer.`);
    }
    const sponsor = await User.findByIdAndDelete(id);
    if (!sponsor) {
      throw ApiError.notFound('Business developer not found');
    }
    return { message: 'Business developer deleted successfully' };
  }

  async toggleSponsorBlock(id) {
    const sponsor = await User.findById(id);
    if (!sponsor) {
      throw new Error('Sponsor not found');
    }
    sponsor.isBlocked = !sponsor.isBlocked;
    await sponsor.save();
    return sponsor;
  }

  async syncLegacyUserCustomers() {
    try {
      const legacyCustomers = await User.find({ role: 'customer' });
      for (const legacy of legacyCustomers) {
        const exists = await PlotCustomer.findById(legacy._id);
        if (!exists) {
          await PlotCustomer.create({
            _id: legacy._id,
            customerId: legacy.customerCode || legacy.customerId || `CUST-${legacy._id.toString().slice(-6)}`,
            name: legacy.name,
            mobile: legacy.mobile || '',
            email: legacy.email || '',
            address: legacy.address || '',
            currentAddress: legacy.currentAddress || '',
            permanentAddress: legacy.permanentAddress || '',
            sameAsCurrentAddress: legacy.sameAsCurrentAddress || false,
            fatherOrHusbandName: legacy.fatherOrHusbandName || '',
            relationType: legacy.relationType || 'Son of',
            gender: legacy.gender || 'Male',
            age: legacy.age,
            dob: legacy.dob || '',
            occupation: legacy.occupation || '',
            panCard: legacy.panCard || '',
            aadhaarCard: legacy.aadhaarCard || '',
            nomineeName: legacy.nomineeName || '',
            nomineeRelation: legacy.nomineeRelation || '',
            nomineeAge: legacy.nomineeAge,
            accountHolderName: legacy.accountHolderName || '',
            bankName: legacy.bankName || '',
            bankBranch: legacy.bankBranch || '',
            accountNumber: legacy.accountNumber || '',
            ifscCode: legacy.ifscCode || '',
            photo: legacy.photo || legacy.profileImage || '',
            signature: legacy.signature || '',
            sponsorId: legacy.sponsorId || null,
            isBlocked: legacy.isBlocked || false,
            createdAt: legacy.createdAt,
            updatedAt: legacy.updatedAt,
          });
        }
      }
    } catch (err) {
      console.error('Legacy customer sync notice:', err.message);
    }
  }

  async getCustomers(query = {}) {
    await this.syncLegacyUserCustomers();
    const { search, page = 1, limit = 50, sponsorId, associateId } = query;
    const filter = {};

    if (sponsorId) {
      const sponsorUser = await User.findById(sponsorId).select('_id sponsorId role sponsorCode isBranchPartner branchIds').lean();
      if (sponsorUser) {
        const isBRP = Boolean(sponsorUser.isBranchPartner) || Boolean(sponsorUser.sponsorCode && (sponsorUser.sponsorCode.startsWith('BRP-') || sponsorUser.sponsorCode.startsWith('BR-')));
        let bpBranches = [];
        if (isBRP) {
          bpBranches = await Branch.find({
            $or: [
              { branchPartnerId: sponsorUser._id },
              { branchPartnerIds: sponsorUser._id },
              ...(sponsorUser.branchIds?.length > 0 ? [{ _id: { $in: sponsorUser.branchIds } }] : [])
            ]
          }).select('_id').lean();
        } else {
          bpBranches = await Branch.find({
            $or: [
              { branchPartnerId: sponsorUser._id },
              { branchPartnerIds: sponsorUser._id }
            ]
          }).select('_id').lean();
        }

        const isBranchPartner = isBRP || bpBranches.length > 0;

        if (isBranchPartner) {
          // Branch Partner: strictly see customers within their own hierarchy tree (BPs & BAs under this BRP)
          const subIds = await this.getHierarchySubordinateIds(sponsorUser._id);
          const allowedSponsorIds = [sponsorUser._id, ...subIds];

          if (associateId && associateId !== 'all') {
            const isAllowed = allowedSponsorIds.some((id) => String(id) === String(associateId));
            filter.sponsorId = isAllowed ? associateId : null;
          } else {
            filter.sponsorId = { $in: allowedSponsorIds };
          }
        } else if (!sponsorUser.sponsorId) {
          // Business Partner: can see customers under all their Business Associates
          const subBAs = await User.find({
            sponsorId: sponsorUser._id,
            role: { $in: ['sponsor', 'agent'] }
          }).select('_id').lean();
          const subIds = subBAs.map(b => b._id);

          if (associateId && associateId !== 'all') {
            filter.sponsorId = associateId;
          } else {
            filter.sponsorId = { $in: [sponsorUser._id, ...subIds] };
          }
        } else {
          // Business Associate: can only see their direct customers
          filter.sponsorId = sponsorUser._id;
        }
      } else {
        filter.sponsorId = sponsorId;
      }
    } else if (associateId && associateId !== 'all') {
      filter.sponsorId = associateId;
    }

    if (search) {
      const searchConditions = [
        { customerId: { $regex: search, $options: 'i' } },
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { mobile: { $regex: search, $options: 'i' } },
        { 'coCustomers.name': { $regex: search, $options: 'i' } },
        { 'coCustomers.mobile': { $regex: search, $options: 'i' } },
        { 'coCustomers.aadhaarCard': { $regex: search, $options: 'i' } }
      ];
      if (filter.sponsorId) {
        filter.$and = [{ sponsorId: filter.sponsorId }, { $or: searchConditions }];
        delete filter.sponsorId;
      } else {
        filter.$or = searchConditions;
      }
    }

    const skip = (Number(page) - 1) * Number(limit);
    const total = await PlotCustomer.countDocuments(filter);
    const rawCustomers = await PlotCustomer.find(filter)
      .populate({
        path: 'sponsorId',
        select: 'name sponsorCode mobile email photo signature sponsorId',
        populate: {
          path: 'sponsorId',
          select: 'name sponsorCode mobile email'
        }
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit))
      .lean();

    const customerIds = rawCustomers.map(c => c._id);
    const bookingStats = await PlotBooking.aggregate([
      { $match: { customerId: { $in: customerIds }, status: { $ne: 'CANCELLED' } } },
      {
        $group: {
          _id: '$customerId',
          bookingCount: { $sum: 1 },
          totalValue: { $sum: { $ifNull: ['$plotValue', 0] } },
          totalDue: { $sum: { $ifNull: ['$remainingAmount', 0] } },
          latestBookingDate: { $max: '$bookingDate' }
        }
      }
    ]);
    const statsMap = new Map(bookingStats.map(s => [s._id.toString(), s]));

    const customers = rawCustomers.map(c => {
      const stats = statsMap.get(c._id.toString()) || {};
      return {
        ...c,
        bookingCount: stats.bookingCount || 0,
        totalBookingValue: stats.totalValue || 0,
        totalDue: stats.totalDue || 0,
        latestBookingDate: stats.latestBookingDate || null
      };
    });

    return { customers, pagination: { total, page: Number(page), pages: Math.ceil(total / Number(limit)) } };
  }

  _normalizeCoCustomers(coCustomers) {
    if (!Array.isArray(coCustomers)) return [];
    return coCustomers
      .filter((c) => c && typeof c === 'object' && String(c.name || '').trim())
      .map((c) => {
        const curAddr = String(c.currentAddress || c.address || '').trim();
        const sameAddr = Boolean(c.sameAsCurrentAddress);
        return {
          name: String(c.name).trim(),
          mobile: String(c.mobile || '').trim(),
          email: String(c.email || '').trim(),
          gender: ['Male', 'Female', 'Other'].includes(c.gender) ? c.gender : 'Male',
          age: c.age !== undefined && c.age !== '' && !Number.isNaN(Number(c.age)) ? Number(c.age) : undefined,
          relationType: String(c.relationType || 'Son of').trim(),
          fatherOrHusbandName: String(c.fatherOrHusbandName || '').trim(),
          aadhaarCard: String(c.aadhaarCard || '').trim(),
          panCard: String(c.panCard || '').trim().toUpperCase(),
          currentAddress: curAddr,
          permanentAddress: sameAddr ? curAddr : String(c.permanentAddress || '').trim(),
          sameAsCurrentAddress: sameAddr,
          nomineeName: String(c.nomineeName || '').trim(),
          nomineeRelation: String(c.nomineeRelation || '').trim(),
          nomineeAge: c.nomineeAge !== undefined && c.nomineeAge !== '' && !Number.isNaN(Number(c.nomineeAge)) ? Number(c.nomineeAge) : undefined,
          accountHolderName: String(c.accountHolderName || '').trim(),
          bankName: String(c.bankName || '').trim(),
          bankBranch: String(c.bankBranch || '').trim(),
          accountNumber: String(c.accountNumber || '').trim(),
          ifscCode: String(c.ifscCode || '').trim().toUpperCase(),
          photo: String(c.photo || '').trim(),
          signature: String(c.signature || '').trim(),
        };
      });
  }

  async _ensureUniqueAadhaarList(aadhaarValues = [], excludeCustomerId = null) {
    const seenInPayload = new Set();
    for (const rawVal of aadhaarValues) {
      const cleanAadhaar = rawVal ? String(rawVal).replace(/\D/g, '').trim() : '';
      if (!cleanAadhaar) continue;
      if (seenInPayload.has(cleanAadhaar)) {
        throw new Error(`Duplicate Aadhaar Card number (${String(rawVal).trim()}) found among customers in the same form.`);
      }
      seenInPayload.add(cleanAadhaar);

      const aadhaarPattern = cleanAadhaar.split('').join('[\\s-]*');
      const regex = new RegExp(`^${aadhaarPattern}$`, 'i');
      const query = {
        $or: [
          { aadhaarCard: { $regex: regex } },
          { 'coCustomers.aadhaarCard': { $regex: regex } },
        ],
      };
      if (excludeCustomerId) {
        query._id = { $ne: excludeCustomerId };
      }

      const existingCustomer = await PlotCustomer.findOne(query).lean();
      if (existingCustomer) {
        const existingId = existingCustomer.customerId || existingCustomer.customerCode || existingCustomer._id;
        throw new Error(`A customer with Aadhaar Card number (${String(rawVal).trim()}) already exists (Customer: ${existingCustomer.name} - ID: ${existingId}). Duplicate registrations are not allowed.`);
      }
    }
  }

  async createCustomer(data) {
    const {
      sponsorId, name, email, mobile, gender, age, relationType, fatherOrHusbandName,
      address, currentAddress, permanentAddress, sameAsCurrentAddress, aadhaarCard, panCard,
      nomineeName, nomineeRelation, nomineeAge, accountHolderName, bankName, bankBranch, accountNumber, ifscCode,
      photo, signature, coCustomers
    } = data;

    let resolvedSponsorId = sponsorId === 'company' || sponsorId === 'direct' || !sponsorId ? null : sponsorId;
    if (resolvedSponsorId) {
      const sponsorDoc = await User.findById(resolvedSponsorId);
      if (!sponsorDoc) {
        throw new Error('Selected sponsor not found');
      }
      if (!sponsorDoc.sponsorId) {
        throw new Error('Customers can only be registered under a Business Associate (BA), not directly under a Business Partner (BP).');
      }
    }

    const normalizedCoCustomers = this._normalizeCoCustomers(coCustomers);
    await this._ensureUniqueAadhaarList([
      aadhaarCard,
      ...normalizedCoCustomers.map((c) => c.aadhaarCard),
    ]);

    // Customer ID: e.g. PC-23/09/2627/001
    const now = new Date();
    const cDay = String(now.getDate()).padStart(2, '0');
    const cMonthNum = String(now.getMonth() + 1).padStart(2, '0');
    const curYear = now.getFullYear();
    const curMonth = now.getMonth(); // 0-indexed, 3 = April
    const startYr = curMonth >= 3 ? curYear : curYear - 1;
    const endYr = startYr + 1;
    const fyStr = `${String(startYr).slice(-2)}${String(endYr).slice(-2)}`;

    const seq = await Counter.getNextSequence(`PLOT_CUST_FY_${fyStr}`, null, 3);
    const customerId = `PC-${cDay}/${cMonthNum}/${fyStr}/${seq}`;

    const customer = new PlotCustomer({
      customerId,
      sponsorId: resolvedSponsorId,
      name,
      email: email || '',
      mobile: mobile || '',
      gender: gender || 'Male',
      age,
      relationType: relationType || 'Son of',
      fatherOrHusbandName: fatherOrHusbandName || '',
      address: currentAddress || address || '',
      currentAddress: currentAddress || address || '',
      permanentAddress: sameAsCurrentAddress ? (currentAddress || address || '') : (permanentAddress || ''),
      sameAsCurrentAddress: Boolean(sameAsCurrentAddress),
      aadhaarCard: aadhaarCard || '',
      panCard: panCard || '',
      nomineeName: nomineeName || '',
      nomineeRelation: nomineeRelation || '',
      nomineeAge,
      accountHolderName: accountHolderName || '',
      bankName: bankName || '',
      bankBranch: bankBranch || '',
      accountNumber: accountNumber || '',
      ifscCode: ifscCode || '',
      photo: photo || '',
      signature: signature || '',
      coCustomers: normalizedCoCustomers,
    });
    await customer.save();
    return customer;
  }

  async getCustomerById(id) {
    const customer = await PlotCustomer.findById(id).populate('sponsorId', 'name sponsorCode mobile email photo signature');
    if (!customer) {
      const user = await User.findById(id).populate('sponsorId', 'name sponsorCode mobile email photo signature');
      if (user && user.role === 'customer') return user;
      throw new Error('Customer not found');
    }
    return customer;
  }

  async updateCustomer(id, data) {
    if (data.sponsorId === 'company' || data.sponsorId === 'direct') {
      data.sponsorId = null;
    } else if (data.sponsorId) {
      const sponsorDoc = await User.findById(data.sponsorId);
      if (!sponsorDoc) {
        throw new Error('Selected sponsor not found');
      }
      if (!sponsorDoc.sponsorId) {
        throw new Error('Customers can only be registered under a Business Associate (BA), not directly under a Business Partner (BP).');
      }
    }

    if (Array.isArray(data.coCustomers)) {
      data.coCustomers = this._normalizeCoCustomers(data.coCustomers);
    }

    await this._ensureUniqueAadhaarList(
      [
        data.aadhaarCard,
        ...(Array.isArray(data.coCustomers) ? data.coCustomers.map((c) => c.aadhaarCard) : []),
      ],
      id
    );

    const customer = await PlotCustomer.findByIdAndUpdate(id, data, { new: true }).populate('sponsorId', 'name sponsorCode mobile email photo signature');
    return customer;
  }

  async deleteCustomer(id) {
    const bookingCount = await PlotBooking.countDocuments({ customerId: id });
    if (bookingCount > 0) {
      throw new Error(`Cannot delete customer. ${bookingCount} plot booking(s) exist for this customer.`);
    }
    let customer = await PlotCustomer.findByIdAndDelete(id);
    if (!customer) {
      customer = await User.findByIdAndDelete(id);
    }
    if (!customer) {
      throw new Error('Customer not found');
    }
    return { message: 'Customer deleted successfully' };
  }

  async searchCustomers(searchTerm) {
    if (!searchTerm || typeof searchTerm !== 'string' || !searchTerm.trim()) {
      return [];
    }
    const cleanTerm = searchTerm.trim();
    return PlotCustomer.find({
      $or: [
        { customerId: { $regex: cleanTerm, $options: 'i' } },
        { name: { $regex: cleanTerm, $options: 'i' } },
        { mobile: { $regex: cleanTerm, $options: 'i' } },
        { email: { $regex: cleanTerm, $options: 'i' } },
        { 'coCustomers.name': { $regex: cleanTerm, $options: 'i' } },
        { 'coCustomers.mobile': { $regex: cleanTerm, $options: 'i' } },
      ],
    })
      .populate('sponsorId', 'name sponsorCode mobile')
      .limit(20)
      .lean();
  }
}

module.exports = new PlotDeveloperService();
