const User = require('../models/user');
const Voucher = require('../models/voucher');
const Ledger = require('../models/ledger');
const employee = require('../models/employee');
const Entry = require('../models/entry');
const Branch = require('../models/branch');
const accountingService = require('../services/accountingService');
const mongoose = require('mongoose');
const { generateVoucherNo } = require('../utils/voucherHelper');

async function hasManagerVoucherAccess(managerUserId, jwtBranchIds, voucher, session = null) {
  const query = User.findById(managerUserId).select('branchIds').lean();
  if (session) query.session(session);
  const dbUser = await query;
  const managerBranchIds = ((dbUser?.branchIds && dbUser.branchIds.length > 0)
    ? dbUser.branchIds
    : (Array.isArray(jwtBranchIds) ? jwtBranchIds : [])).map(b => b.toString());

  if (managerBranchIds.length === 0) return false;

  if (voucher.branchId && managerBranchIds.includes(voucher.branchId.toString())) {
    return true;
  }

  const creatorId = voucher.createdBy?._id || voucher.createdBy;
  if (creatorId) {
    const cQuery = User.findById(creatorId).select('branchIds').lean();
    if (session) cQuery.session(session);
    const creatorUser = await cQuery;
    if (creatorUser?.branchIds?.some(b => managerBranchIds.includes(b.toString()))) {
      return true;
    }
  }

  return false;
}

async function validateBankDisbursementPermission(userId, userRole, paymentLedger, session = null) {
  if (!paymentLedger || paymentLedger.ledgerType !== 'bank' || userRole === 'developer') {
    return null;
  }
  const query = User.findById(userId).select('bankPermissions role').lean();
  if (session) query.session(session);
  const caller = await query;
  const bPerm = caller?.bankPermissions;
  if (bPerm) {
    if (bPerm.accessScope === 'none' || bPerm.allowPayments === false) {
      return "You do not have authorization to select or disburse corporate bank accounts for payment vouchers.";
    }
    if (bPerm.accessScope === 'selected' && bPerm.allowedBankIds) {
      const allowedIds = (bPerm.allowedBankIds || []).map(id => id.toString());
      if (!allowedIds.includes(paymentLedger._id.toString())) {
        return "You are not authorized to disburse from this designated bank account.";
      }
    }
  }
  return null;
}

