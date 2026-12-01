const FundTransfer = require('../models/FundTransfer');
const Ledger = require('../models/ledger');
const Entry = require('../models/entry');
const Counter = require('../models/Counter');
const User = require('../models/user');
const accountingService = require('../services/accountingService');
const { withTransaction } = require('../utils/transaction');
const cloudinary = require('../utils/cloudinary');

/**
 * 1. Request a Fund Transfer (Inter-Ledger / Cash to Bank / Cashier to Cashier / Bank to Bank)
 */
exports.requestTransfer = async (req, res, next) => {
  try {
    const { fromLedgerId, toLedgerId, amount, transferMode, referenceNo, narration, transferDate } = req.body;
    const amountNum = Number(amount);
    if (!amountNum || amountNum <= 0) {
      return res.status(400).json({ message: "Transfer amount must be greater than 0" });
    }

    if (!fromLedgerId || !toLedgerId) {
      return res.status(400).json({ message: "Source and Destination ledgers are required" });
    }

    if (String(fromLedgerId) === String(toLedgerId)) {
      return res.status(400).json({ message: "Source and Destination ledgers cannot be the same" });
    }

    const fromLedger = await Ledger.findById(fromLedgerId);
    if (!fromLedger) {
      return res.status(404).json({ message: "Source ledger not found" });
    }

    const toLedger = await Ledger.findById(toLedgerId);
    if (!toLedger) {
      return res.status(404).json({ message: "Destination ledger not found" });
    }

    const caller = await User.findById(req.user?.id || req.userid).select('role permissions bankPermissions cashPermissions').lean();
    const callerRole = String(caller?.role || req.user?.role || '').toLowerCase();
    const isSuperOrDev = ['superadmin', 'developer', 'grant'].includes(callerRole);
    const bPerm = caller?.bankPermissions;
    const cPerm = caller?.cashPermissions;

    // Security: Only the assigned cashier can transfer funds OUT of their personal cash drawer
    if (fromLedger.ledgerType === 'user_cash') {
      const isOwner = String(fromLedger.assignedUserId) === String(req.user.id || req.user._id || req.userid);
      if (!isOwner && !isSuperOrDev) {
        return res.status(403).json({ message: "You can only initiate transfers from your own personal cash ledger" });
      }
    } else if (fromLedger.ledgerType === 'bank') {
      if (!isSuperOrDev) {
        if (bPerm?.accessScope === 'none' || bPerm?.allowPayments === false) {
          return res.status(403).json({ message: "You do not have authorization to disburse or transfer funds out of corporate bank accounts." });
        }
        if (bPerm?.accessScope === 'selected') {
          const allowedIds = (bPerm.allowedBankIds || []).map(id => id.toString());
          if (!allowedIds.includes(fromLedger._id.toString())) {
            return res.status(403).json({ message: "You are not authorized to disburse funds from this specific bank account." });
          }
        }
      }
    }

    if (toLedger.ledgerType === 'bank') {
      if (!isSuperOrDev) {
        if (bPerm?.accessScope === 'none' || bPerm?.allowReceipts === false) {
          return res.status(403).json({ message: "You do not have authorization to deposit or transfer funds into corporate bank accounts." });
        }
        if (bPerm?.accessScope === 'selected') {
          const allowedIds = (bPerm.allowedBankIds || []).map(id => id.toString());
          if (!allowedIds.includes(toLedger._id.toString())) {
            return res.status(403).json({ message: "You are not authorized to transfer funds into this specific bank account." });
          }
        }
      }
    } else if (toLedger.ledgerType === 'user_cash') {
      if (!isSuperOrDev) {
        if (cPerm?.accessScope === 'none') {
          return res.status(403).json({ message: "You do not have authorization to transfer funds into cash accounts." });
        }
        if (cPerm?.accessScope === 'selected') {
          const allowedIds = (cPerm.allowedCashLedgerIds || []).map(id => id.toString());
          const isOwn = String(toLedger.assignedUserId) === String(req.user.id || req.user._id || req.userid);
          if (!isOwn && !allowedIds.includes(toLedger._id.toString())) {
            return res.status(403).json({ message: "You are not authorized to transfer funds into this specific cash account." });
          }
        }
      }
    }

    // Check available balance (Current balance - sum of other pending transfers from this source)
    const pendingTransfers = await FundTransfer.find({
      fromLedgerId: fromLedger._id,
      status: 'PENDING'
    });
    const heldBalance = pendingTransfers.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    const availableBalance = (Number(fromLedger.advance) || 0) - heldBalance;

    if (amountNum > availableBalance) {
      return res.status(400).json({
        message: `Insufficient available balance in ${fromLedger.name}. Current: ₹${(fromLedger.advance || 0).toLocaleString('en-IN')}, Held in pending requests: ₹${heldBalance.toLocaleString('en-IN')}, Available: ₹${availableBalance.toLocaleString('en-IN')}`
      });
    }

    // Upload deposit slip / challan photo if attached
    let depositSlipUrl = '';
    if (req.file) {
      const uploadRes = await cloudinary.uploader.upload(req.file.path, {
        folder: 'ems/transfers'
      });
      depositSlipUrl = uploadRes.secure_url;
      fs.unlink(req.file.path, () => {});
    }

    // Generate sequence number TRF-2627-XXX (auto-recovering counter from highest DB entry)
    const now = new Date();
    const curYear = now.getFullYear() % 100;
    const nextYear = (curYear + 1) % 100;
    const fyKey = `${curYear}${nextYear}`;
    const sequenceKey = `TRF-${fyKey}`;

    let transfer = null;
    let transferNo = '';
    let attempts = 0;

    while (!transfer && attempts < 5) {
      attempts++;
      let seq = await Counter.getNextSequence(sequenceKey, null, 0);

      // Check if this transferNo already exists in database (e.g. from manual inserts / legacy DB restore)
      let candidateNo = `TRF-${fyKey}-${String(seq).padStart(3, '0')}`;
      const exists = await FundTransfer.findOne({ transferNo: candidateNo });
      if (exists) {
        // Find highest existing sequence for this prefix and sync counter forward
        const highestTransfer = await FundTransfer.findOne({
          transferNo: new RegExp(`^TRF-${fyKey}-\\d+`)
        }).sort({ transferNo: -1 }).select('transferNo').lean();

        if (highestTransfer?.transferNo) {
          const parts = highestTransfer.transferNo.split('-');
          const lastNum = parseInt(parts[parts.length - 1], 10) || 0;
          await Counter.findByIdAndUpdate(
            sequenceKey,
            { $set: { sequence: Math.max(seq, lastNum) + 1 } },
            { upsert: true }
          );
          seq = Math.max(seq, lastNum) + 1;
          candidateNo = `TRF-${fyKey}-${String(seq).padStart(3, '0')}`;
        }
      }

      transferNo = candidateNo;

      try {
        const newTransfer = new FundTransfer({
          transferNo,
          fromLedgerId: fromLedger._id,
          toLedgerId: toLedger._id,
          fromUserId: req.user.id,
          toUserId: toLedger.assignedUserId || null,
          amount: amountNum,
          transferDate: transferDate ? new Date(transferDate) : new Date(),
          transferMode: transferMode || 'CASH_DEPOSIT',
          referenceNo: referenceNo || '',
          depositSlipUrl,
          narration: narration || `Transfer from ${fromLedger.name} to ${toLedger.name}`,
          status: 'PENDING',
          branchId: req.user.branchIds?.[0] || null
        });

        await newTransfer.save();
        transfer = newTransfer;
      } catch (saveErr) {
        if (saveErr.code === 11000 && attempts < 5) {
          // Increment counter and retry loop
          await Counter.findByIdAndUpdate(sequenceKey, { $inc: { sequence: 1 } }, { upsert: true });
        } else {
          throw saveErr;
        }
      }
    }

    return res.status(201).json({
      success: true,
      message: `Transfer request ${transferNo} submitted successfully and is awaiting approval.`,
      transfer
    });
  } catch (error) {
    console.error("Transfer request error:", error);
    return next({ status: 500, message: error.message });
  }
};

