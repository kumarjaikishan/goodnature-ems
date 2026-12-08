const express = require('express');
const mongoose = require('mongoose');
const app = express();
const router = express.Router();
const users = require('../controllers/user');
const admin = require('../controllers/admin');
const payroll = require('../controllers/payroll');
const ledger = require("../controllers/ledger");
const attendance = require('../controllers/attandence');
const leaveBalance = require('../controllers/leaveBalance');
const advance = require('../controllers/advance');
const leave = require('../controllers/leave');
const voucher = require('../controllers/voucher');
const fundTransfer = require('../controllers/fundTransfer');
const developer = require('../controllers/developer');
const apiMonitorController = require('../controllers/apiMonitorController');
const holiday = require('../controllers/holiday');
const notice = require('../controllers/notice');
const auditLog = require('../controllers/auditLogController');
const dashboardController = require('../controllers/dashboard.controller');
const approvalController = require('../controllers/approvalController');
const authmiddlewre = require('../middleware/auth_middleware');
const authorizeRoles = require('../middleware/Role_middleware')
const upload = require('../middleware/multer_middleware')
const checkPermission = require('../middleware/checkpermission');
const employeemiddlewre = require('../middleware/employee_middleware');
const { exec } = require("child_process");
const rateLimit = require('express-rate-limit');

// Rate limiter for authentication endpoints (prevents brute-force attacks)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // max 15 requests per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again after 15 minutes." }
});

router.route('/health').get(async (req, res) => {
  return res.status(200).json({ status: "ok" })
});

router.route('/jwtcheck').get(authmiddlewre, (req, res) => {
  res.status(200).json({
    message: "ok"
  })
});

router.route('/signin').post(authLimiter, users.userLogin);
router.route('/resetrequest').get(authmiddlewre, authorizeRoles('superadmin'), users.passreset);
router.route('/setpassword').post(authLimiter, users.setpassword);
router.route('/change-password').post(authmiddlewre, users.changeMyPassword);
// router.route('/signup').post(users.userRegister);

router.route('/departmentlist').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("department", 1), admin.departmentlist);
router.route('/adddepartment').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("department", 2), admin.addDepartment);
router.route('/updatedepartment').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("department", 3), admin.updatedepartment);
router.route('/deletedepartment').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("department", 4), admin.deletedepartment);
router.route('/firstfetch').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo', 'sponsor', 'developer', 'grant'), admin.firstfetch);
router.route('/user/fetchFirst').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo', 'sponsor', 'developer', 'grant'), admin.firstfetch);
router.route('/fetchFirst').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo', 'sponsor', 'developer', 'grant'), admin.firstfetch);
router.route('/leavehandle').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 3), admin.leavehandle);
router.route('/leavehandle/:leaveid').delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 4), admin.deleteleave);
// router.route('/addcompany').post(authmiddlewre, authorizeRoles('superadmin','superadmin'), admin.addcompany);
router.route('/updateCompany').post(authmiddlewre, authorizeRoles('superadmin'), upload.single('logo'), admin.updateCompany);
router.route('/addBranch').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("branch", 2), admin.addBranch);
router.route('/editBranch').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("branch", 3), admin.editBranch);
router.route('/deleteBranch').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("branch", 4), admin.deleteBranch);
router.route('/getemployee').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("employee", 1), admin.getemployee);
router.route('/updatepassword').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), admin.updatepassword);

router.route('/addemployee').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("employee", 2), upload.single('photo'), admin.addemployee);
router.route('/updateemployee').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("employee", 3), upload.single('photo'), admin.updateemployee);
router.route('/deleteemployee').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("employee", 4), admin.deleteemployee);
router.route('/enrollFace').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), admin.enrollFace);
router.route('/deletefaceenroll').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 4), admin.deletefaceenroll);

router.route('/allAttandence').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.allAttandence);
router.route('/attandence/list').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.getAttendanceList);
router.route('/bulkMarkAttendance/data').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.getBulkMarkData);
router.route('/editattandence').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 3), attendance.editattandence);
router.route('/webattandence').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), attendance.webattandence);
router.route('/bulkMarkAttendance').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.bulkMarkAttendance);
router.route('/bulkMarkAttendanceExcel').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.bulkMarkAttendanceExcel);
router.route('/checkout').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.checkout);
router.route('/checkin').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.checkin);
router.route('/facecheckin').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.facecheckin);
router.route('/facecheckout').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.facecheckout);
router.route('/employeeAttandence').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.employeeAttandence);
router.route('/singleEmployeeAttendance').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.getSingleEmployeeAttendance);
router.route('/attendanceReport').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("attandence", 1), attendance.getAttendanceReport);
router.route('/deleteattandence').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 4), attendance.deleteattandence);
router.route('/recordAttendanceFromLogs').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("attandence", 2), attendance.recordAttendanceFromLogs);

