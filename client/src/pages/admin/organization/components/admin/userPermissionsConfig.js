// Permission labels and constants for RBAC configuration
export const PERMISSION_LABELS = {
    1: "Read",
    2: "Create",
    3: "Update",
    4: "Delete",
};

export const AllPermissionNames = [
    // 1. Organization & Core HRMS Master
    "branch",
    "department",
    "employee",
    "attandence",
    "leave",
    "holiday",
    "weekly_off_ledger",
    "salary",
    "advance",
    "voucher",
    "employee_pay",
    "seller_pay",
    "broker_pay",

    // 2. Financial Accounts & Ledgers (All Ledgers Grouped Together)
    "ledger",
    "ledger_entry",
    "bank_ledger",
    "cash_ledger",
    "fund_transfer",
    "employee_ledger",
    "kisan_ledger",
    "broker_ledger",
    "associate_ledger",
    "partner_ledger",
    "branch_ledger",
    "commission_ledger_action",

    // 3. Real Estate: Land Procurement & Kisans
    "plot_purchase",
    "kisan_seller",
    "purchasers_master",
    "brokers_master",

    // 4. Real Estate: Master Inventory & Channels
    "plot_inventory",
    "plot_customer",
    "branch_partner",
    "associate",
    "partner",
    "plot_sponsor",

    // 5. Real Estate: Bookings & Agreements
    "plot_booking",
    "investment_booking",

    // 6. Real Estate: Collections, Payouts & Business Intelligence
    "plot_collection",
    "plot_payout",
    "plot_incentive",
    "plot_reports",

    // 7. System & Others
    "investment",
    "audit_log",
    "notification"
];

// User-friendly descriptive display names for the permission matrix
export const MODULE_DISPLAY_NAMES = {
    // Organization & Core HRMS
    branch: "Branches Master",
    department: "Departments Master",
    employee: "Employee Master & Directory",
    attandence: "Attendance & Bio Logs",
    leave: "Leaves & Approvals",
    holiday: "Company Holidays",
    weekly_off_ledger: "Employee Weekly-Off (WO/CO) Attendance Ledger",
    salary: "Salary & Payroll Processing",
    advance: "Employee Advance Management",
    voucher: "Payment Vouchers & Expenses",
    employee_pay: "Employee Pay (Account)",
    seller_pay: "Seller Pay (Account)",
    broker_pay: "Broker Pay (Account)",

    // Financial Accounts & Ledgers (All Ledgers Grouped Together)
    ledger: "Master All Ledgers & Custom Ledgers (Create / Edit Accounts)",
    ledger_entry: "Financial Journal & Ledger Entries (Accounts)",
    bank_ledger: "Bank Accounts Ledger",
    cash_ledger: "Cash Accounts / In-Hand Cash Ledger",
    fund_transfer: "Inter-Account Fund Transfers",
    employee_ledger: "Employee Financial Ledgers",
    kisan_ledger: "Kisan / Land Seller Ledgers & Payments",
    broker_ledger: "Broker Financial Ledgers & Payments",
    associate_ledger: "Business Associate Ledgers",
    partner_ledger: "Business Partner Ledgers",
    branch_ledger: "Branch Partner Ledgers",
    commission_ledger_action: "Commission Ledgers (Edit & Delete Authorization)",

    // Real Estate: Land Procurement & Kisans
    plot_purchase: "Plot Purchase & Land Agreements",
    kisan_seller: "Land Sellers / Kisans Directory (Add / Edit Kisans)",
    purchasers_master: "Purchasers / Authorized Buyers Master (Add / Edit Buyers)",
    brokers_master: "Brokers Directory Master (Add / Edit Brokers)",

    // Real Estate: Master Inventory & Channels
    plot_inventory: "Plot Inventory & Series Master",
    plot_customer: "Plot Customers Directory",
    branch_partner: "Branch Partner (BRP)",
    associate: "Business Associate (BA)",
    partner: "Business Partner (BP)",
    plot_sponsor: "Business Developers (All)",

    // Real Estate: Bookings & Agreements
    plot_booking: "Plot Bookings & Agreements (Add / Create Agreements)",
    investment_booking: "Investment Bookings & Agreements (Add / Create Agreements)",

    // Real Estate: Collections, Payouts & Business Intelligence
    plot_collection: "Collections (Down Payment, EMI, Investment DP & Investment EMI)",
    plot_payout: "Commission Payouts & Schedules",
    plot_incentive: "Incentive Closings & Rewards",
    plot_reports: "Plot Analytics & Business Reports",

    // System & Others
    investment: "Investments Management",
    audit_log: "System Audit Activity Logs",
    notification: "Announcements & Notifications",
};