/**
 * 2. Approve Transfer (Maker-Checker Sign-off)
 */
exports.approveTransfer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { remarks } = req.body;

    const result = await withTransaction(async (session) => {
      const transfer = await FundTransfer.findById(id).session(session);
      if (!transfer) {
        throw new Error("Transfer request not found");
      }

      if (transfer.status !== 'PENDING') {
        throw new Error(`Transfer request is already ${transfer.status}`);
      }

      const fromLedger = await Ledger.findById(transfer.fromLedgerId).session(session);
      const toLedger = await Ledger.findById(transfer.toLedgerId).session(session);

      if (!fromLedger || !toLedger) {
        throw new Error("One or both associated ledgers were not found");
      }

      // Authority check:
      // If destination is a Cash Drawer / User Cashier: ONLY that recipient user can approve/accept!
      // If destination is a Corporate Bank: Only an Admin or Superadmin with bank receipt permission can approve!
      const caller = await User.findById(req.user?.id || req.userid).select('role permissions bankPermissions').session(session).lean();
      const callerRole = String(caller?.role || req.user?.role || '').toLowerCase();
      const isSuperOrDev = ['superadmin', 'developer', 'grant'].includes(callerRole);
      const isAdmin = callerRole === 'admin';
      const hasFTApprovePerm = Array.isArray(caller?.permissions?.fund_transfer) && caller.permissions.fund_transfer.includes(3);
      const callerId = String(caller?._id || req.user?.id || req.userid);

      const isRecipientUser = (toLedger.assignedUserId && String(toLedger.assignedUserId) === callerId) ||
                              (transfer.toUserId && String(transfer.toUserId) === callerId);

      const isDestBank = toLedger.ledgerType === 'bank';
      const isDestCash = toLedger.ledgerType === 'user_cash' || (!isDestBank && (toLedger.assignedUserId || transfer.toUserId));

      if (isDestCash) {
        if (!isRecipientUser) {
          throw new Error("Unauthorized. Only the receiving cashier / destination account holder can approve this cash transfer.");
        }
      } else if (isDestBank) {
        let canApproveBankDest = false;
        const bPerm = caller?.bankPermissions;
        if (isSuperOrDev) {
          canApproveBankDest = true;
        } else if (isAdmin || hasFTApprovePerm) {
          if (!bPerm || bPerm.accessScope === 'all') {
            canApproveBankDest = bPerm?.allowReceipts !== false;
          } else if (bPerm.accessScope === 'selected') {
            const allowedIds = (bPerm.allowedBankIds || []).map(id => id.toString());
            canApproveBankDest = bPerm.allowReceipts !== false && allowedIds.includes(String(toLedger._id));
          }
        }
        if (!canApproveBankDest) {
          throw new Error("Unauthorized. You do not have authorization to approve transfers depositing into this corporate bank account.");
        }
      } else {
        if (!isSuperOrDev && !isAdmin && !hasFTApprovePerm && !isRecipientUser) {
          throw new Error("Unauthorized. You do not have permission to approve this transfer.");
        }
      }

      // Re-verify balance
      if (Number(fromLedger.advance) < Number(transfer.amount)) {
        throw new Error(`Source account ${fromLedger.name} does not have sufficient balance (Current: ₹${fromLedger.advance}).`);
      }

      // 1. Debit Source Ledger (Money Out)
      const debitEntry = await accountingService.recordLedgerEntry({
        ledgerId: fromLedger._id,
        employeeId: fromLedger.employeeId,
        sponsorId: fromLedger.sponsorId,
        date: transfer.transferDate || new Date(),
        type: 'DEBIT',
        amount: transfer.amount,
        source: 'transfer',
        referenceId: transfer._id,
        remarks: `Transferred to ${toLedger.name} (Ref: ${transfer.transferNo}${transfer.referenceNo ? ' / ' + transfer.referenceNo : ''})`
      }, session);

      // 2. Credit Destination Ledger (Money In)
      const creditEntry = await accountingService.recordLedgerEntry({
        ledgerId: toLedger._id,
        employeeId: toLedger.employeeId,
        sponsorId: toLedger.sponsorId,
        date: transfer.transferDate || new Date(),
        type: 'CREDIT',
        amount: transfer.amount,
        source: 'transfer',
        referenceId: transfer._id,
        remarks: `Received from ${fromLedger.name} (Ref: ${transfer.transferNo}${transfer.referenceNo ? ' / ' + transfer.referenceNo : ''})`
      }, session);

      transfer.status = 'APPROVED';
      transfer.approvedBy = req.user.id;
      transfer.approvedAt = new Date();
      transfer.debitEntryId = debitEntry._id;
      transfer.creditEntryId = creditEntry._id;
      if (remarks) {
        transfer.narration = transfer.narration ? `${transfer.narration} | Approval Note: ${remarks}` : remarks;
      }
      await transfer.save({ session });

      return transfer;
    });

    return res.status(200).json({
      success: true,
      message: `Transfer ${result.transferNo} approved successfully. ₹${result.amount.toLocaleString('en-IN')} transferred.`,
      transfer: result
    });
  } catch (error) {
    console.error("Approve transfer error:", error);
    return res.status(400).json({ message: error.message });
  }
};

