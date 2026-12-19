// server/routes/attendance.js
const Attendance = require('../models/attandence');
const employee = require('../models/employee');
const Leave = require('../models/leave');
const LeavePolicy = require('../models/leavePolicy');
const User = require('../models/user');
const mongoose = require("mongoose");
const Holiday = require('../models/holiday');
const { sendToClients } = require('../utils/sse');
const { sendTelegramMessage, sendTelegramMessageseperate } = require('../utils/telegram');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(timezone);
const BranchModal = require('../models/branch');
const company = require('../models/company');
const {
  parseAttendanceDateTime,
  getAttendanceDateUTC,
  getMinutesInAttendanceTimezone,
  mergeAttendanceDateAndTime,
  getMonthDateRangeUTC,
  ATTENDANCE_TIMEZONE
} = require('../utils/attendanceTime');
const { getRulesSnapshot, getOrCreateRuleSnapshotId, resolveRecordRules, resolvePeriodFullDayRules, calculateStats } = require('../services/attendanceService');
const { syncMonthlyEarnedWeeklyOff } = require('../services/weeklyOffService');
const ApiResponse = require('../utils/apiResponse');
const { logActivity } = require('../utils/auditLogger');
const { getAllowedEmployeeIds, isEmployeeAllowed } = require('../utils/employeeScope');