router.route('/getholidays').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo'), checkPermission("holiday", 1), holiday.getholidays);
router.route('/addholiday').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("holiday", 2), holiday.addholiday);
router.route('/updateholiday').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("holiday", 3), holiday.updateholiday);
router.route('/deleteholiday').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("holiday", 4), holiday.deleteholiday);
router.route('/bulkImportHolidays').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("holiday", 2), holiday.bulkImportHolidays);

router.route('/addleave').post(authmiddlewre, authorizeRoles('employee'), leave.addleave);
router.route('/getleave').get(authmiddlewre, leave.getleave);
router.route('/fetchleave').get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("leave", 1), leave.fetchleave);
router.route('/employeefetch').get(authmiddlewre, authorizeRoles('employee'), employeemiddlewre, leave.employeefetch);
router.route('/empFirstFetch').get(authmiddlewre, authorizeRoles('employee'), leave.employeefetch);
router.route('/updatenotification').get(authmiddlewre, leave.updatenotification);
router.route('/deletenotification').delete(authmiddlewre, leave.deletenotification);

// Leave Policy Routes
router.route('/leave-policies')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo'), checkPermission("leave", 1), leave.getPolicies)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 2), leave.createLeavePolicy);

router.route('/leave-policies/:id')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 3), leave.updateLeavePolicy)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 4), leave.deleteLeavePolicy);

router.route('/approve-leave/:leaveid').post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 3), leave.approveLeave);

router.route('/addAdmin').post(authmiddlewre, authorizeRoles('superadmin'), upload.single('photo'), admin.addAdmin);
router.route('/update-profile').post(authmiddlewre, authorizeRoles('superadmin'), upload.single('profileImage'), admin.updateprofile);
router.route('/getAdmin').get(authmiddlewre, authorizeRoles('superadmin'), admin.getAdmin);
router.route('/getAdmin/:id').get(authmiddlewre, authorizeRoles('superadmin'), admin.getAdminById);
router.route('/editAdmin/:id').post(authmiddlewre, authorizeRoles('superadmin'), upload.single('photo'), admin.editAdmin);
router.route('/deleteAdmin/:id').delete(authmiddlewre, authorizeRoles('superadmin'), admin.deleteAdmin);

router.route('/payroll')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("salary", 2), payroll.createPayroll)
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("salary", 1), payroll.allPayroll)

router.route('/payroll/:id')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("salary", 1), payroll.getPayroll)
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("salary", 3), payroll.editPayroll)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("salary", 4), payroll.deletePayroll)

router.route('/leave-balances')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("leave", 1), leaveBalance.getallleavebalnce)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 2), leaveBalance.addleavebalance)
router.route('/leave-balances/bulk')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 2), leaveBalance.bulkAddLeaveBalance)
router.route('/leave-balances/:id')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 3), leaveBalance.updateleavebalance)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 4), leaveBalance.deleteleavebalance)

// Leave Transactions (Admin View)
router.route('/leave-transactions/:employeeId')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("leave", 1), leaveBalance.getLeaveTransactions)
router.route('/leave-transactions/:id')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("leave", 3), leaveBalance.updateLeaveTransaction)

// My Leaves (Employee Portal)
router.route('/my-leave-balances').get(authmiddlewre, leaveBalance.getMyLeaveBalance);
router.route('/my-leave-transactions').get(authmiddlewre, leaveBalance.getMyLeaveTransactions);

router.route('/advance')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("advance", 1), advance.getAllAdvances)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("advance", 2), advance.addAdvance)
router.route('/advance/repay')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("advance", 2), advance.repayAdvanceManual)
router.route('/advance/employee/:employeeId')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("advance", 1), advance.getEmployeeActiveAdvance)
router.route('/advance/:id')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("advance", 3), advance.editAdvance)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("advance", 4), advance.deleteAdvance)


router.route('/developerfetch').get(authmiddlewre, authorizeRoles('developer'), developer.allUser);
router.route('/User').post(authmiddlewre, authorizeRoles('developer'), developer.addUser)
router.route('/User/:id')
  .put(authmiddlewre, authorizeRoles('developer'), developer.editUser);

router.route('/demo/:id').get(authmiddlewre, authorizeRoles('developer'), developer.getDemo)
router.route('/demo/:id').delete(authmiddlewre, authorizeRoles('developer'), developer.deleteDemo)
router.route('/demo').post(authmiddlewre, authorizeRoles('developer'), developer.addDemo)