// Module Categorization for Enterprise UX
export const MODULE_CATEGORIES = [
    {
        id: "all",
        label: "All Modules",
        modules: AllPermissionNames
    },
    {
        id: "hrms",
        label: "HRMS & Staff",
        modules: ["employee", "attandence", "leave", "holiday", "weekly_off_ledger", "salary"]
    },
    {
        id: "finance",
        label: "Finance & Accounts",
        modules: [
            "ledger",
            "ledger_entry",
            "bank_ledger",
            "cash_ledger",
            "fund_transfer",
            "employee_ledger",
            "kisan_ledger",
            "broker_ledger",
            "associate_ledger",
            "partner_ledger",
            "branch_ledger",
            "commission_ledger_action",
            "advance",
            "voucher",
            "employee_pay",
            "seller_pay",
            "broker_pay"
        ]
    },
    {
        id: "realestate",
        label: "Real Estate & Plots",
        modules: [
            "plot_purchase",
            "kisan_seller",
            "purchasers_master",
            "brokers_master",
            "plot_inventory",
            "plot_customer",
            "branch_partner",
            "associate",
            "partner",
            "plot_sponsor",
            "plot_booking",
            "investment_booking",
            "plot_collection",
            "plot_payout",
            "plot_incentive",
            "plot_reports"
        ]
    },
    {
        id: "admin",
        label: "Admin & Settings",
        modules: ["branch", "department", "investment", "audit_log", "notification"]
    }
];

export const ROLE_OPTIONS = [
    { label: 'Administrator (Full Organizational Scope)', value: 'admin' },
    { label: 'Branch Manager (Branch Operations)', value: 'manager' },
    { label: 'Accountant (Financial Ledgers, Vouchers & Payouts)', value: 'accountant' },
    { label: 'Cashier / Billing Desk (Receipts, Collections & Cash Desk)', value: 'cashier' },
    { label: 'HR & Payroll Executive (Staff, Attendance & Leaves)', value: 'hr' },
    { label: 'Sales Coordinator (Plot Bookings, Leads & Customers)', value: 'sales' },
    { label: 'System Operator / Data Entry Desk', value: 'operator' },
    { label: 'Internal Auditor / Compliance (Read-Only Inspection)', value: 'auditor' },
    { label: 'Staff Executive / Operations', value: 'staff' },
    { label: 'Custom / Other Operational Role', value: 'other' },
];

export const adminPermission = {
    commission_ledger_action: [],
    branch: [1, 2, 3, 4],
    department: [1, 2, 3, 4],
    employee: [1, 2, 3, 4],
    attandence: [1, 2, 3, 4],
    holiday: [1, 2, 3, 4],
    leave: [1, 2, 3, 4],
    salary: [1, 2, 3, 4],
    advance: [1, 2, 3, 4],
    voucher: [1, 2, 3, 4],
    employee_pay: [1, 2, 3, 4],
    seller_pay: [1, 2, 3, 4],
    broker_pay: [1, 2, 3, 4],
    bank_ledger: [1, 2, 3, 4],
    cash_ledger: [1, 2, 3, 4],
    fund_transfer: [1, 2, 3, 4],
    employee_ledger: [1, 2, 3, 4],
    kisan_ledger: [1, 2, 3, 4],
    broker_ledger: [1, 2, 3, 4],
    associate_ledger: [1, 2, 3, 4],
    partner_ledger: [1, 2, 3, 4],
    branch_ledger: [1, 2, 3, 4],
    ledger: [1, 2, 3, 4],
    ledger_entry: [1, 2, 3, 4],
    weekly_off_ledger: [1, 2, 3, 4],
    plot_purchase: [1, 2, 3, 4],
    kisan_seller: [1, 2, 3, 4],
    purchasers_master: [1, 2, 3, 4],
    brokers_master: [1, 2, 3, 4],
    plot_inventory: [1, 2, 3, 4],
    plot_booking: [1, 2, 3, 4],
    investment_booking: [1, 2, 3, 4],
    plot_collection: [1, 2, 3, 4],
    branch_partner: [1, 2, 3, 4],
    associate: [1, 2, 3, 4],
    partner: [1, 2, 3, 4],
    plot_sponsor: [1, 2, 3, 4],
    plot_customer: [1, 2, 3, 4],
    plot_payout: [1, 2, 3, 4],
    plot_incentive: [1, 2, 3, 4],
    plot_reports: [1, 2, 3, 4],
    investment: [1, 2, 3, 4],
    audit_log: [1],
    notification: [1, 2, 3, 4],
};

