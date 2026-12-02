# Stoma Roster research platform (Release 2)

Branch `holistic-summary-concise-review` · pull request #267 · build 2026.12.02-964.
Status: **implemented and tested on synthetic data; not deployed.** The
database migration has not been run on the live Supabase project, and the
branch is not merged. Both need Jason's approval (see `DEPLOYMENT.md`).

## Parts

| Part | Files | Tested by |
|---|---|---|
| Database: schema `stoma_research`, 22 tables, 16 role-checked functions, append-only audit, Power BI views, rollback | `sql/research-platform.sql`, `sql/research-platform-rollback.sql` | `research/run-sql-tests.sh` (PostgreSQL 16; 11 groups + rollback) |
| Extraction and validation of candidate findings (pure, on the device) | `research/pipeline.mjs`, `extract-history.mjs`, `extract-clinical.mjs`, `validate-candidates.mjs` | `research/research.test.mjs` (12) |
| Statistics library | `research/analytics.mjs` | `research/analytics.test.mjs` (17, published reference values) |
| Clinical Intelligence (dashboard logic) | `research/intelligence.mjs` | `research/intelligence.test.mjs` (7, seeded synthetic cohort) |
| Research workspace in the app (🔬) | `assets/research-workspace.js`, `.css`, hook in `index.html` | `research/research-workspace.test.mjs` (126 assertions, desktop + phone) |
| Power BI / Dataverse | `stoma_research_bi` views | SQL PASS 10, `docs/research/power-bi.md` |

## How data flows

1. A **reviewer** opens a patient's record, then 🔬 → *Find candidates*. The
   extractor runs in the browser on that patient's records and produces
   *candidates* (all `unverified`). Nothing leaves the device until *Send*.
2. `research_submit_candidates` re-checks on the server that every source record
   exists and belongs to that patient, derives the duplicate key itself, creates
   (or reuses) a random subject for the patient in that study, and stores the
   candidate with a **pointer** to its source (table, id, version, rule) — no
   copy of the note.
3. The reviewer reads the evidence **live** from the source record (normal
   clinical access rules apply), then verifies / rejects / marks uncertain with a
   rationale. Each decision is a new revision; nothing is overwritten. A
   "…_mention" can never be verified.
4. **Analysts** receive only verified, pseudonymised findings
   (`research_analysis_dataset`: research code, age band, sex, code, month, days
   from the subject's index event, follow-up days). Every read is audited.
5. **Power BI** reads the `stoma_research_bi` views (same rules, plus small-cell
   suppression).
6. **Qualitative researchers** work on pseudonymised excerpts they enter
   themselves (the database refuses ID-card, e-mail and phone patterns).

## Security model (summary)

- Schema `stoma_research` is not exposed through the Supabase API; every table
  has row-level security with no policies and no grants (deny by default).
- The app calls `public.research_*` only: `SECURITY DEFINER`, `search_path = ''`,
  actor from `auth.uid()` (never a parameter), active study role checked on every
  call; `anon` cannot execute them.
- Roles: reviewer (queue, evidence pointer, decisions), analyst (dataset,
  aggregates, read-only grounded theory), qualitative (grounded theory),
  administrator (everything + audit + membership). Administrators cannot remove
  their own access.
- Audit trail, review decisions and relationship decisions refuse UPDATE,
  DELETE and TRUNCATE (trigger).
- The browser never stores research data: closing the workspace, signing out or
  another account signing in clears it.

## Governance rules built in

- Extracted associations are candidates; a causal or contributing relationship
  can be verified only when both findings are verified.
- Automated grounded-theory suggestions are stored as `ai_suggestion` /
  `suggested`, labelled "Automated suggestion — needs researcher verification",
  and count for nothing until a researcher accepts them. They are generated on
  the device from recurring wording; **no outside AI service is used**.
- Predictive and prescriptive analytics are **off**: the gate needs study
  authorisation (`study.predictive_models_authorised`), external or temporal
  validation (AUC ≥ 0.70, calibration slope 0.8–1.2) and ≥ 10 events per
  predictor; prescriptive output additionally needs prospective evaluation and
  clinical sign-off, so it is never produced.
- Statistical reporting: denominators shown, 95% intervals (Wilson, Poisson,
  log-log KM), Benjamini–Hochberg q-values for every family of tests,
  complete-case handling stated, counts of 1–4 withheld (with secondary
  suppression), regression refused under 10 events per variable, clusters
  refused under 5 per group.

See also: `power-bi.md`, `grounded-theory-workflow.md`, `TEST-REPORT.md`,
`VALIDATION-FINDINGS.md`, `DEPLOYMENT.md`.
