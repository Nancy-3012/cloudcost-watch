# CloudCost Watch
 
## 1. Project name and description
 
**CloudCost Watch** is a MERN app (MongoDB, Express, React with Vite, Node) for cloud billing data in the
[FOCUS](https://focus.finops.org/) format. You import a FOCUS CSV, and the app:
 
- explains **why cost changed** between two periods, service by service, splitting a change into "used more"
  and "price went up" where the file has pricing quantities;
- flags **anomalies**: days when a service cost noticeably more than its recent usual level;
- **projects month-end spend** against monthly budgets.
 
It runs locally for a single user. There is no login and no hosted version.
 
### Quick start
 
Requires Node.js 20+ and MongoDB running locally (details in [Setup](#5-setup)).
 
```sh
git clone https://github.com/Nancy-3012/cloudcost-watch.git
cd cloudcost-watch
npm --prefix server install && npm --prefix client install
cp server/.env.example server/.env
npm --prefix server run dev      # terminal 1: API on http://localhost:5001
npm --prefix client run dev      # terminal 2: app on http://localhost:5173
```
 
Open http://localhost:5173, go to **Import**, and upload `server/tests/fixtures/focus-sample.csv`
(synthetic demo data). Not hosted: the app runs locally.

A short demo video is linked in [Screenshots](#7-screenshots).
 
## 2. Features
 
- **Import (FOCUS CSV)**
  - Accepts FOCUS 1.0/1.1 files (`ProviderName`) and FOCUS 1.2+ files (`ServiceProviderName`).
  - Header names match regardless of case, spacing and a byte-order mark.
  - If required columns are missing, the import is rejected before anything is stored, and the error names
    every missing column.
  - Rows with a bad required value are skipped and listed by line number. Bad optional values are dropped.
  - `NULL` and empty strings both mean "no value". Dates without a time zone are read as UTC. Negative and very
    small costs are kept.
  - A file that mixes currencies, has broken CSV or has no valid rows is rolled back and kept as a failed import.
  - Past imports can be listed and deleted. Deleting removes the import's cost rows and anomalies.
- **Overview**
  - Total and average-per-day cost, a daily cost chart, and the top 10 groups with the rest as "Other".
  - Grouping by service, service category, account, region, charge category or provider.
  - The default period is the last 30 days of imported data. Bills are historical, so periods count back from
    the latest imported day, not today.
- **Compare**
  - Two periods side by side. The default is last month against this month so far.
  - A plain-language summary, a bar chart of the change per group (red for increases, blue for decreases), and
    a "What drove the change" table.
  - The table shows each group's status (new, removed, increased, decreased, unchanged), money and percent
    change, daily averages, and the usage-versus-price split.
  - When the periods differ in length, a note points to the daily averages.
- **Anomalies** (read-only)
  - Detection runs automatically after each import. It uses a rolling 14-day median and MAD (a robust z-score
    with threshold 3.5), falls back to a percent-over-median rule when MAD is 0, and has a $10 floor.
  - Rows can be filtered by date, service and severity. Each shows severity as a word and the rule that
    flagged it.
- **Budgets**
  - Monthly budgets for all costs, one service or one account, with an alert threshold (default 80%).
  - The month-end projection is spend so far plus the average of the last 7 days for each remaining day.
  - Status is shown as **On track**, **At risk**, **Over budget** or **No data**, with a chart of projected
    spend as a percentage of budget.
- **Currencies**
  - Costs in different currencies are never added together. If a date range contains more than one currency,
    the API returns a 400 listing them and the page offers a currency picker.
- **Anomaly harness**
  - A seeded script that measures detection precision and recall on simulated data (see [Testing](#10-testing)).
 
## 3. Technologies
 
| Area | Packages (versions as declared in `package.json`) |
|---|---|
| Server | Node ≥ 20, Express ^5.1, Mongoose ^9.13, multer ^2.0 (upload), csv-parse ^7.0, zod ^4.6 (validation), helmet, cors, morgan, dotenv |
| Server tests | Vitest ^3, Supertest ^7, mongodb-memory-server ^10 (in-memory MongoDB) |
| Client | React ^19.1, React Router ^7.6, Recharts ^3.0, Vite ^6.3 |
| Client tests | Vitest ^3.2, jsdom ^26, Testing Library (React ^16.3, DOM ^10.4, jest-dom ^6.6) |
| Database | MongoDB |
 
Two `package.json` files (`server/` and `client/`), plain JavaScript (ES modules), no TypeScript, no UI kit,
no external fonts or images.
 
## 4. Architecture
 
```
cloudcost-watch/
├── server/
│   ├── src/
│   │   ├── server.js, app.js       # start-up / the Express app (app has no listen, for tests)
│   │   ├── config/                 # env.js (PORT, MONGODB_URI, MAX_UPLOAD_MB), db.js
│   │   ├── routes/                 # imports, costs, anomalies, budgets (+ /api/health in index.js)
│   │   ├── controllers/            # read req, call services, send res
│   │   ├── services/               # all business logic
│   │   ├── models/                 # Import, CostRecord, Budget, Anomaly
│   │   ├── middleware/             # upload (CSV only, size limit), validate (zod), notFound, errorHandler
│   │   └── utils/                  # dates, stats (median/MAD), random (seeded PRNG), round, httpError
│   ├── scripts/anomaly-harness.js
│   └── tests/                      # unit/, integration/, fixtures/
└── client/
    └── src/
        ├── App.jsx, main.jsx, api.js (fetch wrapper + useApi hook), format.js, styles.css
        ├── components/             # Layout, PeriodPicker, CostChart, DataTable
        └── pages/                  # Overview, Compare, Anomalies, Budgets, Import
```
 
**Request flow:** route → middleware → controller → service → model. Controllers never query MongoDB
directly. The maths lives in pure functions with no database access, so it is unit-tested directly:
 
- `comparison.service.js`: deltas, statuses, the volume/rate split (`volume = (q₂ − q₁) × p₁`,
  `rate = (p₂ − p₁) × q₂`) and daily averages.
- `anomaly.service.js` → `detectAnomalies()`: median/MAD rules. The harness calls this same function.
- `forecast.service.js`: month-end projection and status.
 
`costQuery.service.js` and `budget.service.js` run the MongoDB aggregations that feed these functions.
 
**API** (all under `/api`):
 
| Method & path | Purpose |
|---|---|
| `GET /health` | Liveness and database state |
| `POST /imports` (multipart `file`) | Import a FOCUS CSV; the response includes `anomalies: { detected }` |
| `GET /imports`, `GET /imports/:id`, `DELETE /imports/:id` | List, view, delete (cascades) |
| `GET /costs/summary?from&to&groupBy&top&currency` | Total, daily series, top groups |
| `GET /costs/compare?baseFrom&baseTo&curFrom&curTo&groupBy&top&currency` | Change drivers |
| `GET /anomalies?from&to&key&severity&limit` | Read-only list |
| `GET /budgets`, `POST /budgets`, `PUT /budgets/:id`, `DELETE /budgets/:id` | Budget CRUD |
| `GET /budgets/forecast?month=YYYY-MM[&asOf=YYYY-MM-DD]` | Month-end projection per budget |
 
**Data model:**
 
- **Import**: file name, status, row and rejected counts, the first 100 row errors, provider, currency,
  period, total, and a FOCUS version hint.
- **CostRecord**: one FOCUS row, keeping the columns the app uses. It is indexed on
  `chargePeriodStart + serviceName` and on `importId`.
- **Budget**: name, scope, amount, currency and alert threshold.
- **Anomaly**: date, service, actual cost, median, MAD, robust z-score, percent over median, rule and severity.
  It has a unique index on `(date, dimension, key)`, so re-running detection never duplicates.
 
## 5. Setup
 
**Requirements:** Node.js 20 or newer, npm, and MongoDB.
 
1. **Install and start MongoDB.** On macOS with Homebrew:
   ```sh
   brew tap mongodb/brew
   brew install mongodb-community
   brew services start mongodb-community
   ```
   On other systems, follow the official guide: <https://www.mongodb.com/docs/manual/installation/>.
   The app expects MongoDB at `mongodb://127.0.0.1:27017` by default. The tests do **not** need it; they use
   an in-memory MongoDB (the first server test run downloads a MongoDB binary, so it needs internet access).
 
2. **Install dependencies** for both parts:
   ```sh
   npm --prefix server install
   npm --prefix client install
   ```
 
3. **Create the server environment file** by copying the example:
   ```sh
   cp server/.env.example server/.env
   ```
   It contains:
   ```
   PORT=5001
   MONGODB_URI=mongodb://127.0.0.1:27017/cloudcost-watch
   MAX_UPLOAD_MB=50
   ```
 
**Ports:**
 
- The API listens on **5001**.
- The Vite dev server listens on **5173** and forwards `/api` requests to `http://localhost:5001`
  (see `client/vite.config.js`).
 
> **macOS note on port 5000:** on recent macOS versions, AirPlay Receiver listens on port 5000, which is why
> the API uses 5001. To use a different port, change `PORT` in `server/.env` and the proxy target in
> `client/vite.config.js` together.
 
## 6. Run instructions
 
In two terminals:
 
```sh
# Terminal 1: API on http://localhost:5001 (restarts on file changes)
npm --prefix server run dev
 
# Terminal 2: web app on http://localhost:5173
npm --prefix client run dev
```
 
Open <http://localhost:5173>, go to **Import**, and upload a FOCUS CSV. Two files in
`server/tests/fixtures/` work well:
 
- `focus-sample.csv`: **synthetic** data, 60 days (1 Aug – 29 Sep 2024), 4 services, 240 rows. It is built to
  show each feature:
  - an EC2 price rise of 5% on 1 September;
  - one planted EC2 spike on 20 September, which is the single anomaly the app finds;
  - S3 growing every day;
  - a perfectly flat RDS line;
  - Lambda under the $10 floor.
- `focus-1.0-sample.csv`: a **real** anonymised FOCUS 1.0 sample of 1,000 rows (AWS, Microsoft, Oracle;
  September 2024; USD). See [Data and licence credit](#12-data-and-licence-credit).
 
Other commands:
 
```sh
npm --prefix server start                       # API without file watching
npm --prefix server test                        # server tests
npm --prefix server run harness -- --seed 42    # anomaly harness (also: --thresholds 3,3.5  --json)
npm --prefix client test                        # client tests
npm --prefix client run build                   # production build into client/dist
```
 
## 7. Screenshots
 
Demo data: the synthetic `focus-sample.csv` (see Run instructions).
 
**Overview** (1 Aug – 29 Sep 2024; the EC2 spike is visible just before 20 Sep)
 
![Overview](docs/screenshots/01-overview.png)
 
**Compare** (August vs September, grouped by service)
 
![Compare](docs/screenshots/02-compare.png)
 
**Anomalies** (the planted EC2 spike on 20 Sep 2024)
 
![Anomalies](docs/screenshots/03-anomalies.png)
 
**Budgets** (an $8,000 total budget, projected at risk)
 
![Budgets](docs/screenshots/04-budgets.png)
 
**Import** (past imports list after uploading `focus-sample.csv`)
 
![Import](docs/screenshots/05-import.png)

**Short demo video (95 seconds, captions, no audio):** https://drive.google.com/file/d/1zq7pvTzkfR1rDRel2UQhX82I7muN9V3I/view?usp=sharing
 
## 8. AI development experience with Code0
 
Full log of the Code0 activity: [CODE0_LOG.md](CODE0_LOG.md). Architecture plan:
[docs/architecture-plan.md](docs/architecture-plan.md).
 
**Other AI use.** Besides Code0, I used Claude (claude.ai chat) to choose the project idea, for step-by-step
guidance, to review Code0's output, for the design-guidance prompt I gave Code0 for the restyle, and for first
drafts of parts of this README and CODE0_LOG.md, which I then checked and edited. Code0 wrote the application
code. The restyle and the polish pass were extra prompts, not among the 14 plan tasks.
 
This project was planned and built with **Code0 (CodeZero)**, an AI coding agent running inside VS Code and
powered by Claude. This is how the work went:
 
- **Plan first, then approval.**
  - Code0 wrote an architecture plan: folder structure, server layers, packages, Mongoose models, and a task
    tree of 14 tasks over three days.
  - Code0 made no changes until the plan was approved in the Code0 panel.
- **The plan was revised before approval.** The revised plan included these five changes:
  1. median/MAD anomaly detection instead of mean and standard deviation;
  2. a seeded precision/recall harness;
  3. read-only anomalies;
  4. downloading a real FOCUS sample before writing the parser;
  5. a smaller client.
- **One task at a time, with evidence.**
  - Each task was started from the panel and marked complete only with the command output as evidence, for
    example "115 of 115 tests passed".
  - After approval, Code0 could run only the five commands listed in the plan: the sample download, the server
    tests, the harness, the client tests and the client build.
- **What the developer did by hand.**
  - Ran `npm install` for both parts. The plan's command list did not include it, so Code0 stopped and asked.
  - Upgraded `csv-parse`, `mongoose` and `zod` to newer major versions, and moved the API to port 5001.
  - Commits. Seven commits carry a `Co-authored-by: Code-Zero` line, so Code0 made those. I made the rest from
    my own terminal. I told Code0 not to commit, but it still committed some tasks, and I did not rewrite the
    history.
- **Problems found and fixed along the way:**
  - Two expected values in a new anomaly unit test were corrected after re-checking the arithmetic.
  - The `useApi` hook reported "not loading" for one render when its URL first appeared, so a table rendered
    empty before its data arrived. A failing Budgets test exposed this, and it was fixed in the hook.
  - `Intl` printed "Sept" instead of "Sep" on the developer's machine, so dates now use a fixed list of month
    names.
  - A test setup returned a spy from `beforeEach`, which Vitest treats as a cleanup function. The tests passed
    but printed jsdom errors, and this was fixed.
  - Mongoose 9 deprecated `validateSync()`, so the model tests switched to `validate()`.
  - Pluralization slips ("1 days", "1 anomalies") were found in a polish pass and fixed with a small shared
    helper.
 
**My reflection.** Code0 saved me time on the repetitive parts: the parser, the models, the page layouts and
the test files. My own job was checking its work. I ran the tests and the app, recalculated the numbers by hand,
and did the things it could not do, like installing packages and changing the port. It also did things I had not
asked for, such as committing on its own, so I told it not to. Next time I would give it smaller tasks and write
the expected test values myself first.
 
## 9. Code0 tasks (3 to 5)
 
Five of the 14 Code0 tasks, with what was asked and the evidence Code0 gave when it completed each one.
 
**1. Download real FOCUS sample and record columns**
- *Asked:* fetch a real FOCUS dataset and record its actual column names before the parser exists.
- *Done:*
  - Downloaded `focus_sample.csv` from the FinOps Foundation repository.
  - Recorded its 44-column header, licence, providers and currencies in `server/tests/fixtures/FOCUS-COLUMNS.md`.
  - Listed the parsing quirks it found: `NULL` vs `""`, dates without a time zone, hourly and daily rows,
    quoted numbers and negative costs.
- *Evidence:* 1,000 data rows, all USD; AWS 942, Microsoft 51, Oracle 7; uses `ProviderName`, not
  `ServiceProviderName`.
- *What I verified myself:* I opened the downloaded file and checked the row count (1,000) and the column names in FOCUS-COLUMNS.md.
 
**2. FOCUS CSV import**
- *Asked:* parser and import endpoint that accept `ProviderName` and `ServiceProviderName` and report missing
  required columns clearly.
- *Done:* `focusColumns.js`, the parser, the import service with batch inserts and rollback, the
  `/api/imports` routes, and four fixtures.
- *Evidence:*
  - The real sample imports 1,000 rows with 0 rejected. The synthetic sample imports 240 rows totalling
    $14,289.55.
  - A missing-columns file returns 400 naming `ServiceName`, `EffectiveCost` and
    `ProviderName or ServiceProviderName`, and nothing is stored.
- *What I verified myself:* I imported focus-sample.csv in the browser and checked that the row count (240) and total ($14,289.55) matched my own calculation.
 
**3. Anomaly harness**
- *Asked:* a seeded random series with 1.5×, 2× and 3× spikes, printing precision and recall per threshold,
  plus a unit test with a fixed seed.
- *Done:* `server/scripts/anomaly-harness.js`, `utils/random.js` (mulberry32) and
  `tests/unit/anomalyHarness.test.js`. The harness calls the app's own `detectAnomalies()`.
- *Evidence:* at threshold 3.5, precision is 86.9% and recall for 3× spikes is 100%. The full table is in
  [Testing](#10-testing).
- *What I verified myself:* I ran the harness myself with seed 42 and checked that its table matched the one in this README.
 
**4. Budgets and month-end forecast**
- *Asked:* budget CRUD and a month-end projection against budgets.
- *Done:* the budget routes, `budget.service.js`, the pure `forecast.service.js`, and
  `/api/budgets/forecast`.
- *Evidence:* on the synthetic data for September (as of 29 Sep):
  - a $7,000 total budget projects $7,566.24 → **over**;
  - a $4,000 EC2 budget projects $3,374.10 (84.35%) → **at risk**;
  - a $3,000 S3 budget projects $1,880.50 → **ok**;
  - an $8,000 total budget for September: $7,315.75 spent so far + $250.49 × 1 remaining day = $7,566.24
    projected, which is 94.6% of the budget, so the status is At risk.
- *What I verified myself:* I checked the Budgets numbers by hand: 7,315.75 + 250.49 = 7,566.24, and 7,566.24 / 8,000 = 94.6%.
 
**5. Anomalies and Budgets pages**
- *Asked:* a read-only Anomalies list with filters, and a budget form with projection bars.
- *Done:* the two pages, wired into the router, with severity and status shown as words and not only colours.
- *Evidence:* 8 new client tests. The first run failed 2 tests: one exposed the `useApi` loading bug (fixed in
  `api.js`), and one was a test that jsdom's form validation blocked (the test was corrected).
- *What I verified myself:* I clicked through every page. My own test run found the "Sept" date bug, which Code0 then fixed.
 
## 10. Testing
 
Results as of the latest run in this repository:
 
| Command | Result |
|---|---|
| `npm --prefix server test` | 12 files, **115 / 115 passed** (6 unit files, 6 integration files against an in-memory MongoDB) |
| `npm --prefix client test` | 5 files, **47 / 47 passed** (jsdom, Testing Library, API mocked with a stubbed `fetch`) |
| `npm --prefix client run build` | Builds successfully; Vite warns that the JS bundle is over 500 kB (see limitations) |
 
**What the tests cover:**
 
- **Server:**
  - the FOCUS parser (aliases, headers, dates, `NULL` handling);
  - imports of the real, 1.2-style, missing-columns and synthetic files, plus rollback cases;
  - the cost summary and comparison, with expected values worked out by hand from the synthetic file;
  - each anomaly rule and its edges;
  - the harness;
  - budget CRUD and forecast boundaries.
- **Client:** the shared components, the API wrapper and hook, the formatters, and each of the five pages.
 
**Anomaly harness: simulated data, seed 42.** The data is 20 simulated services over 120 days, 3 of them
perfectly flat, with Gaussian noise of 10% of each baseline. 100 spikes are injected after day 14. Output of
`npm --prefix server run harness -- --seed 42`, copied exactly:
 
```
Anomaly harness: seed 42, 20 series x 120 days (3 flat), 100 spikes (34 at 1.5x, 33 at 2x, 33 at 3x)
 
threshold   TP   FP   FN  precision  recall  recall@1.5x   recall@2x   recall@3x
      2.5   94   60    6      61.0%   94.0%       82.4%      100.0%      100.0%
        3   93   26    7      78.2%   93.0%       79.4%      100.0%      100.0%
      3.5   86   13   14      86.9%   86.0%       58.8%      100.0%      100.0%
        4   82    6   18      93.2%   82.0%       47.1%      100.0%      100.0%
        5   77    1   23      98.7%   77.0%       32.4%      100.0%      100.0%
```
 
The app uses threshold 3.5. Doubled and tripled days are always caught; 1.5× spikes are where it loses recall.
These figures describe behaviour on simulated data, not on real bills.
 
## 11. Known limitations
 
**Scope**
- Single user, local only: no authentication, no multi-tenancy, no hosting.
- One currency per import. Ranges that span currencies need a currency to be chosen.
- Re-importing the same file adds its rows again. Delete the earlier import first.
- Uploads are held in memory and capped at `MAX_UPLOAD_MB` (default 50). Very large files are out of scope.
 
**Anomaly detection**
- It is per service only, and the $10 floor is a fixed amount whatever the currency.
- Anomaly records store no currency, so the Anomalies page always shows amounts with a `$` sign. For the same
  reason, the unique index `(date, dimension, key)` has no currency: the same service name in two currencies on
  one day could collide.
- If a later import changes a service's history, anomalies found earlier that no longer qualify are not
  removed until their import is deleted.
- In the harness, only 58.8% of 1.5× spikes are caught at the default threshold.
 
**Forecast**
- The month-end forecast is linear (the 7-day average) and ignores seasonality.
- "As of" defaults to the last day with data in that month, not today.
 
**Data**
- The real FOCUS sample covers only September 2024. Comparison and 14-day anomaly windows are demonstrated
  with the synthetic file.
 
**Dependencies**
- `npm audit --omit=dev` reports 0 vulnerabilities in runtime dependencies, for both the server and the client.
  A plain `npm install` still reports vulnerabilities in dev-only test and build tooling (server: 6, client: 3,
  some rated critical). I did not run `audit fix --force`, because it forces major-version upgrades of that tooling.
 
**Client**
- No dark mode.
- The chart colours come from a reference palette documented as colour-blind-validated. The palette checker
  itself was not run for this project, and no colour-blind user testing was done.
- The client bundle is about 760 kB (226 kB gzipped). Vite warns about chunks over 500 kB; the charts are not
  code-split.
- Some messages still use "rows" and "days" with a count of 1 (for example "Imported 1 rows").
 
## 12. Data and licence credit
 
- **`server/tests/fixtures/focus-1.0-sample.csv`** is an unmodified copy of `FOCUS-1.0/focus_sample.csv`
  from the FinOps Foundation's **FOCUS-Sample-Data** repository
  (<https://github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS-Sample-Data>).
  - © FinOps Open Cost and Usage Specification (FOCUS) project, FinOps Foundation.
  - Licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**,
    <http://creativecommons.org/licenses/by/4.0/>.
  - Its columns and quirks are documented in `server/tests/fixtures/FOCUS-COLUMNS.md`.
- **`server/tests/fixtures/focus-sample.csv`**, **`focus-1.2-style.csv`** and **`focus-missing-cols.csv`**
  are **synthetic** files written for this project's tests and demos. They are not real billing data.
- FOCUS is a specification of the FinOps Foundation. This project is not affiliated with or endorsed by it.
 