exports.getVouchers = async (req, res, next) => {
  try {
    const query = { type: 'MANUAL' };

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (isGlobalAdmin) {
      // Global admins/superadmins can see all manual vouchers (optional branch filter in query)
      if (req.query.branchId && req.query.branchId !== 'all') {
        query.branchId = req.query.branchId;
      }
    } else if (isBranchManager) {
      // Branch manager sees all vouchers within their assigned branches,
      // as well as any vouchers created by staff (e.g. accountants, cashiers) attached to their branches
      const dbUser = await User.findById(req.userid).select('branchIds').lean();
      const managerBranchIds = (dbUser?.branchIds && dbUser.branchIds.length > 0)
        ? dbUser.branchIds
        : (Array.isArray(req.user?.branchIds) ? req.user.branchIds : []);

      if (managerBranchIds.length > 0) {
        const branchUserIds = await User.find({ branchIds: { $in: managerBranchIds } }).distinct('_id');
        query.$or = [
          { branchId: { $in: managerBranchIds } },
          { createdBy: { $in: branchUserIds } }
        ];
      } else {
        query.createdBy = req.userid;
      }
    } else {
      // Individual operational roles (Cashier, Accountant, Operator, Sales, Staff, etc.)
      // only see vouchers they themselves created.
      query.createdBy = req.userid;
    }

    if (req.query.status && req.query.status !== 'all') {
      query.status = req.query.status;
    }

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 0;

    let voucherQuery = Voucher.find(query)
      .sort({ voucherNo: -1, createdAt: -1 })
      .populate('employeeId')
      .populate({
        path: 'ledgerId',
        select: 'name ledgerType profileImage employeeId kisanSellerId sponsorId',
        populate: [
          { path: 'employeeId', select: 'employeeName acHolderName bankName bankbranch acnumber ifscCode upi' },
          { path: 'kisanSellerId', select: 'name bankDetails' },
          { path: 'sponsorId', select: 'name accountHolderName bankName bankBranch accountNumber ifscCode' }
        ]
      })
      .populate('paymentLedgerId', 'name bankName accountNumber ledgerType')
      .populate('sponsorId', 'name sponsorCode customerId email mobile accountHolderName bankName bankBranch accountNumber ifscCode')
      .populate('approvedBy', 'name email role')
      .populate('createdBy', 'name email role')
      .populate('paymentTranches.paidBy', 'name email')
      .populate('paymentTranches.paymentLedgerId', 'name bankName accountNumber ledgerType');

    let total = 0;
    let pages = 1;

    if (limit > 0) {
      total = await Voucher.countDocuments(query);
      pages = Math.ceil(total / limit);
      voucherQuery = voucherQuery.skip((page - 1) * limit).limit(limit);
    }

    const vouchers = await voucherQuery.lean();
    return res.status(200).json({
      list: vouchers,
      ...(limit > 0 ? { pagination: { page, limit, total, pages } } : {})
    });
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

exports.getVoucherDetails = async (req, res, next) => {
  try {
    const voucher = await Voucher.findById(req.params.id)
      .populate('employeeId')
      .populate({
        path: 'ledgerId',
        populate: [
          { path: 'employeeId', select: 'employeeName acHolderName bankName bankbranch acnumber ifscCode upi' },
          { path: 'kisanSellerId', select: 'name bankDetails' },
          { path: 'sponsorId', select: 'name accountHolderName bankName bankBranch accountNumber ifscCode' }
        ]
      })
      .populate('paymentLedgerId', 'name bankName accountNumber ledgerType')
      .populate('sponsorId', 'name sponsorCode customerId email mobile accountHolderName bankName bankBranch accountNumber ifscCode')
      .populate('approvedBy', 'name email role')
      .populate('rejectedBy', 'name email role')
      .populate('createdBy', 'name email role')
      .populate('paymentTranches.paidBy', 'name email role')
      .populate('paymentTranches.paymentLedgerId', 'name bankName accountNumber ledgerType');

    if (!voucher) return res.status(404).json({ message: 'Voucher not found' });

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasBranchAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher);
        if (!hasBranchAccess) {
          return res.status(403).json({ message: 'Permission denied: Voucher belongs to another branch' });
        }
      } else {
        const isOwner = voucher.createdBy?._id?.toString() === req.userid?.toString() || voucher.createdBy?.toString() === req.userid?.toString();
        if (!isOwner) {
          return res.status(403).json({ message: 'Permission denied: You can only view your own created vouchers' });
        }
      }
    }

    return res.status(200).json(voucher);
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

const sanitizeReceiverBankDetails = (raw) => {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleaned = {
    accountHolderName: String(raw.accountHolderName || '').trim(),
    bankName: String(raw.bankName || '').trim(),
    accountNumber: String(raw.accountNumber || '').trim(),
    ifscCode: String(raw.ifscCode || '').trim().toUpperCase(),
    branchName: String(raw.branchName || '').trim(),
    upiId: String(raw.upiId || '').trim(),
  };
  const hasAny = Object.values(cleaned).some(Boolean);
  return hasAny ? cleaned : undefined;
};

exports.createVoucher = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    let { ledgerId, newLedgerName, date, amount, narration, autoApprove = false, initialPayment = 0, paymentMode = 'CASH', paymentLedgerId = null, referenceNo = '', receiverBankDetails = null } = req.body;
    const amountNum = Number(amount) || 0;
    if (amountNum <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0" });
    }

    let targetLedger;
    if (newLedgerName) {
      const cleanName = newLedgerName.trim();
      if (!cleanName) return res.status(400).json({ message: "Ledger name cannot be empty" });

      targetLedger = await Ledger.findOne({
        name: cleanName,
        ledgerType: 'custom'
      }).session(session);

      if (!targetLedger) {
        targetLedger = new Ledger({
          name: cleanName,
          ledgerType: 'custom',
          userId: req.userid,
          isVoucherLedger: true,
          advance: 0
        });
        await targetLedger.save({ session });
      }
    } else if (ledgerId) {
      targetLedger = await Ledger.findById(ledgerId).session(session);
    }

    if (!targetLedger) {
      return res.status(404).json({ message: "Ledger not found" });
    }

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);

    if (autoApprove && !isGlobalAdmin) {
      const rawPerms = req.user?.permissions instanceof Map
        ? Object.fromEntries(req.user.permissions)
        : (req.user?.permissions || {});
      const hasVoucherApprove = Array.isArray(rawPerms.voucher) && rawPerms.voucher.includes(3);
      const hasEmpPay = targetLedger.ledgerType === 'employee' && Array.isArray(rawPerms.employee_pay) && rawPerms.employee_pay.includes(2);
      const hasSellerPay = targetLedger.ledgerType === 'kisan' && Array.isArray(rawPerms.seller_pay) && rawPerms.seller_pay.includes(2);
      if (!hasVoucherApprove && !hasEmpPay && !hasSellerPay) {
        return res.status(403).json({ message: "Permission denied: You are not authorized for direct payment / auto-approval." });
      }
    }

    // Resolve treasury source ledger (Cash / Bank account to disburse from)
    let resolvedPaymentLedger = null;

    if (paymentLedgerId) {
      resolvedPaymentLedger = await Ledger.findById(paymentLedgerId).session(session);
      if (resolvedPaymentLedger && resolvedPaymentLedger.ledgerType === 'user_cash' && !isGlobalAdmin) {
        const isOwnCash = resolvedPaymentLedger.assignedUserId?.toString() === req.userid?.toString();
        if (!isOwnCash) {
          return res.status(403).json({ message: "Security Warning: You can only disburse cash from your own assigned cash ledger." });
        }
      }
    } else if (paymentMode === 'CASH') {
      resolvedPaymentLedger = await Ledger.findOne({ assignedUserId: req.userid, ledgerType: 'user_cash' }).session(session);
    } else {
      resolvedPaymentLedger = await Ledger.findOne({ ledgerType: 'bank', status: 'active' }).session(session);
    }

    const bankPermErr = await validateBankDisbursementPermission(req.userid, userRole, resolvedPaymentLedger, session);
    if (bankPermErr) {
      return res.status(403).json({ message: bankPermErr });
    }

    let branchId;
    const dbCreator = await User.findById(req.userid).session(session).select('branchIds role').lean();
    if (dbCreator?.branchIds && dbCreator.branchIds.length > 0) {
      branchId = dbCreator.branchIds[0];
    } else if (req.user?.branchIds && req.user.branchIds.length > 0) {
      branchId = req.user.branchIds[0];
    } else if (targetLedger.ledgerType === 'employee' && targetLedger.employeeId) {
      const emp = await employee.findById(targetLedger.employeeId).session(session);
      if (emp) branchId = emp.branchId;
    }
    if (!branchId) {
      const defaultBranch = await Branch.findOne().session(session);
      if (defaultBranch) branchId = defaultBranch._id;
    }
    if (!branchId) {
      return res.status(400).json({ message: "No branch found. Please create a branch first." });
    }

    const voucherNo = await generateVoucherNo(date ? new Date(date) : new Date(), session);

    // Initial status: PENDING unless autoApprove is explicitly requested by superadmin/admin
    const reqInitialPayment = Math.min(Math.max(Number(initialPayment) || 0, 0), amountNum);
    const initialStatus = autoApprove ? 'APPROVED' : 'PENDING';
    const initPaidNum = autoApprove ? reqInitialPayment : 0;
    const remainingNum = amountNum - initPaidNum;

    const cleanedReceiverBank = paymentMode !== 'CASH' ? sanitizeReceiverBankDetails(receiverBankDetails) : undefined;

    let tranches = [];
    if (initPaidNum > 0 && initialStatus !== 'PENDING') {
      tranches.push({
        amount: initPaidNum,
        paymentDate: date ? new Date(date) : new Date(),
        paymentMode,
        paymentLedgerId: resolvedPaymentLedger?._id || null,
        referenceNo,
        ...(cleanedReceiverBank ? { receiverBankDetails: cleanedReceiverBank } : {}),
        remarks: 'Initial disbursement on creation',
        paidBy: req.userid
      });
    }

    const finalStatus = initialStatus === 'PENDING' 
      ? 'PENDING' 
      : (initPaidNum >= amountNum ? 'PAID' : (initPaidNum > 0 ? 'PARTIALLY_PAID' : 'APPROVED'));

    const sourceAccountName = resolvedPaymentLedger ? resolvedPaymentLedger.name : (paymentMode === 'CASH' ? 'Cash Account' : 'Bank Account');

    const voucher = new Voucher({
      branchId,
      voucherNo,
      type: 'MANUAL',
      employeeId: targetLedger.employeeId || null,
      sponsorId: targetLedger.sponsorId || null,
      ledgerId: targetLedger._id,
      paymentLedgerId: resolvedPaymentLedger?._id || null,
      date: date ? new Date(date) : new Date(),
      totalAmount: amountNum,
      paidAmount: initPaidNum,
      remainingAmount: remainingNum,
      initialPayment: reqInitialPayment,
      status: finalStatus,
      createdBy: req.userid,
      approvedBy: autoApprove ? req.userid : null,
      approvedAt: autoApprove ? new Date() : null,
      paymentTranches: tranches,
      ...(cleanedReceiverBank ? { receiverBankDetails: cleanedReceiverBank } : {}),
      entries: [
        {
          accountName: targetLedger.name,
          type: 'DEBIT',
          amount: amountNum
        },
        {
          accountName: sourceAccountName,
          type: 'CREDIT',
          amount: amountNum
        }
      ],
      referenceType: 'MANUAL',
      remarks: narration
    });

    await voucher.save({ session });

    // If auto-approved or initial payment made, record expense ledger and debit treasury (cash/bank) ledger
    if (finalStatus !== 'PENDING') {
      const ledgerDebitAmount = initPaidNum > 0 ? initPaidNum : amountNum;
      await accountingService.recordLedgerEntry({
        ledgerId: targetLedger._id,
        employeeId: targetLedger.employeeId,
        sponsorId: targetLedger.sponsorId,
        branchId,
        date: date ? new Date(date) : new Date(),
        type: 'DEBIT',
        amount: ledgerDebitAmount,
        source: 'manual',
        voucherId: voucher._id,
        referenceId: voucher._id,
        remarks: narration || `Voucher ${voucherNo}`
      }, session);

      // Debit/deduct disbursement amount from Treasury Cash or Bank Ledger
      if (initPaidNum > 0 && resolvedPaymentLedger) {
        await accountingService.recordLedgerEntry({
          ledgerId: resolvedPaymentLedger._id,
          date: date ? new Date(date) : new Date(),
          type: 'DEBIT',
          amount: initPaidNum,
          source: 'voucher',
          voucherId: voucher._id,
          referenceId: voucher._id,
          remarks: `Voucher Disbursed #${voucherNo} - ${targetLedger.name} (${paymentMode})`
        }, session);
      }
    }

    await session.commitTransaction();
    session.endSession();

    return res.status(201).json({
      success: true,
      message: initialStatus === 'PENDING' ? "Voucher submitted for approval" : "Voucher created & approved successfully",
      voucher
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher creation error:", error);
    return next({ status: 500, message: error.message });
  }
};

