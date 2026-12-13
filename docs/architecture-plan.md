# CloudCost Watch: architecture plan (MERN), revision 2

## Context

The repo has only `README.md` and `.gitignore`. CloudCost Watch imports a FOCUS-format cloud billing CSV and does three things with it:
1. explains why cost changed between two periods,
2. flags anomalies,
3. projects month-end spend against budgets.

This plan sets the structure, the layers, the packages and the data model. The goal is that one person can understand and explain all of it in 3 days, so every choice below picks the simpler option.

**Defaults (unchanged from revision 1):**
- Single user, no login.
- One currency per import.
- `EffectiveCost` is the cost metric.
- Plain JavaScript (ES modules).
- Separate `package.json` files for `server/` and `client/`.
- Node 20+ with `node --watch`.
- Vitest on both sides.

## Decisions (revision 2, from the user's review)

1. **Anomaly detection uses a rolling median and MAD** (a robust z-score with threshold 3.5), not mean and standard deviation.
   - When MAD is 0, it falls back to a percent-over-median rule.
   - The $10 dollar floor stays.
   - Why: one spike inflates the mean and standard deviation of the window it sits in and hides the spikes after it. The median and MAD barely move.
2. **New harness, `server/scripts/anomaly-harness.js`.** It builds seeded random series, injects 1.5×, 2× and 3× spikes, and prints precision and recall for each threshold. A unit test runs it with a fixed seed.
3. **Anomalies are read-only.** The `status` field, the acknowledge/dismiss workflow and `PATCH /api/anomalies/:id` are removed.
4. **The first task downloads a real FOCUS sample** and records its actual column names before the parser is written.
   - The parser accepts both `ProviderName` (FOCUS 1.0/1.1) and `ServiceProviderName` (FOCUS 1.2+).
   - The import fails with a clear list of the required columns that are missing.
5. **The client stays at five pages**, and the small components are merged: 8 components become 4.

## 1. Folder structure

```
cloudcost-watch/
├── README.md
├── .gitignore
├── server/
│   ├── package.json            # scripts: dev, start, test, harness
│   ├── .env.example            # PORT, MONGODB_URI, MAX_UPLOAD_MB
│   ├── vitest.config.js
│   ├── scripts/
│   │   └── anomaly-harness.js  # seeded precision/recall harness (see §2)
│   ├── src/
│   │   ├── server.js           # connect DB, app.listen()
│   │   ├── app.js              # builds the Express app (no listen, so tests can import it)
│   │   ├── config/
│   │   │   ├── env.js
│   │   │   └── db.js
│   │   ├── routes/
│   │   │   ├── index.js        # mounts everything under /api
│   │   │   ├── imports.routes.js
│   │   │   ├── costs.routes.js
│   │   │   ├── anomalies.routes.js
│   │   │   └── budgets.routes.js
│   │   ├── controllers/
│   │   │   ├── imports.controller.js
│   │   │   ├── costs.controller.js
│   │   │   ├── anomalies.controller.js
│   │   │   └── budgets.controller.js
│   │   ├── services/
│   │   │   ├── focusColumns.js          # required/optional columns + aliases (from task 1)
│   │   │   ├── focusParser.service.js   # header check, row -> CostRecord shape
│   │   │   ├── import.service.js        # stream parse, batch insert, run anomaly detection
│   │   │   ├── costQuery.service.js     # Mongo aggregations
│   │   │   ├── comparison.service.js    # pure
│   │   │   ├── anomaly.service.js       # pure detectAnomalies() + saveAnomalies()
│   │   │   └── forecast.service.js      # pure
│   │   ├── models/
│   │   │   ├── Import.js
│   │   │   ├── CostRecord.js
│   │   │   ├── Budget.js
│   │   │   └── Anomaly.js
│   │   ├── middleware/
│   │   │   ├── upload.js
│   │   │   ├── validate.js
│   │   │   ├── notFound.js
│   │   │   └── errorHandler.js
│   │   └── utils/
│   │       ├── asyncHandler.js
│   │       ├── httpError.js
│   │       ├── dates.js
│   │       ├── stats.js        # median, MAD
│   │       └── random.js       # seeded PRNG (mulberry32) + normal(), no dependency
│   └── tests/
│       ├── setup.js            # mongodb-memory-server
│       ├── fixtures/
│       │   ├── FOCUS-COLUMNS.md        # real header recorded in task 1, plus source and licence
│       │   ├── focus-1.0-sample.csv    # downloaded real sample (1,000 rows)
│       │   ├── focus-1.2-style.csv     # tiny hand-made file using ServiceProviderName
│       │   ├── focus-missing-cols.csv  # header lacks required columns
│       │   └── focus-sample.csv        # small synthetic ~60 days, one planted spike
│       ├── unit/
│       │   ├── focusParser.test.js
│       │   ├── comparison.test.js
│       │   ├── anomaly.test.js
│       │   ├── anomalyHarness.test.js
│       │   └── forecast.test.js
│       └── integration/
│           ├── imports.api.test.js
│           ├── costs.api.test.js
│           └── budgets.api.test.js
└── client/
    ├── package.json
    ├── index.html
    ├── vite.config.js          # react plugin, /api proxy -> http://localhost:5000, vitest jsdom
    └── src/
        ├── main.jsx
        ├── App.jsx             # router
        ├── api.js              # fetch wrapper + useApi hook (one file)
        ├── format.js           # currency, %, dates
        ├── pages/
        │   ├── ImportPage.jsx      # upload form + past imports (DataTable)
        │   ├── OverviewPage.jsx    # trend chart + top services
        │   ├── ComparePage.jsx     # two periods -> change drivers (DataTable)
        │   ├── AnomaliesPage.jsx   # read-only list with filters (DataTable)
        │   └── BudgetsPage.jsx     # budget form + projection bars
        ├── components/
        │   ├── Layout.jsx          # nav + page shell
        │   ├── PeriodPicker.jsx    # used by Overview and Compare
        │   ├── CostChart.jsx       # line (trend) or bar (drivers, budget projection) via a prop
        │   └── DataTable.jsx       # generic sortable table used on four pages
        ├── styles.css
        └── __tests__/
            ├── DataTable.test.jsx
            └── ComparePage.test.jsx
```

