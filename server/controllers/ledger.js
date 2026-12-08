const Ledger = require("../models/ledger");
const employee = require('../models/employee');
const Entry = require("../models/entry");
const KisanSeller = require('../models/KisanSeller');
const LandBroker = require('../models/LandBroker');
const KisanLandAgreement = require('../models/KisanLandAgreement');
const KisanLedger = require('../models/KisanLedger');
const Branch = require('../models/branch');
const FundTransfer = require('../models/FundTransfer');
const User = require('../models/user');
const fs = require("fs");
const accountingService = require('../services/accountingService');
const { withTransaction } = require('../utils/transaction');
const { isEmployeeAllowed } = require('../utils/employeeScope');

const getEmployeeLedger = async (req, res, next) => {
  try {
    const { employeeId } = req.params;
    if (!isEmployeeAllowed(req, employeeId)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }
    const ledger = await accountingService.getEmployeeLedger(employeeId);
    return res.status(200).json(ledger);
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

const getMyLedger = async (req, res, next) => {
  try {
    const employeeId = req.user.employeeId;
    if (!employeeId) {
      return res.status(400).json({ message: "Employee profile not found" });
    }

    const emp = await employee.findById(employeeId);
    if (!emp?.allowSeeLedger) {
      return res.status(200).json([]);
    }
    let ledgerId = emp?.ledgerId;

    if (!ledgerId) {
      // Fallback: search Ledger model by employeeId (which might be the User ID in some cases)
      const ledgerAccount = await Ledger.findOne({ 
        $or: [
          { employeeId: employeeId },
          { employeeId: req.user.id }
        ]
      });
      ledgerId = ledgerAccount?._id;
    }

    if (!ledgerId) {
      return res.status(200).json([]);
    }

    // Fetch entries (latest-first; stable ordering for same-day entries)
    const entries = await Entry.find({ ledgerId }).sort({ date: -1, createdAt: -1, _id: -1 }).lean();
    
    const formattedEntries = entries.map(entry => ({
      _id: entry._id,
      date: entry.date || entry.createdAt,
      particular: entry.particular,
      debit: entry.debit || 0,
      credit: entry.credit || 0,
      balance: entry.balance || 0
    }));

    return res.status(200).json(formattedEntries);
  } catch (error) {
    return next({ status: 500, message: error.message });
  }
};

const removePhotoBySecureUrl = require("../utils/cloudinaryremove");
const { default: mongoose } = require("mongoose");
const cloudinary = require("../utils/cloudinary");

const createLedgerForEmployee = async () => {
  return await withTransaction(async (session) => {
    const employees = await employee.find(
      { status: true },
      null,
      session ? { session } : {}
    ).populate({
      path: 'userid',
      select: 'name'
    });

    for (const emp of employees) {
      const q = Ledger.findOne({
        $or: [
          { employeeId: emp._id },
          ...(emp.ledgerId ? [{ _id: emp.ledgerId }] : [])
        ]
      });
      if (session) q.session(session);
      let ledger = await q;
      
      if (!ledger) {
        const [newLedger] = await Ledger.create(
          [
            {
              ...(emp.ledgerId ? { _id: emp.ledgerId } : {}),
              name: emp?.employeeName || emp?.userid?.name || "Unknown",
              employeeId: emp._id,
              empId: emp.empId,
              profileImage: emp?.profileimage,
              ledgerType: 'employee'
            },
          ],
          session ? { session } : {}
        );
        ledger = newLedger;
      } else {
        let updated = false;
        if (!ledger.employeeId || ledger.employeeId.toString() !== emp._id.toString()) {
          ledger.employeeId = emp._id;
          updated = true;
        }
        if (ledger.empId !== emp.empId) { ledger.empId = emp.empId; updated = true; }
        if (ledger.ledgerType !== 'employee') { ledger.ledgerType = 'employee'; updated = true; }
        if (updated) await ledger.save(session ? { session } : {});
      }

      if (!emp.ledgerId || emp.ledgerId.toString() !== ledger._id.toString()) {
        emp.ledgerId = ledger._id;
        await emp.save(session ? { session } : {});
      }
    }
  });
};

const createLedgerForSponsors = async () => {
  return await withTransaction(async (session) => {
    const User = mongoose.model('User');
    const Branch = mongoose.model('Branch');

    const branches = await Branch.find({}, null, session ? { session } : {}).lean();
    const branchPartnerIdSet = new Set();
    branches.forEach(b => {
      if (b.branchPartnerId) branchPartnerIdSet.add(b.branchPartnerId.toString());
      if (Array.isArray(b.branchPartnerIds)) {
        b.branchPartnerIds.forEach(id => id && branchPartnerIdSet.add(id.toString()));
      }
    });

    const sponsors = await User.find(
      { role: { $in: ['sponsor', 'agent'] } },
      null,
      session ? { session } : {}
    );

    for (const sp of sponsors) {
      // Query all ledgers with this sponsorId to handle and deduplicate if any duplicates exist
      const existingLedgers = await Ledger.find({ sponsorId: sp._id }, null, session ? { session } : {}).sort({ createdAt: 1 });
      let ledger = existingLedgers[0] || null;

      // Deduplicate: If multiple sponsor ledgers exist for this same sponsor, merge and remove extras
      if (existingLedgers.length > 1) {
        for (let i = 1; i < existingLedgers.length; i++) {
          const dupLedger = existingLedgers[i];
          await Entry.updateMany({ ledgerId: dupLedger._id }, { $set: { ledgerId: ledger._id } }, session ? { session } : {});
          await Ledger.findByIdAndDelete(dupLedger._id, session ? { session } : {});
        }
      }

      if (!ledger) {
        const [newLedger] = await Ledger.create(
          [
            {
              name: sp.name || "Business Developer",
              sponsorId: sp._id,
              empId: sp.sponsorCode || sp.customerId || "",
              profileImage: sp.profileImage || sp.photo || "",
              ledgerType: 'sponsor',
              isVoucherLedger: true,
              advance: 0
            },
          ],
          session ? { session } : {}
        );
        ledger = newLedger;
      } else {
        let updated = false;
        if (ledger.empId !== (sp.sponsorCode || sp.customerId || "")) { 
          ledger.empId = sp.sponsorCode || sp.customerId || ""; 
          updated = true; 
        }
        if (ledger.name !== sp.name) {
          ledger.name = sp.name;
          updated = true;
        }
        const expectedProfileImg = sp.profileImage || sp.photo || "";
        if ((ledger.profileImage || "") !== expectedProfileImg) {
          ledger.profileImage = expectedProfileImg;
          updated = true;
        }
        if (ledger.ledgerType !== 'sponsor') { 
          ledger.ledgerType = 'sponsor'; 
          updated = true; 
        }
        if (ledger.isVoucherLedger !== true) {
          ledger.isVoucherLedger = true;
          updated = true;
        }
        if (updated) await ledger.save(session ? { session } : {});
      }

      if (!sp.ledgerId || sp.ledgerId.toString() !== ledger._id.toString()) {
        sp.ledgerId = ledger._id;
        await sp.save(session ? { session } : {});
      }
    }
  });
};

const createLedgerForKisans = async () => {
  return await withTransaction(async (session) => {
    // 1. Ensure all farmers from KisanLandAgreement exist in KisanSeller
    const agreements = await KisanLandAgreement.find({}, null, session ? { session } : {});
    for (const agr of agreements) {
      if (Array.isArray(agr.farmers) && agr.farmers.length > 0) {
        for (const f of agr.farmers) {
          if (!f.name) continue;
          const cleanName = f.name.trim();
          const cleanMobile = f.mobile ? f.mobile.trim() : '';
          const cleanPan = f.panNumber ? f.panNumber.trim().toUpperCase() : '';

          const q = KisanSeller.findOne({
            $or: [
              ...(cleanPan ? [{ panNumber: cleanPan }] : []),
              ...(cleanMobile ? [{ mobile: cleanMobile }] : []),
              { name: new RegExp(`^${cleanName}$`, 'i') }
            ]
          });
          if (session) q.session(session);
          let seller = await q;

          if (!seller) {
            const [newSeller] = await KisanSeller.create(
              [
                {
                  name: cleanName,
                  guardianName: f.guardianName || '',
                  relation: f.relation || 'Father',
                  mobile: cleanMobile,
                  aadhaarNumber: f.aadhaarNumber || '',
                  panNumber: cleanPan,
                  address: f.address || '',
                  bankDetails: f.bankDetails || {}
                }
              ],
              session ? { session } : {}
            );
            seller = newSeller;
          }
        }
      }
    }

    // 2. Ensure all KisanSellers have a Ledger account
    const sellers = await KisanSeller.find({}, null, session ? { session } : {});
    for (const seller of sellers) {
      const lq = Ledger.findOne({
        $or: [
          { kisanSellerId: seller._id },
          ...(seller.panNumber ? [{ empId: seller.panNumber, ledgerType: 'kisan' }] : []),
          ...(seller.mobile ? [{ empId: seller.mobile, ledgerType: 'kisan' }] : []),
          { name: seller.name, ledgerType: 'kisan' }
        ]
      });
      if (session) lq.session(session);
      let ledger = await lq;

      if (!ledger) {
        const [newLedger] = await Ledger.create(
          [
            {
              name: seller.name || "Kisan Seller",
              kisanSellerId: seller._id,
              empId: seller.panNumber || seller.mobile || "",
              ledgerType: 'kisan',
              isVoucherLedger: false
            },
          ],
          session ? { session } : {}
        );
        ledger = newLedger;
      } else {
        let updated = false;
        if (!ledger.kisanSellerId) {
          ledger.kisanSellerId = seller._id;
          updated = true;
        }
        if (ledger.name !== seller.name) {
          ledger.name = seller.name;
          updated = true;
        }
        const expectedEmpId = seller.panNumber || seller.mobile || "";
        if (expectedEmpId && ledger.empId !== expectedEmpId) {
          ledger.empId = expectedEmpId;
          updated = true;
        }
        if (ledger.ledgerType !== 'kisan') {
          ledger.ledgerType = 'kisan';
          updated = true;
        }
        if (updated) await ledger.save(session ? { session } : {});
      }

      // 3. Sync KisanLedger entries for this seller/farmer into Entry collection
      const kisanLedgerQuery = {
        $or: [
          { farmerId: seller._id },
          ...(seller.mobile ? [{ farmerMobile: seller.mobile }] : []),
          { farmerName: new RegExp(`^${seller.name}$`, 'i') }
        ]
      };

      const kq = KisanLedger.find(kisanLedgerQuery).sort({ date: 1, createdAt: 1 });
      if (session) kq.session(session);
      const kEntries = await kq;

      for (const k of kEntries) {
        const eq = Entry.findOne({
          $or: [
            { referenceId: k._id },
            {
              ledgerId: ledger._id,
              credit: k.type === 'CREDIT' ? k.amount : 0,
              debit: k.type === 'DEBIT' ? k.amount : 0,
              source: k.type === 'CREDIT' ? 'kisan_agreement' : 'kisan_payment'
            }
          ]
        });
        if (session) eq.session(session);
        const existingEntry = await eq;

        if (!existingEntry) {
          const newEntry = new Entry({
            ledgerId: ledger._id,
            date: k.date || new Date(),
            particular: k.remarks || (k.type === 'CREDIT' ? `Agreed Land Value - Agreement #${k.agreementNumber}` : `Payment to Kisan - Ref: ${k.receiptNumber || k.transactionReference || ''}`),
            debit: k.type === 'DEBIT' ? k.amount : 0,
            credit: k.type === 'CREDIT' ? k.amount : 0,
            balance: 0,
            source: k.type === 'CREDIT' ? 'kisan_agreement' : 'kisan_payment',
            referenceId: k._id,
            status: 'active'
          });
          await newEntry.save(session ? { session } : {});
        }
      }

      // 4. Recalculate running balances for this seller's ledger entries
      const aeq = Entry.find({ ledgerId: ledger._id }).sort({ date: 1, createdAt: 1, _id: 1 });
      if (session) aeq.session(session);
      const allEntries = await aeq;
      let running = 0;
      for (const e of allEntries) {
        running += (e.credit || 0) - (e.debit || 0);
        if (e.balance !== running) {
          e.balance = running;
          await e.save(session ? { session } : {});
        }
      }
      if (ledger.advance !== running) {
        ledger.advance = running;
        await ledger.save(session ? { session } : {});
      }
    }
  });
};

const createLedgerForUsers = async () => {
  return await withTransaction(async (session) => {
    const User = mongoose.model('User');
    // Staff/billing users created by admin who have cash custody (e.g. manager, admin, accountant, cashier, operator, hr, sales, auditor, staff, superadmin, developer)
    const allowedRoles = ['superadmin', 'admin', 'manager', 'accountant', 'cashier', 'operator', 'hr', 'sales', 'auditor', 'staff', 'other', 'developer', 'grant'];
    const users = await User.find(
      { role: { $in: allowedRoles } },
      null,
      session ? { session } : {}
    );

    for (const u of users) {
      const allUserCash = await Ledger.find({ assignedUserId: u._id, ledgerType: 'user_cash' }, null, session ? { session } : {}).sort({ advance: -1, createdAt: 1 });
      
      if (!allUserCash || allUserCash.length === 0) {
        await Ledger.create(
          [
            {
              name: `${u.name} (Cash Ledger)`,
              assignedUserId: u._id,
              empId: u.sponsorCode || u.customerId || u.email?.split('@')[0] || '',
              profileImage: u.profileImage || u.photo || '',
              ledgerType: 'user_cash',
              status: 'active',
              advance: 0
            }
          ],
          session ? { session } : {}
        );
      } else {
        // Keep the primary ledger (prefer the one with balance/entries)
        const primaryLedger = allUserCash[0];
        const expectedName = `${u.name} (Cash Ledger)`;
        let updated = false;
        if (primaryLedger.name !== expectedName) {
          primaryLedger.name = expectedName;
          updated = true;
        }
        if (u.profileImage && primaryLedger.profileImage !== u.profileImage) {
          primaryLedger.profileImage = u.profileImage;
          updated = true;
        }
        if (updated) await primaryLedger.save(session ? { session } : {});

        // If duplicate user_cash ledgers exist for this same user, migrate any entries to primary and remove the duplicates
        if (allUserCash.length > 1) {
          for (let i = 1; i < allUserCash.length; i++) {
            const dupLedger = allUserCash[i];
            await Entry.updateMany({ ledgerId: dupLedger._id }, { $set: { ledgerId: primaryLedger._id } }, session ? { session } : {});
            await Ledger.findByIdAndDelete(dupLedger._id, session ? { session } : {});
          }
        }
      }
    }

    // Clean up any empty user_cash ledgers previously auto-created for non-management/non-billing staff (e.g. employee role)
    const nonStaffUsers = await User.find(
      { role: { $nin: allowedRoles } },
      null,
      session ? { session } : {}
    );
    const nonStaffUserIds = nonStaffUsers.map(u => u._id);
    if (nonStaffUserIds.length > 0) {
      const emptyCashLedgers = await Ledger.find(
        {
          ledgerType: 'user_cash',
          assignedUserId: { $in: nonStaffUserIds }
        },
        null,
        session ? { session } : {}
      );
      for (const ecl of emptyCashLedgers) {
        const entryCount = await Entry.countDocuments({ ledgerId: ecl._id });
        if (entryCount === 0 && (!ecl.advance || ecl.advance === 0)) {
          await Ledger.findByIdAndDelete(ecl._id, session ? { session } : {});
        }
      }
    }
  });
};

const createLedgerForBranches = async () => {
  return await withTransaction(async (session) => {
    const Branch = mongoose.model('Branch');
    const branches = await Branch.find({}, null, session ? { session } : {});

    for (const b of branches) {
      const q = Ledger.findOne({
        branchId: b._id,
        ledgerType: 'branch',
        employeeId: { $in: [null, undefined] },
        sponsorId: { $in: [null, undefined] },
        kisanSellerId: { $in: [null, undefined] }
      });
      if (session) q.session(session);
      let ledger = await q;

      const expectedName = b.name ? `${b.name} BRANCH` : 'Branch Ledger';
      const expectedEmpId = b.branchCode || b.code || '';

      if (!ledger) {
        const [newLedger] = await Ledger.create(
          [
            {
              name: expectedName,
              branchId: b._id,
              empId: expectedEmpId,
              ledgerType: 'branch',
              isVoucherLedger: true,
              status: 'active',
              advance: 0
            }
          ],
          session ? { session } : {}
        );
        ledger = newLedger;
      } else {
        let updated = false;
        if (ledger.name !== expectedName) {
          ledger.name = expectedName;
          updated = true;
        }
        if (expectedEmpId && ledger.empId !== expectedEmpId) {
          ledger.empId = expectedEmpId;
          updated = true;
        }
        if (ledger.ledgerType !== 'branch') {
          ledger.ledgerType = 'branch';
          updated = true;
        }
        if (ledger.isVoucherLedger !== true) {
          ledger.isVoucherLedger = true;
          updated = true;
        }
        if (updated) await ledger.save(session ? { session } : {});
      }
    }
  });
};

const createLedgerForBrokers = async () => {
  await withTransaction(async (session) => {
    const brokers = await LandBroker.find({}, null, session ? { session } : {});
    for (const broker of brokers) {
      const lq = Ledger.findOne({
        $or: [
          { landBrokerId: broker._id },
          ...(broker.brokerId ? [{ empId: broker.brokerId, ledgerType: 'broker' }] : []),
        ]
      });
      if (session) lq.session(session);
      let ledger = await lq;

      if (!ledger) {
        const [newLedger] = await Ledger.create(
          [
            {
              name: broker.name || 'Land Broker',
              landBrokerId: broker._id,
              empId: broker.brokerId || '',
              ledgerType: 'broker',
              isVoucherLedger: false,
            }
          ],
          session ? { session } : {}
        );
        ledger = newLedger;
      } else {
        let updated = false;
        if (!ledger.landBrokerId) {
          ledger.landBrokerId = broker._id;
          updated = true;
        }
        if (ledger.name !== broker.name) {
          ledger.name = broker.name;
          updated = true;
        }
        if (broker.brokerId && ledger.empId !== broker.brokerId) {
          ledger.empId = broker.brokerId;
          updated = true;
        }
        if (ledger.ledgerType !== 'broker') {
          ledger.ledgerType = 'broker';
          updated = true;
        }
        if (updated) await ledger.save(session ? { session } : {});
      }

      if (!broker.ledgerId || String(broker.ledgerId) !== String(ledger._id)) {
        broker.ledgerId = ledger._id;
        await broker.save(session ? { session } : {});
      }
    }
  });
};

let lastLedgerSyncTime = 0;
let isLedgerSyncing = false;
const LEDGER_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5-minute debounce interval

const syncAllLedgersSafe = async (force = false) => {
  const now = Date.now();
  if (!force && (now - lastLedgerSyncTime < LEDGER_SYNC_INTERVAL_MS || isLedgerSyncing)) {
    return;
  }
  isLedgerSyncing = true;
  try {
    await createLedgerForEmployee();
    await createLedgerForSponsors();
    await createLedgerForKisans();
    await createLedgerForBrokers();
    await createLedgerForUsers();
    await createLedgerForBranches();
    lastLedgerSyncTime = Date.now();
  } catch (syncErr) {
    console.error("Auto ledger sync failed:", syncErr.message);
  } finally {
    isLedgerSyncing = false;
  }
};

const ledger = async (req, res) => {
  try {
    const forceSync = req.query.sync === 'true';
    if (forceSync) {
      await syncAllLedgersSafe(true);
    } else {
      const [activeEmpCount, empLedgerCount, brokerCount, brokerLedgerCount] = await Promise.all([
        employee.countDocuments({ status: true }),
        Ledger.countDocuments({ ledgerType: 'employee' }),
        LandBroker.countDocuments({}),
        Ledger.countDocuments({ ledgerType: 'broker' }),
      ]);
      if (activeEmpCount > empLedgerCount) {
        await createLedgerForEmployee();
      }
      if (brokerCount > brokerLedgerCount) {
        await createLedgerForBrokers();
      }
    }

    const { view } = req.query;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 0;

    let filter = {
      $or: [
        { ledgerType: 'custom' },
        { ledgerType: 'employee' },
        { ledgerType: 'sponsor' },
        { ledgerType: 'kisan' },
        { ledgerType: 'broker' },
        { ledgerType: 'bank' },
        { ledgerType: 'user_cash' },
        { ledgerType: 'branch' },
        { userId: req.userid },
        { userId: { $exists: false } },
        { userId: null }
      ]
    };

    // Database-level filtering for view type to avoid massive over-fetching
    if (view === 'ledger') {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { ledgerType: { $ne: 'custom' } },
          { isVoucherLedger: { $ne: true } }
        ]
      });
    } else if (view === 'vouchers') {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { ledgerType: { $ne: 'custom' } },
          { isVoucherLedger: true }
        ]
      });
    }

    let query = Ledger.find(filter)
      .populate({
        path: 'employeeId',
        select: 'status employeeName empId profileimage acHolderName bankName bankbranch acnumber ifscCode upi'
      })
      .populate({
        path: 'kisanSellerId',
        select: 'name mobile panNumber aadhaarNumber address bankDetails'
      })
      .populate({
        path: 'landBrokerId',
        select: 'brokerId name mobile panNumber aadhaarNumber address bankDetails'
      })
      .populate({
        path: 'assignedUserId',
        select: 'name email role mobile profileImage'
      })
      .populate({
        path: 'sponsorId',
        select: 'name sponsorCode customerId email mobile role isBranchPartner sponsorId branchIds photo profileImage accountHolderName bankName bankBranch accountNumber ifscCode',
        populate: [
          { path: 'sponsorId', select: 'name sponsorCode role' },
          { path: 'branchIds', select: 'name location branchCode' }
        ]
      })
      .populate({
        path: 'branchId',
        select: 'name branchCode location address managerIds',
        populate: [
          { path: 'managerIds', select: 'name email mobile role' }
        ]
      })
      .lean();

    const ledgers = await query;

    const visibleLedgers = ledgers.filter(l => {
      const type = l.ledgerType || (l.employeeId ? 'employee' : (l.sponsorId ? 'sponsor' : (l.kisanSellerId ? 'kisan' : (l.landBrokerId ? 'broker' : (l.branchId ? 'branch' : 'custom')))));
      if (type === 'custom') {
        if (view === 'ledger') {
          return l.isVoucherLedger !== true;
        }
        if (view === 'vouchers') {
          return l.isVoucherLedger === true;
        }
        return true;
      }
      if (type === 'branch') {
        return Boolean(l.branchId);
      }
      if (type === 'employee') {
        return l.employeeId && l.employeeId.status === true && isEmployeeAllowed(req, l.employeeId._id);
      }
      if (type === 'sponsor') {
        return Boolean(l.sponsorId);
      }
      if (type === 'kisan') {
        return Boolean(l.kisanSellerId);
      }
      if (type === 'broker') {
        return Boolean(l.landBrokerId);
      }
      if (type === 'bank') {
        return l.status !== 'inactive';
      }
      if (type === 'user_cash') {
        const assignedRole = l.assignedUserId?.role;
        const currentRole = req.user?.role;
        if (assignedRole === 'developer' && currentRole !== 'developer') {
          return false;
        }
        return Boolean(l.assignedUserId);
      }
      return true;
    });

    let total = visibleLedgers.length;
    let pages = limit > 0 ? Math.ceil(total / limit) : 1;
    let slicedLedgers = visibleLedgers;
    if (limit > 0) {
      slicedLedgers = visibleLedgers.slice((page - 1) * limit, page * limit);
    }

    const branchesWithPartners = await Branch.find({
      $or: [
        { branchPartnerId: { $ne: null } },
        { branchPartnerIds: { $exists: true, $not: { $size: 0 } } }
      ]
    })
      .select('branchPartnerId branchPartnerIds name branchCode')
      .lean();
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

    // BATCH OPTIMIZATION (Fixes N+1 query loop with allowDiskUse safeguard)
    const ledgerIds1 = slicedLedgers.map(l => l._id);

    let balanceMap1 = new Map();
    let heldMap1 = new Map();

    if (ledgerIds1.length > 0) {
      // 1. Batch find latest entry balance per ledger using aggregation
      const latestEntries1 = await Entry.aggregate([
        { $match: { ledgerId: { $in: ledgerIds1 } } },
        { $sort: { date: -1, createdAt: -1, _id: -1 } },
        { $group: { _id: '$ledgerId', balance: { $first: '$balance' } } }
      ], { allowDiskUse: true });
      balanceMap1 = new Map(latestEntries1.map(e => [String(e._id), e.balance]));

      // 2. Batch find pending fund transfers and sum heldBalance
      const pendingTransfers1 = await FundTransfer.aggregate([
        { $match: { fromLedgerId: { $in: ledgerIds1 }, status: 'PENDING' } },
        { $group: { _id: '$fromLedgerId', totalHeld: { $sum: { $toDouble: '$amount' } } } }
      ], { allowDiskUse: true });
      heldMap1 = new Map(pendingTransfers1.map(t => [String(t._id), t.totalHeld || 0]));
    }

    const ledgersWithBalance = slicedLedgers.map((ledger) => {
      const lidStr = String(ledger._id);
      const netBalance = balanceMap1.has(lidStr) ? balanceMap1.get(lidStr) : (ledger.advance || 0);
      const heldBalance = heldMap1.get(lidStr) || 0;

      const isBranch = ledger.ledgerType === 'branch' || Boolean(ledger.branchId);
      const sId = ledger.sponsorId?._id?.toString() || ledger.sponsorId?.toString();
      const codeUpper = String(ledger.sponsorId?.sponsorCode || ledger.empId || '').trim().toUpperCase();
      const isBranchPartner = ledger.ledgerType === 'sponsor' && (
        ledger.sponsorId?.isBranchPartner === true ||
        codeUpper.startsWith('BRP-') ||
        codeUpper.startsWith('BR-') ||
        (sId ? branchPartnerMap.has(sId) : false)
      );
      const branchPartnerBranch = isBranch ? ledger.branchId : (isBranchPartner ? branchPartnerMap.get(sId) : null);

      return {
        ...(typeof ledger.toObject === 'function' ? ledger.toObject() : ledger),
        isBranchPartner,
        branchPartnerBranch,
        netBalance,
        heldBalance,
        availableBalance: netBalance - heldBalance
      };
    });

    res.json({ 
      ledgers: ledgersWithBalance,
      ...(limit > 0 ? { pagination: { page, limit, total, pages } } : {})
    });
  } catch (err) {
    console.error("Error fetching ledgers:", err);
    res.status(500).json({ error: "Failed to fetch ledgers" });
  }
};

