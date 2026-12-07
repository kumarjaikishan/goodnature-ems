const departmentModal = require('../models/department');
const employeeModal = require('../models/employee');
const usermodal = require('../models/user');
const leavemodal = require('../models/leave')
const holidaymodal = require('../models/holiday')
const LeaveBalance = require('../models/leavebalance')
const advancemodal = require('../models/advance')
const Ledger = require("../models/ledger");
const Entry = require("../models/entry");
const notificationmodal = require('../models/notification')
const attendanceModal = require('../models/attandence');
const noticeModal = require('../models/notice');
const LeavePolicy = require('../models/leavePolicy');
const cloudinary = require('../utils/cloudinary');
const fs = require('fs');
const { default: mongoose } = require('mongoose');
const company = require('../models/company');
const branch = require('../models/branch');
const removePhotoBySecureUrl = require('../utils/cloudinaryremove')
const employeeService = require('../services/employeeService');
const { getEsslLogsDeveloper, getEsslEventsDeveloper, bulkDeleteEsslLogs, bulkDeleteEsslEvents } = require('./esslLogs.controller');
const Counter = require('../models/Counter');
const dayjs = require('dayjs');
const { logActivity } = require('../utils/auditLogger');
const checkPermission = require('../middleware/checkpermission');
const authMiddleware = require('../middleware/auth_middleware');
const { getAllowedEmployeeIds, isEmployeeAllowed } = require('../utils/employeeScope');

const parseIdArray = (raw) => {
    if (raw === undefined) return undefined;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.startsWith('[')) {
        try { return JSON.parse(raw); } catch (e) { return []; }
    }
    if (typeof raw === 'string') return raw ? [raw] : [];
    return [];
};