/**
 * 3. Reject Transfer
 */
exports.rejectTransfer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ message: "Rejection reason is required" });
    }

    const transfer = await FundTransfer.findById(id);
    if (!transfer) return res.status(404).json({ message: "Transfer request not found" });

    if (transfer.status !== 'PENDING') {
      return res.status(400).json({ message: `Transfer request is already ${transfer.status}` });
    }

    const toLedger = await Ledger.findById(transfer.toLedgerId).lean();
    if (!toLedger) return res.status(404).json({ message: "Destination ledger not found" });

    const caller = await User.findById(req.user?.id || req.userid).select('role permissions bankPermissions').lean();
    const callerRole = String(caller?.role || req.user?.role || '').toLowerCase();
    const isSuperOrDev = ['superadmin', 'developer', 'grant'].includes(callerRole);
    const isAdmin = callerRole === 'admin';
    const hasFTApprovePerm = Array.isArray(caller?.permissions?.fund_transfer) && caller.permissions.fund_transfer.includes(3);
    const callerId = String(caller?._id || req.user?.id || req.userid);

    const isRecipientUser = (toLedger.assignedUserId && String(toLedger.assignedUserId) === callerId) ||
                            (transfer.toUserId && String(transfer.toUserId) === callerId);

    const isDestBank = toLedger.ledgerType === 'bank';
    const isDestCash = toLedger.ledgerType === 'user_cash' || (!isDestBank && (toLedger.assignedUserId || transfer.toUserId));

    if (isDestCash) {
      if (!isRecipientUser) {
        return res.status(403).json({ message: "Unauthorized. Only the receiving cashier / destination account holder can reject this cash transfer." });
      }
    } else if (isDestBank) {
      let canApproveBankDest = false;
      const bPerm = caller?.bankPermissions;
      if (isSuperOrDev) {
        canApproveBankDest = true;
      } else if (isAdmin || hasFTApprovePerm) {
        if (!bPerm || bPerm.accessScope === 'all') {
          canApproveBankDest = bPerm?.allowReceipts !== false;
        } else if (bPerm.accessScope === 'selected') {
          const allowedIds = (bPerm.allowedBankIds || []).map(bId => bId.toString());
          canApproveBankDest = bPerm.allowReceipts !== false && allowedIds.includes(String(toLedger._id));
        }
      }
      if (!canApproveBankDest) {
        return res.status(403).json({ message: "Unauthorized. You do not have permission to reject transfers depositing into this corporate bank account." });
      }
    } else {
      if (!isSuperOrDev && !isAdmin && !hasFTApprovePerm && !isRecipientUser) {
        return res.status(403).json({ message: "Unauthorized to reject this transfer." });
      }
    }

    transfer.status = 'REJECTED';
    transfer.rejectionReason = reason.trim();
    transfer.rejectedBy = caller?._id || req.user?.id || req.userid;
    transfer.rejectedAt = new Date();
    await transfer.save();

    return res.status(200).json({
      success: true,
      message: `Transfer request ${transfer.transferNo} has been rejected.`,
      transfer
    });
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