// ── Voucher Approval & Edit-on-Approval Handler ──
exports.approveVoucher = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { approvedAmount, date, narration, ledgerId, disbursementAmount = 0, paymentMode = 'CASH', paymentLedgerId = null, referenceNo = '', receiverBankDetails = null } = req.body;

    const voucher = await Voucher.findById(id).session(session);
    if (!voucher) {
      return res.status(404).json({ message: "Voucher not found" });
    }

    if (voucher.status === 'PAID') {
      return res.status(400).json({ message: "Voucher is already fully paid" });
    }

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher, session);
        if (!hasAccess) {
          return res.status(403).json({ message: "Permission denied: Voucher belongs to another branch" });
        }
      } else {
        return res.status(403).json({ message: "Permission denied: Only managers and administrators can approve vouchers" });
      }
    }

    // Target ledger update if modified during approval
    let targetLedger = null;
    if (ledgerId) {
      targetLedger = await Ledger.findById(ledgerId).session(session);
    }
    if (!targetLedger && voucher.ledgerId) {
      targetLedger = await Ledger.findById(voucher.ledgerId).session(session);
    }
    if (!targetLedger) {
      const debitEntry = voucher.entries?.find(e => e.type === 'DEBIT');
      if (debitEntry) {
        targetLedger = await Ledger.findOne({ name: debitEntry.accountName }).session(session);
      }
    }

    // Resolve treasury source ledger (Cash / Bank account)
    let resolvedPaymentLedger = null;
    const disbNum = Math.max(Number(disbursementAmount) || 0, 0);
    if (disbNum > 0) {
      const userRole = req.user?.role;
      const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);

      if (paymentLedgerId) {
        resolvedPaymentLedger = await Ledger.findById(paymentLedgerId).session(session);
        if (resolvedPaymentLedger && resolvedPaymentLedger.ledgerType === 'user_cash' && !isGlobalAdmin) {
          const isOwnCash = resolvedPaymentLedger.assignedUserId?.toString() === req.userid?.toString();
          if (!isOwnCash) {
            return res.status(403).json({ message: "Security Warning: You can only disburse cash from your own assigned cash ledger." });
          }
        }
      } else if (paymentMode === 'CASH') {
        resolvedPaymentLedger = await Ledger.findOne({ assignedUserId: req.userid, ledgerType: 'user_cash' }).session(session);
      } else {
        resolvedPaymentLedger = await Ledger.findOne({ ledgerType: 'bank', status: 'active' }).session(session);
      }

      const bankPermErr = await validateBankDisbursementPermission(req.userid, userRole, resolvedPaymentLedger, session);
    if (bankPermErr) {
      return res.status(403).json({ message: bankPermErr });
    }
    }

    const finalTotal = approvedAmount ? Number(approvedAmount) : (voucher.totalAmount || voucher.entries?.[0]?.amount || 0);

    const prevPaid = Number(voucher.paidAmount) || 0;
    let additionalDisburse = 0;

    if (disbNum > prevPaid) {
      additionalDisburse = Math.min(disbNum - prevPaid, Math.max(0, finalTotal - prevPaid));
    } else if (prevPaid === 0) {
      additionalDisburse = disbNum > 0 
        ? Math.min(disbNum, finalTotal) 
        : Math.min(Number(voucher.initialPayment || 0), finalTotal);
    }

    const newPaid = Math.min(prevPaid + additionalDisburse, finalTotal);
    const newRemaining = Math.max(0, finalTotal - newPaid);

    let newStatus = 'APPROVED';
    if (newPaid >= finalTotal && finalTotal > 0) {
      newStatus = 'PAID';
    } else if (newPaid > 0) {
      newStatus = 'PARTIALLY_PAID';
    }

    const cleanedReceiverBank = paymentMode !== 'CASH' ? sanitizeReceiverBankDetails(receiverBankDetails) : undefined;

    // Add disbursement tranche if additional payment amount > 0
    if (additionalDisburse > 0) {
      voucher.paymentTranches.push({
        amount: additionalDisburse,
        paymentDate: date ? new Date(date) : new Date(),
        paymentMode: paymentMode || 'CASH',
        paymentLedgerId: resolvedPaymentLedger?._id || null,
        referenceNo: referenceNo || '',
        ...(cleanedReceiverBank ? { receiverBankDetails: cleanedReceiverBank } : {}),
        remarks: `Disbursement approved by ${req.user?.name || 'Admin'}`,
        paidBy: req.userid
      });
    }
    if (cleanedReceiverBank) {
      voucher.receiverBankDetails = cleanedReceiverBank;
    }

    const sourceAccountName = resolvedPaymentLedger ? resolvedPaymentLedger.name : (paymentMode === 'CASH' ? 'Cash Account' : 'Bank Account');

    voucher.totalAmount = finalTotal;
    voucher.paidAmount = newPaid;
    voucher.remainingAmount = newRemaining;
    voucher.status = newStatus;
    voucher.approvedBy = req.userid;
    voucher.approvedAt = new Date();
    voucher.date = date ? new Date(date) : voucher.date;
    voucher.remarks = narration || voucher.remarks;
    if (resolvedPaymentLedger) {
      voucher.paymentLedgerId = resolvedPaymentLedger._id;
    }

    if (targetLedger) {
      voucher.ledgerId = targetLedger._id;
      voucher.employeeId = targetLedger.employeeId || null;
      voucher.sponsorId = targetLedger.sponsorId || null;
      voucher.entries = [
        { accountName: targetLedger.name, type: 'DEBIT', amount: finalTotal },
        { accountName: sourceAccountName, type: 'CREDIT', amount: finalTotal }
      ];
    }

    await voucher.save({ session });

    // Sync financial expense ledger with disbursed amount or approved total
    if (targetLedger) {
      const existingEntry = await Entry.findOne({ referenceId: voucher._id, ledgerId: targetLedger._id }).session(session);
      const ledgerAmountToRecord = newPaid > 0 ? newPaid : finalTotal;

      if (existingEntry) {
        await accountingService.updateLedgerEntry(existingEntry._id, {
          debit: ledgerAmountToRecord,
          credit: 0,
          particular: voucher.remarks || `Voucher ${voucher.voucherNo} (${newStatus})`,
          date: voucher.date
        }, session);
      } else {
        await accountingService.recordLedgerEntry({
          ledgerId: targetLedger._id,
          employeeId: targetLedger.employeeId,
          sponsorId: targetLedger.sponsorId,
          branchId: voucher.branchId,
          date: voucher.date,
          type: 'DEBIT',
          amount: ledgerAmountToRecord,
          source: 'manual',
          voucherId: voucher._id,
          referenceId: voucher._id,
          remarks: voucher.remarks || `Voucher ${voucher.voucherNo} (${newStatus})`
        }, session);
      }
    }

    // Debit/deduct disbursement amount from Treasury Cash or Bank Ledger
    if (additionalDisburse > 0 && resolvedPaymentLedger) {
      await accountingService.recordLedgerEntry({
        ledgerId: resolvedPaymentLedger._id,
        date: date ? new Date(date) : new Date(),
        type: 'DEBIT',
        amount: additionalDisburse,
        source: 'voucher',
        voucherId: voucher._id,
        referenceId: voucher._id,
        remarks: `Voucher Disbursed #${voucher.voucherNo} - ${targetLedger?.name || 'Expense'} (${paymentMode || 'CASH'})`
      }, session);
    }

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: `Voucher ${voucher.voucherNo} approved successfully`,
      voucher
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher approval error:", error);
    return next({ status: 500, message: error.message });
  }
};

