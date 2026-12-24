# Stoma Roster 2027 V2 — test report, acceptance and rollback

Branch `stoma-roster-2027-v2` · build 2026.12.02-965 · 2 December 2026.
Design source: `design-kit/` (V2 kit: contract, design bible, tokens, motion
spec, prototype, reference screenshots). **Not deployed**: production (`main`)
still runs V1 of the preview (build 963) until Jason approves this branch.

## What changed

* **Shell:** navy sidebar (collapsible, remembered per account) with outline
  icons and text labels; phone: bottom navigation (Overview, Patients,
  Appointments, Clinical care) and a **More** sheet — not a shrunken desktop.
  Search (Ctrl+K or /) over pages, patients (name / ID card), upcoming
  appointments, staff and product codes, with arrow keys and Enter, and nothing
  written to the address bar; light / dark theme; **Alerts** drawer; **New**
  quick actions; breadcrumbs; Back and browser Back keep each page as it was.
* **Workspaces:** Overview (clinical command centre with real figures: appointments
  today, inpatient reviews, awaiting follow-up, staff on duty; today's clinic;
  priority work; recent and favourite patients; patient pathway), Patients
  (register and profile with favourites), Appointments, Clinical care (handover,
  surgical rotation; since build 1124 complications are on the patient
  profile, not a page of their own), **Staff roster** (month / week / day,
  legend in words, overtime and TIL rows for administrators, daily attendance),
  **Inventory** (the current version's order catalogue, filter, this week's
  order), Analytics (clinical intelligence + service activity), Administration,
  **Designer** (Jason only).
* **Designer:** layout only — overview widgets (position = reading order, size,
  shown / hidden) and the patient pathway (steps and arrows). Mouse, touch and
  pen drag with a snapped ghost on a 24 px grid; keyboard arrows (Shift: four
  steps); undo / redo (Ctrl+Z); draft → preview on the overview → **Publish**
  (says "Published" only after the server confirmed; a failure says so and keeps
  the draft) → last five versions, any of them can be put back after a
  confirmation.