/**
 * Get Treasury Ledgers (Bank Accounts + User Cash Ledgers)
 * Used in Receipt collection, Vouchers disbursement, and Fund Transfers
 */
const getTreasuryLedgers = async (req, res) => {
  try {
    const forceSync = req.query?.sync === 'true';
    if (forceSync) {
      await syncAllLedgersSafe(true);
    }

    const ledgers = await Ledger.find({
      ledgerType: { $in: ['bank', 'user_cash'] },
      status: { $ne: 'inactive' }
    })
      .populate('assignedUserId', 'name email role mobile profileImage')
      .sort({ ledgerType: 1, name: 1 })
      .lean();

    // BATCH OPTIMIZATION (Fixes N+1 query loop in Treasury Ledgers with allowDiskUse safeguard)
    const ledgerIds2 = ledgers.map(l => l._id);

    let balanceMap2 = new Map();
    let heldMap2 = new Map();

    if (ledgerIds2.length > 0) {
      // 1. Batch find latest entry balance per ledger
      const latestEntries2 = await Entry.aggregate([
        { $match: { ledgerId: { $in: ledgerIds2 } } },
        { $sort: { date: -1, createdAt: -1, _id: -1 } },
        { $group: { _id: '$ledgerId', balance: { $first: '$balance' } } }
      ], { allowDiskUse: true });
      balanceMap2 = new Map(latestEntries2.map(e => [String(e._id), e.balance]));

      // 2. Batch find pending fund transfers and sum heldBalance
      const pendingTransfers2 = await FundTransfer.aggregate([
        { $match: { fromLedgerId: { $in: ledgerIds2 }, status: 'PENDING' } },
        { $group: { _id: '$fromLedgerId', totalHeld: { $sum: { $toDouble: '$amount' } } } }
      ], { allowDiskUse: true });
      heldMap2 = new Map(pendingTransfers2.map(t => [String(t._id), t.totalHeld || 0]));
    }

    const enriched = ledgers.map((l) => {
      const lidStr = String(l._id);
      const netBalance = balanceMap2.has(lidStr) ? balanceMap2.get(lidStr) : (l.advance || 0);
      const heldBalance = heldMap2.get(lidStr) || 0;
      const baseObj = typeof l.toObject === 'function' ? l.toObject() : l;
      const resolvedName = (l.ledgerType === 'user_cash' && l.assignedUserId?.name)
        ? `${l.assignedUserId.name} (Cash Ledger)`
        : baseObj.name;

      return {
        ...baseObj,
        name: resolvedName,
        netBalance,
        heldBalance,
        availableBalance: netBalance - heldBalance
      };
    });

    const userRole = req.user?.role;
    const isDeveloper = userRole === 'developer';
    const isSuperAdmin = ['superadmin', 'developer'].includes(userRole);
    const isGlobalAdmin = ['superadmin', 'developer', 'admin', 'grant'].includes(userRole);

    let bankLedgers = enriched.filter(l => l.ledgerType === 'bank');

    // Granular Bank & Financial Permissions Enforcement
    try {
      const callerUser = await User.findById(req.user?.id || req.userid).select('bankPermissions role').lean();
      const bankPerm = callerUser?.bankPermissions;
      const intent = (req.query?.intent || req.query?.type || req.query?.action || '').toLowerCase().trim(); // 'receipt' | 'payment'

      const isDeveloperUser = (callerUser?.role || userRole) === 'developer';
      const isSuperAdminUser = ['superadmin', 'developer'].includes(callerUser?.role || userRole);
      const hasCustomizedBankPerm = bankPerm && (
        bankPerm.accessScope !== 'all' ||
        bankPerm.allowReceipts === false ||
        bankPerm.allowPayments === false ||
        (Array.isArray(bankPerm.allowedBankIds) && bankPerm.allowedBankIds.length > 0)
      );

      if (!isDeveloperUser && (!isSuperAdminUser || hasCustomizedBankPerm)) {
        if (bankPerm) {
          if (bankPerm.accessScope === 'none') {
            bankLedgers = [];
          } else if (bankPerm.allowReceipts === false && bankPerm.allowPayments === false) {
            bankLedgers = [];
          } else if (intent === 'receipt' && bankPerm.allowReceipts === false) {
            bankLedgers = [];
          } else if (intent === 'payment' && bankPerm.allowPayments === false) {
            bankLedgers = [];
          } else if (bankPerm.accessScope === 'selected') {
            const allowedSet = new Set((bankPerm.allowedBankIds || []).map(id => id.toString()));
            bankLedgers = bankLedgers.filter(b => allowedSet.has(b._id.toString()));
          }
        }
      }
    } catch (permErr) {
      console.error("Error evaluating bank permissions:", permErr);
    }

    // Granular Cash Permissions Enforcement
    let cashLedgers = enriched.filter(l => {
      if (l.ledgerType !== 'user_cash') return false;

      // Developer accounts are supreme and private: never show developer cash accounts to superadmin, admin, cashier, or accountants unless the logged-in user is developer
      const assignedRole = l.assignedUserId?.role;
      if (assignedRole === 'developer' && !isDeveloper) {
        return false;
      }
      return true;
    });

    const isAllRequested = req.query?.all === 'true' || req.query?.all === true;
    if (!isAllRequested) {
      try {
        const callerUser = await User.findById(req.user?.id || req.userid).select('cashPermissions role').lean();
        const cashPerm = callerUser?.cashPermissions;
        const isDeveloperUser = (callerUser?.role || userRole) === 'developer';
        const isSuperAdminUser = (callerUser?.role || userRole) === 'superadmin';

        if (!isDeveloperUser && (!isSuperAdminUser || (cashPerm && cashPerm.accessScope !== 'all'))) {
          if (cashPerm && cashPerm.accessScope === 'none') {
            // No cash access: can only view own cash ledger if any
            cashLedgers = cashLedgers.filter(c =>
              String(c.assignedUserId?._id || c.assignedUserId) === String(req.userid)
            );
          } else if (cashPerm && cashPerm.accessScope === 'selected') {
            const allowedSet = new Set((cashPerm.allowedCashLedgerIds || []).map(id => id.toString()));
            cashLedgers = cashLedgers.filter(c => {
              const isOwn = String(c.assignedUserId?._id || c.assignedUserId) === String(req.userid);
              return isOwn || allowedSet.has(c._id.toString());
            });
          } else if (!isGlobalAdmin) {
            // Non-superadmin without custom cashPerm can only see own cash ledger
            cashLedgers = cashLedgers.filter(c =>
              String(c.assignedUserId?._id || c.assignedUserId) === String(req.userid)
            );
          }
        }
      } catch (cashPermErr) {
        console.error("Error evaluating cash permissions in getTreasuryLedgers:", cashPermErr);
      }
    }

    return res.status(200).json({
      success: true,
      bankLedgers,
      cashLedgers,
      bankAccounts: bankLedgers,
      cashAccounts: cashLedgers,
      allTreasuryLedgers: enriched,
      data: {
        bankAccounts: bankLedgers,
        cashAccounts: cashLedgers,
        bankLedgers,
        cashLedgers,
        allTreasuryLedgers: enriched
      }
    });
  } catch (err) {
    console.error("Error fetching treasury ledgers:", err);
    return res.status(500).json({ error: "Failed to fetch treasury ledgers" });
  }
};