export const managerPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1, 2, 3],
    employee: [1, 2, 3],
    attandence: [1, 2, 3],
    holiday: [1, 2],
    leave: [1, 2, 3],
    salary: [1],
    advance: [1, 2, 3],
    voucher: [1, 2, 3],
    employee_pay: [1, 2],
    seller_pay: [1, 2],
    broker_pay: [1, 2],
    cash_ledger: [1],
    fund_transfer: [1, 2],
    bank_ledger: [],
    employee_ledger: [1],
    kisan_ledger: [1],
    broker_ledger: [1],
    associate_ledger: [1],
    partner_ledger: [1],
    branch_ledger: [1],
    ledger: [],
    ledger_entry: [1],
    weekly_off_ledger: [1, 2, 3],
    plot_purchase: [1, 2, 3],
    kisan_seller: [1, 2, 3],
    purchasers_master: [1, 2, 3],
    brokers_master: [1, 2, 3],
    plot_inventory: [1],
    plot_booking: [1, 2, 3],
    investment_booking: [1, 2, 3],
    plot_collection: [1, 2, 3],
    branch_partner: [1, 2, 3],
    associate: [1],
    partner: [1],
    plot_sponsor: [1],
    plot_customer: [1, 2, 3],
    plot_payout: [1],
    plot_incentive: [1, 2, 3],
    plot_reports: [1],
    investment: [1, 2],
    audit_log: [1],
    notification: [1, 2],
};

export const accountantPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1],
    employee: [1],
    attandence: [1],
    holiday: [1],
    leave: [1],
    salary: [1, 2, 3],
    advance: [1, 2, 3, 4],
    voucher: [1, 2, 3, 4],
    employee_pay: [1, 2, 3, 4],
    seller_pay: [1, 2, 3, 4],
    broker_pay: [1, 2, 3, 4],
    cash_ledger: [1],
    bank_ledger: [1],
    fund_transfer: [1, 2],
    employee_ledger: [1],
    kisan_ledger: [1, 2, 3],
    broker_ledger: [1, 2, 3],
    associate_ledger: [1],
    partner_ledger: [1],
    branch_ledger: [1],
    ledger: [],
    ledger_entry: [1, 2, 3],
    weekly_off_ledger: [1],
    plot_purchase: [1],
    kisan_seller: [1],
    purchasers_master: [1],
    brokers_master: [1],
    plot_inventory: [],
    plot_booking: [1],
    investment_booking: [1],
    plot_collection: [1, 2],
    branch_partner: [],
    associate: [],
    partner: [],
    plot_sponsor: [],
    plot_customer: [1],
    plot_payout: [1, 2, 3],
    plot_incentive: [1, 2, 3],
    plot_reports: [1],
    investment: [1, 2],
    audit_log: [1],
    notification: [1, 2],
};

export const cashierPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1],
    employee: [1],
    attandence: [1],
    holiday: [1],
    leave: [1],
    salary: [],
    advance: [1, 2],
    voucher: [1, 2],
    cash_ledger: [1],
    fund_transfer: [1, 2],
    bank_ledger: [],
    employee_ledger: [],
    kisan_ledger: [],
    broker_ledger: [],
    associate_ledger: [],
    partner_ledger: [],
    branch_ledger: [],
    ledger: [],
    ledger_entry: [],
    weekly_off_ledger: [],
    plot_purchase: [],
    kisan_seller: [],
    plot_inventory: [],
    plot_booking: [1, 2],
    investment_booking: [1, 2],
    plot_collection: [1, 2],
    branch_partner: [],
    associate: [],
    partner: [],
    plot_sponsor: [],
    plot_customer: [1, 2, 3],
    plot_payout: [],
    plot_incentive: [],
    plot_reports: [],
    investment: [],
    audit_log: [],
    notification: [1],
};

export const hrPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1, 2, 3],
    employee: [1, 2, 3, 4],
    attandence: [1, 2, 3, 4],
    holiday: [1, 2, 3, 4],
    leave: [1, 2, 3, 4],
    salary: [1, 2, 3],
    advance: [1, 2, 3],
    voucher: [1],
    cash_ledger: [1],
    bank_ledger: [],
    fund_transfer: [],
    employee_ledger: [1],
    kisan_ledger: [],
    broker_ledger: [],
    associate_ledger: [],
    partner_ledger: [],
    branch_ledger: [],
    ledger: [],
    ledger_entry: [],
    weekly_off_ledger: [1, 2, 3, 4],
    plot_purchase: [],
    kisan_seller: [],
    plot_inventory: [],
    plot_booking: [],
    investment_booking: [],
    plot_collection: [],
    branch_partner: [],
    associate: [],
    partner: [],
    plot_sponsor: [],
    plot_customer: [],
    plot_payout: [],
    plot_incentive: [],
    plot_reports: [],
    investment: [],
    audit_log: [1],
    notification: [1, 2, 3],
};

