# Stoma Roster 2027 — private preview

The new workspace for the MDH Stoma Care Clinic, built alongside the current
Stoma Roster. Until its official introduction it is **read-only** and visible
to **Jason's account only**; every other nurse keeps the current version and
sees no change.

## Where things are

| Path | What it is |
|---|---|
| `prototypes/workspace-2027.html` | The 2027 page (V2 shell markup). |
| `assets/workspace-2027/app.js` | Access check, sessions, sidebar / bottom bar / More, router and history, search, theme, alerts, New menu, designer saving. |
| `assets/workspace-2027/views.js` | V1 workspaces reused in V2: patient register, patient profile, appointments, handover, analytics, service. |
| `assets/workspace-2027/views2.js` | V2 workspaces: overview (command centre), clinical care, staff roster, inventory, analytics, administration; alerts. |
| `assets/workspace-2027/roster.js` | The current roster's code rules, copied exactly (a test compares every cell with the current version). |
| `assets/workspace-2027/designer.js` | Jason-only layout designer: draft, preview, publish, roll back (layout only). |
| `assets/workspace-2027/icons.js` | Central outline icon registry. |
| `assets/workspace-2027/metrics.js` | Analytics: every metric and its definition. |
| `assets/workspace-2027/data.js` | Read-only data layer over the existing Supabase tables. |
| `assets/workspace-2027/ws.css` | V2 design tokens and components (light and dark, responsive, reduced motion). |
| `assets/roster-version.js` | Which version an account prefers, the designer layout; the kill switch. Used by both versions. |
| `assets/staff-access.js` · `sql/staff-access.sql` | Staff access: the list of pages Jason ticks for each person, used by both versions, and the database's part of it. |
| `assets/account.js` | Current version: the switch button on Jason's profile and the remembered-version redirect. |
| `design-kit/` | The V2 design kit (contract, design bible, tokens, motion spec, prototype, synthetic reference screenshots). |
| `docs/stoma-roster-2027/V2-PARITY.md` · `V2-REPORT.md` · `screens/` | Feature parity matrix, test report and rollback, screenshots (synthetic data). |
| `tests/workspace-2027/` | Browser tests (Playwright), synthetic fixtures and the Supabase stand-in. |
| `.github/workflows/workspace-preview-tests.yml` | Runs the browser tests on pull requests touching these files and on pushes to the V2 branch. |

## How access works

* **Same sign-in.** Both versions are on the same site and use the same saved
  Supabase session, so switching never asks for a second login.
* **Jason only, checked properly.** The switch button and the 2027 page both
  check the account with the Supabase server (`auth.getUser`) and compare the
  account **id** (`dd084e24-…`) — never the name shown.
* **The database decides what can be read.** The 2027 page only runs `SELECT`
  queries with the signed-in account, so row-level security applies exactly as
  in the current version. It never writes clinical data (the browser tests
  check that every query is a read).
* **Staff access.** Under Administration → Staff access, Jason ticks the pages each person may open and adds staff
  members. Both versions follow the ticks (`assets/staff-access.js`), which are kept on the person's own account, and so
  does the database (`sql/staff-access.sql`): its rules only ever take access away. **A new page of the app must be added
  to the list in `assets/staff-access.js`**; `tools/tests/staff-access-list.test.cjs` checks that none is missing.
* **Remembered version.** The choice is saved per account (this device, and the
  account's own `user_metadata.sr2027`, which Supabase merges with the
  existing metadata). With 2027 chosen, signing in opens it; `?stay=1` on the
  current version's address always stays there.
* **Leaving.** Sign-out (here or in another tab), an expired session or another
  account signing in clears every patient detail from the page at once; results
  that arrive afterwards are discarded.

## What the workspaces do (read-only)

1. **Patient registry** — search and filter every patient (status, stoma present, consultant), sort, page; open a patient.
2. **Clinical handover** — inpatients by ward and bed, day of stay, Schedule 5 permit, discharge letter, flange change due, ward notes, and the outstanding nursing actions worked out from them.
3. **Appointments** — any clinic day, patients awaiting an appointment, cancellations (30 days), possible double bookings, siting sessions ahead.
4. **Clinical Intelligence & Research Centre** — 13 categories, reporting periods, bar charts and drill-down to the patients behind any number. Each metric shows its definition. Oncology and Quality of life say why they are not available; Predictive analytics and Research & AI are **inactive** until validated and authorised.
5. **Holistic patient summary** — one patient: details, every stoma and its operation, a filterable clinical timeline, episodes and encounters, appliance history, complications, correspondence and discharge letters, follow-up and outcome; a button opens the full record in the current version.
6. **Service management** — today and this week, waiting, did-not-attend rate, links to activity and data-quality reports.

Changes are made in the current version; every workspace links there.

## Testing

```bash
npm install --no-save --no-package-lock playwright@1.51.0
npx playwright install chromium
node tests/workspace-2027/run.cjs
```

34 browser tests in real Chromium: access, sessions, navigation, state,
drag (mouse and touch), cancellation, keyboard, resizing, saved and corrupted
layouts, reset, widths 320–1920 px, accessibility, reduced motion, the clinical
figures against the fixtures, read-only, data isolation, performance and the
current version (switch, redirect, other nurses unaffected).

## Turning it off (rollback)

* **Jason:** press **↩ Return to current version** (or open the current version with `?stay=1`).
* **For everyone, at once:** set `const ENABLED=false;` in `assets/roster-version.js` and publish — the button disappears, nobody is redirected, and the 2027 page sends anyone back. Nothing else changes.
* **Completely:** revert the merge commit on `main`. The preview never changed clinical data or the database, so nothing needs undoing there.
