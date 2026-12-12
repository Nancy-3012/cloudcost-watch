import mongoose from 'mongoose';

// A recurring monthly budget for everything, one service, or one sub-account.
const budgetSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    scopeType: {
      type: String,
      enum: ['total', 'service', 'subAccount'],
      required: true,
      default: 'total',
    },
    // The service name or sub-account name; not used when scopeType is "total".
    // The required check reads the document, so update budgets with load-then-save
    // rather than findByIdAndUpdate.
    scopeValue: {
      type: String,
      trim: true,
      required: [
        function scopeValueRequired() {
          return this.scopeType !== 'total';
        },
        'scopeValue is required unless scopeType is "total"',
      ],
    },
    amount: {
      type: Number,
      required: true,
      validate: { validator: (v) => v > 0, message: 'amount must be greater than 0' },
    },
    currency: { type: String, uppercase: true, match: /^[A-Z]{3}$/, default: 'USD' },
    // Projected spend at or above this percentage of amount is "at_risk".
    alertThresholdPct: { type: Number, default: 80, min: 1, max: 100 },
  },
  { timestamps: true },
);

export const Budget = mongoose.model('Budget', budgetSchema);
