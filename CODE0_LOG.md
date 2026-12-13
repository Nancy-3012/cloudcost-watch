# Code0 development log

A factual log of how Code0 (CodeZero, running inside VS Code) was used on this project. Commits made by
Code0 list "Code-Zero" as co-author. Commit messages equal the task names.

## 1. Architecture plan
- Code0 wrote a plan (folder structure, server layers, packages, Mongoose models, 14 tasks). A copy is in
  [docs/architecture-plan.md](docs/architecture-plan.md).
- The plan was revised before approval. The revised plan included: median/MAD anomaly detection, a seeded
  precision/recall harness, read-only anomalies, a real FOCUS sample before the parser, and a smaller client.
- Code0 only ran the commands listed in the approved plan.

## 2. Tasks, in order
1. **Real FOCUS sample and columns.** Downloaded the FinOps Foundation sample and recorded its 44 columns and quirks.
2. **Server scaffold.** Code0 could not run the tests itself (`vitest: command not found`), so I ran
   `npm install` and the tests myself.
3. **Models, FOCUS import, cost summary and compare, anomalies, harness, budgets and forecast.** Built task by
   task, each finished with test output as evidence (115 server tests at the end).
4. **Client scaffold, shared components, Import and Overview, Compare, Anomalies and Budgets pages.** 47 client
   tests at the end.
5. **Restyle.** I asked for design guidance, turned it into a prompt, and gave it to Code0 to apply to the client.
6. **Polish pass.** Fixed "1 days" and "1 anomalies" with a small `plural()` helper.

## 3. Problems found and how they were resolved
| Problem | Found by | Fix |
|---|---|---|
| `npm audit` showed 4 runtime vulnerabilities on the server | me, running `npm audit --omit=dev` | upgraded csv-parse, zod and mongoose; 0 runtime vulnerabilities remain |
| `formatDate` printed "Sept" instead of "Sep" | my own client test run | Code0 replaced `Intl` month names with a fixed list; test unchanged |
| API returned 403 on port 5000 | me, using curl and lsof | macOS AirPlay Receiver uses port 5000, so the API moved to 5001 |
| `useApi` reported "not loading" for one render when its URL changed | Code0's own failing Budgets test | fixed in `client/src/api.js` |
| A budget test used amount 0, blocked by jsdom form validation | Code0's own test run | test changed to amount 5 |

## 4. What I did myself
- Ran every install and the audit fixes.
- Set up MongoDB with Homebrew and created `server/.env`.
- Ran the app in the browser and checked numbers: the synthetic file totals $14,289.55 and the Budgets
  projection is $7,315.75 + $250.49 = $7,566.24 (94.6% of $8,000).
- Told Code0 not to commit. It still committed some tasks. Commits with a Co-authored-by: Code-Zero line are Code0's, and the others are mine.

## 5. Other AI use
I also used Claude (claude.ai chat) for choosing the idea, step-by-step guidance, reviewing Code0's output, the
design-guidance prompt used for the restyle, and first drafts of parts of this log and the README, which I
checked and edited.

## 6. Limits of this log
It lists the main steps, not every command. The git history and `.code0/tasks/` hold the full task records.