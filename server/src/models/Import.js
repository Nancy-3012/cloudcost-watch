import mongoose from 'mongoose';

export const MAX_ROW_ERRORS = 100;

const rowErrorSchema = new mongoose.Schema(
  {
    line: { type: Number, required: true },
    message: { type: String, required: true },
  },
  { _id: false },
);

// One uploaded CSV file and what happened to it.
const importSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['processing', 'completed', 'failed'],
      default: 'processing',
    },
    rowCount: { type: Number, default: 0, min: 0 },
    rejectedCount: { type: Number, default: 0, min: 0 },
    rowErrors: {
      type: [rowErrorSchema],
      default: [],
      validate: {
        validator: (v) => v.length <= MAX_ROW_ERRORS,
        message: `rowErrors keeps at most ${MAX_ROW_ERRORS} entries`,
      },
    },
    // "1.2+" when the file has ServiceProviderName, otherwise "1.0/1.1".
    focusVersionHint: { type: String, enum: ['1.0/1.1', '1.2+'] },
    provider: { type: String, trim: true },
    currency: { type: String, uppercase: true, match: /^[A-Z]{3}$/ },
    periodStart: Date,
    periodEnd: Date,
    totalEffectiveCost: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export const Import = mongoose.model('Import', importSchema);
