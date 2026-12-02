# Clinical and security validation findings

2 December 2026 · PR #267 · synthetic data only.

## Clinical validation (Holistic Summary and research extraction)

Validated against synthetic cases written to reproduce real documentation
patterns (operation notes with indications and findings, tentative wording,
oncology letters, multiple stomas, closed stomas, inpatient stays, flagged
bloods). Findings:

| # | Check | Finding | Status |
|---|---|---|---|
| C1 | Evidence classes | Every link in the story carries one label: documented, clinical suspicion, possible contributing factor, temporal association only. | Pass |
| C2 | Tentative wording ("?", query, possible, likely, impression of, differential, r/o) | Classed as clinical suspicion, never as documented. | Pass |
| C3 | A suspected diagnosis used as an outcome | Found during development (a "?anastomotic leak" was linked to radiotherapy). **Fixed**: only documented outcomes are used for contributing-factor links. | Fixed, tested |
| C4 | Complication after an operation | Reported as "recorded N days after …" — temporal association only (window 30 days), never as caused by the operation. | Pass |
| C5 | Contributing factors | Only from a fixed table of recognised associations (radiotherapy, systemic anticancer therapy, immunotherapy, diabetes, obesity, smoking, chronic cough, long-term steroids) and always worded "possible contributing factor"; never asserted for this patient. **Needs clinical sign-off of the table** (decision D6). | Pass, sign-off needed |
| C6 | Oncology status | Completed, ongoing, planned, declined, negated ("no previous chemotherapy") and POYC-only medicines are distinguished; planned / declined / negated never count as exposure. | Pass |
| C7 | Index event | Found during development: an unrelated earlier hernia repair became the story's start. **Fixed**: the first stoma operation is the index; earlier surgery goes to the background line. | Fixed, tested |
| C8 | Multiple stomas | Each present stoma with its own appliance; closed stomas only under Historical stomas. | Pass |
| C9 | Confidentiality on patient switch | Opening another patient leaves nothing of the first in the summary, copy or letter. | Pass |
| C10 | Research extraction scope | Rules are deliberately narrow: 5 complication patterns, 3 oncology mentions (as *mentions*), 10 laboratory markers with units, operation / reversal dates, nursing encounters and appliance documentation. Negation is **not** resolved by the extractor — every complication / exposure is a *mention* that a reviewer must confirm. | By design |
| C11 | Mentions cannot become findings without review | Database refuses to verify a `…_mention` code; analysts and Power BI see verified findings only. | Pass |
| C12 | Statistical honesty | Denominators, intervals, q-values, complete-case notes, small-cell suppression and an inactive predictive gate are shown on every relevant section. | Pass |

**Clinical validation still needed on real records (by the clinic, inside the
app, not in this repository):** review the first 50 extracted candidates per
rule and record precision (verified ÷ reviewed) per rule; review 20 Holistic
summaries against the notes for wrong evidence labels or missed indications.
Record results in the study's memos, not in GitHub.

## Security validation

| # | Area | Finding | Status |
|---|---|---|---|
| S1 | Research tables | Not exposed through the API; RLS on, no policies, no grants; `anon` cannot execute any research function. | Pass (SQL 1, 2) |
| S2 | Identity of the caller | Taken from `auth.uid()` in every function, never from a parameter; role re-checked on every call. | Pass (SQL 2, 5, 11) |
| S3 | `SECURITY DEFINER` hardening | Every function sets `search_path = ''` and uses schema-qualified names. | Pass (review) |
| S4 | Cross-patient import | A source record of another patient is refused; the duplicate key is derived on the server. | Pass (SQL 3) |
| S5 | Tamper-evidence | Audit, review and relationship decisions refuse UPDATE / DELETE / TRUNCATE. | Pass (SQL 4) |
| S6 | Data minimisation | The app sends a pointer to the source, not the note text (the `excerpt` column stays empty from the app). Analysts get months and relative days, not dates. | Pass (browser + SQL 11) |
| S7 | Disclosure control | Exports and Power BI withhold 1–4; the dashboard applies secondary suppression. | Pass |
| S8 | Free-text identifiers in grounded theory | ID-card, e-mail and phone patterns are refused by the database. **Names are not detected** — researchers must pseudonymise. | Pass, limitation |
| S9 | Cross-site scripting | All values rendered by the workspace are escaped; no `eval`, no external scripts; modules load from the same origin only. | Pass (review) |
| S10 | CSV formula injection | Found in review: a label starting with `=`, `+`, `-` or `@` would run as a formula in Excel. **Fixed**: such cells are prefixed with `'`. | Fixed, tested |
| S11 | Session changes | Workspace closes and clears on sign-out or a different account; nothing stored in the browser. | Pass |
| S12 | No outside AI | Suggestions are computed on the device; no network call except Supabase. | Pass |
| S13 | **Pre-existing**: public (`anon`) access to clinical tables | Earlier SQL in the repository granted `anon` access to `clinical_records`, `siting_sessions` and `encounters`. Whether this is still true on the live database must be checked: run the read-only `sql/check-anon-access.sql`. A reviewed fix with rollback is ready: `sql/proposed-remove-anon-clinical-access.sql` (**decision D5**). | Open — needs a check on live |
| S14 | **Pre-existing**: committed `node_modules` | 1,833 files of `node_modules/` are committed on `main` and therefore served by GitHub Pages. They are test libraries (jsdom and its dependencies), not app code and not data, but they enlarge the public surface. Recommend `git rm -r --cached node_modules` on `main` (decision D7). | Open |
| S15 | Power BI login | The BI role is `NOLOGIN`; a login must be created by the owner with a strong password and SSL. | Documented |