/**
 * 4. Cancel Transfer (By Maker)
 */
exports.cancelTransfer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const transfer = await FundTransfer.findById(id);
    if (!transfer) return res.status(404).json({ message: "Transfer request not found" });

    if (transfer.status !== 'PENDING') {
      return res.status(400).json({ message: `Transfer request is already ${transfer.status}` });
    }

    const caller = await User.findById(req.user?.id || req.userid).select('role permissions').lean();
    const callerRole = String(caller?.role || req.user?.role || '').toLowerCase();
    const isSuperOrDev = ['superadmin', 'developer', 'grant'].includes(callerRole);
    const hasFTCancelPerm = Array.isArray(caller?.permissions?.fund_transfer) && caller.permissions.fund_transfer.includes(4);
    const isOwner = String(transfer.fromUserId) === String(caller?._id || req.user?.id || req.userid);

    if (!isOwner && !isSuperOrDev && !hasFTCancelPerm) {
      return res.status(403).json({ message: "You can only cancel your own pending transfer requests" });
    }

    transfer.status = 'CANCELLED';
    transfer.cancelledAt = new Date();
    await transfer.save();

    return res.status(200).json({
      success: true,
      message: `Transfer request ${transfer.transferNo} cancelled.`,
      transfer
    });
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

/**
 * Helper to build permission & bank scoping filters for transfers
 */