const webattandence = async (req, res, next) => {
  try {
    let { employeeId, departmentId, date, punchIn, punchOut, status } = req.body;

    // Validate required fields
    if (!employeeId || !departmentId || !date) {
      return res.status(400).json({ message: 'Missing required fields: employeeId, departmentId, or date' });
    }
    if (!isEmployeeAllowed(req, employeeId)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }

    // ✅ Normalize to proper UTC-midnight Date (consistent with ESSL + checkin)
    const parsedDate = parseAttendanceDateTime(date);
    if (!parsedDate) {
      return res.status(400).json({ message: 'Invalid date format' });
    }
    const dateObj = getAttendanceDateUTC(parsedDate);

    let attendance = await Attendance.findOne({ employeeId, date: dateObj });

    // === PUNCH-OUT FLOW ===
    if (attendance) {
      if (attendance.punchOut) {
        return res.status(400).json({ message: 'Already punched out for this date' });
      }

      if (!punchOut) {
        return res.status(400).json({ message: 'Missing punchOut time for punch-out' });
      }

      const punchOutTime = parseAttendanceDateTime(punchOut);
      if (!punchOutTime || isNaN(punchOutTime.getTime())) {
        return res.status(400).json({ message: 'Invalid punchOut time' });
      }

      attendance.punchOut = punchOutTime;
      attendance.status = status ?? attendance.status;

      const companyData = await company.findOne();
      const branch = await BranchModal.findById(attendance.branchId);

      await calculateStats(attendance, companyData, branch);
      await attendance.save();

      const updatedRecord = await Attendance.findById(attendance._id)
        .populate({
          path: 'employeeId',
          select: 'userid profileimage',
          populate: {
            path: 'userid',
            select: 'name'
          }
        });

      sendToClients(
        { type: 'attendance_update', payload: { action: 'checkOut', data: updatedRecord } },
        req.user.companyId,
        attendance.branchId || null
      );

      return res.json({ message: 'Punch-out recorded', attendance: updatedRecord });
    }

    // === PUNCH-IN FLOW ===
    // ✅ Merge: take HH:MM from punchIn but use the attendance date as the base
    const rawPunchIn = punchIn ? parseAttendanceDateTime(punchIn) : null;
    const punchInTime = rawPunchIn ? mergeAttendanceDateAndTime(dateObj, rawPunchIn) : null;
    if (rawPunchIn && (!punchInTime || isNaN(punchInTime.getTime()))) {
      return res.status(400).json({ message: 'Invalid punchIn time' });
    }
    const empDoc = await employee.findById(employeeId).select('branchId');
    if (!empDoc) return res.status(404).json({ message: 'Employee not found' });
    const { snapshotId, rules: snapshot } = await getOrCreateRuleSnapshotId(req.user.companyId, empDoc.branchId);

    attendance = new Attendance({
      attendanceById: req.user.id,
      companyId: req.user.companyId,
      branchId: empDoc.branchId,
      employeeId,
      date: dateObj,
      punchIn: punchInTime,
      dutyStart: snapshot?.officeTime?.in || "10:00",
      dutyEnd: snapshot?.officeTime?.out || "18:00",
      rulesSnapshotId: snapshotId,
      status: status ?? "present",
    });

    await attendance.save();

    const updatedRecord = await Attendance.findById(attendance._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    sendToClients(
      { type: 'attendance_update', payload: { action: 'checkin', data: updatedRecord } },
      req.user.companyId,
      empDoc.branchId || null
    );

    return res.json({ message: 'Punch-in recorded', attendance: updatedRecord });

  } catch (error) {
    // ✅ Handle MongoDB duplicate key (already checked in from another source)
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Attendance already recorded for this employee on this date' });
    }
    console.error("Attendance error:", error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

const deleteattandence = async (req, res, next) => {
  try {
    const { attandanceId } = req.body;

    if (!Array.isArray(attandanceId) || attandanceId.length === 0) {
      return res.status(400).json({ message: 'Invalid or empty attandanceId array' });
    }

    const allowedEmployeeIds = getAllowedEmployeeIds(req);
    const deleteFilter = { _id: { $in: attandanceId } };
    if (allowedEmployeeIds !== null) {
      deleteFilter.employeeId = { $in: allowedEmployeeIds };
    }
    const result = await Attendance.deleteMany(deleteFilter);

    if (result.deletedCount === 0) {
      return res.status(404).json({ message: 'No records found to delete' });
    }

    return res.status(200).json({ message: `${result.deletedCount} Record(s) deleted successfully` });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

const checkin = async (req, res) => {
  try {
    let { employeeId, date, punchIn, status, reason } = req.body;

    if (!employeeId || !date) {
      return res.status(400).json({ message: 'Missing required fields: Employee and Date are required' });
    }
    if (!isEmployeeAllowed(req, employeeId)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }

    if (!status) {
      status = 'present';
    }

    // 🔹 Normalize date (UTC midnight)
    const parsedDate = parseAttendanceDateTime(date);
    const dateObj = getAttendanceDateUTC(parsedDate);
    if (!dateObj) {
      return res.status(400).json({ message: 'Invalid date format' });
    }

    // 🔹 Prevent duplicate attendance
    const existing = await Attendance.findOne({ employeeId, date: dateObj });
    if (existing) {
      return res.status(400).json({ message: 'Already checked in' });
    }

    // 🔹 Get employee
    const emp = await employee.findById(employeeId).select('branchId empId');
    if (!emp) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    // 🔹 Get company & branch
    const companyData = await company.findOne();
    const branch = await BranchModal.findById(emp.branchId);

    // 🔹 Build snapshot
    let snapshot = {};

    if (branch?.defaultsetting) {
      snapshot = {
        officeTime: companyData.officeTime,
        gracePeriod: companyData.gracePeriod,
        workingMinutes: companyData.workingMinutes,
        attendanceRules: companyData.attendanceRules
      };
    } else {
      snapshot = {
        officeTime: branch.setting.officeTime,
        gracePeriod: branch.setting.gracePeriod,
        workingMinutes: branch.setting.workingMinutes,
        attendanceRules: branch.setting.attendanceRules
      };
    }

    // 🔹 PunchIn time & status (only for present/half-day)
    const normalizedStatusCheck = status?.toLowerCase();
    const isAbsentOrLeave = ['absent', 'leave'].includes(normalizedStatusCheck);

    let punchInTime = null;
    let punchInStatus = null;

    if (!isAbsentOrLeave) {
      // ✅ Anchor punchIn HH:MM to the attendance dateObj (fixes past-date mismatch)
      const rawPunchIn = punchIn ? parseAttendanceDateTime(punchIn) : null;
      punchInTime = rawPunchIn
        ? mergeAttendanceDateAndTime(dateObj, rawPunchIn)
        : null; // no fallback to new Date() — we don't know the time for past dates

      if (rawPunchIn && (!punchInTime || Number.isNaN(punchInTime.getTime()))) {
        return res.status(400).json({ message: 'Invalid punchIn time' });
      }

      // 🔹 Helper functions (IST = UTC+5:30)
      const parseTime = (t) => {
        const [h, m] = t.split(':').map(Number);
        return h * 60 + m;
      };

      // 🔹 Calculate punchInStatus
      const earlyBefore = parseTime(
        snapshot.attendanceRules.considerEarlyEntryBefore
      );

      const lateAfter = parseTime(
        snapshot.attendanceRules.considerLateEntryAfter
      );

      const punchInMin = getMinutesInAttendanceTimezone(punchInTime);

      punchInStatus = "onTime";

      if (punchInMin < earlyBefore) {
        punchInStatus = "early";
      } else if (punchInMin > lateAfter) {
        punchInStatus = "late";
      }
    }

    // 🔹 Prepare attendance data
    const attendanceData = {
      companyId: req.user.companyId,
      attendanceById: req.user.id,
      branchId: emp.branchId,
      empId: emp.empId,
      employeeId,

      date: dateObj,
      status,
      source: 'manual',
      remarks: reason || null,

      ...(punchInTime && { punchIn: punchInTime }),
      ...(punchInStatus && { punchInStatus }),

      dutyStart: snapshot.officeTime?.in,
      dutyEnd: snapshot.officeTime?.out,

      rulesSnapshotId: (await getOrCreateRuleSnapshotId(req.user.companyId, emp.branchId, snapshot)).snapshotId,

      workingMinutes: 0,
      overtimeMinutes: 0,
      shortMinutes: 0
    };

    // 🔹 Leave handling
    if (status === "leave") {
      // Fetch default leave policy
      let policy = await LeavePolicy.findOne({
        companyId: req.user.companyId,
        name: { $regex: /^casual$/i }
      });

      if (!policy) {
        policy = await LeavePolicy.findOne({ companyId: req.user.companyId });
      }

      if (!policy) {
        return res.status(400).json({
          message: 'No leave policy found for this company. Please create a leave policy (e.g., "Casual") first.'
        });
      }

      const leaveDoc = await Leave.create({
        companyId: req.user.companyId,
        branchId: emp.branchId,
        employeeId,
        policyId: policy._id,
        type: policy.name,
        fromDate: dateObj,
        toDate: dateObj,
        duration: 1,
        reason,
        status: 'approved'
      });

      attendanceData.leave = leaveDoc._id;
    }

    // 🔹 Save attendance
    const attendance = await Attendance.create(attendanceData);

    // 🔹 Populate response
    const updatedRecord = await Attendance.findById(attendance._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    // 🔹 Realtime update
    if (['present', 'absent', 'leave'].includes(normalizedStatusCheck)) {
      sendToClients(
        {
          type: 'attendance_update',
          payload: {
            action: normalizedStatusCheck === 'present' ? 'checkin' : normalizedStatusCheck,
            data: updatedRecord
          }
        },
        req.user.companyId,
        emp.branchId || null
      );
    }

    return res.status(200).json({
      message: 'Punch-in recorded',
      attendance: updatedRecord
    });

  } catch (error) {
    // ✅ Handle duplicate key: ESSL may have already created a record for this date
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Attendance already recorded for this employee on this date' });
    }
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

const checkout = async (req, res) => {
  try {
    const { employeeId, date, punchOut } = req.body;

    if (!employeeId || !date || !punchOut) {
      const missing = [!employeeId && 'Employee', !date && 'Date', !punchOut && 'Punch out time'].filter(Boolean).join(', ');
      return res.status(400).json({ message: `Missing required fields: ${missing}` });
    }

    // 🔹 Normalize date
    const parsedDate = parseAttendanceDateTime(date);
    const dateObj = getAttendanceDateUTC(parsedDate);
    if (!dateObj) {
      return res.status(400).json({ message: 'Invalid date format' });
    }

    // 🔹 Find record
    const record = await Attendance.findOne({ employeeId, date: dateObj });

    if (!record) {
      return res.status(404).json({ message: 'Check-in not found' });
    }

    if (record.punchOut) {
      return res.status(400).json({ message: 'Already checked out' });
    }

    if (!record.punchIn) {
      return res.status(400).json({ message: 'Punch-in missing' });
    }

    // 🔹 Parse punchOut — anchor HH:MM to attendance date
    const punchOutTime = mergeAttendanceDateAndTime(dateObj, parseAttendanceDateTime(punchOut));
    if (!punchOutTime || Number.isNaN(punchOutTime.getTime())) {
      return res.status(400).json({ message: 'Invalid punchOut time' });
    }

    record.punchOut = punchOutTime;

    // 🔹 Helpers (IST = UTC+5:30)
    const parseTime = (t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };

    const companyData = await company.findOne();
    const branch = await BranchModal.findById(record.branchId);

    await calculateStats(record, companyData, branch);

    const snapshot = await resolveRecordRules(record, companyData._id, branch?._id || record.branchId);
    const wm = snapshot.workingMinutes;
    const workingMinutes = record.workingMinutes;

    // =========================
    // 🔹 PunchOut Status
    // =========================
    const punchOutMin = getMinutesInAttendanceTimezone(punchOutTime);

    const earlyExitBefore = parseTime(
      snapshot.attendanceRules.considerEarlyExitBefore
    );

    const lateExitAfter = parseTime(
      snapshot.attendanceRules.considerLateExitAfter
    );

    let punchOutStatus = "onTime";

    if (punchOutMin < earlyExitBefore) {
      punchOutStatus = "early";
    } else if (punchOutMin > lateExitAfter) {
      punchOutStatus = "late";
    }

    record.punchOutStatus = punchOutStatus;

    // Status is already handled by calculateStats, but we keep it here if we want to ensure consistency
    if (workingMinutes < wm.halfDay) {
      record.status = "half day";
    } else {
      record.status = "present";
    }

    await record.save();

    const updatedRecord = await Attendance.findById(record._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    // 🔹 Realtime update
    sendToClients(
      {
        type: 'attendance_update',
        payload: {
          action: 'checkOut',
          data: updatedRecord
        }
      },
      req.user.companyId,
      record.branchId || null
    );

    return res.status(200).json({
      message: 'Punch-out recorded',
      record: updatedRecord
    });

  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

const recordAttendanceFromLogs = async (req, res, next) => {
  try {
    const { deviceUserId, recordTime } = req.body;

    // 1️⃣ Find employee by esslId
    const employeeDoc = await employee.findOne({ deviceUserId }).select('_id branchId empId companyId');
    if (!employeeDoc) {
      console.warn(`⚠️ No employee found with esslId ${deviceUserId}`);
      return;
    }

    // 2️⃣ Normalize punch time → strip seconds & ms
    const punchDate = parseAttendanceDateTime(recordTime);
    if (!punchDate) {
      console.warn(`⚠️ Invalid attendance record time: ${recordTime}`);
      return;
    }
    punchDate.setSeconds(0, 0); // ✅ keep only till minutes

    // 2.1️⃣ Normalize attendance date to UTC midnight
    const dateObj = getAttendanceDateUTC(punchDate);

    // 3️⃣ Check existing attendance for same employee + date
    let attendance = await Attendance.findOne({
      employeeId: employeeDoc._id,
      date: dateObj
    });

    if (!attendance) {
      // 4️⃣ First punch → create Punch In
      attendance = new Attendance({
        companyId: employeeDoc.companyId,
        branchId: employeeDoc.branchId,
        empId: employeeDoc.empId,
        employeeId: employeeDoc._id,
        date: dateObj,
        status: 'present',
        punchIn: punchDate,
        source: 'device'
      });
      await attendance.save();

      const updatedRecord = await Attendance.findById(attendance._id)
        .populate({
          path: 'employeeId',
          select: 'userid profileimage',
          populate: {
            path: 'userid',
            select: 'name'
          }
        });

      sendToClients(
        {
          type: 'attendance_update',
          payload: { action: 'checkin', data: updatedRecord }
        },
        (employeeDoc?.companyId).toString(),
        (employeeDoc?.branchId).toString() || null
      );

      // sendTelegramMessage(`${updatedRecord?.employeeId?.userid?.name} has Punched In at ${dayjs(updatedRecord.punchIn).format("hh:mm A")}`)

      // console.log(`✅ Punch In recorded for employee ${employeeDoc.empId} on ${dateObj.toDateString()}`);
    } else {
      // 5️⃣ If already has punchIn but no punchOut → set Punch Out with calculations
      if (!attendance.punchOut) {
        attendance.punchOut = punchDate;

        // ✅ Get rules & calculate stats
        const companyData = await company.findOne();
        const branch = await BranchModal.findById(employeeDoc.branchId);

        // Ensure rulesSnapshotId is set if missing (for device-created punch-in)
        if (!attendance.rulesSnapshotId && !attendance.rulesSnapshot) {
          const { snapshotId } = await getOrCreateRuleSnapshotId(companyData._id, employeeDoc.branchId);
          if (snapshotId) attendance.rulesSnapshotId = snapshotId;
        }

        await calculateStats(attendance, companyData, branch);
        await attendance.save();

        const updatedRecord = await Attendance.findById(attendance._id)
          .populate({
            path: 'employeeId',
            select: 'userid profileimage',
            populate: {
              path: 'userid',
              select: 'name'
            }
          });

        sendToClients(
          {
            type: 'attendance_update',
            payload: { action: 'checkOut', data: updatedRecord }
          },
          (employeeDoc?.companyId).toString(),
          (employeeDoc?.branchId).toString() || null
        );
        // sendTelegramMessage(`${updatedRecord?.employeeId?.userid?.name} has Punched Out at ${dayjs(updatedRecord.punchIn).format("hh:mm A")}`)
        console.log(
          // `✅ Punch Out recorded for employee ${employeeDoc.empId} on ${dateObj.toDateString()} | Working: ${attendance.workingMinutes} min | Short: ${attendance.shortMinutes} min`
        );
      } else {
        console.log(`ℹ️ Extra punch ignored for employee ${employeeDoc.empId} on ${dateObj.toDateString()}`);
      }
    }
  } catch (error) {
    console.error("❌ Error recording attendance:", error.message);
  }
};

const facecheckin = async (req, res, next) => {
  try {
    const { employeeId } = req.body;

    if (!employeeId) {
      return res.status(400).json({ message: 'Employee ID is required' });
    }
    const whichemployee = await employee.findById(employeeId).select('branchId');
    // Get current time
    const now = new Date();

    // Normalize punchIn to HH:mm (zero seconds and milliseconds)
    const punchIn = new Date(now.setSeconds(0, 0));

    // Normalize date to UTC 00:00
    const dateObj = getAttendanceDateUTC(now);

    // Check if already checked in
    const existing = await Attendance.findOne({ employeeId, date: dateObj });
    if (existing) {
      return res.status(206).json({ message: 'Already checked in today', attendance: existing });
    }

    // Create attendance
    const { snapshotId } = await getOrCreateRuleSnapshotId(req.user.companyId, whichemployee.branchId);

    const attendanceData = {
      companyId: req.user.companyId,
      branchId: whichemployee.branchId,
      employeeId,
      date: dateObj,
      punchIn: punchIn,
      rulesSnapshotId: snapshotId,
      status: 'present'
    };

    const attendance = new Attendance(attendanceData);
    await attendance.save();

    const updatedRecord = await Attendance.findById(attendance._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    // Notify clients
    sendToClients(
      {
        type: 'attendance_update',
        payload: {
          action: 'checkin',
          data: updatedRecord
        }
      },
      req.user.companyId,
      whichemployee.branchId || null
    );

    return res.status(200).json({ message: 'Punch-in recorded', attendance });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

function normalizeDateToUTC(date) {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const bulkMarkAttendance = async (req, res) => {
  try {
    const { attendanceRecords } = req.body;

    if (!Array.isArray(attendanceRecords) || attendanceRecords.length === 0) {
      return res.status(400).json({ message: 'No attendance data provided.' });
    }

    const companyId = req.user.companyId;

    // 🔹 preload company
    const companyData = await company.findOne();

    // IST = UTC+5:30
    const parseTime = (t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };

    const bulkOps = [];

    for (const record of attendanceRecords) {
      let {
        employeeId,
        empId,
        branchId,
        date,
        punchIn,
        punchOut,
        status, // will be overridden
        source = 'manual'
      } = record;

      const parsedDate = parseAttendanceDateTime(date);
      const dateObj = getAttendanceDateUTC(parsedDate);
      if (!dateObj) continue;

      // 🔹 get branch
      const branch = await BranchModal.findById(branchId);

      // 🔹 SNAPSHOT (IMPORTANT)
      let snapshot = {};

      if (branch?.defaultsetting) {
        snapshot = {
          officeTime: companyData.officeTime,
          gracePeriod: companyData.gracePeriod,
          workingMinutes: companyData.workingMinutes,
          attendanceRules: companyData.attendanceRules,
          weeklyOffs: companyData.weeklyOffs,
          overtimeRules: companyData.overtimeRules
        };
      } else {
        snapshot = {
          officeTime: branch.setting.officeTime,
          gracePeriod: branch.setting.gracePeriod,
          workingMinutes: branch.setting.workingMinutes,
          attendanceRules: branch.setting.attendanceRules,
          weeklyOffs: branch.setting.weeklyOffs,
          overtimeRules: branch.setting.overtimeRules
        };
      }

      // ✅ Anchor HH:MM to attendance date so bulk records match ESSL format
      const punchInDate = punchIn ? mergeAttendanceDateAndTime(dateObj, parseAttendanceDateTime(punchIn)) : null;
      const punchOutDate = punchOut ? mergeAttendanceDateAndTime(dateObj, parseAttendanceDateTime(punchOut)) : null;

      let punchInStatus = null;
      let punchOutStatus = null;

      // =========================
      // 🔹 PunchIn Status
      // =========================
      if (punchInDate) {
        const earlyBefore = parseTime(snapshot.attendanceRules.considerEarlyEntryBefore);
        const lateAfter = parseTime(snapshot.attendanceRules.considerLateEntryAfter);

        const min = getMinutesInAttendanceTimezone(punchInDate);

        if (min < earlyBefore) punchInStatus = "early";
        else if (min > lateAfter) punchInStatus = "late";
        else punchInStatus = "onTime";
      }

      // =========================
      // 🔹 PunchOut Status
      // =========================
      if (punchOutDate) {
        const earlyExitBefore = parseTime(snapshot.attendanceRules.considerEarlyExitBefore);
        const lateExitAfter = parseTime(snapshot.attendanceRules.considerLateExitAfter);
        const min = getMinutesInAttendanceTimezone(punchOutDate);

        if (min < earlyExitBefore) punchOutStatus = "early";
        else if (min > lateExitAfter) punchOutStatus = "late";
        else punchOutStatus = "onTime";
      }

      // =========================
      // 🔹 WORKING + OT + SHORT
      // =========================
      let workingMinutes = 0;
      let overtimeMinutes = 0;
      let shortMinutes = 0;
      let weeklyOffMinutes = 0;
      let remarks = null;

      const day = new Date(dateObj).getUTCDay();
      let isWeeklyOff = false;

      if (branch.defaultsetting) {
        isWeeklyOff = companyData.weeklyOffs.includes(day);
      } else {
        isWeeklyOff = branch.setting.weeklyOffs.includes(day);
      }

      const dateStr = dayjs(dateObj).format('YYYY-MM-DD');

      const isHolidayRecord = await Holiday.findOne({
        companyId: req.user.companyId,
        fromDate: { $lte: dateStr },
        toDate: { $gte: dateStr }
      });
      const isHoliday = !!isHolidayRecord;

      if (punchInDate && punchOutDate && punchOutDate > punchInDate) {
        workingMinutes = Math.floor((punchOutDate - punchInDate) / (1000 * 60));

        const wm = snapshot.workingMinutes;
        const overtimeRules = snapshot.overtimeRules || {};

        // =========================
        // 🔥 OVERTIME & WEEKLY OFF ENGINE
        // =========================
        if (isHoliday && overtimeRules?.holiday?.treatAllAsOvertime) {
          overtimeMinutes = workingMinutes;
          shortMinutes = 0;
        }
        else if (isWeeklyOff) {
          weeklyOffMinutes = workingMinutes;
          overtimeMinutes = 0;
          shortMinutes = 0;
        }
        else {
          if (workingMinutes > wm.overtimeAfterMinutes) {
            // allowFullOvertime: count OT from fullDay instead of overtime threshold
            const otBase = wm.allowFullOvertime ? wm.fullDay : wm.overtimeAfterMinutes;
            overtimeMinutes = workingMinutes - otBase;
            if (overtimeMinutes < 0) overtimeMinutes = 0;
          }

          if (workingMinutes < wm.shortDayThreshold) {
            // allowFullShort: count shortage from fullDay instead of shortDayThreshold
            const shortBase = wm.allowFullShort ? wm.fullDay : wm.shortDayThreshold;
            shortMinutes = shortBase - workingMinutes;
            if (shortMinutes < 0) shortMinutes = 0;
          }
        }

        // =========================
        // 🔹 REMARKS
        // =========================
        if (isHoliday && workingMinutes > 0) {
          remarks = "worked on holiday";
        }
        else if (isWeeklyOff && workingMinutes > 0) {
          remarks = "worked on weekly off";
        }
        else if (workingMinutes === 0) {
          remarks = "no work recorded";
        }

        // =========================
        // 🔹 STATUS (AUTO)
        // =========================
        if (workingMinutes < wm.halfDay) {
          status = "half day";
        } else {
          status = "present";
        }
      }

      // =========================
      // 🔹 BULK OPERATION
      // =========================
      bulkOps.push({
        updateOne: {
          filter: { employeeId, date: dateObj },
          update: {
            $set: {
              companyId,
              branchId,
              empId,

              punchIn: punchInDate,
              punchOut: punchOutDate,

              punchInStatus,
              punchOutStatus,

              dutyStart: snapshot.officeTime.in,
              dutyEnd: snapshot.officeTime.out,

              rulesSnapshotId: (await getOrCreateRuleSnapshotId(req.user.companyId, branchId, snapshot)).snapshotId,

              workingMinutes,
              overtimeMinutes,
              shortMinutes,
              weeklyOffMinutes,
              remarks,
              dayType: isHoliday ? "holiday" : (isWeeklyOff ? "weekoff" : "normal"),
              status,
              source
            }
          },
          upsert: true
        }
      });
    }

    await Attendance.bulkWrite(bulkOps);

    // 🔹 Realtime update
    sendToClients(
      {
        type: 'attendance_update',
        payload: { action: 'bulk_update', message: `Attendance marked for ${attendanceRecords.length} employees.` }
      },
      companyId
    );

    return res.status(200).json({
      message: 'Bulk attendance marked successfully.'
    });

  } catch (error) {
    console.error('Bulk Attendance Error:', error);
    return res.status(500).json({
      message: 'Server error while marking attendance.'
    });
  }
};

const bulkMarkAttendanceExcel = async (req, res) => {
  try {
    const { attendanceRecords } = req.body;

    if (!Array.isArray(attendanceRecords) || attendanceRecords.length === 0) {
      return res.status(400).json({ message: 'No attendance data provided.' });
    }

    const companyId = req.user.companyId;
    const companyData = await company.findOne();

    // Batch fetch all referenced employees, branches, and holidays upfront to avoid N+1 DB calls
    const empIds = [...new Set(attendanceRecords.map(r => r.empId).filter(Boolean))];
    const employeesList = await employee.find({ empId: { $in: empIds } }).select('_id branchId empId').lean();
    const employeeMap = new Map(employeesList.map(e => [String(e.empId), e]));

    const branchIds = [...new Set(employeesList.map(e => String(e.branchId)).filter(Boolean))];
    const branchesList = await BranchModal.find({ _id: { $in: branchIds } }).lean();
    const branchMap = new Map(branchesList.map(b => [String(b._id), b]));

    const holidaysList = await Holiday.find().lean();

    // IST = UTC+5:30
    const parseTime = (t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };

    const bulkOps = [];

    for (const record of attendanceRecords) {
      let {
        empId,
        date,
        punchIn,
        punchOut,
        status,
        source = 'excel'
      } = record;

      if (!empId || !date) continue;

      const emp = employeeMap.get(String(empId));
      if (!emp) {
        console.warn(`Employee with empId ${empId} not found`);
        continue;
      }

      const parsedDate = parseAttendanceDateTime(date);
      const dateObj = getAttendanceDateUTC(parsedDate);
      if (!dateObj) continue;

      const branch = branchMap.get(String(emp.branchId));

      let snapshot = {};
      if (branch?.defaultsetting) {
        snapshot = {
          officeTime: companyData.officeTime,
          gracePeriod: companyData.gracePeriod,
          workingMinutes: companyData.workingMinutes,
          attendanceRules: companyData.attendanceRules,
          weeklyOffs: companyData.weeklyOffs,
          overtimeRules: companyData.overtimeRules
        };
      } else {
        snapshot = {
          officeTime: branch.setting.officeTime,
          gracePeriod: branch.setting.gracePeriod,
          workingMinutes: branch.setting.workingMinutes,
          attendanceRules: branch.setting.attendanceRules,
          weeklyOffs: branch.setting.weeklyOffs,
          overtimeRules: branch.setting.overtimeRules
        };
      }

      // ✅ Anchor HH:MM to attendance date (Excel import may have today's time on past dates)
      const punchInDate = punchIn ? mergeAttendanceDateAndTime(dateObj, parseAttendanceDateTime(punchIn)) : null;
      const punchOutDate = punchOut ? mergeAttendanceDateAndTime(dateObj, parseAttendanceDateTime(punchOut)) : null;


      let punchInStatus = null;
      let punchOutStatus = null;

      if (punchInDate) {
        const earlyBefore = parseTime(snapshot.attendanceRules.considerEarlyEntryBefore);
        const lateAfter = parseTime(snapshot.attendanceRules.considerLateEntryAfter);
        const min = getMinutesInAttendanceTimezone(punchInDate);
        if (min < earlyBefore) punchInStatus = "early";
        else if (min > lateAfter) punchInStatus = "late";
        else punchInStatus = "onTime";
      }

      if (punchOutDate) {
        const earlyExitBefore = parseTime(snapshot.attendanceRules.considerEarlyExitBefore);
        const lateExitAfter = parseTime(snapshot.attendanceRules.considerLateExitAfter);
        const min = getMinutesInAttendanceTimezone(punchOutDate);
        if (min < earlyExitBefore) punchOutStatus = "early";
        else if (min > lateExitAfter) punchOutStatus = "late";
        else punchOutStatus = "onTime";
      }

      let workingMinutes = 0;
      let overtimeMinutes = 0;
      let shortMinutes = 0;
      let weeklyOffMinutes = 0;
      let remarks = null;

      const day = new Date(dateObj).getUTCDay();
      let isWeeklyOff = false;
      if (branch.defaultsetting) {
        isWeeklyOff = companyData.weeklyOffs.includes(day);
      } else {
        isWeeklyOff = branch.setting.weeklyOffs.includes(day);
      }

      const dateStr = dayjs(dateObj).format('YYYY-MM-DD');

      const isHoliday = holidaysList.some(h => {
        const from = dayjs(h.fromDate).format('YYYY-MM-DD');
        const to = dayjs(h.toDate).format('YYYY-MM-DD');
        return dateStr >= from && dateStr <= to;
      });

      if (punchInDate && punchOutDate && punchOutDate > punchInDate) {
        workingMinutes = Math.floor((punchOutDate - punchInDate) / (1000 * 60));
        const wm = snapshot.workingMinutes;
        const overtimeRules = snapshot.overtimeRules || {};

        if (isHoliday && overtimeRules?.holiday?.treatAllAsOvertime) {
          overtimeMinutes = workingMinutes;
          shortMinutes = 0;
        } else if (isWeeklyOff) {
          weeklyOffMinutes = workingMinutes;
          overtimeMinutes = 0;
          shortMinutes = 0;
        } else {
          if (workingMinutes > wm.overtimeAfterMinutes) {
            // allowFullOvertime: count OT from fullDay instead of overtime threshold
            const otBase = wm.allowFullOvertime ? wm.fullDay : wm.overtimeAfterMinutes;
            overtimeMinutes = workingMinutes - otBase;
            if (overtimeMinutes < 0) overtimeMinutes = 0;
          }
          if (workingMinutes < wm.shortDayThreshold) {
            // allowFullShort: count shortage from fullDay instead of shortDayThreshold
            const shortBase = wm.allowFullShort ? wm.fullDay : wm.shortDayThreshold;
            shortMinutes = shortBase - workingMinutes;
            if (shortMinutes < 0) shortMinutes = 0;
          }
        }

        if (isHoliday && workingMinutes > 0) remarks = "worked on holiday";
        else if (isWeeklyOff && workingMinutes > 0) remarks = "worked on weekly off";

        if (!status) {
          if (workingMinutes < wm.halfDay) status = "half day";
          else status = "present";
        }
      } else {
        if (!status) {
          if (isHoliday) status = "holiday";
          else if (isWeeklyOff) status = "weekly off";
          else status = "absent";
        }
      }

      bulkOps.push({
        updateOne: {
          filter: { employeeId: emp._id, date: dateObj },
          update: {
            $set: {
              companyId,
              branchId: emp.branchId,
              empId: emp.empId,
              employeeId: emp._id,
              punchIn: punchInDate,
              punchOut: punchOutDate,
              punchInStatus,
              punchOutStatus,
              dutyStart: snapshot.officeTime.in,
              dutyEnd: snapshot.officeTime.out,
              rulesSnapshotId: (await getOrCreateRuleSnapshotId(req.user.companyId, emp.branchId, snapshot)).snapshotId,
              workingMinutes,
              overtimeMinutes,
              shortMinutes,
              weeklyOffMinutes,
              remarks,
              dayType: isHoliday ? "holiday" : (isWeeklyOff ? "weekoff" : "normal"),
              status,
              source
            }
          },
          upsert: true
        }
      });
    }

    if (bulkOps.length > 0) {
      await Attendance.bulkWrite(bulkOps);

      // 🔹 Realtime update
      sendToClients(
        {
          type: 'attendance_update',
          payload: { action: 'bulk_update', message: `${bulkOps.length} attendance records processed via Excel.` }
        },
        companyId
      );
    }

    return res.status(200).json({
      message: `${bulkOps.length} attendance records processed successfully.`
    });

  } catch (error) {
    console.error('Bulk Attendance Excel Error:', error);
    return res.status(500).json({
      message: 'Server error while processing Excel attendance.'
    });
  }
};


const facecheckout = async (req, res, next) => {
  try {
    const { employeeId } = req.body;

    if (!employeeId) {
      return res.status(400).json({ message: 'Employee ID is required' });
    }

    const now = new Date();
    now.setSeconds(0, 0, 0);

    const dateObj = getAttendanceDateUTC(now);

    const record = await Attendance.findOne({ employeeId, date: dateObj });

    if (!record) {
      return res.status(404).json({ message: 'Check-in not found' });
    }

    if (record.punchOut) {
      return res.status(206).json({ message: 'Already checked Out today', attendance: record });
    }

    record.punchOut = now;

    const companyData = await company.findOne();
    const branch = await BranchModal.findById(record.branchId);

    await calculateStats(record, companyData, branch);

    await record.save();

    const populatedRecord = await Attendance.findById(record._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    sendToClients(
      {
        type: 'attendance_update',
        payload: {
          action: 'checkOut',
          data: populatedRecord
        }
      },
      req.user.companyId,
      record.branchId || null
    );

    return res.status(200).json({ message: 'Punch-out recorded', attendance: populatedRecord });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

// Get all attendance
// NOTE: legacy, unscoped endpoint - kept for backward compatibility but capped
// so a stray call can never pull an entire collection into memory.
// New code should use getAttendanceList (paginated + filtered) instead.
const allAttandence = async (req, res, next) => {
  try {
    const filter = {};
    if (req.user?.companyId) {
      filter.companyId = req.user.companyId;
    }
    if (req.user?.role === 'manager') {
      const allowedBranches = (req.user.branchIds || []).map(String);
      filter.branchId = { $in: allowedBranches };
    }
    const allowedEmployeeIds = getAllowedEmployeeIds(req);
    if (allowedEmployeeIds !== null) {
      filter.employeeId = { $in: allowedEmployeeIds };
    }
    const data = await Attendance.find(filter)
      .populate('employeeId', 'name email empId')
      .sort({ date: -1 })
      .limit(500)
      .lean();
    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({ message: "Failed to fetch attendance", error: err.message });
  }
};

// Paginated, filtered attendance list.
// Query params: page, limit, fromDate, toDate, month, year, branchId,
// departmentId, employeeId, employee (name search), status, sortDir
const getAttendanceList = async (req, res, next) => {
  try {
    const companyId = req.user.companyId;
    const {
      branchId,
      departmentId,
      employeeId,
      employee: employeeNameSearch,
      status,
      fromDate,
      toDate,
      month,
      year,
      sortDir,
    } = req.query;

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const skip = (page - 1) * limit;

    const attendanceFilter = companyId
      ? { $or: [{ companyId }, { companyId: { $exists: false } }] }
      : {};

    // --- Branch scoping ---
    // A manager manages either:
    // (a) records specifically stamped with the branchId, OR
    // (b) attendance of employees who currently belong to the manager's allowed branches
    let managerEmployeeIds = null;
    if (req.user.role === 'manager') {
      const allowedBranches = (req.user.branchIds || []).map(String);
      if (branchId && branchId !== 'all') {
        if (!allowedBranches.includes(String(branchId))) {
          return res.status(403).json({ message: 'Forbidden: You do not manage this branch.' });
        }
        // Specific branch requested by manager
        const empsInBranch = await employee.find({ branchId }).select('_id').lean();
        const empIdsInBranch = empsInBranch.map((e) => e._id);
        attendanceFilter.$or = [
          { branchId: branchId },
          { employeeId: { $in: empIdsInBranch } }
        ];
        managerEmployeeIds = empIdsInBranch;
      } else {
        // All branches assigned to manager
        const empsInBranches = await employee.find({ branchId: { $in: allowedBranches } }).select('_id').lean();
        const empIdsInBranches = empsInBranches.map((e) => e._id);
        attendanceFilter.$or = [
          { branchId: { $in: allowedBranches } },
          { employeeId: { $in: empIdsInBranches } }
        ];
        managerEmployeeIds = empIdsInBranches;
      }
    } else if (branchId && branchId !== 'all') {
      attendanceFilter.branchId = branchId;
    }

    // --- Status filter ---
    if (status && status !== 'all') {
      attendanceFilter.status = status;
    }

    // --- Date range: explicit fromDate/toDate takes priority, else month/year ---
    if (fromDate || toDate) {
      const range = {};
      if (fromDate) {
        const from = getAttendanceDateUTC(parseAttendanceDateTime(fromDate));
        if (from) range.$gte = from;
      }
      if (toDate) {
        const to = getAttendanceDateUTC(parseAttendanceDateTime(toDate));
        if (to) range.$lte = to;
      }
      if (Object.keys(range).length) attendanceFilter.date = range;
    } else if ((month && month !== 'all') || (year && year !== 'all')) {
      const y = year && year !== 'all' ? parseInt(year) : dayjs().tz(ATTENDANCE_TIMEZONE).year();
      if (month && month !== 'all') {
        const { startDate, endDate } = getMonthDateRangeUTC(month, y);
        attendanceFilter.date = {
          $gte: startDate,
          $lte: endDate,
        };
      } else {
        const start = dayjs.tz(`${y}-01-01`, ATTENDANCE_TIMEZONE).startOf('year');
        attendanceFilter.date = {
          $gte: getAttendanceDateUTC(start.toDate()),
          $lte: getAttendanceDateUTC(start.endOf('year').toDate()),
        };
      }
    }

    // --- Employee filter ---
    // A specific employeeId always wins. Otherwise, department/name search
    // requires resolving matching employee ids first (Attendance doesn't
    // store department or name directly).
    const allowedEmployeeIds = getAllowedEmployeeIds(req);
    if (employeeId) {
      if (allowedEmployeeIds !== null && !allowedEmployeeIds.includes(String(employeeId))) {
        return ApiResponse.paginated(res, [], { page, limit, total: 0, pages: 0 });
      }
      attendanceFilter.employeeId = employeeId;
    } else if ((departmentId && departmentId !== 'all') || employeeNameSearch) {
      const employeeFilter = { companyId };
      if (departmentId && departmentId !== 'all') employeeFilter.department = departmentId;
      if (employeeNameSearch) employeeFilter.employeeName = { $regex: employeeNameSearch.trim(), $options: 'i' };
      if (attendanceFilter.branchId) employeeFilter.branchId = attendanceFilter.branchId;
      if (managerEmployeeIds) employeeFilter._id = { $in: managerEmployeeIds };

      const matchingEmployees = await employee.find(employeeFilter).select('_id').lean();
      let ids = matchingEmployees.map((e) => e._id);
      if (allowedEmployeeIds !== null) {
        ids = ids.filter((id) => allowedEmployeeIds.includes(String(id)));
      }

      if (!ids.length) {
        return ApiResponse.paginated(res, [], { page, limit, total: 0, pages: 0 });
      }
      attendanceFilter.employeeId = { $in: ids };
    } else if (allowedEmployeeIds !== null) {
      attendanceFilter.employeeId = { $in: allowedEmployeeIds };
    }

    const sort = { date: sortDir === 'asc' ? 1 : -1, empId: 1 };

    const [records, total] = await Promise.all([
      Attendance.find(attendanceFilter)
        .select('-rulesSnapshot -dutyStart -dutyEnd')
        .populate({
          path: 'employeeId',
          select: 'userid profileimage department empId',
          populate: { path: 'userid', select: 'name' },
        })
        .populate({ path: 'leave', select: 'reason' })
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean(),
      Attendance.countDocuments(attendanceFilter),
    ]);

    return ApiResponse.paginated(res, records, {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit) || 0,
    });
  } catch (error) {
    console.error('Error in getAttendanceList:', error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

const editattandence = async (req, res) => {
  try {
    const { id, punchIn, punchOut, status, leaveReason } = req.body;

    const data = await Attendance.findById(id).populate('employeeId', 'branchId');

    if (!data) {
      return res.status(404).json({ message: "Attendance record not found" });
    }

    const wasPunchedIn = !!data.punchIn;
    const wasPunchedOut = !!data.punchOut;

    // 🔹 Manager access check
    if (req.user.role === 'manager') {
      const branchIdStr = data.employeeId.branchId.toString();
      if (!req.user.branchIds.includes(branchIdStr)) {
        return res.status(400).json({ message: "You can't edit this data" });
      }
    }
    if (!isEmployeeAllowed(req, data.employeeId?._id || data.employeeId)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }

    const baseDate = new Date(data.date);

    const mergeDate = (date, time) => mergeAttendanceDateAndTime(date, time);

    const parseTime = (t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };

    const rules = await resolveRecordRules(data, data.companyId, data.employeeId?.branchId || data.branchId);
    if (!data.rulesSnapshotId && !data.rulesSnapshot && rules) {
      const { snapshotId } = await getOrCreateRuleSnapshotId(data.companyId, data.employeeId?.branchId || data.branchId, rules);
      if (snapshotId) data.rulesSnapshotId = snapshotId;
    }

    // 🔹 Reset
    data.workingMinutes = 0;
    data.overtimeMinutes = 0;
    data.shortMinutes = 0;
    data.remarks = null;
    data.punchInStatus = undefined;
    data.punchOutStatus = undefined;

    // =========================
    // 🔹 Punch IN
    // =========================
    if (punchIn) {
      if (isNaN(Date.parse(punchIn))) {
        return res.status(400).json({ message: 'Invalid punchIn time' });
      }

      data.punchIn = mergeDate(baseDate, punchIn);

      const min = getMinutesInAttendanceTimezone(data.punchIn);

      const earlyBefore = parseTime(rules.attendanceRules.considerEarlyEntryBefore);
      const lateAfter = parseTime(rules.attendanceRules.considerLateEntryAfter);

      if (min < earlyBefore) data.punchInStatus = "early";
      else if (min > lateAfter) data.punchInStatus = "late";
      else data.punchInStatus = "onTime";

    } else {
      data.punchIn = null;
    }

    // =========================
    // 🔹 Punch OUT
    // =========================
    if (punchOut) {
      if (isNaN(Date.parse(punchOut))) {
        return res.status(400).json({ message: 'Invalid punchOut time' });
      }

      data.punchOut = mergeDate(baseDate, punchOut);

      const min = getMinutesInAttendanceTimezone(data.punchOut);

      const earlyExitBefore = parseTime(rules.attendanceRules.considerEarlyExitBefore);
      const lateExitAfter = parseTime(rules.attendanceRules.considerLateExitAfter);

      if (min < earlyExitBefore) data.punchOutStatus = "early";
      else if (min > lateExitAfter) data.punchOutStatus = "late";
      else data.punchOutStatus = "onTime";

    } else {
      data.punchOut = null;
    }

    if (data.punchIn && data.punchOut) {
      // 🔥 FETCH LIVE CONFIG & RECALCULATE DAY STATS (dayType, overtime, workingMinutes)
      const companyData = await company.findOne();
      const branch = await BranchModal.findById(data.branchId);

      await calculateStats(data, companyData, branch);
    }

    // =========================
    // 🔹 Manual Status Override
    // =========================
    if (status && !['present', 'half day'].includes(status)) {
      data.status = status;
      data.punchIn = null;
      data.punchOut = null;
      data.workingMinutes = 0;
      data.overtimeMinutes = 0;
      data.shortMinutes = 0;
      data.remarks = null;
    }

    // =========================
    // 🔹 Leave Handling
    // =========================
    if (status === "leave") {
      const existingLeave = await Leave.findByIdAndUpdate(
        req.body.leaveid,
        { reason: leaveReason }
      );

      if (!existingLeave) {
        // Fetch default leave policy
        let policy = await LeavePolicy.findOne({
          name: { $regex: /^casual$/i }
        });

        if (!policy) {
          policy = await LeavePolicy.findOne();
        }

        if (!policy) {
          return res.status(400).json({
            message: 'No leave policy found. Please create a leave policy (e.g., "Casual") first.'
          });
        }

        const leaveDoc = await Leave.create({
          branchId: data.branchId,
          employeeId: data.employeeId,
          policyId: policy._id,
          type: policy.name,
          fromDate: data.date,
          toDate: data.date,
          duration: 1,
          reason: leaveReason,
          status: 'approved'
        });

        data.leave = leaveDoc._id;
      }
    }

    await data.save();

    const updatedRecord = await Attendance.findById(data._id)
      .populate({
        path: 'employeeId',
        select: 'userid profileimage',
        populate: {
          path: 'userid',
          select: 'name'
        }
      });

    // 🔹 Realtime update
    let action = 'edit';
    const normalizedStatus = status?.toLowerCase();

    if (!wasPunchedOut && updatedRecord.punchOut) {
      action = 'checkOut';
    } else if (!wasPunchedIn && updatedRecord.punchIn) {
      action = 'checkin';
    } else if (normalizedStatus === 'absent') {
      action = 'absent';
    } else if (normalizedStatus === 'leave') {
      action = 'leave';
    }

    sendToClients(
      {
        type: 'attendance_update',
        payload: { action, data: updatedRecord }
      },
      data.branchId || null
    );

    // Audit Log recording
    await logActivity({
      req,
      action: 'UPDATE_ATTENDANCE',
      module: 'ATTENDANCE',
      documentId: data._id,
      modelName: 'Attendance',
      description: `Updated attendance for employee ${updatedRecord?.employeeId?.userid?.name || 'ID ' + data.employeeId} on ${baseDate.toISOString().split('T')[0]} (Status: ${data.status || status})`,
      details: {
        attendanceId: data._id,
        employeeId: data.employeeId,
        date: data.date,
        status: data.status,
        punchIn: data.punchIn,
        punchOut: data.punchOut,
      },
    });

    return res.status(200).json({
      message: 'Edit successfully',
      attendance: updatedRecord
    });

  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// Apply for leave
const leaveapply = async (req, res, next) => {
  const { employeeId, date, reason } = req.body;
  const leave = new Leave({ employeeId, date, reason });
  await leave.save();
  res.json(leave);
};

// Approve or reject leave (admin only)
const leaveupdate = async (req, res, next) => {
  const { leaveId, status } = req.body;
  const leave = await Leave.findByIdAndUpdate(leaveId, { status }, { new: true });
  res.json(leave);
};

// Get all leaves
const allleave = async (req, res, next) => {
  const data = await Leave.find().populate('employeeId', 'name email');
  res.json(data);
};

const employeeAttandence = async (req, res, next) => {
  const { userid, month, year } = req.query;
  if (!userid) return res.status(400).json({ message: 'Employee Id is needed' });

  try {
    let user = null;
    let employeedetail = null;

    if (mongoose.Types.ObjectId.isValid(userid)) {
      user = await User.findOne({ _id: userid }).select('_id name email role').lean();
      if (user) {
        employeedetail = await employee.findOne({ userid: user._id })
          .select('_id empId userid designation salary profileimage branchId department companyId')
          .populate({ path: 'branchId', select: 'name defaultsetting setting companyId' })
          .lean();
      } else {
        // Maybe an employee document _id was passed directly
        employeedetail = await employee.findById(userid)
          .select('_id empId userid designation salary profileimage branchId department companyId')
          .populate({ path: 'branchId', select: 'name defaultsetting setting companyId' })
          .lean();
        if (employeedetail && employeedetail.userid) {
          user = await User.findById(employeedetail.userid).select('_id name email role').lean();
        }
      }
    }

    // If not found by ObjectId, lookup by empId first, then name slug
    if (!user || !employeedetail) {
      // 1. Try searching employee by empId
      employeedetail = await employee.findOne({ empId: { $regex: new RegExp(`^${userid}$`, 'i') } })
        .select('_id empId userid designation salary profileimage branchId department companyId')
        .populate({ path: 'branchId', select: 'name defaultsetting setting companyId' })
        .lean();
      if (employeedetail && employeedetail.userid) {
        user = await User.findById(employeedetail.userid).select('_id name email role').lean();
      }

      // 2. If not found by empId, fallback to name slug lookup
      if (!user || !employeedetail) {
        const cleanSlug = String(userid).replace(/[-_]+/g, ' ').trim();
        const regex = new RegExp(`^${cleanSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
        
        const matchedUser = await User.findOne({ name: { $regex: regex } }).select('_id name email role').lean();
        if (matchedUser) {
          user = matchedUser;
          employeedetail = await employee.findOne({ userid: user._id })
            .select('_id empId userid designation salary profileimage branchId department companyId')
            .populate({ path: 'branchId', select: 'name defaultsetting setting companyId' })
            .lean();
        }
      }
    }

    if (!user && !employeedetail) {
      return res.status(404).json({ message: 'Employee Not Found' });
    }

    if (!employeedetail) {
      return res.status(404).json({ message: 'Employee details not found' });
    }
    if (!isEmployeeAllowed(req, employeedetail._id)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }

    const queryFilter = { employeeId: employeedetail._id };

    if (year && year !== 'all' && month !== undefined && month !== 'all') {
      const { startDate, endDate } = getMonthDateRangeUTC(month, year);
      queryFilter.date = { $gte: startDate, $lte: endDate };
    } else if (year && year !== 'all') {
      const y = parseInt(year, 10);
      const start = dayjs.tz(`${y}-01-01`, ATTENDANCE_TIMEZONE).startOf('year');
      queryFilter.date = {
        $gte: getAttendanceDateUTC(start.toDate()),
        $lte: getAttendanceDateUTC(start.endOf('year').toDate()),
      };
    }

    const rawAttendance = await Attendance.find(queryFilter)
      .select('_id date punchIn punchOut punchInStatus punchOutStatus status dayType workingMinutes shortMinutes overtimeMinutes weeklyOffMinutes remarks leave rulesSnapshotId rulesSnapshot.workingMinutes')
      .populate({
        path: 'leave',
        select: 'reason'
      })
      .populate({
        path: 'rulesSnapshotId',
        select: 'rules.workingMinutes.fullDay'
      })
      .sort({ date: -1 })
      .lean();

    const periodRules = await resolvePeriodFullDayRules(
      rawAttendance,
      employeedetail.companyId || employeedetail.branchId?.companyId || req.user?.companyId || null,
      employeedetail.branchId?._id || employeedetail.branchId || null
    );

    const attandence = rawAttendance.map(({ rulesSnapshotId, rulesSnapshot, ...rec }) => {
      const snapFullDay = Number(
        rulesSnapshot?.workingMinutes?.fullDay ?? rulesSnapshotId?.rules?.workingMinutes?.fullDay
      );
      return {
        ...rec,
        fullDayMinutes: Number.isFinite(snapFullDay) && snapFullDay > 0 ? snapFullDay : null,
      };
    });

    return res.status(200).json({ user, employee: employeedetail, attandence, periodRules });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Server error', error });
  }
};

const getSingleEmployeeAttendance = async (req, res, next) => {
  try {
    const { employeeId, date } = req.query;
    const companyId = req.user.companyId;

    if (!employeeId || !date) {
      return res.status(400).json({ message: 'employeeId and date are required.' });
    }
    if (!isEmployeeAllowed(req, employeeId)) {
      return res.status(403).json({ message: 'Access denied: employee not assigned to your account' });
    }

    const parsedDate = parseAttendanceDateTime(date);
    const dateObj = getAttendanceDateUTC(parsedDate);
    if (!dateObj) {
      return res.status(400).json({ message: 'Invalid date format' });
    }

    const attendanceRecord = await Attendance.findOne({
      companyId,
      date: dateObj,
      employeeId
    }).select('employeeId punchIn punchOut status remarks dayType');

    return res.status(200).json({
      success: true,
      data: attendanceRecord || null
    });
  } catch (error) {
    console.error("Error in getSingleEmployeeAttendance:", error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

const getBulkMarkData = async (req, res, next) => {
  try {
    const { date, branchId, departmentId } = req.query;
    const companyId = req.user.companyId;

    if (!date) {
      return res.status(400).json({ message: 'Date is required.' });
    }

    // 1. Normalize selected date to UTC midnight
    const parsedDate = parseAttendanceDateTime(date);
    const dateObj = getAttendanceDateUTC(parsedDate);
    if (!dateObj) {
      return res.status(400).json({ message: 'Invalid date format' });
    }

    // 2. Build filter query for active employees in the company
    const employeeFilter = {
      companyId,
      status: { $ne: false } // only active employees
    };

    // If role is manager, restrict to their managed branches
    if (req.user.role === 'manager') {
      const allowedBranches = req.user.branchIds || [];
      if (branchId && branchId !== 'all') {
        if (allowedBranches.includes(branchId)) {
          employeeFilter.branchId = branchId;
        } else {
          return res.status(403).json({ message: 'Forbidden: You do not manage this branch.' });
        }
      } else {
        employeeFilter.branchId = { $in: allowedBranches };
      }
    } else {
      if (branchId && branchId !== 'all') {
        employeeFilter.branchId = branchId;
      }
    }

    if (departmentId && departmentId !== 'all') {
      employeeFilter.department = departmentId;
    }

    const allowedEmployeeIds = getAllowedEmployeeIds(req);
    if (allowedEmployeeIds !== null) {
      employeeFilter._id = { $in: allowedEmployeeIds };
    }

    // Fetch matching employees with populated userid name
    const employeesList = await employee.find(employeeFilter)
      .select('_id empId profileimage branchId department userid')
      .populate('userid', 'name');

    // 3. Fetch attendance records for these employees on the selected date
    const employeeIds = employeesList.map(emp => emp._id);
    const attendanceRecords = await Attendance.find({
      companyId,
      date: dateObj,
      employeeId: { $in: employeeIds }
    }).select('employeeId punchIn punchOut status');

    // 4. Map existing attendance to each employee
    const attendanceMap = {};
    attendanceRecords.forEach(att => {
      attendanceMap[att.employeeId.toString()] = {
        punchIn: att.punchIn ? att.punchIn : null,
        punchOut: att.punchOut ? att.punchOut : null,
        status: att.status || 'absent'
      };
    });

    const data = employeesList.map(emp => {
      return {
        _id: emp._id,
        empId: emp.empId,
        profileimage: emp.profileimage,
        branchId: emp.branchId,
        department: emp.department,
        userid: emp.userid,
        existingAttendance: attendanceMap[emp._id.toString()] || null
      };
    });

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    console.error("Error in getBulkMarkData:", error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

const getAttendanceReport = async (req, res, next) => {
  try {
    const companyId = req.user.companyId;
    const { month, year, branchId, departmentId } = req.query;

    if (!month || !year) {
      return res.status(400).json({ message: 'Month and year are required.' });
    }

    const { startDate, endDate } = getMonthDateRangeUTC(month, year);

    const attendanceFilter = {
      ...(companyId ? { $or: [{ companyId }, { companyId: { $exists: false } }] } : {}),
      date: { $gte: startDate, $lte: endDate }
    };

    if (req.user.role === 'manager') {
      const allowedBranches = (req.user.branchIds || []).map(String);
      if (branchId && branchId !== 'all') {
        if (!allowedBranches.includes(String(branchId))) {
          return res.status(403).json({ message: 'Forbidden: You do not manage this branch.' });
        }
        const empsInBranch = await employee.find({ branchId }).select('_id').lean();
        const empIdsInBranch = empsInBranch.map((e) => e._id);
        attendanceFilter.$or = [
          { branchId: branchId },
          { employeeId: { $in: empIdsInBranch } }
        ];
      } else {
        const empsInBranches = await employee.find({ branchId: { $in: allowedBranches } }).select('_id').lean();
        const empIdsInBranches = empsInBranches.map((e) => e._id);
        attendanceFilter.$or = [
          { branchId: { $in: allowedBranches } },
          { employeeId: { $in: empIdsInBranches } }
        ];
      }
    } else if (branchId && branchId !== 'all') {
      attendanceFilter.branchId = branchId;
    }

    if (departmentId && departmentId !== 'all') {
      const matchingEmployees = await employee.find({ companyId, department: departmentId }).select('_id').lean();
      let ids = matchingEmployees.map(e => e._id);
      const allowedEmployeeIds = getAllowedEmployeeIds(req);
      if (allowedEmployeeIds !== null) {
        ids = ids.filter((id) => allowedEmployeeIds.includes(String(id)));
      }
      attendanceFilter.employeeId = { $in: ids };
    } else {
      const allowedEmployeeIds = getAllowedEmployeeIds(req);
      if (allowedEmployeeIds !== null) {
        attendanceFilter.employeeId = { $in: allowedEmployeeIds };
      }
    }

    const attendance = await Attendance.find(attendanceFilter)
      .select('_id date employeeId status dayType workingMinutes shortMinutes overtimeMinutes weeklyOffMinutes remarks leave')
      .populate({
        path: 'leave',
        select: 'reason type policyId',
        populate: {
          path: 'policyId',
          select: 'name'
        }
      })
      .sort({ date: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      attendance
    });
  } catch (error) {
    console.error('Error in getAttendanceReport:', error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

module.exports = { checkout, deleteattandence, bulkMarkAttendance, bulkMarkAttendanceExcel, facecheckin, recordAttendanceFromLogs, facecheckout, editattandence, employeeAttandence, checkin, webattandence, allAttandence, getAttendanceList, leaveapply, leaveupdate, allleave, getBulkMarkData, getAttendanceReport, getSingleEmployeeAttendance };
