# Stoma Roster 2027 — V2 feature inventory and parity matrix

Source of the design: `design-kit/` (Claude Code implementation kit V2, December
2026: contract, design bible, tokens, motion spec, prototype, reference
screenshots). The one screenshot of the live app (`current-roster.jpeg`) was
left out of the repository on purpose.

Audit of the repository at `main` b2394c1 (build 963). Classic stays the
default for every nurse and is unchanged. V2 is the private 2027 preview
(Jason's account only, checked by the Supabase user id returned by the server;
the database's row-level security decides what any account can read).

**Mode in this phase: read-only.** Every clinical change (booking, encounters,
appliances, discharges, letters, roster edits, orders) is still made in Classic.
Each V2 workspace links to the exact Classic page. Moving writes into V2 is a
later phase and needs approval (it means re-using Classic's validation, audit
and double-booking rules — not re-implementing them).

Legend: **V** = viewable in V2 (read-only) · **→C** = V2 links to the Classic page to act · **—** = not in V2 yet.

## Navigation (V2 sidebar / mobile bottom bar)

| V2 workspace | Route | Replaces (Classic) |
|---|---|---|
| Overview (clinical command centre) | `#overview` | Dashboard cards of 2027 V1; Classic has no single overview |
| Patients (register + patient profile) | `#patients`, `#patient=<id>` | Registry group, patient record |
| Appointments | `#appointments` | Appointments group, Siting group |
| Clinical care | `#care` | Handover group, Surgical Rotation |
| Staff roster | `#roster` | Clinic Calendar group |
| Inventory | `#inventory` | Orders group |
| Analytics | `#analytics` | Audit & Reports (data analysis), 2027 V1 Intelligence + Service |
| Administration | `#admin` | Profile → Administration (audit trail, app access audit, preview switch) |
| Administration · Staff access (Jason) | `#staff` | — (new in 2027; the current version follows the ticks) |
| Designer (Jason only) | `#designer` | new — layout configuration only |

Old 2027 V1 links keep working: `#registry` → Patients, `#holistic=<id>` → patient profile, `#handover` → Clinical care, `#intelligence` / `#service` → Analytics.

## Classic page → V2

| Classic group / page | V2 | Notes |
|---|---|---|
| Clinic Calendar · Monthly Roster | V roster month / week / day, legend, codes · →C to edit | Codes computed by `assets/workspace-2027/roster.js`, a copy of Classic's rules (default patterns, overtime, TIL in/off, change of duty, vacation hours); a browser test checks both give the same code for every cell |
| Clinic Calendar · Daily Attendance | V today's attendance (if readable) · →C | Classic table `daily_attendance` |
| Clinic Calendar · Attendance Records | →C | |
| Clinic Calendar · Change of Duty | V shown on the roster (COD-in / COD-off) · →C | |
| Overtime and TIL (roster page, administrators) | V lists for administrators only (same rule as Classic) · →C | |
| Appointments · Daily Clinic | V clinic day, statuses, double-booking check · →C | Booking stays in Classic (it enforces slot rules) |
| Appointments · Follow-up Planning | V awaiting an appointment · →C | |
| Appointments · Overtime Follow-ups | →C | |
| Siting · Siting Session / Performed / No Stomas / Cancelled | V upcoming sitings · →C | |
| Handover · Handover | V inpatients, ward/bed, day of stay, Schedule V, discharge letter, flange due, outstanding actions · →C | |
| Handover · Postop Discharges / Temporary Patients / Archived Handover | →C | Temporary patients have a table of their own, `handover_temporary_patients`; on Today they are shown beside the inpatients, never counted with them |
| Surgical Rotation | V current rotation (read) · →C | `surgical_rotation_current` |
| Orders · Weekly MML | V catalogue (codes, descriptions, top-up), filter, this week's order status · →C | Uses Classic's own catalogue (`ClinicOrdering.PART1/PART2`) |
| Orders · ESRF / Printing Press | →C | |
| Registry · Patient Registry | V search, filters, sort, paging | |
| Registry · New Patients / Add Patient / Update Register / Needs Checking / Fistulas & Bagging / Operated Outside MDH | →C | |
| Patient record | V profile: demographics, stomas (first, second, refashioned, later; present / closed / replaced), timeline, episodes and encounters, appliances, complications (Resolved / Remove, since build 1124), correspondence and letters, follow-up and outcome · →C full record | Same stoma rules as Classic (reversal, superseded, refashioning) |
| Audit & Reports · Data Analysis | V Analytics (13 categories with definitions, period filter, drill-down) | Predictive analytics inactive |
| Audit & Reports · Annual Report / Map / DNTU | →C | |
| Audit & Reports · Audit Trail | →C (administrators) | |
| Profile · App Access Audit | →C (administrators) | |
| Profile · 2027 preview switch | V Administration shows it; switch back to Classic in the sidebar | |
| Help (manual) | V: the Help button in the top bar opens it as a page (`#page-help`, assets/pages-2027.js) | |
| Bell reminders, to-dos | V: Alerts drawer › Reminders and to-dos opens the bell's own panels as a page (`#page-bell`) | |

## Controls → icons (central registry, `assets/workspace-2027/icons.js`)

Lucide-style outline icons (ISC licence paths), each with a text label or
`aria-label`: overview `layout-dashboard`, patients `users`, appointments
`calendar-days`, clinical care `clipboard-list`, roster `calendar-range`,
inventory `package`, analytics `chart-column`, administration `shield-check`,
designer `workflow`, search `search`, alerts `bell`, theme `moon`/`sun`, new
`plus` (morphs to close), menu `menu` (morphs to close), collapse `chevron`,
favourite `star`, refresh `refresh-cw`, external `arrow-up-right`, back `arrow-left`,
lock `lock-keyhole`, undo `undo-2`, inpatients `bed-double`, siting `map-pin`,
Schedule V `file-check`, history `history`, versions `git-branch`.

## Baseline

`node tests/workspace-2027/run.cjs` on b2394c1: **34 / 34 passed** (run before
this branch started). Every test of V1 behaviour that still applies is kept and
re-pointed at the V2 controls; none is removed to make the suite pass.

## Blockers / decisions (not blocking this phase)

1. **Server-side preview authorisation.** Today the account id is verified with
   the server (`auth.getUser()`) and compared with Jason's id; the data itself is
   protected by row-level security either way. A database-held allow-list
   (`public.preview_allowed()` RPC) would make the check fully server-side — it
   needs a migration and approval.
2. **Writes in V2** (booking, roster edits, encounters) — next phase, needs approval.
3. **Product photographs** — only from approved / licensed sources; none are in
   the repository, so the inventory shows codes and descriptions only.
