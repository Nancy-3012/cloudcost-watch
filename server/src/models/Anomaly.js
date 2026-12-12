import mongoose from 'mongoose';

// A day on which one service's cost spiked above its rolling 14-day baseline.
// Read-only: anomalies are recomputed after each import, never edited by users.
const anomalySchema = new mongoose.Schema(
  {
    importId: { type: mongoose.Schema.Types.ObjectId, ref: 'Import', required: true },
    date: { type: Date, required: true }, // UTC day
    dimension: { type: String, required: true, default: 'serviceName' },
    key: { type: String, required: true }, // e.g. "Amazon S3"

    actualCost: { type: Number, required: true },
    median: { type: Number, required: true }, // baseline
    mad: { type: Number, required: true, min: 0 },
    robustZ: { type: Number, default: null }, // null when MAD = 0 (fallback rule)
    pctOverMedian: { type: Number, default: null }, // null when median = 0

    method: {
      type: String,
      enum: ['robust_z', 'pct_over_median', 'new_spend'],
      required: true,
    },
    severity: { type: String, enum: ['medium', 'high'], required: true },
  },
  { timestamps: true },
);

// One anomaly per day, dimension and key, so re-running detection upserts instead of duplicating.
anomalySchema.index({ date: 1, dimension: 1, key: 1 }, { unique: true });
// Deleting an import removes its anomalies.
anomalySchema.index({ importId: 1 });

export const Anomaly = mongoose.model('Anomaly', anomalySchema);
