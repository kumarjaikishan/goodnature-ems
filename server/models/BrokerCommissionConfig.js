const mongoose = require('mongoose');

const brokerCommissionConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: 'DEFAULT',
      trim: true,
    },
    stages: [
      {
        stageNumber: { type: Number, required: true },
        stageName: { type: String, required: true, trim: true },
        commissionType: { type: String, enum: ['PERCENT', 'AMOUNT'], default: 'PERCENT' },
        value: { type: Number, default: 0, min: 0 },
      },
    ],
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BrokerCommissionConfig', brokerCommissionConfigSchema);
