/**
 * Returns the array of allowed employee ID strings for the current user
 * when `assignedEmployeeIds` is configured on their User account.
 * Returns `null` when unrestricted (superadmin/developer or no employees assigned).
 */
function getAllowedEmployeeIds(req) {
    if (!req?.user) return null;
    if (['superadmin', 'developer'].includes(req.user.role)) return null;
    const ids = req.user.assignedEmployeeIds;
    if (Array.isArray(ids) && ids.length > 0) {
        return ids.map(String);
    }
    return null;
}

/**
 * Checks if a single employeeId is permitted for the current user.
 */
function isEmployeeAllowed(req, employeeId) {
    const allowed = getAllowedEmployeeIds(req);
    if (allowed === null) return true;
    return Boolean(employeeId && allowed.includes(String(employeeId)));
}

module.exports = {
    getAllowedEmployeeIds,
    isEmployeeAllowed
};