/**
 * Get the currently logged-in user's Cash Ledger
 */
const getMyCashLedger = async (req, res) => {
  try {
    let cashLedger = await Ledger.findOne({
      assignedUserId: req.user.id,
      ledgerType: 'user_cash'
    }).populate('assignedUserId', 'name email role mobile profileImage');

    if (!cashLedger) {
      cashLedger = new Ledger({
        name: `${req.user.name || 'My'} (Cash Ledger)`,
        assignedUserId: req.user.id,
        ledgerType: 'user_cash',
        status: 'active',
        advance: 0
      });
      await cashLedger.save();
    }

    const lastEntry = await Entry.findOne({ ledgerId: cashLedger._id })
      .sort({ date: -1, createdAt: -1, _id: -1 });

    const FundTransfer = mongoose.model('FundTransfer');
    let heldBalance = 0;
    try {
      const pendingTransfers = await FundTransfer.find({
        fromLedgerId: cashLedger._id,
        status: 'PENDING'
      });
      heldBalance = pendingTransfers.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    } catch (e) {}

    const netBalance = lastEntry ? lastEntry.balance : (cashLedger.advance || 0);
    const assignedName = cashLedger.assignedUserId?.name;
    const expectedName = assignedName ? `${assignedName} (Cash Ledger)` : cashLedger.name;
    if (assignedName && cashLedger.name !== expectedName) {
      cashLedger.name = expectedName;
      await cashLedger.save().catch(() => {});
    }

    return res.status(200).json({
      ...cashLedger.toObject(),
      name: expectedName,
      netBalance,
      heldBalance,
      availableBalance: netBalance - heldBalance
    });
  } catch (err) {
    console.error("Error fetching user cash ledger:", err);
    return res.status(500).json({ error: "Failed to fetch cash ledger" });
  }
};

