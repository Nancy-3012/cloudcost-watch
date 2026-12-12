# Plan only (no code yet) for CloudCost Watch, a MERN app (MongoDB, Express, React+Vite, Node) that imports a FOCUS-format cloud billing CSV, explains why cost changed between two periods, flags anomalies, and projects month-end spend against budgets. Deliver: 1) folder structure with server/ and client/, 2) server layers: routes, controllers, services, models, middleware, tests, 3) npm packages per side and why, 4) Mongoose models with fields. Keep it small enough for one person to understand and explain in 3 days.

Plan: `6b1ba3edcefa7ecc436643e0`
Repositories: nancy-3012/cloudcost-watch

## Tasks

- [x] Download real FOCUS sample and record columns
- [x] Scaffold server
- [x] Mongoose models
- [x] FOCUS CSV import
- [x] Cost summary and period comparison
- [x] Anomaly detection (median/MAD)
- [x] Anomaly harness
- [x] Budgets and month-end forecast
- [x] Scaffold client
- [x] Shared components
- [x] Import and Overview pages
- [ ] Compare page
- [ ] Anomalies and Budgets pages
- [ ] README

---

Written by code0 when the plan was approved. The plan itself lives outside this
repository — see `~/.code0/plans/` — because a plan can span repositories and is
not a source file. This note is the thread back to it.