async function buildTransferScopeFilter(userId, fallbackRole) {
  const caller = await User.findById(userId).select('role permissions bankPermissions').lean();
  const callerRole = String(caller?.role || fallbackRole || '').toLowerCase();
  const isDeveloper = callerRole === 'developer';
  const isSuperAdmin = ['superadmin', 'grant'].includes(callerRole);
  const isAdmin = callerRole === 'admin';
  const bankPerm = caller?.bankPermissions;

  // Personal participant condition: any transfer where the user is sender or receiver (cashier wallet)
  const userLedger = await Ledger.findOne({ assignedUserId: userId, ledgerType: 'user_cash' }).select('_id').lean();
  const userLedgerId = userLedger?._id;
  const personalCondition = {
    $or: [
      { fromUserId: userId },
      { toUserId: userId },
      ...(userLedgerId ? [{ fromLedgerId: userLedgerId }, { toLedgerId: userLedgerId }] : [])
    ]
  };

  const scopeConditions = [];

  // Superadmin and Developer see all corporate transfers
  if (isDeveloper || isSuperAdmin) {
    return { caller, scopeConditions: [] };
  }

  // Admin visibility (can see corporate transfers, but filtered if bank access restricted)
  if (isAdmin) {
    const hasCustomizedBankPerm = bankPerm && (
      bankPerm.accessScope !== 'all' ||
      bankPerm.allowReceipts === false ||
      bankPerm.allowPayments === false ||
      (Array.isArray(bankPerm.allowedBankIds) && bankPerm.allowedBankIds.length > 0)
    );

    if (hasCustomizedBankPerm) {
      const bankLedgers = await Ledger.find({ ledgerType: 'bank' }).select('_id').lean();
      const allBankLedgerIds = bankLedgers.map(l => l._id);

      if (bankPerm?.accessScope === 'none' || (bankPerm?.allowReceipts === false && bankPerm?.allowPayments === false)) {
        scopeConditions.push({
          $or: [
            personalCondition,
            {
              fromLedgerId: { $nin: allBankLedgerIds },
              toLedgerId: { $nin: allBankLedgerIds }
            }
          ]
        });
      } else if (bankPerm?.accessScope === 'selected') {
        const allowedIds = (bankPerm.allowedBankIds || []).map(id => id.toString());
        const disallowedBankIds = allBankLedgerIds.filter(id => !allowedIds.includes(id.toString()));
        if (disallowedBankIds.length > 0) {
          scopeConditions.push({
            $or: [
              personalCondition,
              {
                fromLedgerId: { $nin: disallowedBankIds },
                toLedgerId: { $nin: disallowedBankIds }
              }
            ]
          });
        }
      }
    }
    return { caller, scopeConditions };
  }

  // Non-Admin (accountant, cashier, manager, employee, staff):
  // Directly scoped to their personal drawer/role — they see any transfer coming TO them or sent FROM them!
  scopeConditions.push(personalCondition);
  return { caller, scopeConditions };
}

/**
 * 5. Get Transfers List with Filters & Pagination
 */
