// The one place that maps FOCUS column names to CostRecord fields.
// Checked against the real FOCUS 1.0 sample header: see tests/fixtures/FOCUS-COLUMNS.md.

// The provider column was renamed in FOCUS 1.2. The first one present wins.
export const PROVIDER_COLUMNS = ['ServiceProviderName', 'ProviderName'];

// Columns that must be in the header (besides one provider column).
export const REQUIRED_COLUMNS = [
  'ChargePeriodStart',
  'ChargePeriodEnd',
  'ServiceName',
  'EffectiveCost',
  'BillingCurrency',
  'ChargeCategory',
];

// CostRecord field -> FOCUS column and how to read it.
// `required: true` means a row without a value is rejected.
export const FIELDS = {
  chargePeriodStart: { column: 'ChargePeriodStart', type: 'date', required: true },
  chargePeriodEnd: { column: 'ChargePeriodEnd', type: 'date' },
  billingPeriodStart: { column: 'BillingPeriodStart', type: 'date' },
  subAccountId: { column: 'SubAccountId', type: 'string' },
  subAccountName: { column: 'SubAccountName', type: 'string' },
  serviceName: { column: 'ServiceName', type: 'string', required: true },
  serviceCategory: { column: 'ServiceCategory', type: 'string' },
  regionId: { column: 'RegionId', type: 'string' },
  resourceId: { column: 'ResourceId', type: 'string' },
  resourceName: { column: 'ResourceName', type: 'string' },
  skuId: { column: 'SkuId', type: 'string' },
  chargeCategory: { column: 'ChargeCategory', type: 'string', required: true },
  effectiveCost: { column: 'EffectiveCost', type: 'number', required: true },
  billedCost: { column: 'BilledCost', type: 'number' },
  listCost: { column: 'ListCost', type: 'number' },
  currency: { column: 'BillingCurrency', type: 'currency', required: true },
  pricingQuantity: { column: 'PricingQuantity', type: 'number' },
  pricingUnit: { column: 'PricingUnit', type: 'string' },
  tags: { column: 'Tags', type: 'tags' },
};