## 2. Server layers

Every request goes **route → middleware → controller → service → model**:

| Layer | Job | Must not |
|---|---|---|
| routes | Map a URL and method to a controller, and attach middleware | contain logic |
| middleware | Upload, input validation, 404, error JSON | know cost logic |
| controllers | Read `req`, call services, shape `res` | query Mongo directly |
| services | Business rules and aggregations | touch `req` or `res` |
| models | Schemas and indexes | contain business logic |
| tests | Unit tests for the pure services and the harness, API tests with supertest | use a real DB |

`comparison`, `anomaly` (its `detectAnomalies`) and `forecast` are pure functions over arrays of numbers. That is what makes the harness and the unit tests possible without a database.

### API

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Liveness check |
| `POST /api/imports` (multipart `file`) | Parse, store, detect anomalies, return the Import summary. Returns **400** with `{ error, missing: [...], found: [...] }` if required columns are absent, before any row is stored |
| `GET /api/imports`, `GET /api/imports/:id`, `DELETE /api/imports/:id` | List, view, or delete with cascade to CostRecords and Anomalies |
| `GET /api/costs/summary?from&to&groupBy` | Total, daily series and top-N |
| `GET /api/costs/compare?baseFrom&baseTo&curFrom&curTo&groupBy` | Change drivers |
| `GET /api/anomalies?from&to&key&severity` | **Read-only** list. No PATCH |
| `GET/POST /api/budgets`, `PUT/DELETE /api/budgets/:id` | Budget CRUD |
| `GET /api/budgets/forecast?month=YYYY-MM` | Month-end projection for each budget |

### FOCUS columns and parser (task 1 feeds this)

- **Task 1** downloads the FinOps Foundation's real 1,000-row FOCUS 1.0 sample (`FOCUS-1.0/focus_sample.csv` from the FOCUS-Sample-Data repo) to `tests/fixtures/focus-1.0-sample.csv`.
  - It records its exact header (44 columns) in `FOCUS-COLUMNS.md`, with the source URL, the licence, the providers it contains and the distinct `BillingCurrency` values.
  - A preliminary check during planning found that it uses `ProviderName`, not `ServiceProviderName`.
- **`focusColumns.js`** is the one place that maps FOCUS names to model fields:
  - Required: `ChargePeriodStart`, `ChargePeriodEnd`, `ServiceName`, `EffectiveCost`, `BillingCurrency`, `ChargeCategory`, and the **provider** (`ServiceProviderName` **or** `ProviderName`; if both exist, `ServiceProviderName` wins).
  - Everything else in the CostRecord table is optional and stored when present.
  - This list is confirmed against the real header in task 1 and adjusted there if needed.
- **Header check:**
  - Header names are trimmed and a UTF-8 BOM is stripped.
  - Matching is case-insensitive.
  - Missing required columns produce one error that names every missing column. For the provider, it says "ProviderName or ServiceProviderName".
- **Row check:** bad dates and non-numeric costs go to `Import.rowErrors` (line number and reason), and the import continues.

### The three algorithms