exports.getTransfers = async (req, res, next) => {
  try {
    const { status, search, fromDate, toDate, ledgerId, page = 1, limit = 25 } = req.query;
    const andConditions = [];

    if (status && status !== 'all') {
      andConditions.push({ status });
    }

    if (ledgerId) {
      andConditions.push({
        $or: [{ fromLedgerId: ledgerId }, { toLedgerId: ledgerId }]
      });
    }

    if (fromDate && toDate) {
      andConditions.push({
        transferDate: {
          $gte: new Date(fromDate),
          $lte: new Date(new Date(toDate).setHours(23, 59, 59, 999))
        }
      });
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      andConditions.push({
        $or: [
          { transferNo: searchRegex },
          { referenceNo: searchRegex },
          { narration: searchRegex }
        ]
      });
    }

    const userId = req.user?.id || req.userid;
    const { scopeConditions } = await buildTransferScopeFilter(userId, req.user?.role);
    if (scopeConditions.length > 0) {
      andConditions.push(...scopeConditions);
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 25;

    const total = await FundTransfer.countDocuments(query);
    const transfers = await FundTransfer.find(query)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .populate('fromLedgerId', 'name ledgerType bankName accountNumber profileImage advance assignedUserId')
      .populate('toLedgerId', 'name ledgerType bankName accountNumber profileImage advance assignedUserId')
      .populate('fromUserId', 'name email role')
      .populate('toUserId', 'name email role')
      .populate('approvedBy', 'name email role')
      .populate('rejectedBy', 'name email role');

    return res.status(200).json({
      transfers,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum)
      }
    });
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

/**
 * 6. Get Transfer Stats & Pending Approvals Count
 */
exports.getTransferStats = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.userid;
    const { scopeConditions } = await buildTransferScopeFilter(userId, req.user?.role);

    const pendingConditions = [{ status: 'PENDING' }, ...scopeConditions];
    const pendingQuery = pendingConditions.length > 0 ? { $and: pendingConditions } : {};
    const pendingCount = await FundTransfer.countDocuments(pendingQuery);

    const approvedConditions = [{ status: 'APPROVED' }, ...scopeConditions];
    const approvedMatch = approvedConditions.length > 0 ? { $and: approvedConditions } : {};

    const totalApproved = await FundTransfer.aggregate([
      { $match: approvedMatch },
      { $group: { _id: null, totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]);

    const totalPending = await FundTransfer.aggregate([
      { $match: pendingQuery },
      { $group: { _id: null, totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]);

    return res.status(200).json({
      pendingCount,
      totalApprovedAmount: totalApproved[0]?.totalAmount || 0,
      totalApprovedCount: totalApproved[0]?.count || 0,
      totalPendingAmount: totalPending[0]?.totalAmount || 0,
      totalPendingCount: totalPending[0]?.count || 0,
    });
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

/**
 * 7. Delete Transfer & Reverse Both Ledger Entries (Development Mode Only)
 */
exports.deleteTransfer = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV !== 'development') {
      return res.status(403).json({
        success: false,
        message: 'Deleting fund transfers is only allowed in development mode.',
      });
    }

    const caller = await User.findById(req.user?.id || req.userid).select('role permissions').lean();
    const callerRole = String(caller?.role || req.user?.role || '').toLowerCase();
    const isSuperOrDev = ['superadmin', 'developer', 'grant'].includes(callerRole);
    const hasFTDeletePerm = Array.isArray(caller?.permissions?.fund_transfer) && caller.permissions.fund_transfer.includes(4);

    if (!isSuperOrDev && !hasFTDeletePerm) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized to delete fund transfers.',
      });
    }

    const { id } = req.params;

    const result = await withTransaction(async (session) => {
      const transfer = await FundTransfer.findById(id).session(session);
      if (!transfer) {
        const err = new Error('Transfer request not found');
        err.status = 404;
        throw err;
      }

      const entryIdSet = new Set();
      if (transfer.debitEntryId) entryIdSet.add(String(transfer.debitEntryId));
      if (transfer.creditEntryId) entryIdSet.add(String(transfer.creditEntryId));

      const linkedEntries = await Entry.find({
        source: 'transfer',
        referenceId: transfer._id,
      })
        .select('_id')
        .session(session);

      for (const e of linkedEntries) {
        entryIdSet.add(String(e._id));
      }

      let reversedEntries = 0;
      for (const entryId of entryIdSet) {
        const deleted = await accountingService.deleteLedgerEntry(entryId, session);
        if (deleted) reversedEntries++;
      }

      await FundTransfer.findByIdAndDelete(transfer._id).session(session);

      return {
        transferNo: transfer.transferNo,
        amount: transfer.amount,
        reversedEntries,
      };
    });

    return res.status(200).json({
      success: true,
      message: `Transfer ${result.transferNo} deleted and ${result.reversedEntries} ledger ${result.reversedEntries === 1 ? 'entry' : 'entries'} reversed.`,
      ...result,
    });
  } catch (error) {
    console.error('Delete transfer error:', error);
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || 'Failed to delete transfer',
    });
  }
};