/**
 * Create Bank Ledger
 */
const createBankLedger = async (req, res) => {
  try {
    const { name, bankName, accountNumber, ifscCode, branchName, accountType, openingBalance } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Ledger account name is required" });
    }

    const existing = await Ledger.findOne({
      $or: [
        { name: name.trim() },
        ...(accountNumber ? [{ accountNumber: accountNumber.trim(), ledgerType: 'bank' }] : [])
      ]
    });

    if (existing) {
      return res.status(400).json({ message: "A ledger or bank account with this name/account number already exists." });
    }

    const initialBal = Number(openingBalance) || 0;

    const bankLedger = new Ledger({
      name: name.trim(),
      bankName: bankName ? bankName.trim() : '',
      accountNumber: accountNumber ? accountNumber.trim() : '',
      ifscCode: ifscCode ? ifscCode.trim().toUpperCase() : '',
      branchName: branchName ? branchName.trim() : '',
      accountType: accountType || 'CURRENT',
      openingBalance: initialBal,
      ledgerType: 'bank',
      status: 'active',
      userId: req.userid,
      advance: 0
    });

    if (req.file) {
      const uploadResult = await cloudinary.uploader.upload(req.file.path, {
        folder: 'ems/ledger/banks'
      });
      bankLedger.profileImage = uploadResult.secure_url;
      fs.unlink(req.file.path, () => {});
    }

    await bankLedger.save();

    if (initialBal > 0) {
      await accountingService.recordLedgerEntry({
        ledgerId: bankLedger._id,
        date: new Date(),
        type: 'CREDIT',
        amount: initialBal,
        source: 'manual',
        remarks: 'Opening Balance'
      });
    }

    return res.status(201).json({
      success: true,
      message: "Bank Ledger created successfully",
      ledger: bankLedger
    });
  } catch (err) {
    console.error("Create bank ledger error:", err);
    return res.status(500).json({ error: "Failed to create bank ledger", details: err.message });
  }
};