// ── Reject Voucher Handler ──
exports.rejectVoucher = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { rejectionReason } = req.body;

    const voucher = await Voucher.findById(id).session(session);
    if (!voucher) {
      return res.status(404).json({ message: "Voucher not found" });
    }

    if (voucher.status === 'PAID') {
      return res.status(400).json({ message: "Cannot reject a fully paid voucher" });
    }

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher, session);
        if (!hasAccess) {
          return res.status(403).json({ message: "Permission denied: Voucher belongs to another branch" });
        }
      } else {
        return res.status(403).json({ message: "Permission denied: Only managers and administrators can reject vouchers" });
      }
    }

    voucher.status = 'REJECTED';
    voucher.rejectedBy = req.userid;
    voucher.rejectedAt = new Date();
    voucher.rejectionReason = rejectionReason || 'Rejected by authorized manager';

    await voucher.save({ session });

    // Clean up any ledger entry if previously recorded
    const existingEntries = await Entry.find({ referenceId: voucher._id }).session(session);
    for (const ent of existingEntries) {
      await accountingService.deleteLedgerEntry(ent._id, session);
    }

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: `Voucher ${voucher.voucherNo} rejected`,
      voucher
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher reject error:", error);
    return next({ status: 500, message: error.message });
  }
};

// ── Record Additional Payment Tranche for Voucher ──
exports.recordVoucherPayment = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { amount, paymentDate, paymentMode = 'CASH', paymentLedgerId = null, referenceNo = '', remarks = '', receiverBankDetails = null } = req.body;
    const payNum = Number(amount) || 0;

    if (payNum <= 0) {
      return res.status(400).json({ message: "Disbursement amount must be greater than 0" });
    }

    const voucher = await Voucher.findById(id).session(session);
    if (!voucher) {
      return res.status(404).json({ message: "Voucher not found" });
    }

    if (voucher.status === 'PENDING') {
      return res.status(400).json({ message: "Voucher must be approved before recording payments" });
    }

    if (voucher.status === 'REJECTED') {
      return res.status(400).json({ message: "Cannot disburse funds for a rejected voucher" });
    }

    const total = Number(voucher.totalAmount) || voucher.entries?.[0]?.amount || 0;
    // Calculate actual disbursed total from recorded payment tranches
    const tranchesPaid = Array.isArray(voucher.paymentTranches)
      ? voucher.paymentTranches.reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
      : 0;
    const currentPaid = tranchesPaid > 0 ? tranchesPaid : (Number(voucher.paidAmount) || 0);
    const remaining = Math.max(total - currentPaid, 0);

    if (payNum > remaining) {
      return res.status(400).json({ message: `Amount exceeds remaining balance of ₹${remaining.toLocaleString('en-IN')}` });
    }

    // Resolve treasury source ledger (Cash / Bank account)
    let resolvedPaymentLedger = null;
    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher, session);
        if (!hasAccess) {
          return res.status(403).json({ message: "Permission denied: Voucher belongs to another branch" });
        }
      } else {
        const isOwner = (voucher.createdBy?._id || voucher.createdBy)?.toString() === req.userid?.toString();
        if (!isOwner) {
          return res.status(403).json({ message: "Permission denied: You can only record disbursements for your own vouchers" });
        }
      }
    }

    if (paymentLedgerId) {
      resolvedPaymentLedger = await Ledger.findById(paymentLedgerId).session(session);
      if (resolvedPaymentLedger && resolvedPaymentLedger.ledgerType === 'user_cash' && !isGlobalAdmin) {
        const isOwnCash = resolvedPaymentLedger.assignedUserId?.toString() === req.userid?.toString();
        if (!isOwnCash) {
          return res.status(403).json({ message: "Security Warning: You can only disburse cash from your own assigned cash ledger." });
        }
      }
    } else if (paymentMode === 'CASH') {
      resolvedPaymentLedger = await Ledger.findOne({ assignedUserId: req.userid, ledgerType: 'user_cash' }).session(session);
    } else {
      resolvedPaymentLedger = await Ledger.findOne({ ledgerType: 'bank', status: 'active' }).session(session);
    }

    const bankPermErr = await validateBankDisbursementPermission(req.userid, userRole, resolvedPaymentLedger, session);
    if (bankPermErr) {
      return res.status(403).json({ message: bankPermErr });
    }

    const updatedPaid = currentPaid + payNum;
    const updatedRemaining = total - updatedPaid;
    const newStatus = updatedPaid >= total ? 'PAID' : 'PARTIALLY_PAID';

    const cleanedReceiverBank = paymentMode !== 'CASH' ? sanitizeReceiverBankDetails(receiverBankDetails) : undefined;

    voucher.paymentTranches.push({
      amount: payNum,
      paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
      paymentMode,
      paymentLedgerId: resolvedPaymentLedger?._id || null,
      referenceNo,
      ...(cleanedReceiverBank ? { receiverBankDetails: cleanedReceiverBank } : {}),
      remarks,
      paidBy: req.userid
    });
    if (cleanedReceiverBank) {
      voucher.receiverBankDetails = cleanedReceiverBank;
    }

    voucher.paidAmount = updatedPaid;
    voucher.remainingAmount = updatedRemaining;
    voucher.status = newStatus;
    if (resolvedPaymentLedger) {
      voucher.paymentLedgerId = resolvedPaymentLedger._id;
    }

    await voucher.save({ session });

    // Update financial expense ledger
    let targetLedger = voucher.ledgerId ? await Ledger.findById(voucher.ledgerId).session(session) : null;
    if (targetLedger) {
      const existingEntry = await Entry.findOne({ referenceId: voucher._id, ledgerId: targetLedger._id }).session(session);
      if (existingEntry) {
        await accountingService.updateLedgerEntry(existingEntry._id, {
          debit: updatedPaid,
          particular: `Voucher ${voucher.voucherNo} (Paid ₹${updatedPaid.toLocaleString('en-IN')} of ₹${total.toLocaleString('en-IN')})`
        }, session);
      } else {
        await accountingService.recordLedgerEntry({
          ledgerId: targetLedger._id,
          employeeId: targetLedger.employeeId,
          sponsorId: targetLedger.sponsorId,
          branchId: voucher.branchId,
          date: paymentDate ? new Date(paymentDate) : new Date(),
          type: 'DEBIT',
          amount: updatedPaid,
          source: 'manual',
          voucherId: voucher._id,
          referenceId: voucher._id,
          remarks: `Voucher ${voucher.voucherNo} (Paid ₹${updatedPaid.toLocaleString('en-IN')} of ₹${total.toLocaleString('en-IN')})`
        }, session);
      }
    }

    // Debit/deduct payment amount from Treasury Cash or Bank Ledger
    if (resolvedPaymentLedger) {
      await accountingService.recordLedgerEntry({
        ledgerId: resolvedPaymentLedger._id,
        date: paymentDate ? new Date(paymentDate) : new Date(),
        type: 'DEBIT',
        amount: payNum,
        source: 'voucher',
        voucherId: voucher._id,
        referenceId: voucher._id,
        remarks: `Voucher Payment #${voucher.voucherNo} - ${targetLedger?.name || 'Expense'} (${paymentMode})`
      }, session);
    }

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: `Disbursement of ₹${payNum.toLocaleString('en-IN')} recorded successfully`,
      voucher
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher payment record error:", error);
    return next({ status: 500, message: error.message });
  }
};

