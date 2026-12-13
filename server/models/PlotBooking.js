const mongoose = require('mongoose');

const plotBookingSchema = new mongoose.Schema(
  {
    bookingNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    bookingDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PlotCustomer',
      required: true,
    },
    sponsorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
      index: true,
    },
    branchPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    plotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Plot',
      required: true,
    },
    plotIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Plot',
      },
    ],
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PlotProject',
      default: null,
      index: true,
    },
    projectName: {
      type: String,
      trim: true,
      default: '',
    },
    plotValue: {
      type: Number,
      required: true,
      min: 0,
    },
    scheme: {
      type: String,
      enum: ['FULL_PAYMENT', 'MONTHLY_INSTALLMENT'],
      required: true,
    },
    bookingAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    remainingAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ['HOLD', 'PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'REJECTED'],
      default: 'PENDING',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: {
      type: Date,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    rejectedAt: {
      type: Date,
    },
    rejectionReason: {
      type: String,
      default: '',
    },
    holdExpiryDate: {
      type: Date,
    },
    notes: {
      type: String,
      default: '',
    },
    discount: {
      type: Number,
      default: 0,
      min: 0,
    },
    payoutStatus: {
      type: String,
      enum: ['INACTIVE', 'ACTIVE', 'COMPLETED'],
      default: 'INACTIVE',
    },
    payoutStartDate: {
      type: Date,
    },
    payoutWeeklyAmount: {
      type: Number,
      default: 1200,
      min: 0,
    },
    payoutNextDueDate: {
      type: Date,
    },
    oneTimeMonths: {
      type: Number,
      default: 1,
      min: 1,
    },
    agreementNumber: {
      type: String,
      trim: true,
      default: '',
    },
    agreementDate: {
      type: Date,
      default: null,
    },
    // Tiered Rate & Commission Snapshots locked at booking time
    planName: {
      type: String,
      trim: true,
      default: '',
    },
    tenureMonths: {
      type: Number,
      default: 0,
      min: 0,
    },
    emiFrequency: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'],
      default: 'MONTHLY',
    },
    installmentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    basePlotRate: {
      type: Number,
      default: 1000,
      min: 0,
    },
    downpaymentRate: {
      type: Number,
      default: 500,
      min: 0,
    },
    emiRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    promoterCommissionPercent: {
      type: Number,
      min: 0,
    },
    developerCommissionPercent: {
      type: Number,
      min: 0,
    },
    bpCommissionPercent: {
      type: Number,
      min: 0,
    },
    branchCommissionPercent: {
      type: Number,
      min: 0,
    },
    // Locked Hierarchy Commission Snapshot at Booking Creation (Permanent Immutability)
    downpaymentPromoterCommissionPercent: {
      type: Number,
      min: 0,
    },
    emiPromoterCommissionPercent: {
      type: Number,
      min: 0,
    },
    downpaymentBpCommissionPercent: {
      type: Number,
      min: 0,
    },
    emiBpCommissionPercent: {
      type: Number,
      min: 0,
    },
    downpaymentBranchCommissionPercent: {
      type: Number,
      min: 0,
    },
    emiBranchCommissionPercent: {
      type: Number,
      min: 0,
    },
    rdMaturityPercent: {
      type: Number,
      default: 0,
    },
    fdMaturityPercent: {
      type: Number,
      default: 0,
    },
    annualInterestRate: {
      type: Number,
      default: 0,
    },
    downpaymentMonths: {
      type: Number,
      default: 3,
      min: 1,
    },
    downpaymentDays: {
      type: Number,
      default: 90,
      min: 1,
    },
    downpaymentAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    emiPrincipalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    emiMonthlyAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    downpaymentCalculationBase: {
      type: String,
      enum: ['AFTER_DISCOUNT', 'BEFORE_DISCOUNT', 'AFTER_DISCOUNT_EMI'],
      default: 'BEFORE_DISCOUNT',
    },
    // EMI Tenure Rate Adjustment
    emiTenureAdjustmentPercent: {
      type: Number,
      default: 0,
    },
    emiTenureAdjustmentAction: {
      type: String,
      enum: ['ADD', 'DEDUCT', 'NONE'],
      default: 'NONE',
    },
    emiTenureAdjustmentAmount: {
      type: Number,
      default: 0,
    },
    // Land Stock Sourcing (from one or multiple Kisan Agreements / Registry Deeds)
    landSourcing: [
      {
        sourceType: {
          type: String,
          enum: ['AGREEMENT', 'REGISTRY_DEED'],
          required: true,
        },
        agreementId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'KisanLandAgreement',
          required: true,
        },
        agreementNumber: { type: String, default: '' },
        deedId: { type: mongoose.Schema.Types.ObjectId, default: null },
        deedNumber: { type: String, default: '' },
        mauja: { type: String, default: '' },
        khataNumber: { type: String, default: '' },
        khesraNumber: { type: String, default: '' },
        allocatedSqFt: { type: Number, required: true, min: 0 },
        allocatedDismil: { type: Number, default: 0, min: 0 },
      },
    ],
    revisionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundStatus: {
      type: String,
      enum: ['NONE', 'REQUESTED', 'PROCESSED'],
      default: 'NONE',
    },
    refundSettlementType: {
      type: String,
      enum: ['INTEREST_RETURN', 'DEDUCTION_PENALTY', 'NONE'],
      default: 'NONE',
    },
    refundDeductionType: {
      type: String,
      enum: ['PERCENT', 'FLAT'],
      default: 'PERCENT',
    },
    refundDeductionPercent: {
      type: Number,
      default: 0,
    },
    refundInterestRate: {
      type: Number,
      default: 0,
    },
    refundInterestAmount: {
      type: Number,
      default: 0,
    },
    refundAmount: {
      type: Number,
      default: 0,
    },
    refundDeduction: {
      type: Number,
      default: 0,
    },
    refundDate: {
      type: Date,
      default: null,
    },
    refundNotes: {
      type: String,
      default: '',
    },
    refundVoucherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Voucher',
      default: null,
    },
    refundPayments: [
      {
        date: { type: Date, default: Date.now },
        amount: { type: Number, required: true },
        paymentMode: { type: String, default: 'CASH' },
        transactionReference: { type: String, default: '' },
        remarks: { type: String, default: '' },
        voucherId: { type: mongoose.Schema.Types.ObjectId, ref: 'Voucher', default: null },
        voucherNumber: { type: String, default: '' },
        paymentLedgerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ledger', default: null },
        paymentLedgerName: { type: String, default: '' },
        bankName: { type: String, default: '' },
        accountNumber: { type: String, default: '' },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    commissionReversed: {
      type: Boolean,
      default: false,
    },
    commissionReversalDate: {
      type: Date,
      default: null,
    },
    commissionReversalCount: {
      type: Number,
      default: 0,
    },
    commissionReversalAmount: {
      type: Number,
      default: 0,
    },
    appliedPremiumHeads: [
      {
        name: { type: String, required: true },
        extraPercent: { type: Number, required: true, default: 0 },
      },
    ],
    effectivePlotRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Bihar Post-Sale Legal Lifecycle: Registration (Kewala/Nibandhan)
    registration: {
      status: {
        type: String,
        enum: ['NOT_REGISTERED', 'IN_PROGRESS', 'REGISTERED'],
        default: 'NOT_REGISTERED',
      },
      deedNumber: { type: String, trim: true, uppercase: true, default: '' },
      deedDate: { type: Date, default: null },
      serialNumber: { type: String, trim: true, default: '' },
      bookNumber: { type: String, trim: true, default: '' },
      volumeNumber: { type: String, trim: true, default: '' },
      pageNumber: { type: String, trim: true, default: '' },
      registryOffice: { type: String, trim: true, default: '' },
      stampDuty: { type: Number, default: 0, min: 0 },
      registrationFee: { type: Number, default: 0, min: 0 },
      executantName: { type: String, trim: true, default: '' },
      claimantName: { type: String, trim: true, default: '' },
      deedDocumentUrl: { type: String, trim: true, default: '' },
      remarks: { type: String, default: '' },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    // Bihar Land Revenue: Online Mutation (Dakhil-Kharij / Bihar Bhumi)
    mutation: {
      status: {
        type: String,
        enum: ['NOT_APPLIED', 'APPLIED_PENDING', 'OBJECTION', 'MUTATED', 'REJECTED'],
        default: 'NOT_APPLIED',
      },
      caseNumber: { type: String, trim: true, uppercase: true, default: '' },
      appliedDate: { type: Date, default: null },
      mutatedDate: { type: Date, default: null },
      circleOffice: { type: String, trim: true, default: '' },
      halkaName: { type: String, trim: true, default: '' },
      thanaNumber: { type: String, trim: true, default: '' },
      khataNumber: { type: String, trim: true, default: '' },
      khesraNumber: { type: String, trim: true, default: '' },
      newJamabandiNumber: { type: String, trim: true, default: '' },
      bhagNumber: { type: String, trim: true, default: '' },
      pageNumber: { type: String, trim: true, default: '' },
      correctionSlipNo: { type: String, trim: true, default: '' },
      currentStage: { type: String, trim: true, default: '' },
      remarks: { type: String, default: '' },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    // Physical Possession & Actual Sold Land Position (Dakhal / Kabza & Chauhaddi)
    possession: {
      status: {
        type: String,
        enum: ['NOT_HANDED_OVER', 'DEMARCATION_DONE', 'HANDED_OVER'],
        default: 'NOT_HANDED_OVER',
      },
      possessionDate: { type: Date, default: null },
      boundaryStatus: {
        type: String,
        enum: ['NONE', 'PILLAR_DEMARCATION', 'FENCED', 'BOUNDARY_WALL'],
        default: 'NONE',
      },
      landNature: {
        type: String,
        enum: ['RESIDENTIAL', 'COMMERCIAL', 'AGRICULTURAL', 'MIXED'],
        default: 'RESIDENTIAL',
      },
      roadWidth: { type: String, trim: true, default: '' },
      siteLocation: { type: String, trim: true, default: '' },
      boundaries: {
        north: { type: String, trim: true, default: '' },
        south: { type: String, trim: true, default: '' },
        east: { type: String, trim: true, default: '' },
        west: { type: String, trim: true, default: '' },
      },
      mapLocationUrl: { type: String, trim: true, default: '' },
      remarks: { type: String, default: '' },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
  },
  {
    timestamps: true,
  }
);

plotBookingSchema.index({ customerId: 1 });
plotBookingSchema.index({ plotId: 1 });
plotBookingSchema.index({ status: 1 });
// Reports/list views sort by createdAt; without this index Mongo has to
// load and in-memory-sort the whole matching set as bookings accumulate.
plotBookingSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('PlotBooking', plotBookingSchema);