/**
 * Update Bank Ledger
 */
const updateBankLedger = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, bankName, accountNumber, ifscCode, branchName, accountType, status } = req.body;

    const bankLedger = await Ledger.findById(id);
    if (!bankLedger) return res.status(404).json({ message: "Bank Ledger not found" });

    if (name) bankLedger.name = name.trim();
    if (bankName !== undefined) bankLedger.bankName = bankName.trim();
    if (accountNumber !== undefined) bankLedger.accountNumber = accountNumber.trim();
    if (ifscCode !== undefined) bankLedger.ifscCode = ifscCode.trim().toUpperCase();
    if (branchName !== undefined) bankLedger.branchName = branchName.trim();
    if (accountType) bankLedger.accountType = accountType;
    if (status) bankLedger.status = status;

    if (req.file) {
      const uploadResult = await cloudinary.uploader.upload(req.file.path, {
        folder: 'ems/ledger/banks'
      });
      bankLedger.profileImage = uploadResult.secure_url;
      fs.unlink(req.file.path, () => {});
    }

    await bankLedger.save();
    return res.status(200).json({
      success: true,
      message: "Bank Ledger updated successfully",
      ledger: bankLedger
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to update bank ledger" });
  }
};

const createLedger = async (req, res) => {
  try {
    const { name, isVoucherLedger } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ message: "Ledger name is required." });

    const existing = await Ledger.findOne({ name: name.trim() });
    if (existing) {
      return res.status(400).json({ message: "Ledger with this name already exists." });
    }

    const ledger = new Ledger({ 
      name: name.trim(), 
      userId: req.userid,
      ledgerType: 'custom',
      isVoucherLedger: isVoucherLedger === 'true' || isVoucherLedger === true ? true : false
    });

    if (req.file) {
      const uploadResult = await cloudinary.uploader.upload(req.file.path, {
        folder: 'ems/ledger'
      });

      ledger.profileImage = uploadResult.secure_url;

      fs.unlink(req.file.path, (err) => {
        if (err) console.error("Error deleting local file:", err.message);
      });
    }

    await ledger.save();
    res.status(201).json({ message: "Ledger created successfully." });

  } catch (err) {
    console.error("Ledger creation error:", err.message);
    res.status(500).json({ error: "Failed to create ledger", details: err.message });
  }
};

