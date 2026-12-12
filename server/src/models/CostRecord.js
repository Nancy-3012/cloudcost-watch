import mongoose from 'mongoose';

// One FOCUS row, keeping only the columns the app uses.
// Field comments name the FOCUS column each one comes from.
// Costs may be negative (credits, refunds) and very small, so there is no min and no rounding.
const costRecordSchema = new mongoose.Schema(
  {
    importId: { type: mongoose.Schema.Types.ObjectId, ref: 'Import', required: true },

    chargePeriodStart: { type: Date, required: true }, // ChargePeriodStart
    chargePeriodEnd: Date, // ChargePeriodEnd
    billingPeriodStart: Date, // BillingPeriodStart

    provider: { type: String, required: true, trim: true }, // ServiceProviderName or ProviderName
    subAccountId: String, // SubAccountId
    subAccountName: String, // SubAccountName
    serviceName: { type: String, required: true, trim: true }, // ServiceName
    serviceCategory: String, // ServiceCategory
    regionId: String, // RegionId
    resourceId: String, // ResourceId
    resourceName: String, // ResourceName
    skuId: String, // SkuId
    chargeCategory: { type: String, required: true }, // ChargeCategory

    effectiveCost: { type: Number, required: true }, // EffectiveCost
    billedCost: Number, // BilledCost
    listCost: Number, // ListCost
    currency: { type: String, required: true, uppercase: true, match: /^[A-Z]{3}$/ }, // BillingCurrency

    pricingQuantity: Number, // PricingQuantity
    pricingUnit: String, // PricingUnit

    tags: { type: Map, of: String }, // Tags (JSON object)
  },
  // Many rows per import: skip timestamps and the version key to keep documents small.
  { timestamps: false, versionKey: false },
);

// Summaries, daily series and anomaly detection filter by date and group by service.
costRecordSchema.index({ chargePeriodStart: 1, serviceName: 1 });
// Deleting an import removes its rows.
costRecordSchema.index({ importId: 1 });

export const CostRecord = mongoose.model('CostRecord', costRecordSchema);