**1. Why cost changed** (`comparison.service`), unchanged:
- Delta per group, tagged `new`, `removed`, `increased` or `decreased`, sorted by `|delta|`.
- A volume/rate split where `pricingQuantity` exists: volume = `(q₂ − q₁) × p₁`, rate = `(p₂ − p₁) × q₂`.
- A daily-average comparison for periods of unequal length.

**2. Anomalies** (`anomaly.service`), revised:
- **Input:** each service's daily cost series. Each day is compared with the **previous 14 days** (a rolling window).
  - Days with fewer than 7 prior points are skipped, because there is no baseline yet.
- **Statistics:** `median` and `MAD = median(|xᵢ − median|)` of the window, both in `utils/stats.js`.
- **Rule A, when MAD > 0 (robust z-score):**
  - `robustZ = 0.6745 × (x − median) / MAD`.
  - Flag the day when `robustZ > 3.5` **and** `x − median > $10`.
- **Rule B, when MAD = 0 (flat baseline):**
  - With `median > 0`: flag when `(x − median) / median > 50%` **and** `x − median > $10`.
  - With `median = 0`: flag when `x > $10`, which is new spend on a service that cost nothing.
- **Only upward spikes are flagged**, because a drop in cost is not an alert here.
- **Severity:** `high` when `x ≥ 2 × median` (or `median = 0`), otherwise `medium`. One rule works for both methods.
- **Options:** the threshold (3.5), the window (14), the minimum history (7), the fallback percent (50%) and the dollar floor ($10) are arguments with defaults, so the harness can sweep the threshold.
- **Storage:** results are upserted by the unique `(date, dimension, key)`, so re-running is idempotent.

**Harness** (`scripts/anomaly-harness.js`):
- Exports `runHarness({ seed, thresholds })` and prints a table when run directly: `npm run harness -- --seed 42`.
- **Data, with no new dependency** (`utils/random.js`: mulberry32 plus Box–Muller):
  - 20 series × 120 days. Each has a baseline drawn uniformly from $20–$500 and Gaussian noise with a standard deviation of 10% of the baseline.
  - 3 of the 20 series are perfectly flat, so they exercise Rule B.
- **Spikes:**
  - About 5% of days after day 14 get a spike, with the 1.5×, 2× and 3× multipliers assigned in equal numbers.
  - Spikes are allowed to fall inside later windows. This is deliberate, because robustness to contaminated windows is what the median/MAD change is meant to buy.
- **Thresholds swept:** `[2.5, 3, 3.5, 4, 5]`. For each it reports TP, FP, FN, precision, recall, and **recall per multiplier** (1.5×, 2×, 3×).
- **It calls the same `detectAnomalies`** the app uses, so it measures the production code.

`tests/unit/anomalyHarness.test.js` runs it with `seed = 42` and asserts:
- two runs produce identical output (determinism);
- every precision and recall is in [0, 1];
- recall does not increase as the threshold rises;
- at 3.5, recall for 3× spikes is ≥ 0.95 and overall precision is ≥ 0.8.

The exact figures from the first run are pasted into the README. If a floor fails, I report it to you rather than quietly moving the floor.

**3. Month-end forecast** (`forecast.service`), unchanged:
- `projected = MTD + avgDaily(last 7) × daysRemaining`.
- The status is one of:
  - `ok`, below `alertThresholdPct` of the budget;
  - `at_risk`, from that threshold up to 100%;
  - `over`, above 100%.

## 3. npm packages

### server

| Package | Why |
|---|---|
| `express` | HTTP server and routing |
| `mongoose` | Schemas, validation, aggregation |
| `multer` | Multipart CSV upload with a size limit and a type filter |
| `csv-parse` | Streaming CSV parsing that handles quoted commas |
| `zod` | Request validation with clear 400s |
| `dotenv` | `.env` in development |
| `cors` | Lets the browser call the API from another origin (only needed if the proxy is skipped) |
| `helmet` | Security headers |
| `morgan` | Request logs |

**dev:**

| Package | Why |
|---|---|
| `vitest` | Test runner |
| `supertest` | API tests without starting a port |
| `mongodb-memory-server` | In-memory MongoDB for tests |

The harness needs **no new packages**: the seeded PRNG is about 10 lines in `utils/random.js`.

### client

| Package | Why |
|---|---|
| `react`, `react-dom` | UI |
| `react-router-dom` | Five pages |
| `recharts` | Line and bar charts |

**dev:**

| Package | Why |
|---|---|
| `vite`, `@vitejs/plugin-react` | Dev server and build |
| `vitest`, `jsdom` | Component tests |
| `@testing-library/react`, `@testing-library/jest-dom` | Assert on what the user sees |

## 4. Mongoose models