const updateLedger = async (req, res) => {
  try {
    const { name } = req.body;

    const ledger = await Ledger.findById(req.params.id);
    if (!ledger) {
      return res.status(404).json({ message: "Ledger not found" });
    }

    // Special Protection: Edit option is restricted to Superadmin or IDs explicitly authorized by Superadmin
    const isSuperAdmin = ['superadmin', 'grant', 'developer'].includes(req.user?.role);
    if (!isSuperAdmin) {
      const userPerms = req.user?.permissions instanceof Map
        ? Object.fromEntries(req.user.permissions)
        : (req.user?.permissions || {});
      const hasEditPerm = (Array.isArray(userPerms.commission_ledger_action) && userPerms.commission_ledger_action.includes(3)) || (Array.isArray(userPerms.ledger) && userPerms.ledger.includes(3));
      if (!hasEditPerm) {
        return res.status(403).json({
          message: "Permission denied: Ledger edit option is restricted to Superadmin or explicitly authorized IDs."
        });
      }
    }

    const profileImage = ledger.profileImage;

    // Handle image upload if file provided
    if (req.file) {
      const uploadResult = await cloudinary.uploader.upload(req.file.path, {
        folder: 'ems/ledger',
        format: 'webp',
        transformation: [
          { width: 400, height: 400, crop: 'limit' },
          { quality: 'auto:good' },
          { fetch_format: 'auto' }
        ]
      });

      ledger.profileImage = uploadResult.secure_url;

      // Delete temp file
      fs.unlink(req.file.path, (err) => {
        if (err) console.error("Error deleting local file:", err.message);
      });

      // Optionally delete old image from Cloudinary
      if (profileImage && profileImage !== "") {
        await removePhotoBySecureUrl([profileImage]);
      }
    }

    // Update name
    if (name) {
      ledger.name = name;
    }
    await ledger.save();
    res.json({ message: "Ledger updated successfully" });

  } catch (err) {
    console.error("Ledger update error:", err.message);
    res.status(500).json({ error: "Failed to update ledger", details: err.message });
  }
};

