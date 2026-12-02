# Stoma Roster 2027 — private preview

The new workspace for the MDH Stoma Care Clinic, built alongside the current
Stoma Roster. Until its official introduction it is **read-only** and visible
to **Jason's account only**; every other nurse keeps the current version and
sees no change.

## Where things are

| Path | What it is |
|---|---|
| `prototypes/workspace-2027.html` | The 2027 page (shell). |
| `assets/workspace-2027/app.js` | Access check, sessions, dashboard, drag / touch / keyboard, resize, navigation, transitions. |
| `assets/workspace-2027/views.js` | The six workspaces and the dashboard card figures. |
| `assets/workspace-2027/metrics.js` | Clinical Intelligence & Research Centre: every metric and its definition. |
| `assets/workspace-2027/data.js` | Read-only data layer over the existing Supabase tables. |
| `assets/workspace-2027/ws.css` | Styles (light and dark, responsive, reduced motion). |
| `assets/roster-version.js` | Which version an account prefers; the kill switch. Used by both versions. |
| `assets/account.js` | Current version: the switch button on Jason's profile and the remembered-version redirect. |
| `tests/workspace-2027/` | Browser tests (Playwright), synthetic fixtures and the Supabase stand-in. |
| `.github/workflows/workspace-preview-tests.yml` | Runs the browser tests on every pull request that touches these files. |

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