// router.route('/User').get(developer.adddefaultpermission)
// router.route('/Userper').get(developer.getdefaultpermission)
router.route('/saveModule').put(authmiddlewre, authorizeRoles('developer'), developer.saveModule)
router.route('/permission').get(authmiddlewre, authorizeRoles('developer'), developer.getdefaultpermission)
// Developer-only API performance monitor - deliberately NOT accessible to
// admin/superadmin/manager, only the 'developer' role (same convention as
// /permission, /demo above).
router.route('/api-monitor/stats').get(authmiddlewre, authorizeRoles('developer'), apiMonitorController.getApiStats)
router.route('/api-monitor/stats').delete(authmiddlewre, authorizeRoles('developer'), apiMonitorController.clearApiStats)
router.route('/permission/:id')
  .put(authmiddlewre, authorizeRoles('developer'), developer.updatedefaultpermission)


router.route("/ledgerEntries").get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), ledger.ledgerEntries);
router.route("/ledger").get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier', 'grant'), (req, res, next) => {
  // If user is superadmin/developer/grant, proceed immediately
  if (['superadmin', 'grant', 'developer'].includes(req.user?.role)) {
    return next();
  }
  // Allow if user has 'ledger', 'voucher', 'employee_pay', or 'seller_pay' permission
  const perms = req.user?.permissions instanceof Map
    ? Object.fromEntries(req.user.permissions)
    : (req.user?.permissions || {});

  const hasVoucherPerm = (Array.isArray(perms.voucher) && (perms.voucher.includes(1) || perms.voucher.includes(2)));
  const hasDirectPayPerm =
    (Array.isArray(perms.employee_pay) && (perms.employee_pay.includes(1) || perms.employee_pay.includes(2))) ||
    (Array.isArray(perms.seller_pay) && (perms.seller_pay.includes(1) || perms.seller_pay.includes(2)));
  if (hasVoucherPerm || hasDirectPayPerm) return next();
  return checkPermission("ledger", 1)(req, res, next);
}, ledger.ledger);
router.route("/entries/:id").get(authmiddlewre, async (req, res, next) => {
  // If the logged-in user is a sponsor requesting their own ledger entries, allow access
  if (req.user?.role === 'sponsor') {
    const loggedInUserId = String(req.user.id || req.user._id);
    if (loggedInUserId === String(req.params.id)) {
      return next();
    }
    if (req.user.ledgerId && String(req.user.ledgerId) === String(req.params.id)) {
      return next();
    }
    try {
      const Ledger = mongoose.model('Ledger');
      const User = mongoose.model('User');
      const [targetLedger, uDoc] = await Promise.all([
        Ledger.findById(req.params.id).lean(),
        User.findById(loggedInUserId).select('ledgerId branchIds sponsorCode').lean()
      ]);

      if (uDoc?.ledgerId && String(uDoc.ledgerId) === String(req.params.id)) {
        return next();
      }
      if (targetLedger?.sponsorId && String(targetLedger.sponsorId) === loggedInUserId) {
        return next();
      }
      if (targetLedger?.employeeId && String(targetLedger.employeeId) === loggedInUserId) {
        return next();
      }
      const userSponsorCode = uDoc?.sponsorCode || req.user.sponsorCode;
      if (targetLedger?.empId && userSponsorCode && targetLedger.empId === userSponsorCode) {
        return next();
      }
      if (targetLedger?.branchId) {
        let userBranchIds = (req.user.branchIds || []).map(b => b.toString());
        if (userBranchIds.length === 0) {
          userBranchIds = (uDoc?.branchIds || []).map(b => b.toString());
        }
        if (userBranchIds.includes(targetLedger.branchId.toString())) {
          return next();
        }
        const Branch = mongoose.model('Branch');
        const isBp = await Branch.exists({
          _id: targetLedger.branchId,
          $or: [{ branchPartnerId: loggedInUserId }, { branchPartnerIds: loggedInUserId }]
        });
        if (isBp) return next();
      }
    } catch {
      // Ignore error and fall through to checkPermission
    }
  }
  return checkPermission("ledger_entry", 1)(req, res, next);
}, ledger.Entries);

router.route("/ledger").post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission("ledger", 2), upload.single('image'), ledger.createLedger)

router.route("/ledger/:id")
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission(["commission_ledger_action", "ledger"], 3), upload.single('image'), ledger.updateLedger)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission(["commission_ledger_action", "ledger"], 4), ledger.deleteLedger);

router.route("/ledgerentry").post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission("ledger_entry", 2), ledger.createEntry)

router.route("/ledgerentry/:id")
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission("ledger_entry", 3), ledger.updateEntry)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'grant'), checkPermission("ledger_entry", 4), ledger.deleteEntry);