const ledgerEntries = async (req, res) => {
  try {
    const ledgers = await Ledger.find({ userId: req.userid });
    const entries = await Entry.find({ userId: req.userid }).sort({ date: -1, createdAt: -1, _id: -1 });
    res.json({ ledgers, entries });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch ledgers" });
  }
};

const Entries = async (req, res) => {
  try {
    let ledgerId = req.params.id;
    let targetLedgerIds = [];

    // Check if req.params.id is a Ledger _id
    let ledgerExists = await Ledger.findById(ledgerId).lean();
    if (!ledgerExists) {
      // Check if id is a User who has a direct ledgerId assigned
      const spUser = await User.findById(ledgerId).select('_id ledgerId').lean();
      if (spUser?.ledgerId) {
        targetLedgerIds.push(spUser.ledgerId);
      }

      // Also check fallback for sponsorId, employeeId, kisanSellerId, branchId
      const foundLedgers = await Ledger.find({
        $or: [
          { sponsorId: ledgerId },
          { employeeId: ledgerId },
          { kisanSellerId: ledgerId },
          { landBrokerId: ledgerId },
          { branchId: ledgerId }
        ]
      }).select('_id').lean();
      if (foundLedgers.length > 0) {
        targetLedgerIds = Array.from(new Set([...targetLedgerIds.map(String), ...foundLedgers.map(l => String(l._id))]));
      }

      if (targetLedgerIds.length === 0) {
        targetLedgerIds = [ledgerId];
      }
    } else {
      targetLedgerIds = [ledgerExists._id];
    }

    const page = req.query.page ? Math.max(1, parseInt(req.query.page, 10)) : null;
    const limit = req.query.limit ? Math.max(1, parseInt(req.query.limit, 10)) : null;

    const filter = targetLedgerIds.length === 1 ? { ledgerId: targetLedgerIds[0] } : { ledgerId: { $in: targetLedgerIds } };
    let query = Entry.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).lean();
    let total = null;

    if (page && limit) {
      total = await Entry.countDocuments(filter);
      query = query.skip((page - 1) * limit).limit(limit);
    }

    const entries = await query;

    return res.status(200).json({
      entries,
      ...(total !== null ? { total, page, limit, pages: Math.ceil(total / limit) } : {})
    });
  } catch (err) {
    console.error("Failed to fetch ledger entries:", err);
    res.status(500).json({ error: "Failed to fetch ledgers", details: err.message });
  }
};

