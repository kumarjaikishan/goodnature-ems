const mongoose = require('mongoose');

const landBrokerSchema = new mongoose.Schema(
  {
    brokerId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, 'Broker name is required'],
      trim: true,
    },
    relation: {
      type: String,
      default: 'S/o',
      trim: true,
    },
    guardianName: {
      type: String,
      default: '',
      trim: true,
    },
    mobile: {
      type: String,
      default: '',
      trim: true,
    },
    email: {
      type: String,
      default: '',
      trim: true,
    },
    aadhaarNumber: {
      type: String,
      default: '',
      trim: true,
    },
    panNumber: {
      type: String,
      default: '',
      trim: true,
      uppercase: true,
    },
    address: {
      type: String,
      default: '',
      trim: true,
    },
    bankDetails: {
      bankName: { type: String, default: '', trim: true },
      accountNumber: { type: String, default: '', trim: true },
      ifscCode: { type: String, default: '', trim: true, uppercase: true },
      branch: { type: String, default: '', trim: true },
    },
    remarks: {
      type: String,
      default: '',
      trim: true,
    },
    ledgerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ledger',
      default: null,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isBlocked: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

landBrokerSchema.index({ name: 1 });
landBrokerSchema.index({ mobile: 1 });
landBrokerSchema.index({ aadhaarNumber: 1 });
landBrokerSchema.index({ panNumber: 1 });

module.exports = mongoose.model('LandBroker', landBrokerSchema);