* **Current version (Classic):** one additive change — `#tab=<page>` links open
  that page (used by the preview's "in Classic" buttons). Nothing else changes.

## Read-only, data and privacy

* Every query is a `SELECT` with the signed-in account (row-level security as
  in Classic); the suite checks it after browsing every workspace, the
  designer included (the layout is account metadata, not clinical data).
* The roster codes are computed by `assets/workspace-2027/roster.js`, a copy of
  Classic's rules. The suite renders the same synthetic month in Classic and in
  2027 and compares **every cell** (7 staff, 217 cells identical, every code
  exercised: D, R, S, M, St, OT, L, TOL, TIL, plus change of duty).
* Classic's start-up writes (creating missing core staff, syncing holidays) are
  **not** copied: the preview never writes.
* On the device the preview keeps only: theme, sidebar state, the layout, and
  the **ids** (not names) of recently opened and starred patients — clearable
  in Administration.

## Tests — `node tests/workspace-2027/run.cjs` (real Chromium, synthetic data)

**43 / 43 passed** locally (Playwright 1.63, Chromium). CI runs the same suite
(Playwright 1.51) on pushes to this branch.

| Area | Tests |
|---|---|
| Access and sessions (8) | Jason loads with real figures · other nurse refused, no query, redirected · signed out · session expiry wipes · offline ≠ signed out · sign-out and other-tab sign-out · another account (open search closed too) · late data discarded |
| Navigation (6) | every workspace from the sidebar (focus on heading, breadcrumbs, `aria-current`) · Back and browser Back keep state · repeated navigation stable · V2 and old V1 direct links · phone bottom bar and More · sidebar collapse remembered |
| Shell (4) | search (ID card, staff, product code, page, arrows, Enter, Escape, nothing in the address) · theme (dark tokens, remembered) · alerts (badge = items, kinds, "Urgent:" in words, not animated, focus restored, opens the workspace) · New (deep links to Classic, keyboard, Escape) |
| Workspaces (8) | analytics figures and drill-down · clinical care (7 actions, overdue flange, rotation) · appointments (double booking, awaiting, clinic day) · patient profile + favourite on the overview · **roster parity with Classic** + week / day + legend + attendance · inventory catalogue and filter · administration links · failure shows Try again and retry loads |
| Designer (5) | drag snaps, arrows, size, hide, undo / redo, connectors, draft survives reload · preview, failed publish keeps the draft, publish after server confirmation, roll back with confirmation · touch drag (tiny / cancelled ignored) · follows the account; corrupted data falls back safely · no database calls, only SELECT queries |
| Responsive and accessibility (6) | no sideways scroll and no clipped controls at 320 / 360 / 390 / 768 / 1024 / 1440 / 1920 px on every workspace · keyboard only · names, labels, unique ids, one h1, landmarks, 44 px touch targets · contrast ≥ 4.5:1 for all text token pairs in light and dark · reduced motion (none) vs motion (drawer, page) · Europe/Malta time and dd Mon yyyy dates on a computer set to another time zone |
| Safety and performance (3) | read-only browsing (only SELECT, no account writes) · kill switch · 4,000 patients / 20,000 appointments: overview 0.4 s, registry search 25 ms, analytics 55 ms, global search 40 ms; slow network shows skeletons |
| Current version (3) | other nurses: no switch, never redirected · Jason's switch remembers and opens 2027 · Classic loads, opens a record without errors, `#tab=ordering` opens Weekly MML |

Screenshots (synthetic data): `docs/stoma-roster-2027/screens/`.

## Acceptance (design-kit contract)

| Requirement | Status |
|---|---|
| No feature loss in Classic; Classic default for all | Met — one additive deep-link change; Classic regression tests pass |
| Jason-only switch, not by display name | Met — server-verified account id; data protected by RLS. A database-held allow-list is decision D1 |
| Tokens, accessible components, responsive shell, navigation, search, quick actions | Met |
| Workspaces: overview, roster, appointments, patients, episodes/encounters (in the profile), handover, orders/catalogue, analytics, administration | Met as read-only views; changes open Classic |
| Designer: drag, keyboard, connectors, draft / preview / publish / rollback, layout only | Met |
| Tests: desktop / tablet / mobile, reduced motion, slow network, expired session, failure / retry, Europe/Malta | Met (above) |
| Concurrent edits | Not applicable while read-only (the designer's last publish wins; versions can be put back) |
| WCAG 2.2 AA target | Automated checks pass (contrast, names, labels, targets, keyboard); a screen-reader pass with a real assistive technology is still to do |
| Product photographs | None added (only approved, licensed sources may be used) |
| Writes in 2027 (roster edits, booking, encounters) | Not started — needs approval (D2) |

## Rollback

* **Before merging:** nothing to roll back — production is unchanged.
* **After merging, instantly:** set `ENABLED=false` in `assets/roster-version.js`
  and publish (nobody can open the preview; Classic unaffected), or
* **revert the merge** on `main` (`git revert -m 1 <merge commit>`) — Pages
  republishes V1 of the preview (build 963). Saved V2 layouts in
  `user_metadata.sr2027.design` are ignored by V1 and do no harm.
* The `#tab=` deep link in Classic is additive; reverting removes it too.

## Decisions needed (Jason)

| # | Decision |
|---|---|
| D1 | Database-held allow-list for the preview (`preview_allowed()` RPC) instead of the id in the code — needs a small migration. |
| D2 | Start moving writes into 2027 (which first: roster edits, booking, encounters), re-using Classic's validation and audit. |
| D3 | Approve merging `stoma-roster-2027-v2` into `main` (affects only your account; others unchanged). |
| D4 | Approved product photograph source for Inventory, if wanted. |
