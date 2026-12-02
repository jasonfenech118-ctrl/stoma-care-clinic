# Stoma Roster 2027 — release-readiness report

Branch `stoma-roster-2027-preview` · pull request #268 · 2 December 2026

## Verdict

**Ready for Jason's private, read-only use** once the merge into `main` is
approved. Nothing changes for any other nurse.

**Not yet ready to replace the current version for all nurses.** The 2027
workspace reads and presents everything, but clinical *changes* (booking,
encounters, appliances, discharges, letters) are still made in the current
version, which every workspace links to. Moving those into 2027 is the next
phase and needs your decision (see "Decisions needed").

## What was verified, and how

| Check | Result | How |
|---|---|---|
| Browser test suite | **34 / 34 passed** | `node tests/workspace-2027/run.cjs`, real Chromium, synthetic data only |
| Same suite on GitHub Actions | **34 / 34 passed** | run 46916680454, ubuntu-24.04, Playwright 1.51 |
| Current version regression (builds 955–959) | **7 / 7 scripts passed** | operation wording, missed stomas, case summaries, holistic summary, auto-update + undo, pictures |
| Performance (4,000 patients, 20,000 appointments) | dashboard **0.35 s**, registry search **19 ms**, intelligence **63 ms** | performance test in the suite |
| Text contrast (WCAG AA 4.5:1) | **all pairs pass**, light and dark | contrast calculation for every text/background token pair |
| Earlier claim "50 function tests, 10 source checks" | **could not be verified** | no such tests exist in the repository or its history; replaced by the 34 real-browser tests |

The previous workflow failure (run on `ee5148e`) was the runner image; it was
already fixed in `18e628e` (passed). The workflow now uses Node 20 + Playwright
1.51 and runs the full suite.

## Requirements

| Area | Status |
|---|---|
| 1. Version switching & private access | **Done.** Jason only, by server-verified account id; no second login; remembered per account (device + account); `?stay=1`; Return button; sign-out, other-tab sign-out, expired session and account switch handled and tested; kill switch. |
| 2. Modular workspace | **Done.** Drag (mouse), press-and-drag (touch, threshold, cancellation), keyboard, width + height resizing, saved per account, corrupt-layout recovery, reset, card-to-workspace transition, related-workspace navigation, kept page state, browser back, 320–1920 px, keyboard and screen-reader support, reduced motion. |
| 3. Six workspaces | **Done (read-only).** |
| 4. Clinical Intelligence & Research Centre | **Done.** 13 categories, periods, charts, drill-down, a written definition on every metric. Oncology and Quality of life show why no data is available; Predictive analytics and Research & AI are **inactive**. No statistic is estimated or invented. |
| 5. Patient workspace | **Done (read-only):** details, consultant, stomas and identifiers, operations, timeline, episodes, encounters (and their version count), appliance history, refashioning, closure, complications, correspondence, discharge letters, follow-up, outcome. The full record (editing, encounter version history detail, holistic assessments) opens in the current version. |
| 6. Handover & appointments | **Shown read-only:** inpatients, ward/bed, Schedule 5, discharge letters, flange-change due, outstanding actions, discharge planning, clinic days, sitings, awaiting, cancelled, attendance, possible double bookings. **Booking and its double-booking prevention, reminders and notifications stay in the current version** (unchanged). |
| 7. Supabase & data integrity | **No database change.** Only `SELECT` queries (tested), same tables and row-level security as the current version, no duplicate database. Duplicate ID cards and double bookings are flagged. Audit trails are untouched because nothing is written. |

## Security and privacy review

| Severity | Finding | Status |
|---|---|---|
| **High (pre-existing, not caused by 2027)** | The repository's SQL gives the `anon` role (anyone with the public website key, not signed in) full access to `clinical_records`, `siting_sessions` and `encounters` (`add-clinical-records.sql`, `run-me-next.sql`, `add-siting-sessions.sql`, `add-encounters.sql`). If the live database still matches, these tables can be read or changed without signing in. | **Needs your action.** Run `sql/check-anon-access.sql` (read-only). If confirmed, `sql/proposed-remove-anon-clinical-access.sql` removes it (rollback included) — test on a Supabase branch first. Not run. |
| Medium (pre-existing) | 1,833 `node_modules` files (jsdom test tooling) are committed to `main` and published on the website. Not used by the app. | Recommend removing in a separate change. `.gitignore` now ignores `node_modules/`. |
| Low | The private gate is in the page; the protection of the data is row-level security, exactly as for the current version. The preview reads nothing an account cannot already read. | Accepted, documented. |
| Low | Stored on the device per account: preferred version, layout, ids of the last 5 patients opened (opaque ids, no names). Account metadata holds only the version and layout. | Accepted. |
| Info | All patient data is put on the page as text, never HTML. No data is logged, sent to an outside service or to any AI. The page is `noindex`. | Verified in code and tests. |

## Deployment and rollback

* **Deploy:** merge #268 into `main` → GitHub Pages publishes it. Live for Jason only; build **960** (renumber if `main` moves first).
* **Rollback:** Jason presses *Return to current version*; or set `ENABLED=false` in `assets/roster-version.js` (off for everyone, nothing else changes); or revert the merge commit. No database rollback is needed.

## Not done, and why

* **Live database verification.** This session has no access to the live Supabase project or an isolated copy of it, and must not touch production. Everything was tested against a faithful stand-in with synthetic records. First use on the live data should be by Jason, read-only.
* **Manual testing on your devices** (phone, tablet, ward PC) — pending you.
* **Clinical editing inside 2027** — deliberately not started (decision below).

## Decisions needed (Jason)

1. **Approve merging pull request #268** into `main` (enables the private preview for your account only).
2. **Run `sql/check-anon-access.sql`** and decide on the proposed fix for anonymous access.
3. **Editing in 2027:** keep changes in the current version for now (recommended), or start moving the editing workflows into 2027 — that needs a Supabase test branch to prove transactions, concurrent editing, double-booking prevention and audit trails before anyone uses it.
4. **Remove the committed `node_modules`** from `main` (separate clean-up).