// Treasury & Bank Ledger Routes
router.route('/ledger/treasury')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), ledger.getTreasuryLedgers);

router.route('/ledger/my-cash-account')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), ledger.getMyCashLedger);

router.route('/ledger/banks')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo', 'grant'), ledger.getTreasuryLedgers)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("bank_ledger", 2), upload.single('image'), ledger.createBankLedger);

router.route('/ledger/banks/:id')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("bank_ledger", 3), upload.single('image'), ledger.updateBankLedger);

// Inter-Ledger & Bank/Cash Fund Transfer Routes
router.route('/ledger/transfers')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.getTransfers)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), upload.single('depositSlip'), fundTransfer.requestTransfer);

router.route('/ledger/transfers/stats')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.getTransferStats);

// Centralized Pending Approval Stats (Vouchers, Downpayment, EMI, Fund Transfers)
router.route('/approvals/pending-stats')
  .get(authmiddlewre, approvalController.getPendingApprovalStats);

router.route('/ledger/transfers/:id/approve')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.approveTransfer);

router.route('/ledger/transfers/:id/reject')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.rejectTransfer);

router.route('/ledger/transfers/:id/cancel')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.cancelTransfer);

router.route('/ledger/transfers/:id')
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'employee', 'demo', 'grant'), fundTransfer.deleteTransfer);

// Voucher Routes
router.route('/vouchers')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier', 'demo'), checkPermission("voucher", 1), voucher.getVouchers)
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier'), checkPermission(["voucher", "employee_pay", "seller_pay"], 2), voucher.createVoucher);
router.route('/vouchers/:id')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier', 'demo'), checkPermission("voucher", 1), voucher.getVoucherDetails)
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier'), checkPermission("voucher", 3), voucher.editVoucher)
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("voucher", 4), voucher.deleteVoucher);
router.route('/vouchers/:id/approve')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("voucher", 3), voucher.approveVoucher);
router.route('/vouchers/:id/reject')
  .put(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("voucher", 3), voucher.rejectVoucher);
router.route('/vouchers/:id/payments')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'accountant', 'cashier'), checkPermission("voucher", 2), voucher.recordVoucherPayment);

// Weekly Off Work Ledger Routes
const weeklyOffLedger = require('../controllers/weeklyOffLedger');

router.route('/weekly-off-ledger/:employeeId')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("weekly_off_ledger", 1), weeklyOffLedger.getEmployeeLedger);

router.route('/weekly-off-ledger')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("weekly_off_ledger", 2), weeklyOffLedger.addManualEntry);

router.route('/weekly-off-ledger-rebuild')
  .post(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("weekly_off_ledger", 3), weeklyOffLedger.rebuildAll);

router.route('/weekly-off-ledger/:id')
  .delete(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager'), checkPermission("weekly_off_ledger", 4), weeklyOffLedger.deleteEntry);

// Employee Ledger Route
router.route('/my-ledger').get(authmiddlewre, authorizeRoles('employee'), ledger.getMyLedger);
router.route('/employee-ledger/:employeeId')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'manager', 'demo'), checkPermission("ledger", 1), ledger.getEmployeeLedger);

// Developer ESSL Monitoring & Deletion Routes
router.route('/developer/essl-logs')
  .get(authmiddlewre, authorizeRoles('developer'), admin.getEsslLogsDeveloper)
  .delete(authmiddlewre, authorizeRoles('developer'), admin.bulkDeleteEsslLogs);

router.route('/developer/essl-events')
  .get(authmiddlewre, authorizeRoles('developer'), admin.getEsslEventsDeveloper)
  .delete(authmiddlewre, authorizeRoles('developer'), admin.bulkDeleteEsslEvents);

// Developer System Error Logs Monitoring Routes
router.route('/developer/errors')
  .get(authmiddlewre, authorizeRoles('developer'), developer.getSystemErrors)
  .delete(authmiddlewre, authorizeRoles('developer'), developer.clearSystemErrors);

// Centralized System Audit & Activity Logs Routes (Superadmin, Admin, Developer)
router.route('/audit-logs')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'developer'), checkPermission("audit_log", 1), auditLog.getAuditLogs);

router.route('/audit-logs/stats')
  .get(authmiddlewre, authorizeRoles('superadmin', 'admin', 'developer'), checkPermission("audit_log", 1), auditLog.getAuditStats);

// Central Dashboard & Executive Reports Routes (Role Scoped)
router.route('/dashboard/overview')
  .get(authmiddlewre, dashboardController.getDashboardOverview);

router.route('/dashboard/section-details')
  .get(authmiddlewre, dashboardController.getDashboardSectionDetails);

module.exports = router;