// Delete a ledger
const deleteLedger = async (req, res) => {
  try {
    const { id } = req.params;

    const ledger = await Ledger.findById(id);
    if (!ledger) {
      return res.status(404).json({ message: "Ledger not found" });
    }

    const protectedTypes = ['employee', 'sponsor', 'kisan', 'broker', 'branch', 'user_cash', 'bank'];
    if (protectedTypes.includes(ledger.ledgerType) || ledger.employeeId || ledger.sponsorId || ledger.kisanSellerId || ledger.landBrokerId || ledger.branchId) {
      return res.status(400).json({
        message: `System-linked ${ledger.ledgerType || 'entity'} ledgers cannot be deleted.`
      });
    }

    const existingEntryCount = await Entry.countDocuments({ ledgerId: id });
    if (existingEntryCount > 0) {
      return res.status(400).json({
        message: `Cannot delete ledger with ${existingEntryCount} existing transaction entry(s).`
      });
    }

    // Special Protection: Delete option is restricted to Superadmin or IDs explicitly authorized by Superadmin
    const isSuperAdmin = ['superadmin', 'grant', 'developer'].includes(req.user?.role);
    if (!isSuperAdmin) {
      const userPerms = req.user?.permissions instanceof Map
        ? Object.fromEntries(req.user.permissions)
        : (req.user?.permissions || {});
      const hasDeletePerm = (Array.isArray(userPerms.commission_ledger_action) && userPerms.commission_ledger_action.includes(4)) || (Array.isArray(userPerms.ledger) && userPerms.ledger.includes(4));
      if (!hasDeletePerm) {
        return res.status(403).json({
          message: "Permission denied: Ledger delete option is restricted to Superadmin or explicitly authorized IDs."
        });
      }
    }

    const deletedLedger = await Ledger.findByIdAndDelete(id);

    if (deletedLedger.profileImage && deletedLedger.profileImage !== "") {
      await removePhotoBySecureUrl([deletedLedger.profileImage]);
    }

    await Entry.deleteMany({ ledgerId: id });
    res.json({ message: "Ledger deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete ledger" });
  }
};

const recalculateBalances = async (ledgerId, userId) => {
  console.warn("recalculateBalances called - Deprecated");
};

const createEntry = async (req, res) => {
  try {
    const { ledgerId, date, particular, debit, credit } = req.body;

    const ledger = await Ledger.findById(ledgerId);
    if (!ledger) return res.status(404).json({ error: "Ledger not found" });

    const type = Number(credit) > 0 ? 'CREDIT' : 'DEBIT';
    const amount = Number(credit) > 0 ? credit : debit;

    await accountingService.recordLedgerEntry({
      ledgerId: ledger._id,
      employeeId: ledger.employeeId,
      date: new Date(date),
      type,
      amount,
      source: 'manual',
      remarks: particular
    });

    res.status(201).json({ message: "Entry Created successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create entry", details: err.message });
  }
};

// Update entry (DISABLED for Audit Integrity)
const updateEntry = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const { id } = req.params;
    const { date, particular, debit, credit } = req.body;

    const entry = await Entry.findById(id).session(session);
    if (!entry) {
      await session.abortTransaction();
      return res.status(404).json({ error: "Entry not found" });
    }
    if (entry.source === "payroll" || entry.source === "salary" || (entry.source && entry.source.startsWith("commission")) || entry.source === "plot_payout") {
      await session.abortTransaction();
      return res.status(400).json({ error: "This entry belongs to an automated billing commission / payroll voucher and cannot be edited directly from the ledger." });
    }

    const updatedEntry = await accountingService.updateLedgerEntry(id, {
      date,
      particular,
      debit,
      credit
    }, session);

    await session.commitTransaction();
    res.status(200).json({ 
      message: "Updated successfully.",
      entry: updatedEntry 
    });
  } catch (err) {
    await session.abortTransaction();
    console.error("Entry update error:", err);
    res.status(500).json({ error: "Failed to update entry", details: err.message });
  } finally {
    session.endSession();
  }
};

// Delete entry (Hard delete with balance propagation)
const deleteEntry = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const { id } = req.params;
    
    const entry = await Entry.findById(id).session(session);
    if (!entry) {
      await session.abortTransaction();
      return res.status(404).json({ error: "Entry not found" });
    }
    const isDevMode = process.env.NODE_ENV === 'development';
    if (!isDevMode && (entry.source === "payroll" || entry.source === "salary" || (entry.source && entry.source.startsWith("commission")) || entry.source === "plot_payout")) {
      await session.abortTransaction();
      return res.status(400).json({ error: "This entry belongs to an automated billing commission / payroll voucher and cannot be deleted directly from the ledger." });
    }

    await accountingService.deleteLedgerEntry(id, session);
    
    await session.commitTransaction();
    res.status(200).json({ message: "Entry deleted and balances recalculated successfully" });
  } catch (err) {
    await session.abortTransaction();
    console.error("Entry deletion error:", err);
    res.status(500).json({ error: "Failed to delete entry", details: err.message });
  } finally {
    session.endSession();
  }
};

/**
 * Unified entry point to record ANY financial transaction for an employee.
 * This ensures the ledger is always consistent and balances are correct.
 * Proxy to AccountingService for centralized logic.
 */
const recordLedgerEntry = async (data, session = null) => {
  return await accountingService.recordLedgerEntry(data, session);
};

// ... (rest of the file remains similar but uses recordLedgerEntry where appropriate)
// I'll keep the exported functions but refactor them slightly if needed.

module.exports = {
  recordLedgerEntry, // Exported for use in other controllers
  getEmployeeLedger,
  createLedger,
  updateLedger,
  ledgerEntries,
  ledger,
  Entries,
  deleteLedger,
  createEntry,
  updateEntry,
  deleteEntry,
  recalculateBalances,
  getMyLedger,
  createLedgerForUsers,
  syncAllLedgersSafe,
  getTreasuryLedgers,
  getMyCashLedger,
  createBankLedger,
  updateBankLedger
};