const addDepartment = async (req, res, next) => {
    try {
        const { branchId, department, description } = req.body;

        if (!department) {
            return next({ status: 400, message: "Department name is required" });
        }

        const normalizedDept = department.toLowerCase();

        const isExist = await departmentModal.findOne({
            branchId,
            department: normalizedDept,
        });

        if (isExist) {
            return next({
                status: 400,
                message: "Department already exists for this branch",
            });
        }

        const newDepartment = new departmentModal({
            branchId,
            department: normalizedDept,
            description,
        });

        const result = await newDepartment.save();
        if (!result) {
            return next({ status: 400, message: "Something went wrong" });
        }

        res.status(201).json({
            message: "Department created successfully",
            department: result,
        });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const updatedepartment = async (req, res, next) => {
    try {
        const { department, description, departmentId } = req.body;
        if (!department || !departmentId) {
            return next({ status: 400, message: "all fields are required" });
        }

        const dept = await departmentModal.findById(departmentId);
        if (!dept) {
            return next({ status: 404, message: "Department not found" });
        }

        dept.department = department;
        if (description !== undefined) dept.description = description;
        await dept.save();

        res.status(200).json({
            message: 'Department Updated Successfully'
        });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const deletedepartment = async (req, res, next) => {
    try {
        const { departmentId } = req.body;
        if (!departmentId) {
            return next({ status: 400, message: "departmentId is required" });
        }

        const dept = await departmentModal.findById(departmentId);
        if (!dept) {
            return next({ status: 404, message: "Department not found" });
        }

        // Check if any employees are attached to this department
        const linkedEmployeesCount = await employeeModal.countDocuments({
            department: departmentId
        });

        if (linkedEmployeesCount > 0) {
            return res.status(400).json({
                message: `Cannot delete department "${dept.department}". There ${linkedEmployeesCount === 1 ? 'is 1 employee' : `are ${linkedEmployeesCount} employees`} attached to this department. Please reassign or remove the employee(s) first.`
            });
        }

        await departmentModal.findByIdAndDelete(departmentId);

        res.status(200).json({
            message: 'Department Deleted Successfully'
        });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const getUserAllowedBranchIds = async (req) => {
    const userId = req.user?.id || req.userid;
    if (!userId) return null;
    const currentUser = await usermodal.findById(userId).select('role branchIds').lean();
    const role = currentUser?.role || req.user?.role;
    const isUnrestricted = ['superadmin', 'admin', 'developer', 'grant'].includes(role);
    if (isUnrestricted) return null; // Unrestricted access to all branches

    if (currentUser?.branchIds && Array.isArray(currentUser.branchIds) && currentUser.branchIds.length > 0) {
        return currentUser.branchIds.map(b => b.toString());
    }
    if (Array.isArray(req.user?.branchIds) && req.user.branchIds.length > 0) {
        return req.user.branchIds.map(b => b.toString());
    }
    return []; // Restricted user with 0 branches assigned
};

const departmentlist = async (req, res, next) => {
    try {
        const allowedBranchIds = await getUserAllowedBranchIds(req);
        let filter = {};
        if (allowedBranchIds !== null) {
            filter.branchId = { $in: allowedBranchIds };
        }

        const query = await departmentModal.find(filter).populate('branchId', 'name').lean();

        res.status(200).json({
            list: query
        });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const addemployee = async (req, res, next) => {
    const { email } = req.body;
    if (!req.body.employeeName || !email || !req.body.department || !req.body.branchId) {
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        return res.status(400).json({ message: "Please Fill required Fields" });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const existingUser = await usermodal.findOne({ email }).session(session);
        if (existingUser) {
            await session.abortTransaction();
            session.endSession();
            if (req.file && fs.existsSync(req.file.path)) {
                fs.unlink(req.file.path, () => {});
            }
            return res.status(409).json({ message: 'Email already in use.' });
        }

        let uploadResult = null;
        if (req.file) {
            uploadResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'ems/employee',
                format: 'webp',
                transformation: [
                    { width: 400, height: 400, crop: 'limit' },
                    { quality: 'auto:good' },
                    { fetch_format: 'auto' }
                ]
            });
            if (fs.existsSync(req.file.path)) {
                fs.unlink(req.file.path, (err) => { if (err) console.error('Failed to delete local file:', err); });
            }
        }

        await employeeService.createEmployee(req.body, uploadResult, session);

        await session.commitTransaction();
        session.endSession();
        res.status(201).json({ message: 'employee Created Successfully' });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        console.error("Employee Creation Error:", error.message);
        return res.status(500).json({ message: 'Server error during employee creation' });
    }
};

const updateemployee = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const { employeeId, department, branchId } = req.body;
        if (!employeeId || !department || !branchId) {
            if (req.file && fs.existsSync(req.file.path)) {
                fs.unlink(req.file.path, () => {});
            }
            return next({ status: 400, message: "Required fields (employeeId, department, branchId) are missing." });
        }

        let uploadResult = null;
        if (req.file) {
            uploadResult = await cloudinary.uploader.upload(req.file.path, {
                folder: "ems/employee",
                format: 'webp',
                transformation: [
                    { width: 400, height: 400, crop: 'limit' },
                    { quality: 'auto:good' },
                    { fetch_format: 'auto' }
                ]
            });
            if (fs.existsSync(req.file.path)) {
                fs.unlink(req.file.path, err => { if (err) console.log("File delete error:", err.message); });
            }
        }

        const { previousProfileImage } = await employeeService.updateEmployee(employeeId, req.body, uploadResult, session);

        await session.commitTransaction();
        session.endSession();

        if (previousProfileImage) {
            try {
                await removePhotoBySecureUrl([previousProfileImage]);
            } catch (cleanupErr) {
                console.error("Cloudinary cleanup error:", cleanupErr.message);
            }
        }

        return res.status(200).json({ message: "Employee updated successfully." });

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        if (uploadResult?.secure_url) {
            removePhotoBySecureUrl([uploadResult.secure_url]).catch(() => {});
        }
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        console.error("Update employee error:", error.message);
        return next({ status: 500, message: error.message });
    }
};

const enrollFace = async (req, res, next) => {
    try {
        const { employeeId, descriptor } = req.body;
        if (!employeeId || !descriptor || !Array.isArray(descriptor) || descriptor.length !== 128) {
            return next({ status: 400, message: "Invalid employeeId or descriptor" });
        }

        const emp = await employeeModal.findById(employeeId);
        if (!emp) {
            return next({ status: 404, message: "Employee not found" });
        }

        const allowedBranchIds = await getUserAllowedBranchIds(req);
        if (allowedBranchIds !== null) {
            if (!allowedBranchIds.includes(emp.branchId?.toString())) {
                return res.status(403).json({ message: "Access denied: not your branch" });
            }
        }

        emp.faceDescriptor = descriptor;
        await emp.save();

        res.status(200).json({
            message: 'Face enrolled Successfully'
        });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const deletefaceenroll = async (req, res, next) => {
    try {
        const { employeeId } = req.body;
        if (!employeeId) {
            return next({ status: 400, message: "Invalid employeeId" });
        }

        const emp = await employeeModal.findById(employeeId);
        if (!emp) {
            return next({ status: 404, message: "Employee not found" });
        }

        const allowedBranchIds = await getUserAllowedBranchIds(req);
        if (allowedBranchIds !== null) {
            if (!allowedBranchIds.includes(emp.branchId?.toString())) {
                return res.status(403).json({ message: "Access denied: not your branch" });
            }
        }

        emp.faceDescriptor = null;
        await emp.save();

        res.status(200).json({
            message: 'Enrolled face deleted Successfully'
        });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const deleteemployee = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const { employeeId } = req.body;
        if (!employeeId) {
            await session.abortTransaction(); session.endSession();
            return next({ status: 400, message: "employeeId is required" });
        }

        const employee = await employeeModal.findById(employeeId).session(session);
        if (!employee) {
            await session.abortTransaction(); session.endSession();
            return next({ status: 404, message: "Employee not found" });
        }

        const allowedBranchIds = await getUserAllowedBranchIds(req);
        if (allowedBranchIds !== null) {
            if (!allowedBranchIds.includes(employee.branchId?.toString())) {
                await session.abortTransaction(); session.endSession();
                return res.status(403).json({ message: "Access denied: not your branch" });
            }
        }
        if (!isEmployeeAllowed(req, employeeId)) {
            await session.abortTransaction(); session.endSession();
            return res.status(403).json({ message: "Access denied: employee not assigned to your account" });
        }

        await employeeModal.deleteOne({ _id: employeeId }).session(session);
        await usermodal.deleteMany({ employeeId }).session(session);
        await leavemodal.deleteMany({ employeeId }).session(session);
        await attendanceModal.deleteMany({ employeeId }).session(session);

        await session.commitTransaction();
        session.endSession();

        if (employee.profileimage) {
            await removePhotoBySecureUrl([employee.profileimage]);
        }

        res.status(200).json({
            message: 'employee Deleted Successfully'
        });
    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const employeelist = async (req, res, next) => {
    try {
        const allowedBranchIds = await getUserAllowedBranchIds(req);
        let queryFilter = {};

        const requestedBranch = req.query.branchId || req.query.branch;

        if (allowedBranchIds !== null) {
            if (allowedBranchIds.length === 0) {
                return res.status(200).json({ list: [], departmentlist: [], total: 0, pages: 0, page: 1 });
            }
            if (requestedBranch && requestedBranch !== 'all') {
                if (allowedBranchIds.includes(requestedBranch.toString())) {
                    queryFilter.branchId = requestedBranch;
                } else {
                    return res.status(200).json({ list: [], departmentlist: [], total: 0, pages: 0, page: 1 });
                }
            } else {
                queryFilter.branchId = { $in: allowedBranchIds };
            }
        } else {
            if (requestedBranch && requestedBranch !== 'all') {
                queryFilter.branchId = requestedBranch;
            }
        }

        const allowedEmployeeIds = getAllowedEmployeeIds(req);
        if (allowedEmployeeIds !== null) {
            queryFilter._id = { $in: allowedEmployeeIds };
        }

        const page = parseInt(req.query.page, 10) || 1;
        const limit = parseInt(req.query.limit, 10) || 0; // 0 means return all for backward compatibility if unpaginated

        let query = employeeModal.find(queryFilter)
            .select('employeeName empId email designation department branchId profileimage status phone joiningDate salary ledgerId userid allowances bonuses deductions defaultPolicies advance')
            .populate('department', 'department')
            .populate('userid', 'name email profileImage');

        let total = 0;
        let pages = 1;

        if (limit > 0) {
            total = await employeeModal.countDocuments(queryFilter);
            pages = Math.ceil(total / limit);
            query = query.skip((page - 1) * limit).limit(limit);
        }

        const list = await query;
        let deptFilter = {};
        if (allowedBranchIds !== null) {
            deptFilter.branchId = { $in: allowedBranchIds };
        }
        const departmentlist = await departmentModal.find(deptFilter).select('department');

        res.status(200).json({
            list,
            departmentlist,
            ...(limit > 0 ? { pagination: { page, limit, total, pages } } : {})
        });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const addAdmin = async (req, res, next) => {
    const { name, email, role, password, permissions, branchIds, isBlocked } = req.body;

    const normalizedEmail = email ? email.trim().toLowerCase() : '';
    if (!name || !normalizedEmail || !role || !password) {
        return res.status(400).json({ message: "All fields are required" });
    }

    try {
        const existingUser = await usermodal.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(409).json({ message: 'Email already in use.' });
        }

        const parsedBranchIds = parseIdArray(branchIds) || [];
        const parsedAssignedEmployeeIds = parseIdArray(req.body.assignedEmployeeIds) || [];

        const fields = {
            name: name.trim(),
            email: normalizedEmail,
            role,
            password,
            companyId: req.user.companyId,
            branchIds: parsedBranchIds,
            assignedEmployeeIds: parsedAssignedEmployeeIds,
            isBlocked: isBlocked === true || isBlocked === 'true',
        };

        // Convert permissions if stringified
        if (permissions && typeof permissions === 'string') {
            fields.permissions = JSON.parse(permissions);
        } else if (permissions && typeof permissions === 'object') {
            fields.permissions = permissions;
        }

        // Parse Granular Bank & Financial Permissions
        if (req.body.bankPermissions) {
            let parsedBankPermissions = undefined;
            if (typeof req.body.bankPermissions === 'string') {
                try { parsedBankPermissions = JSON.parse(req.body.bankPermissions); } catch (e) {}
            } else if (typeof req.body.bankPermissions === 'object') {
                parsedBankPermissions = req.body.bankPermissions;
            }
            if (parsedBankPermissions) {
                fields.bankPermissions = parsedBankPermissions;
            }
        }

        // Parse Granular Cash Drawer & Transfer Permissions
        if (req.body.cashPermissions !== undefined) {
            let parsedCashPermissions = undefined;
            if (typeof req.body.cashPermissions === 'string') {
                try { parsedCashPermissions = JSON.parse(req.body.cashPermissions); } catch (e) {}
            } else if (typeof req.body.cashPermissions === 'object') {
                parsedCashPermissions = req.body.cashPermissions;
            }
            if (parsedCashPermissions) {
                fields.cashPermissions = parsedCashPermissions;
            }
        }

        // Plot & Investment Collections & Transactions Scope
        if (req.body.plotTransactionScope !== undefined) {
            fields.plotTransactionScope = req.body.plotTransactionScope;
        }

        let uploadResult = null;
        if (req.file) {
            uploadResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'ems/employee',
            });

            if (uploadResult?.secure_url) {
                fs.unlink(req.file.path, (err) => {
                    if (err) console.error('Failed to delete local file:', err);
                });
                fields.profileImage = uploadResult.secure_url;
            }
        }

        const createUser = new usermodal({ ...fields });
        await createUser.save();

        // Add this manager to selected branches
        if (parsedBranchIds.length > 0) {
            await branch.updateMany(
                { _id: { $in: parsedBranchIds } },
                { $addToSet: { managerIds: createUser._id } }
            );
        }

        return res.status(200).json({
            message: `${role} Created Successfully`,
        });

    } catch (error) {
        console.error(error.message);
        return res.status(500).json({
            message: error.message || 'Server error',
        });
    }
};

const MANAGED_ROLES = ["admin", "manager", "accountant", "cashier", "operator", "hr", "sales", "auditor", "staff", "other"];

const getAdmin = async (req, res, next) => {
    try {
        const admins = await usermodal.find({
            companyId: req.user.companyId,
            role: { $in: MANAGED_ROLES },
            _id: { $ne: req.userid }
        })
        .populate('branchIds', 'name branchCode location')
        .populate('assignedEmployeeIds', 'empId branchId userid')
        .populate('bankPermissions.allowedBankIds', 'name bankName accountNumber ifscCode branchName accountType')
        .populate('cashPermissions.allowedCashLedgerIds', 'name ledgerType assignedUserId')
        .sort({ createdAt: -1 })
        .lean();

        res.status(200).json(admins);

    } catch (error) {
        console.error(error.message);
        return res.status(500).json({
            message: 'Server error',
        });
    }
};

const getAdminById = async (req, res, next) => {
    try {
        const admin = await usermodal.findOne({
            _id: req.params.id,
            companyId: req.user.companyId,
            role: { $in: MANAGED_ROLES }
        })
        .populate('branchIds', 'name branchCode location')
        .populate('assignedEmployeeIds', 'empId branchId userid')
        .populate('bankPermissions.allowedBankIds', 'name bankName accountNumber ifscCode branchName accountType')
        .populate('cashPermissions.allowedCashLedgerIds', 'name ledgerType assignedUserId')
        .lean();

        if (!admin) {
            return res.status(404).json({ message: 'User not found' });
        }

        return res.status(200).json(admin);
    } catch (error) {
        console.error(error.message);
        return res.status(500).json({
            message: 'Server error',
        });
    }
};

const updateprofile = async (req, res, next) => {
    try {
        const whichuser = await usermodal.findById(req.user.id);
        const oldprofile = whichuser?.profileImage || undefined;

        let uploadResult;
        if (req.file) {
            // upload new image
            uploadResult = await cloudinary.uploader.upload(req.file.path, {
                folder: "ems/employee",
            });

            if (uploadResult) {
                fs.unlink(req.file.path, (err) => {
                    if (err) console.error("Failed to delete local file:", err);
                });
            }
        }

        // Build update object dynamically
        const updateData = { name: req.body.name };
        if (uploadResult?.secure_url) {
            updateData.profileImage = uploadResult.secure_url;

            // remove old image only if new one is uploaded
            if (oldprofile) {
                await removePhotoBySecureUrl([oldprofile]);
            }
        }

        await usermodal.findByIdAndUpdate(req.user.id, updateData, { new: true });

        return res.status(200).json({
            message: "Updated successfully",
        });
    } catch (error) {
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        console.error(error.message);
        return res.status(500).json({
            message: "Server error",
        });
    }
};



const editAdmin = async (req, res, next) => {
    const { name, email, role, permissions } = req.body;
    const { id } = req.params;

    const normalizedEmail = email ? email.trim().toLowerCase() : '';
    if (!name || !normalizedEmail || !role) {
        return res.status(400).json({ message: "All fields are required" });
    }

    try {
        const targetUser = await usermodal.findById(id);
        if (!targetUser) {
            return res.status(404).json({ message: "User not found" });
        }

        if (targetUser.companyId && req.user.companyId && targetUser.companyId.toString() !== req.user.companyId.toString()) {
            return res.status(403).json({ message: "Access denied: This user doesn't belong to your organization" });
        }

        // Check if email belongs to another user
        const duplicateEmailUser = await usermodal.findOne({ email: normalizedEmail, _id: { $ne: id } });
        if (duplicateEmailUser) {
            return res.status(409).json({ message: 'Email already in use by another user.' });
        }

        const oldprofile = targetUser.profileImage || undefined;

        const parsedBranchIds = parseIdArray(req.body.branchIds);
        const parsedAssignedEmployeeIds = parseIdArray(req.body.assignedEmployeeIds);

        const fields = {
            name: name.trim(),
            email: normalizedEmail,
            role,
            companyId: req.user.companyId
        };

        if (req.body.isBlocked !== undefined) {
            fields.isBlocked = req.body.isBlocked === true || req.body.isBlocked === 'true';
        }

        if (parsedBranchIds !== undefined) {
            fields.branchIds = parsedBranchIds;
        }
        if (parsedAssignedEmployeeIds !== undefined) {
            fields.assignedEmployeeIds = parsedAssignedEmployeeIds;
        }

        // Convert permissions if stringified
        if (permissions && typeof permissions === 'string') {
            fields.permissions = JSON.parse(permissions);
        } else if (permissions && typeof permissions === 'object') {
            fields.permissions = permissions;
        }

        // Parse Granular Bank & Financial Permissions
        if (req.body.bankPermissions !== undefined) {
            let parsedBankPermissions = undefined;
            if (typeof req.body.bankPermissions === 'string') {
                try { parsedBankPermissions = JSON.parse(req.body.bankPermissions); } catch (e) {}
            } else if (typeof req.body.bankPermissions === 'object') {
                parsedBankPermissions = req.body.bankPermissions;
            }
            if (parsedBankPermissions) {
                fields.bankPermissions = parsedBankPermissions;
            }
        }

        // Parse Granular Cash Drawer & Transfer Permissions
        if (req.body.cashPermissions !== undefined) {
            let parsedCashPermissions = undefined;
            if (typeof req.body.cashPermissions === 'string') {
                try { parsedCashPermissions = JSON.parse(req.body.cashPermissions); } catch (e) {}
            } else if (typeof req.body.cashPermissions === 'object') {
                parsedCashPermissions = req.body.cashPermissions;
            }
            if (parsedCashPermissions) {
                fields.cashPermissions = parsedCashPermissions;
            }
        }

        // Plot & Investment Collections & Transactions Scope
        if (req.body.plotTransactionScope !== undefined) {
            fields.plotTransactionScope = req.body.plotTransactionScope;
        }

        // Handle profile image upload
        if (req.file) {
            const uploadResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'ems/employee',
                format: 'webp',
                transformation: [
                    { width: 400, height: 400, crop: 'limit' },
                    { quality: 'auto:good' },
                    { fetch_format: 'auto' }
                ]
            });

            if (uploadResult) {
                fs.unlink(req.file.path, (err) => {
                    if (err) console.error('Failed to delete local file:', err);
                });
                fields.profileImage = uploadResult.secure_url;
            }

            if (oldprofile) {
                await removePhotoBySecureUrl([oldprofile]).catch((e) => console.warn("Old photo delete skipped:", e.message));
            }
        }

        const updatedUser = await usermodal.findByIdAndUpdate(
            id,
            { $set: fields },
            { new: true }
        );
        authMiddleware.clearUserCache(id);

        // Two-way sync branch.managerIds when user.branchIds is updated
        if (parsedBranchIds !== undefined && targetUser.role !== 'sponsor') {
            const previousBranchIds = (targetUser.branchIds || []).map(b => b.toString());
            const newBranchIds = parsedBranchIds.map(b => (b && typeof b === 'object' && b._id ? b._id.toString() : b.toString()));

            const removedBranches = previousBranchIds.filter(bId => !newBranchIds.includes(bId));
            const addedBranches = newBranchIds.filter(bId => !previousBranchIds.includes(bId));

            if (removedBranches.length > 0) {
                await branch.updateMany(
                    { _id: { $in: removedBranches } },
                    { $pull: { managerIds: id } }
                );
            }
            if (addedBranches.length > 0) {
                await branch.updateMany(
                    { _id: { $in: addedBranches } },
                    { $addToSet: { managerIds: id } }
                );
            }
        }

        // Sync linked ledgers (user_cash, sponsor, employee) with updated name and profileImage
        try {
            const Ledger = mongoose.model('Ledger');
            const effectiveName = (updatedUser?.name || name || '').trim();
            const hasImageUpdate = fields.profileImage !== undefined;
            const effectiveImg = hasImageUpdate ? fields.profileImage : (updatedUser?.profileImage || '');

            if (effectiveName || hasImageUpdate) {
                const cashLedgerUpdate = {};
                if (effectiveName) cashLedgerUpdate.name = `${effectiveName} (Cash Ledger)`;
                if (hasImageUpdate) cashLedgerUpdate.profileImage = effectiveImg;
                if (Object.keys(cashLedgerUpdate).length > 0) {
                    await Ledger.updateMany(
                        { assignedUserId: id, ledgerType: 'user_cash' },
                        { $set: cashLedgerUpdate }
                    );
                }

                const sponsorLedgerUpdate = {};
                if (effectiveName) sponsorLedgerUpdate.name = effectiveName;
                if (hasImageUpdate) sponsorLedgerUpdate.profileImage = effectiveImg;
                if (Object.keys(sponsorLedgerUpdate).length > 0) {
                    await Ledger.updateMany(
                        { sponsorId: id, ledgerType: 'sponsor' },
                        { $set: sponsorLedgerUpdate }
                    );
                }

                if (hasImageUpdate) {
                    const Employee = mongoose.model('employee');
                    const linkedEmp = await Employee.findOne({ userid: id }).select('_id ledgerId').lean();
                    if (linkedEmp) {
                        const empFilter = linkedEmp.ledgerId
                            ? { $or: [{ employeeId: linkedEmp._id }, { _id: linkedEmp.ledgerId }] }
                            : { employeeId: linkedEmp._id };
                        await Ledger.updateMany(empFilter, { $set: { profileImage: effectiveImg } });
                    }
                }
            }
        } catch (lErr) {
            console.error("Error syncing linked ledgers on edit:", lErr);
        }

        if (checkPermission?.invalidatePermissionCache) {
            checkPermission.invalidatePermissionCache(id);
        }

        return res.status(200).json({
            message: 'Admin updated successfully',
            user: updatedUser
        });

    } catch (error) {
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        console.error("Error updating admin:", error.message);
        return res.status(500).json({ message: error.message || 'Server error' });
    }
};

const deleteAdmin = async (req, res, next) => {
    const { id } = req.params;

    try {
        const adminmanager = await usermodal.findOne({
            _id: id,
            role: { $in: MANAGED_ROLES }
        });

        if (!adminmanager) {
            return res.status(400).json({ message: 'Wrong Id' });
        }

        if (!adminmanager.companyId.equals(req.user.companyId)) {
            return res.status(403).json({ message: "Access denied: This user doesn't belong to you" });
        }

        await usermodal.deleteOne({ _id: id });
        if (checkPermission?.invalidatePermissionCache) {
            checkPermission.invalidatePermissionCache(id);
        }

        if (adminmanager.profileImage) {
            await removePhotoBySecureUrl([adminmanager.profileImage]);
        }

        await branch.updateMany(
            { managerIds: adminmanager._id },
            { $pull: { managerIds: adminmanager._id } }
        );

        res.status(200).json({
            message: 'Admin deleted successfully',
        });

    } catch (error) {
        console.error(error.message);
        return res.status(500).json({ message: error.message });
    }
};


const firstfetch = async (req, res, next) => {
    try {
        const userId = req.user?.id || req.userid;
        const [user, companye, allowedBranchIds] = await Promise.all([
            usermodal.findById(userId)
                .select('name email profileImage photo role permissions branchIds assignedEmployeeIds bankPermissions cashPermissions plotTransactionScope sponsorCode customerCode isDeveloperSponsor sponsorId mobile')
                .populate('bankPermissions.allowedBankIds', 'name bankName accountNumber ifscCode branchName accountType')
                .populate('cashPermissions.allowedCashLedgerIds', 'name ledgerType assignedUserId')
                .lean(),
            company.findOne().lean(),
            getUserAllowedBranchIds(req)
        ]);

        if (user && !user.profileImage && user.photo) {
            user.profileImage = user.photo;
        }

        const hasBranchFilter = allowedBranchIds !== null;
        const branchQuery = hasBranchFilter ? { _id: { $in: allowedBranchIds } } : {};
        const deptQuery = hasBranchFilter ? { branchId: { $in: allowedBranchIds } } : {};

        const [branches, departmentlist, notices] = await Promise.all([
            branch.find(branchQuery)
                .populate({ path: 'managerIds', select: 'name role profileImage profileimage' })
                .populate({ path: 'branchPartnerId', select: 'name sponsorCode mobile email role profileImage' })
                .populate({ path: 'branchPartnerIds', select: 'name sponsorCode mobile email role profileImage' })
                .lean(),
            departmentModal.find(deptQuery)
                .populate('branchId', 'name')
                .select('department branchId')
                .sort({ department: 1 })
                .lean(),
            noticeModal.find().sort({ date: -1 }).lean()
        ]);

        const response = {
            user,
            departmentlist: departmentlist || [],
            branch: branches || [],
            notices: notices || []
        };
        if (companye) response.company = companye;

        return res.status(200).json(response);
    } catch (error) {
        console.error("Error in firstfetch:", error);
        return next({ status: 500, message: error.message });
    }
};

const addcompany = async (req, res, next) => {
    const { name, industry } = req.body;

    try {
        // Check if a company already exists for this admin
        const existingCompany = await company.findOne({ adminId: req.userid });

        if (existingCompany) {
            return res.status(400).json({ message: "Company already created" });
        }

        // Create a new company
        const newCompany = new company({ name, industry, adminId: req.userid });
        await newCompany.save();

        await usermodal.findByIdAndUpdate(req.userid, { companyId: newCompany._id })

        return res.status(200).json({ message: "Created new company", company: newCompany });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const updateCompany = async (req, res, next) => {
    const { _id, ...updateFields } = req.body;

    try {
        // Fetch the existing company document
        const companyDoc = await company.findById(_id);

        if (!companyDoc) {
            return res.status(404).json({ message: "Company not found" });
        }

        // Keep track of the old logo before any changes
        const oldLogo = companyDoc.logo;

        // Update fields
        Object.assign(companyDoc, updateFields);

        // If a new file is uploaded
        if (req.file) {
            const cloudinaryResult = await cloudinary.uploader.upload(
                req.file.path,
                { folder: 'ems/company' }
            );

            // Delete local file
            fs.unlink(req.file.path, (err) => {
                if (err) console.log("Error deleting local file:", err.message);
            });

            // Set new logo URL
            companyDoc.logo = cloudinaryResult.secure_url;

            // Delete old logo from cloudinary if it exists
            if (oldLogo && oldLogo !== "") {
                await removePhotoBySecureUrl([oldLogo]);
            }
        }

        await companyDoc.save();

        return res.status(200).json({
            message: "Company updated successfully",
            logoUrl: companyDoc.logo
        });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};


const addBranch = async (req, res, next) => {
    const { defaultsetting, name, location, companyId, managerIds = [], branchPartnerId = null, branchPartnerIds = [] } = req.body;

    try {
        const now = new Date();
        const month = now.getMonth();
        const fullYear = now.getFullYear();
        let startYear = month >= 3 ? fullYear : fullYear - 1;
        let endYear = startYear + 1;
        const fyStr = `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;

        const counterKey = `GNE-BRANCH-${fyStr}`;
        const seqNum = await Counter.getNextSequence(counterKey, null, 3);
        const branchCode = `B/${fyStr}/${seqNum}`;

        // Normalise branchPartnerIds array
        let finalBranchPartnerIds = Array.isArray(branchPartnerIds) ? branchPartnerIds.filter(Boolean) : [];
        if (branchPartnerId && !finalBranchPartnerIds.some(id => id.toString() === branchPartnerId.toString())) {
            finalBranchPartnerIds.push(branchPartnerId);
        }
        const primaryBranchPartnerId = branchPartnerId || (finalBranchPartnerIds.length > 0 ? finalBranchPartnerIds[0] : null);

        // Create new branch
        let fields = {
            name,
            branchCode,
            location,
            companyId,
            managerIds,
            branchPartnerId: primaryBranchPartnerId,
            branchPartnerIds: finalBranchPartnerIds,
            defaultsetting
        };
        if (!defaultsetting) {
            const setting = req.body.setting
            fields.setting = setting
        }
        const newBranch = new branch(fields);

        // Update user roles to 'manager' if managerIds provided
        if (managerIds.length > 0) {
            await Promise.all(managerIds.map(empId =>
                usermodal.findOneAndUpdate({ employeeId: empId }, { role: 'manager' })
            ));
        }

        if (finalBranchPartnerIds.length > 0) {
            await usermodal.updateMany(
                { _id: { $in: finalBranchPartnerIds } },
                { $addToSet: { branchIds: newBranch._id } }
            );
        }

        await newBranch.save();

        return res.status(200).json({ message: "Branch created", branch: newBranch });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};


const editBranch = async (req, res, next) => {
    const { _id, name, location, companyId, defaultsetting, managerIds = [], branchPartnerId = null, branchPartnerIds = null } = req.body;

    try {
        const existingBranch = await branch.findById(_id);
        if (!existingBranch) {
            return next({ status: 404, message: "Branch not found" });
        }

        // Helper to safely extract ObjectId string from string, ObjectId, or populated object
        const toIdString = (item) => {
            if (!item) return null;
            if (typeof item === 'object') {
                const rawId = item._id || item.id || item;
                return rawId ? rawId.toString() : null;
            }
            return item.toString();
        };

        const cleanManagerIds = (Array.isArray(managerIds) ? managerIds : [])
            .map(toIdString)
            .filter(Boolean);

        const cleanBranchPartnerId = toIdString(branchPartnerId);

        // Resolve branchPartnerIds
        let finalBranchPartnerIds;
        if (Array.isArray(branchPartnerIds)) {
            finalBranchPartnerIds = branchPartnerIds.map(toIdString).filter(Boolean);
            if (cleanBranchPartnerId && !finalBranchPartnerIds.includes(cleanBranchPartnerId)) {
                finalBranchPartnerIds.push(cleanBranchPartnerId);
            }
        } else if (cleanBranchPartnerId) {
            finalBranchPartnerIds = [cleanBranchPartnerId];
        } else {
            finalBranchPartnerIds = (existingBranch.branchPartnerIds || [])
                .map(toIdString)
                .filter(Boolean);
            if (existingBranch.branchPartnerId) {
                const existingPId = toIdString(existingBranch.branchPartnerId);
                if (existingPId && !finalBranchPartnerIds.includes(existingPId)) {
                    finalBranchPartnerIds.push(existingPId);
                }
            }
        }

        const primaryBranchPartnerId = cleanBranchPartnerId || (finalBranchPartnerIds.length > 0 ? finalBranchPartnerIds[0] : null);

        let updateDoc = {
            name,
            location,
            companyId: toIdString(companyId) || existingBranch.companyId,
            managerIds: cleanManagerIds,
            defaultsetting: Boolean(defaultsetting),
            branchPartnerId: primaryBranchPartnerId || null,
            branchPartnerIds: finalBranchPartnerIds
        };

        if (!defaultsetting) {
            const setting = req.body.setting;
            updateDoc.setting = setting;
        } else {
            updateDoc.$unset = { setting: 1 };
        }

        const previousManagerIds = (existingBranch.managerIds || []).map(toIdString).filter(Boolean);
        const newManagerIds = cleanManagerIds;

        const removedManagerIds = previousManagerIds.filter(id => !newManagerIds.includes(id));
        const addedManagerIds = newManagerIds.filter(id => !previousManagerIds.includes(id));

        // Manage removed and added branch partners
        const prevPartnerIds = (existingBranch.branchPartnerIds || []).map(toIdString).filter(Boolean);
        if (existingBranch.branchPartnerId) {
            const prevPId = toIdString(existingBranch.branchPartnerId);
            if (prevPId && !prevPartnerIds.includes(prevPId)) {
                prevPartnerIds.push(prevPId);
            }
        }
        const nextPartnerIds = finalBranchPartnerIds;

        const removedPartnerIds = prevPartnerIds.filter(id => !nextPartnerIds.includes(id));
        const addedPartnerIds = nextPartnerIds.filter(id => !prevPartnerIds.includes(id));

        await branch.findByIdAndUpdate(_id, updateDoc);

        // Remove this branch from removed managers
        for (const removedId of removedManagerIds) {
            await usermodal.findByIdAndUpdate(
                removedId,
                { $pull: { branchIds: _id } }
            );
        }

        // Add this branch to added managers
        for (const addedId of addedManagerIds) {
            await usermodal.findByIdAndUpdate(
                addedId,
                { $addToSet: { branchIds: _id } }
            );
        }

        // Update branchIds on branch partners
        for (const rId of removedPartnerIds) {
            await usermodal.findByIdAndUpdate(rId, { $pull: { branchIds: _id } });
        }
        for (const aId of addedPartnerIds) {
            await usermodal.findByIdAndUpdate(aId, { $addToSet: { branchIds: _id } });
        }

        return res.status(200).json({ message: "Branch Edited Successfully" });

    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const deleteBranch = async (req, res, next) => {
    const { _id, id } = req.body;
    const branchId = _id || id;

    if (!branchId) {
        return res.status(400).json({ message: "Branch ID is required" });
    }

    try {
        const existingBranch = await branch.findById(branchId);
        if (!existingBranch) {
            return next({ status: 404, message: "Branch not found" });
        }

        // Check all models & assignments associated with this branch before allowing deletion
        const assignedManagers = await usermodal.countDocuments({ branchIds: branchId });
        const hasBranchPartners =
            Boolean(existingBranch.branchPartnerId) ||
            (Array.isArray(existingBranch.branchPartnerIds) && existingBranch.branchPartnerIds.length > 0) ||
            (Array.isArray(existingBranch.managerIds) && existingBranch.managerIds.length > 0);

        const associationChecks = [
            { model: employeeModal, label: 'employee(s)' },
            { model: departmentModal, label: 'department(s)' },
            { modelName: 'PlotBooking', label: 'plot booking(s)' },
            { modelName: 'PlotProductBooking', label: 'investment booking(s)' },
            { modelName: 'PlotReceipt', label: 'collection receipt(s)' },
            { modelName: 'PlotClosing', label: 'incentive closing(s)' },
            { modelName: 'PlotSponsorCommission', label: 'sponsor commission(s)' },
            { modelName: 'Voucher', label: 'voucher(s)' },
            { modelName: 'FundTransfer', label: 'fund transfer(s)' },
            { modelName: 'Advance', label: 'advance record(s)' },
            { modelName: 'Payroll', label: 'payroll record(s)' },
            { modelName: 'Attendance', label: 'attendance record(s)' },
            { modelName: 'Leave', label: 'leave request(s)' },
            { modelName: 'LeaveBalance', label: 'leave balance(s)' },
            { modelName: 'WeeklyOffLedger', label: 'weekly-off ledger(s)' },
        ];

        const counts = await Promise.all(
            associationChecks.map(async (chk) => {
                const M = chk.model || (mongoose.models[chk.modelName] ? mongoose.model(chk.modelName) : null);
                if (!M) return null;
                const count = await M.countDocuments({ branchId });
                return count > 0 ? `${count} ${chk.label}` : null;
            })
        );

        // Check ledgers: block on any non-branch ledger, or any branch-entity ledger with balance/entries
        const LedgerModel = mongoose.models.Ledger || null;
        const EntryModel = mongoose.models.Entry || null;
        const emptyBranchLedgerIds = [];
        if (LedgerModel) {
            const branchLedgers = await LedgerModel.find({ branchId }).select('_id ledgerType openingBalance').lean();
            let blockingLedgerCount = 0;
            for (const l of branchLedgers) {
                if (l.ledgerType !== 'branch') {
                    blockingLedgerCount++;
                    continue;
                }
                const hasBalance = Number(l.openingBalance || 0) !== 0;
                const entryCount = EntryModel ? await EntryModel.countDocuments({ ledgerId: l._id }) : 0;
                if (hasBalance || entryCount > 0) {
                    blockingLedgerCount++;
                } else {
                    emptyBranchLedgerIds.push(l._id);
                }
            }
            if (blockingLedgerCount > 0) {
                counts.push(`${blockingLedgerCount} ledger account(s)`);
            }
        }

        const blockers = counts.filter(Boolean);
        if (assignedManagers > 0 || hasBranchPartners) {
            blockers.push(`${assignedManagers || 1} assigned manager/partner(s)`);
        }

        if (blockers.length > 0) {
            return res.status(400).json({
                message: `Cannot delete branch "${existingBranch.name}". Associated records found: ${blockers.join(', ')}. Please reassign or remove them first.`
            });
        }

        // Delete the branch and any empty branch-entity ledger created for it
        await branch.findByIdAndDelete(branchId);
        if (LedgerModel && emptyBranchLedgerIds.length > 0) {
            await LedgerModel.deleteMany({ _id: { $in: emptyBranchLedgerIds } });
        }

        return res.status(200).json({ message: `Branch "${existingBranch.name}" deleted successfully` });

    } catch (error) {
        console.error('Error deleting branch:', error.message);
        return next({ status: 500, message: error.message });
    }
};




const getemployee = async (req, res, next) => {
    const { empid, branch, branchId } = req.query;
    try {
        if (empid) {
            const employe = await employeeModal.findById(empid)
                .populate('userid', '-password')
                .populate('department');
            return res.status(200).json(employe);
        }

        const allowedBranchIds = await getUserAllowedBranchIds(req);
        let filter = {};

        const requestedBranch = branchId || branch;

        if (allowedBranchIds !== null) {
            // Restricted user (e.g. manager, cashier)
            if (allowedBranchIds.length === 0) {
                return res.status(200).json([]);
            }

            if (requestedBranch && requestedBranch !== 'all') {
                if (allowedBranchIds.includes(requestedBranch.toString())) {
                    filter.branchId = requestedBranch;
                } else {
                    return res.status(200).json([]);
                }
            } else {
                // "all" or omitted -> strictly restricted to user's allowed branches!
                filter.branchId = { $in: allowedBranchIds };
            }
        } else {
            // Unrestricted admin/superadmin
            if (requestedBranch && requestedBranch !== 'all') {
                filter.branchId = requestedBranch;
            }
        }

        const employees = await employeeModal.find(filter)
            .select('empId designation profileimage phone status branchId department userid')
            .populate('department', 'department')
            .populate('userid', 'email name')
            .sort({ empId: 1 })
            .lean();

        return res.status(200).json(employees);
    } catch (error) {
        console.error("Error in getemployee:", error);
        return next({ status: 500, message: 'Internal Server Error' });
    }
};
const updatepassword = async (req, res, next) => {
    const userid = req.body.userid || req.body?.pass?.userid || req.body.userId;
    const rawPass = req.body?.pass?.pass !== undefined ? req.body.pass.pass : (req.body.pass || req.body.password);
    const pass = typeof rawPass === 'string' ? rawPass : '';

    if (!userid || !pass) {
        return res.status(400).json({ message: 'User ID and password are required' });
    }

    try {
        const user = await usermodal.findById(userid);
        if (!user) {
            return res.status(400).json({ message: 'User not Found' });
        }
        if (user?.companyId?.toString() !== req.user?.companyId) {
            return res.status(403).json({ message: 'You are not Authorised' });
        }

        user.password = pass;
        await user.save()

        return res.status(200).json({ message: 'Password updated successfully' });
    } catch (error) {
        console.error(error.message);
        return next({ status: 500, message: error.message });
    }
};

const leavehandle = async (req, res, next) => {
    let { leaveid, status } = req.body;

    if (!leaveid || !status) return next({ status: 400, message: "Leave id and status is required" });

    const VALID_LEAVE_STATUSES = ['approved', 'rejected', 'pending'];
    if (!VALID_LEAVE_STATUSES.includes(status)) {
        return next({ status: 400, message: `Invalid status '${status}'. Allowed values: ${VALID_LEAVE_STATUSES.join(', ')}` });
    }

    try {
        const query = await leavemodal.findByIdAndUpdate(leaveid, { status }).populate('employeeId', 'userid');


        if (!query) return next({ status: 404, message: "Leave not found" });

        const userId = query.employeeId.userid;

        let message = '';
        const options = { day: '2-digit', month: 'short', year: 'numeric' };

        const fromFormatted = new Date(query.fromDate).toLocaleDateString('en-GB', options); // "21 Jun, 2025"
        const toFormatted = new Date(query.toDate).toLocaleDateString('en-GB', options);
        const formattedStatus = status.charAt(0).toUpperCase() + status.slice(1);
        message = `Your leave request from ${fromFormatted} to ${toFormatted} has been ${formattedStatus}.`;

        if (message && userId) {
            await notificationmodal.create({ userId, message });
        }

        if (status == 'approved') {
            const fromDate = new Date(query.fromDate);
            const toDate = new Date(query.toDate);
            fromDate.setHours(0, 0, 0, 0);
            toDate.setHours(0, 0, 0, 0);

            const employeeId = query.employeeId._id;
            const branchId = query.branchId;

            // Collect all dates in the leave range
            const leaveDates = [];
            for (let d = new Date(fromDate); d <= toDate; d.setDate(d.getDate() + 1)) {
                leaveDates.push(new Date(d));
            }

            // Bulk update existing 'absent' records to 'leave' (single DB call)
            await attendanceModal.updateMany(
                { employeeId, date: { $in: leaveDates }, status: 'absent' },
                { $set: { status: 'leave', source: 'leaveApproval' } }
            );

            // Find all dates that already have any attendance record (single DB call)
            const existing = await attendanceModal.find(
                { employeeId, date: { $in: leaveDates } },
                { date: 1 }
            ).lean();
            const existingDateTimes = new Set(existing.map(e => e.date.getTime()));

            // Insert leave records only for dates with NO attendance record (single DB call)
            const toInsert = leaveDates
                .filter(d => !existingDateTimes.has(d.getTime()))
                .map(d => ({
                    companyId: req.user.companyId,
                    employeeId,
                    branchId,
                    date: d,
                    status: 'leave',
                    leave: leaveid,
                    source: 'leaveApproval'
                }));

            if (toInsert.length > 0) {
                await attendanceModal.insertMany(toInsert, { ordered: false });
            }
        }

        await logActivity({
            req,
            action: status === 'approved' ? 'APPROVE_LEAVE' : 'REJECT_LEAVE',
            module: 'LEAVE',
            documentId: leaveid,
            modelName: 'Leave',
            description: `Leave request for employee ${query.employeeId._id} ${status} (${fromFormatted} to ${toFormatted})`,
            details: {
                leaveId: leaveid,
                employeeId: query.employeeId._id,
                status,
                fromDate: query.fromDate,
                toDate: query.toDate,
                reason: query.reason,
            },
        });

        return res.status(200).json({
            message: 'Updated Successfully'
        })
    } catch (error) {
        console.error(error.message)
        return next({ status: 500, message: error.message });
    }
}
const deleteleave = async (req, res, next) => {
    const { leaveid } = req.params;
    try {
        const query = await leavemodal.findByIdAndDelete(leaveid);

        if (!query) return next({ status: 404, message: "Leave not found" });

        return res.status(200).json({
            message: 'Deleted Successfully'
        })
    } catch (error) {
        console.error(error.message)
        return next({ status: 500, message: error.message });
    }
}


module.exports = {
    addDepartment, addBranch, enrollFace, addAdmin, deleteBranch, updateprofile, deleteleave, getAdmin, getAdminById, editAdmin, deleteAdmin, deletefaceenroll, updatepassword, updateCompany, editBranch, firstfetch, getemployee, addcompany, departmentlist, leavehandle, updatedepartment, deletedepartment, employeelist, addemployee,
    updateemployee, deleteemployee,
    getEsslLogsDeveloper, getEsslEventsDeveloper, bulkDeleteEsslLogs, bulkDeleteEsslEvents
};