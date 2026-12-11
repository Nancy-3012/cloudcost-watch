# FOCUS sample: real column names

## Source and licence

- **File:** `focus-1.0-sample.csv`
- **Downloaded:** 2026-12-11 from
  https://raw.githubusercontent.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS-Sample-Data/main/FOCUS-1.0/focus_sample.csv
- **Spec version:** FOCUS 1.0 (per the source repository's README)
- **Licence:** Creative Commons Attribution 4.0 International (CC BY 4.0),
  http://creativecommons.org/licenses/by/4.0/
- **Credit:** sample data © FinOps Open Cost and Usage Specification (FOCUS) project,
  FinOps Foundation. It is unmodified and redistributed here as a test fixture.

## What the file contains

| Property | Value |
|---|---|
| Size | 755,423 bytes |
| Rows | 1 header row + **1,000 data rows** (the file ends with a newline) |
| Columns | **44** |
| `BillingCurrency` | **USD only** (all 1,000 rows) |
| `ProviderName` | AWS 942, Microsoft 51, Oracle 7 (no Google rows in this 1,000-row cut) |
| `ServiceProviderName` / `HostProviderName` | **Not present.** The file uses FOCUS 1.0 naming |
| Billing period | `BillingPeriodStart` 2024-09-01, `BillingPeriodEnd` 2024-10-01. No charge dates before September 2024 or after 2024-10-01 were found |

## Header, in file order

```
 1 AvailabilityZone            23 EffectiveCost
 2 BilledCost                  24 InvoiceIssuerName
 3 BillingAccountId            25 ListCost
 4 BillingAccountName          26 ListUnitPrice
 5 BillingCurrency             27 PricingCategory
 6 BillingPeriodEnd            28 PricingQuantity
 7 BillingPeriodStart          29 PricingUnit
 8 ChargeCategory              30 ProviderName
 9 ChargeClass                 31 PublisherName
10 ChargeDescription           32 RegionId
11 ChargeFrequency             33 RegionName
12 ChargePeriodEnd             34 ResourceId
13 ChargePeriodStart           35 ResourceName
14 CommitmentDiscountCategory  36 ResourceType
15 CommitmentDiscountId        37 ServiceCategory
16 CommitmentDiscountName      38 Id
17 CommitmentDiscountStatus    39 ServiceName
18 CommitmentDiscountType      40 SkuId
19 ConsumedQuantity            41 SkuPriceId
20 ConsumedUnit                42 SubAccountId
21 ContractedCost              43 SubAccountName
22 ContractedUnitPrice         44 Tags
```

## Required columns (planned) vs this header

The parser's planned required columns are all present:

| Column | In this file |
|---|---|
| `ChargePeriodStart` | yes |
| `ChargePeriodEnd` | yes |
| `ServiceName` | yes |
| `EffectiveCost` | yes |
| `BillingCurrency` | yes |
| `ChargeCategory` | yes |
| `ProviderName` (or `ServiceProviderName`) | yes |

The optional columns the CostRecord model uses are also all present:
- `BillingPeriodStart`
- `SubAccountId`, `SubAccountName`
- `ServiceCategory`
- `RegionId`
- `ResourceId`, `ResourceName`
- `SkuId`
- `BilledCost`, `ListCost`
- `PricingQuantity`, `PricingUnit`
- `Tags`

**No change to the planned column list is needed.**

## Things the parser must handle (seen in this file)

- **Missing values come in two forms:**
  - an unquoted literal `NULL` (AWS and Microsoft rows);
  - an empty string `""` (Oracle rows).
  - Both mean "no value".
- **Dates** look like `2024-09-18 22:00:00`: a space instead of `T`, and **no time zone**. Treat them as UTC.
- **Granularity varies by provider:**
  - AWS and Oracle rows are **hourly** (ChargePeriodEnd − ChargePeriodStart = 1 h).
  - Microsoft rows are **daily**.
  - Costs must be summed per UTC day before comparison and anomaly detection.
- **Numbers are sometimes quoted.** For example `ListUnitPrice` is `"0.0000004"` and `AvailabilityZone` holds `"0.087"` on Microsoft rows. Parse with `Number()` on the string, and do not rely on CSV type casting.
- **Negative costs occur** (Microsoft rows 1000–1001, e.g. `EffectiveCost = -0.000026`), so negative values must not be rejected.
- **`EffectiveCost` can be 0 while `BilledCost` is above 0** (e.g. data row 1). This is expected for amortized or covered usage.
- **Very small values** (around 1e-8) are common, so do not round on import.
- **`Tags`** is a JSON object in a quoted string with doubled quotes (`{""env"": ""prod""}`), or `NULL`.
- **Inconsistent casing between providers:**
  - `ChargeFrequency` is `Usage-Based` from AWS and Microsoft but `Usage-based` from Oracle.
  - Compare category values case-insensitively.
- **`Id`** is a numeric column in this file. The app does not use it.

## Consequence for later tasks

- This real sample covers only one billing month (September 2024) with 1,000 sparse hourly and daily rows.
- That is good for parser tests, but too thin to demonstrate period comparison or a 14-day anomaly window.
- The synthetic `focus-sample.csv` (about 60 days, one planted spike) is still needed for those, as the plan says.