export const salesPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1],
    employee: [1],
    attandence: [1],
    holiday: [1],
    leave: [1],
    salary: [],
    advance: [],
    voucher: [],
    cash_ledger: [1],
    bank_ledger: [],
    fund_transfer: [],
    employee_ledger: [],
    kisan_ledger: [],
    broker_ledger: [],
    associate_ledger: [],
    partner_ledger: [],
    branch_ledger: [],
    ledger: [],
    ledger_entry: [],
    weekly_off_ledger: [],
    plot_purchase: [1],
    kisan_seller: [1],
    purchasers_master: [1],
    brokers_master: [1],
    plot_inventory: [1],
    plot_booking: [1, 2, 3],
    investment_booking: [1, 2, 3],
    plot_collection: [1, 2],
    branch_partner: [1, 2],
    associate: [1, 2],
    partner: [1, 2],
    plot_sponsor: [1, 2],
    plot_customer: [1, 2, 3, 4],
    plot_payout: [],
    plot_incentive: [1],
    plot_reports: [1],
    investment: [],
    audit_log: [],
    notification: [1, 2],
};

export const auditorPermission = {
    commission_ledger_action: [],
    branch: [1],
    department: [1],
    employee: [1],
    attandence: [1],
    holiday: [1],
    leave: [1],
    salary: [1],
    advance: [1],
    voucher: [1],
    branch_ledger: [1],
    ledger: [1],
    ledger_entry: [1],
    weekly_off_ledger: [1],
    kisan_ledger: [1],
    broker_ledger: [1],
    plot_purchase: [1],
    kisan_seller: [1],
    purchasers_master: [1],
    brokers_master: [1],
    plot_inventory: [1],
    plot_booking: [1],
    investment_booking: [1],
    plot_collection: [1],
    branch_partner: [1],
    associate: [1],
    partner: [1],
    plot_sponsor: [1],
    plot_customer: [1],
    plot_payout: [1],
    plot_incentive: [1],
    plot_reports: [1],
    investment: [1],
    audit_log: [1],
    notification: [1],
};

export const getRoleBadgeStyle = (role) => {
    switch (String(role).toLowerCase()) {
        case 'admin':
            return 'bg-purple-50 text-purple-800 border-purple-200';
        case 'manager':
            return 'bg-sky-50 text-sky-800 border-sky-200';
        case 'accountant':
            return 'bg-amber-50 text-amber-800 border-amber-200';
        case 'cashier':
            return 'bg-emerald-50 text-emerald-800 border-emerald-200';
        case 'hr':
            return 'bg-teal-50 text-teal-800 border-teal-200';
        case 'sales':
            return 'bg-violet-50 text-violet-800 border-violet-200';
        case 'operator':
            return 'bg-indigo-50 text-indigo-800 border-indigo-200';
        case 'auditor':
            return 'bg-rose-50 text-rose-800 border-rose-200';
        case 'staff':
            return 'bg-blue-50 text-blue-800 border-blue-200';
        case 'other':
            return 'bg-cyan-50 text-cyan-800 border-cyan-200';
        default:
            return 'bg-slate-50 text-slate-700 border-slate-200';
    }
};

export const getRoleDisplayLabel = (role) => {
    switch (String(role).toLowerCase()) {
        case 'admin':
            return 'Admin';
        case 'manager':
            return 'Manager';
        case 'accountant':
            return 'Accountant';
        case 'cashier':
            return 'Cashier / Billing';
        case 'hr':
            return 'HR & Payroll';
        case 'sales':
            return 'Sales Coordinator';
        case 'operator':
            return 'System Operator';
        case 'auditor':
            return 'Internal Auditor';
        case 'staff':
            return 'Staff Executive';
        case 'other':
            return 'Custom Role';
        default:
            return role ? role.charAt(0).toUpperCase() + role.slice(1) : 'User';
    }
};

export const getPresetPermissions = (role) => {
    switch (String(role).toLowerCase()) {
        case 'admin':
            return { ...adminPermission };
        case 'manager':
            return { ...managerPermission };
        case 'accountant':
            return { ...accountantPermission };
        case 'cashier':
            return { ...cashierPermission };
        case 'hr':
            return { ...hrPermission };
        case 'sales':
            return { ...salesPermission };
        case 'auditor':
            return { ...auditorPermission };
        case 'operator':
        case 'staff':
        case 'other':
        default:
            return { ...managerPermission };
    }
};