exports.editVoucher = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { ledgerId, date, amount, narration } = req.body;
    const amountNum = Number(amount) || 0;
    if (amountNum <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0" });
    }

    const voucher = await Voucher.findById(id).session(session);
    if (!voucher) {
      return res.status(404).json({ message: "Voucher not found" });
    }

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasBranchAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher, session);
        if (!hasBranchAccess) {
          return res.status(403).json({ message: "Permission denied: Voucher belongs to another branch" });
        }
      } else {
        const isOwner = voucher.createdBy?.toString() === req.userid?.toString();
        if (!isOwner) {
          return res.status(403).json({ message: "Permission denied: You can only edit your own created vouchers" });
        }
      }
    }

    if (voucher.referenceType !== 'MANUAL') {
      return res.status(400).json({ message: "Only manual vouchers can be edited" });
    }

    const targetLedger = await Ledger.findById(ledgerId).session(session);
    if (!targetLedger) {
      return res.status(404).json({ message: "Ledger not found" });
    }

    const entry = await Entry.findOne({ referenceId: voucher._id }).session(session);

    // Update Voucher details
    voucher.date = date ? new Date(date) : voucher.date;
    voucher.remarks = narration || voucher.remarks;
    voucher.totalAmount = amountNum;
    voucher.remainingAmount = Math.max(amountNum - (voucher.paidAmount || 0), 0);
    voucher.ledgerId = targetLedger._id;
    voucher.employeeId = targetLedger.employeeId || null;
    voucher.sponsorId = targetLedger.sponsorId || null;
    voucher.entries = [
      {
        accountName: targetLedger.name,
        type: 'DEBIT',
        amount: amountNum
      },
      {
        accountName: 'Cash/Bank',
        type: 'CREDIT',
        amount: amountNum
      }
    ];
    await voucher.save({ session });

    if (voucher.status !== 'PENDING' && voucher.status !== 'REJECTED') {
      const ledgerAmountToRecord = voucher.paidAmount > 0 ? voucher.paidAmount : amountNum;
      if (entry) {
        if (entry.ledgerId.toString() !== targetLedger._id.toString()) {
          // Old ledger: remove entry
          await accountingService.deleteLedgerEntry(entry._id, session);
          // New ledger: add entry
          await accountingService.recordLedgerEntry({
            ledgerId: targetLedger._id,
            employeeId: targetLedger.employeeId,
            sponsorId: targetLedger.sponsorId,
            branchId: voucher.branchId,
            date: date ? new Date(date) : new Date(),
            type: 'DEBIT',
            amount: ledgerAmountToRecord,
            source: 'manual',
            voucherId: voucher._id,
            referenceId: voucher._id,
            remarks: narration || `Voucher ${voucher.voucherNo}`
          }, session);
        } else {
          await accountingService.updateLedgerEntry(entry._id, {
            debit: ledgerAmountToRecord,
            credit: 0,
            particular: narration || entry.particular,
            date: date ? new Date(date) : entry.date
          }, session);
        }
      } else {
        await accountingService.recordLedgerEntry({
          ledgerId: targetLedger._id,
          employeeId: targetLedger.employeeId,
          sponsorId: targetLedger.sponsorId,
          branchId: voucher.branchId,
          date: date ? new Date(date) : new Date(),
          type: 'DEBIT',
          amount: ledgerAmountToRecord,
          source: 'manual',
          voucherId: voucher._id,
          referenceId: voucher._id,
          remarks: narration || `Voucher ${voucher.voucherNo}`
        }, session);
      }
    }

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: "Voucher updated successfully",
      voucher
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher edit error:", error);
    return next({ status: 500, message: error.message });
  }
};