### `Import`

| Field | Type | Notes |
|---|---|---|
| `fileName` | String, required | |
| `status` | `processing \| completed \| failed` | |
| `rowCount` | Number | |
| `rejectedCount` | Number | |
| `rowErrors` | [{ `line`, `message` }] | First 100 |
| `focusVersionHint` | String | `"1.2+"` if `ServiceProviderName` is present, otherwise `"1.0/1.1"` |
| `provider` | String | |
| `currency` | String | |
| `periodStart`, `periodEnd` | Date | |
| `totalEffectiveCost` | Number | |
| timestamps | | |

### `CostRecord`

The fields are the same as in revision 1. `provider` is filled from `ServiceProviderName` or `ProviderName`.

| Field | FOCUS column | Type |
|---|---|---|
| `importId` | — | ObjectId → Import, indexed |
| `chargePeriodStart` / `chargePeriodEnd` | ChargePeriodStart / End | Date (start required) |
| `billingPeriodStart` | BillingPeriodStart | Date |
| `provider` | ServiceProviderName ∨ ProviderName | String, required |
| `subAccountId` / `subAccountName` | SubAccountId / Name | String |
| `serviceName` | ServiceName | String, required |
| `serviceCategory` | ServiceCategory | String |
| `regionId` | RegionId | String |
| `resourceId` / `resourceName` | ResourceId / Name | String |
| `skuId` | SkuId | String |
| `chargeCategory` | ChargeCategory | String, required |
| `effectiveCost` | EffectiveCost | Number, required |
| `billedCost` / `listCost` | BilledCost / ListCost | Number |
| `currency` | BillingCurrency | String, required |
| `pricingQuantity` / `pricingUnit` | PricingQuantity / Unit | Number / String |
| `tags` | Tags (JSON) | Map of String |

Indexes: `{ chargePeriodStart: 1, serviceName: 1 }` and `{ importId: 1 }`.

### `Budget`

The fields are unchanged:
- `name`
- `scopeType` (`total | service | subAccount`)
- `scopeValue`
- `amount`
- `currency`
- `alertThresholdPct` (default 80)
- timestamps

### `Anomaly` (read-only, no status)

| Field | Type | Notes |
|---|---|---|
| `importId` | ObjectId → Import | |
| `date` | Date | UTC day |
| `dimension` | String | `serviceName` |
| `key` | String | |
| `actualCost` | Number | |
| `median` | Number | Baseline |
| `mad` | Number | |
| `robustZ` | Number or null | null when Rule B was used |
| `pctOverMedian` | Number or null | null when the median is 0 |
| `method` | `robust_z \| pct_over_median \| new_spend` | Which rule fired |
| `severity` | `medium \| high` | |
| timestamps | | |

Unique index: `{ date: 1, dimension: 1, key: 1 }`.

## Suggested 3-day order

1. **Day 1:** download the FOCUS sample and record its columns, then scaffold the server, add the models, and build the parser and import endpoint.
2. **Day 2:** summary and compare, then anomaly detection with the harness, then budgets and forecast.
3. **Day 3:** client scaffold, then the five pages, then the README.

## Risks / out of scope

- **The real sample may mix currencies or providers.** It covers AWS, Google, Microsoft and Oracle. If task 1 finds more than one `BillingCurrency`, the "one currency per import" rule would reject it. I will stop and ask you then rather than change the rule myself.
- **The real sample's licence** is recorded in `FOCUS-COLUMNS.md`. If it does not allow redistribution, the CSV stays out of git (it goes in `.gitignore` and the README gives the download command).
- **The harness's synthetic data is not real billing data.** It shows how the rule behaves on noise and spikes, not how it behaves on your bills.
- **Out of scope:** auth, multiple currencies, multiple tenants, anomaly triage, deduplicating re-imports, seasonality, and files of many GB.

## Verification

- `curl -fsSL -o server/tests/fixtures/focus-1.0-sample.csv https://raw.githubusercontent.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS-Sample-Data/main/FOCUS-1.0/focus_sample.csv` (task 1).
- `npm --prefix server test` runs the parser tests on all four fixtures (including the missing-column error message and the `ServiceProviderName` alias), the comparison, anomaly (Rule A, Rule B, new spend, dollar floor) and forecast unit tests, the seeded harness test, and the API tests.
- `npm --prefix server run harness -- --seed 42` prints the precision/recall table.
- `npm --prefix client test` and `npm --prefix client run build`.

By hand, three checks:
- Import the real sample through the UI and confirm the row count matches.
- Import `focus-missing-cols.csv` and confirm the error names the missing columns.
- Confirm the planted spike in `focus-sample.csv` appears on the Anomalies page.
