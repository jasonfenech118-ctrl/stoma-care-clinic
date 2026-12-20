# Stoma Care Connect — Phase 2 testing

Prototype: `prototypes/stoma-care-connect.html` (Jason's account only, fictional records,
no link to the Stoma Roster database). Engine: `assets/connect/connect-core.js`.

## 1. Automated checks — results (18 December 2026, build 2026.12.18-1067)

| Area | How it is checked | Result |
|---|---|---|
| Permission matrix | Every role × every status pair (5 × 9 × 8 = 360 moves) compared with the agreed table | Pass |
| Safety rules under random use | 50 repeatable simulations × 400 random actions by all roles; rules checked after **every** action | Pass |
| — what the rules are | unique COM refs; unbroken status chain; every change has who/when/reason, next action and owner; reassessment date for Advice issued / Monitoring; Monitoring only after acknowledgement **and** implementation; Resolved only after an outcome recorded after the intervention; RED never left as a draft; one open ticket per patient and problem; CommCare never receives internal notes or photographs, other services or unreferred patients; the auditor changes nothing | |
| Do the checks catch faults? | Six faults planted in the engine one at a time (internal leak, resolve without outcome, no duplicate check, community nurse may submit, no reassessment date, RED not escalated) | All six caught |
| Full closed loop | Draft → submitted → info requested → … → resolved → reopened → resolved again | Pass |
| CommCare screen leak scan | All four CommCare users open every screen they can reach; the text is searched for internal notes, handover/encounter text and other services' ID cards | Pass (no leaks) |
| Hostile text | HTML/script typed into names, notes, care plans, photo descriptions and section titles, viewed as three roles | Pass (shown as text; nothing runs) |
| Access | Another nurse refused before anything loads; sign-out or account change while open clears the records at once | Pass |
| Accessibility (axe-core) | Every screen, two roles, light and dark | **Defect found and fixed:** in dark mode the notification count and the RED label failed colour contrast. Now passes. |
| Keyboard | Dialog opens from the keyboard, focus moves in, Escape closes, focus returns | Pass |
| Phone (390 px) | Every screen; no sideways scrolling | Pass |
| Engine unit tests | 12 rule tests + 3 Phase 2 tests | Pass |
| Test script itself | A browser test performs scenarios 1–13 below exactly as written | **Defect found and fixed:** scenario 9 could not work — George Mockup had no care plan, so the referral was refused. He now has one. Passes. |
| Test-script page | Record Pass / Fail with comments, survive a demo reset, copy and CSV export | Pass |
| Rest of the app | Full browser suite | 80 / 80 pass (19 December 2026, build 2026.12.19-1068) |

Run: `node --test tools/tests/connect-*.test.cjs` and `node tests/workspace-2027/run.cjs`
(the accessibility test needs `axe-core` on `NODE_PATH`).

## 2. Not yet tested — needs people, devices or decisions

- **Clinical walk-through** by Stoma Care nurses and a CommCare charge nurse (script in §3).
- **Real devices:** the community nurses' phones / tablets and the hospital PCs (Edge).
- **Screen reader** (NVDA / VoiceOver) — automated scans do not replace this.
- **Governance sign-off still needed** on the proposals built in as placeholders:
  the RED / AMBER / GREEN flags, the response times (urgent 60, soon 240, routine 480 service
  minutes, Mon–Sat 07:30–15:30) and the 72-hour photograph limit.
- **Not built yet (Phase 3+):** Dataverse storage, Microsoft sign-in for CommCare, real
  notifications (e-mail / Teams), photograph storage. The prototype keeps everything in the
  browser only.

## 3. Clinical test script (fictional patients only)

Open the prototype, press **Reset demo data**, then open **Test script**: it lists these scenarios, switches to the right role with one press, and records the results (Copy results / Download results (CSV)). Mark
**Pass / Fail** and write what was confusing — wording and layout comments are as useful as faults.

| # | Act as | Steps | Expected | Pass / Fail · comment |
|---|---|---|---|---|
| 1 | CommCare charge nurse (North) | Patients → search `0000103D` → Acknowledge receipt | Referral shows acknowledged with name and time | |
| 2 | CommCare community nurse (North) | Search `0000104D` (a South patient) | Not found | |
| 3 | CommCare charge nurse (North) | New referral → Anna Demo → tick *Bleeding* → under *Is it urgent?* tick *Heavy bleeding, or bleeding that does not stop* → Save draft | Ticket opens as **Escalated**, RED banner; no other question or photograph required | |
| 4 | CommCare community nurse (North) | New referral → Joseph Sample → tick *Leaking* → Save draft | Refused: an open ticket already exists, with a link to it | |
| 5 | CommCare community nurse (North) | Open Joseph's leakage ticket → Acknowledge → send *Intervention implemented* → Move to → Monitoring | Monitoring needs reason, next action, who, reassessment date | |
| 6 | Stoma Care nurse A | Same ticket → try Resolved | Refused until a clinical outcome is recorded | |
| 7 | Stoma Care nurse A | Send a *Clinical outcome* → Resolved | Ticket closed; the conversation shows every step in order | |
| 8 | Stoma Care nurse A | Joseph Sample → Care plan → Compare with V1 | Removed lines in red, added lines in green | |
| 9 | Stoma Care nurse A | George Mockup → Refer to CommCare (South) | Patient now visible to the South charge nurse | |
| 10 | CommCare charge nurse (North) | Maria Testcase's draft (Something else) → Edit the referral → answer the questions, choose the bag type, add the two photographs (test pictures only) → *Save and submit* | Submitted, or a clear list of what is still missing | |
| 11 | Stoma Care nurse A | Send an **Internal** message on any ticket, then switch to a CommCare nurse | CommCare does not see it | |
| 12 | Any CommCare nurse | Open a ticket → ＋ Add a photograph → upload a test picture (not a patient photograph) with *Taken* in the future | Refused | |
| 13 | Auditor | Open any ticket | No buttons to change anything; Audit page shows every action | |
| 14 | Any | Use a phone | Everything readable, nothing cut off | |
| 15 | CommCare charge nurse (South) | New referral → Paul Example → tick *Sore skin* → choose Two-piece, then One-piece, and watch photograph 2 → *Save and submit* without photographs | Photograph 2 changes between the flange and the inspection window, each with a faint outline; the referral stays a draft and both photographs are listed as still missing | |

Record any fault with: scenario number, role, what you pressed, what you expected, what happened.
