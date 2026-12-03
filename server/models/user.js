const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken')

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    registeredName: {
        type: String,
    },
    branchIds: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Branch'
    }],
    assignedEmployeeIds: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'employee'
    }],
    employeeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'employee'
    },
    email: {
        type: String,
        unique: true,
        sparse: true
    },
    password: {
        type: String,
        required: true,
    },
    role: {
        type: String,
        enum: ['developer', 'superadmin', 'admin', 'manager', 'accountant', 'cashier', 'operator', 'hr', 'sales', 'auditor', 'staff', 'other', 'employee', 'grant', 'demo', 'customer', 'sponsor', 'agent', 'broker'],
        required: true,
    },
    landBrokerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'LandBroker',
        default: null,
    },
    brokerCode: {
        type: String,
        trim: true,
        uppercase: true,
        sparse: true,
    },
    profileImage: {
        type: String,
    },
    permissions: {
        type: Map,
        of: [Number],
        default: {}
    },
    temptoken: {
        type: String,
    },
    temptokenExpiry: {
        type: Date,
    },
    AllPermissionNames: {
        type: [String],
        default: []
    },
    subscription: {
        plan: {
            type: String,
            enum: ["FREE", "STARTUP", "PRO", "ENTERPRISE"],
            default: "FREE"
        },

        isActive: {
            type: Boolean,
            default: false
        },

        expiresAt: Date
    },
    // Plot Customer & Sponsor fields
    sponsorCode: { type: String, unique: true, sparse: true, index: true },
    customerCode: { type: String, unique: true, sparse: true, index: true },
    isBranchPartner: { type: Boolean, default: false },
    ledgerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ledger' },
    isBlocked: { type: Boolean, default: false },
    mobile: { type: String, default: '' },
    sponsorId: { type: mongoose.Schema.Types.ObjectId, ref: 'user' },
    address: { type: String, default: '' },
    currentAddress: { type: String, default: '' },
    permanentAddress: { type: String, default: '' },
    sameAsCurrentAddress: { type: Boolean, default: false },
    dob: { type: String, default: '' },
    occupation: { type: String, default: '' },
    panCard: { type: String, default: '' },
    aadhaarCard: { type: String, default: '' },
    gender: { type: String, default: 'Male' },
    age: { type: Number },
    relationType: { type: String, default: 'Son of' },
    fatherOrHusbandName: { type: String, default: '' },
    nomineeName: { type: String, default: '' },
    nomineeRelation: { type: String, default: '' },
    nomineeAge: { type: Number },
    commissionRate: { type: Number, default: 0 },
    // Bank Details
    accountHolderName: { type: String, default: '' },
    bankName: { type: String, default: '' },
    bankBranch: { type: String, default: '' },
    accountNumber: { type: String, default: '' },
    ifscCode: { type: String, default: '' },
    photo: { type: String, default: '' },
    signature: { type: String, default: '' },
    // Granular Bank & Financial Permissions
    bankPermissions: {
        accessScope: {
            type: String,
            enum: ['all', 'selected', 'none'],
            default: 'all'
        },
        allowedBankIds: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Ledger'
        }],
        allowReceipts: {
            type: Boolean,
            default: true
        },
        allowPayments: {
            type: Boolean,
            default: true
        }
    },
    // Granular Cash Drawer & Transfer Permissions
    cashPermissions: {
        accessScope: {
            type: String,
            enum: ['all', 'selected', 'none'],
            default: 'all'
        },
        allowedCashLedgerIds: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Ledger'
        }]
    },
    // Plot & Investment Collections & Transactions Visibility Authority
    plotTransactionScope: {
        type: String,
        enum: ['both', 'cash_only', 'bank_only', 'none'],
        default: 'both'
    }
}, { timestamps: true });

userSchema.index({ companyId: 1, role: 1, isBlocked: 1 });
userSchema.index({ branchIds: 1 });
userSchema.index({ role: 1, sponsorId: 1 });

// secure the password
userSchema.pre("save", async function (next) {
    const user = this;
    if (!user.isModified("password")) {
        return next();
    }
    try {
        const saltRound = await bcrypt.genSalt(10);
        const hash_password = await bcrypt.hash(user.password, saltRound);
        user.password = hash_password;
    } catch (error) {
        console.log(error);
        next(error);
    }
})

userSchema.methods.generateToken = async function () {
    try {
        return jwt.sign({
            userId: this._id.toString(),
            email: this.email,
            isAdmin: this.isadmin
        },
            process.env.jwt_token,
            {
                expiresIn: "30d",
            }
        );
    } catch (error) {
        console.error(error);
    }
};


userSchema.methods.checkpassword = async function (pass) {
    try {
        return await bcrypt.compare(pass, this.password);
    } catch (error) {
        console.error(error);
    }
};

const user = mongoose.models.user || mongoose.model("user", userSchema);

// Register 'User' (capital-U) as an alias of the same model instance so that
// all Mongoose schemas using ref: 'User' for .populate() continue to work.
if (!mongoose.models.User) {
    mongoose.models.User = user;
}

module.exports = user;