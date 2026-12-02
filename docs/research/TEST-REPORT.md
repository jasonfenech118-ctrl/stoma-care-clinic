# Test report — Holistic Summary (Release 1) and research platform (Release 2)

Branch `holistic-summary-concise-review` (PR #267), build 2026.12.02-964,
2 December 2026. Every test uses **synthetic data only** (made-up people,
`example.test` addresses, IDs such as `9100001T`). No real patient record,
screenshot or log was used, and no data was sent to an outside service.

Results below are from this branch after merging the live `main` (builds
962–963). GitHub Actions results for the final commit are listed in the pull
request.

## Summary

| Suite | Command | Result |
|---|---|---|
| Research database: migration (applied twice), role checks, import, review, revisions, append-only audit, relationships, grounded theory, export suppression, Power BI role, analysis dataset, rollback | `PGHOST=… ./research/run-sql-tests.sh` (PostgreSQL 16) | **12 / 12 groups pass** |
| Earlier SQL drafts and security test | `research-db-tests.yml` (CI) | pass |
| Extraction and validation | `node --test research/research.test.mjs` | **12 / 12** |
| Statistics library against published values | `node --test research/analytics.test.mjs` | **17 / 17** |
| Clinical Intelligence on a seeded synthetic cohort | `node --test research/intelligence.test.mjs` | **7 / 7** |
| Research workspace in the full app, desktop 1300 px and phone 390 px | `node research/research-workspace.test.mjs` | **126 / 126 assertions** |
| Holistic summary Release 1 (evidence classes, oncology, situation, letter, copy, refresh) | `node research/holistic-release1.test.mjs` | **31 / 31** |
| Holistic summary in the full app, desktop + phone, patient switching | `node research/holistic-app.test.mjs` | **28 / 28** |
| Holistic browser integration (earlier suite) | `node research/holistic-browser.test.mjs` | pass |
| Patient dashboard regression | `node tools/tests/patient-dashboard.test.cjs` | pass |
| Stoma Roster 2027 preview (merged from main) | `node tests/workspace-2027/run.cjs` | **34 / 34** |
| Spelling (merged from main) | `node --test tools/tests/proofread.test.cjs` · `node tools/tests/proofread-clinical-spelling.browser.cjs` | **9 / 9** · **8 / 8** |
| Inline scripts parse | `new Function()` on every inline `<script>` of `index.html` | pass |

## What the key suites prove

**Database (PostgreSQL 16 with a Supabase shim: roles `anon` / `authenticated`, `auth.uid()` from the session claim)**
1. RLS on every table, no grants to `anon` / `authenticated`, functions not executable by `anon`.
2. Non-members and signed-out callers are refused; base tables unreadable.
3. Import refuses a source record of another patient and future-dated events; duplicates are dropped by a server-derived key.
4. Review: a "mention" cannot be verified; future dates refused; rationale required; revisions kept; audit and decisions cannot be updated or deleted.
5. Roles: analysts cannot review or see sources; reviewers cannot export; cells under 5 are not released.
6. A cell of exactly 5 verified subjects is released.
7. Relationships: same subject only; causal / contributing links need verified ends.
8. Grounded theory: versioned codes (accepting a suggestion records a revision), AI-origin suggestions stay suggestions, identifiers refused, negative cases, sampling, propositions with evidence.
9. Administrator: full audit log, audited membership changes, cannot lock self out.
10. Power BI role: verified, pseudonymised, suppressed; no base tables, no patients.
11. Analysis dataset: verified only, no mentions, relative days and follow-up correct, age band and sex, no identifier columns, every read audited; progress / relationship / member lists by role.
12. Rollback removes every research object and leaves clinical tables.

**Statistics library** — reference values: Wilson 5/10 = 0.2366–0.7634; Poisson rate 10/1000 → 0.48–1.84 per 100; Kaplan–Meier on Gehan's 6-MP data (0.857, 0.807, 0.753, 0.690, 0.627, 0.538, 0.448; median 23); log-rank 6-MP vs placebo χ² = 16.79; Fisher exact (0.4857, 0.0350); OR 2.25 (0.99–5.09); Spearman 0.821; Benjamini–Hochberg; logistic regression recovers planted effects and refuses thin data and separation; k-means separation and refusal; sequence support threshold; p-chart special cause and runs; robust outliers; secondary cell suppression; predictive gate closed.

**Research workspace (full app)** — non-members and a database without the platform show no 🔬; reviewer: on-device extraction, send, live evidence with highlight (not stored), mention cannot be verified, revision 1, history, relationship proposal and review, Escape closes and clears, another account signing in closes it and hides the button; qualitative: identifier refused, excerpts, codes, coding, labelled automated suggestions, accept, constant comparison, categories and axial links, memo, negative case, sampling, proposition with evidence, codebook CSV with formula-like cells neutralised; analyst: tabs by role, grounded theory read-only, denominator, inactive predictive analytics, q-values and hypotheses labelled, survival chart, no subject codes on the dashboard, export only cells ≥ 5; administrator: all areas, dataset reads in the audit trail, members, cannot remove own access; no page errors and no sideways scroll at 390 px in every role.

## Not covered (stated, not hidden)
- The SQL has **not** been run on Supabase itself (by design — no change to the live database without approval). It is tested on PostgreSQL 16 with a shim of the Supabase pieces it uses; run the post-deployment checks in `DEPLOYMENT.md` on a Supabase staging branch first.
- Browser tests drive the workspace against an in-memory stand-in for the `research_*` functions (`research/research-fake-rpc.js`) that mirrors their role checks; the real functions are covered by the SQL suite.
- Screen-reader testing with a real assistive technology was not performed; keyboard operation (tabs, buttons, Escape), focus outlines, labels and ARIA roles were checked in code and by the tests.
- Accuracy of extraction on real records cannot be measured without real data; see `VALIDATION-FINDINGS.md`.