exports.deleteVoucher = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const voucher = await Voucher.findById(id).session(session);
    if (!voucher) {
      return res.status(404).json({ message: "Voucher not found" });
    }

    const userRole = req.user?.role;
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);
    const isBranchManager = userRole === 'manager';

    if (!isGlobalAdmin) {
      if (isBranchManager) {
        const hasBranchAccess = await hasManagerVoucherAccess(req.userid, req.user?.branchIds, voucher, session);
        if (!hasBranchAccess) {
          return res.status(403).json({ message: "Permission denied: Voucher belongs to another branch" });
        }
      } else {
        const isOwner = voucher.createdBy?.toString() === req.userid?.toString();
        if (!isOwner) {
          return res.status(403).json({ message: "Permission denied: You can only delete your own created vouchers" });
        }
      }
    }

    const isDev = process.env.NODE_ENV === 'development';
    const hasDeletePerm = Array.isArray(req.user?.permissions?.voucher) && req.user.permissions.voucher.includes(4);

    if (!isDev && !isGlobalAdmin && !hasDeletePerm && voucher.referenceType !== 'MANUAL') {
      return res.status(400).json({ message: "Only manual vouchers can be deleted" });
    }

    // Delete any ledger entries linked to this voucher (voucherId or referenceId)
    const entries = await Entry.find({
      $or: [{ voucherId: voucher._id }, { referenceId: voucher._id }]
    }).session(session);

    for (const ent of entries) {
      await accountingService.deleteLedgerEntry(ent._id, session);
    }

    await voucher.deleteOne({ session });

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: "Voucher deleted successfully"
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Voucher deletion error:", error);
    return next({ status: 500, message: error.message });
  }
};
