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

Open the prototype, press **Reset demo data**, then open **Test script**: it lists these scenarios, switches to the right view with one press, and records the results (Copy results / Download results (CSV)). The demo has two views (20 December 2026): **Stoma Care Team** (Demo Stoma Nurse A) and **CommCare** (the CommCare North charge nurse). Mark
**Pass / Fail** and write what was confusing — wording and layout comments are as useful as faults.

| # | View | Steps | Expected | Pass / Fail · comment |
|---|---|---|---|---|
| 1 | CommCare | Patients → search `0000103D` → Acknowledge receipt | The referral shows as acknowledged, with your name and the time | |
| 2 | CommCare | Home → ＋ Open a ticket → type `0000104D` (a South patient) | No details appear; the page says the number is not on your CommCare North list, to check it against the ID card, and offers *＋ Add this patient* (see 22) | |
| 3 | CommCare | Home → ＋ Open a ticket → type `0000101D` → *Yes, open a ticket* → tick *Bleeding* → choose *Heavy, or it does not stop* → Save draft | Anna Demo's details appear as soon as the number is typed; the ticket opens as **Escalated** with the RED banner; no other question or photograph was required | |
| 4 | CommCare | ＋ Open a ticket → `0000102D` → *Yes, open a ticket* → tick *Leaking* → Save draft | Before you answer Yes, the details list Joseph Sample's open leakage ticket; saving is refused, with a link to open that ticket | |
| 5 | CommCare | Home → 📂 Opened tickets → Joseph Sample's leakage ticket → Acknowledge receipt → send *Intervention implemented* → Move to → Monitoring | Monitoring asks for the reason, next action, who is responsible and a reassessment date | |
| 6 | Stoma Care Team | Same ticket → Move to → Resolved | Refused until a clinical outcome is recorded | |
| 7 | Stoma Care Team | Send a *Clinical outcome* → Move to → Resolved | The ticket closes; the conversation shows every step in order | |
| 8 | Stoma Care Team | Patients → Joseph Sample → Care plan → Compare with V1 | Removed lines in red, added lines in green | |
| 9 | Stoma Care Team | Patients → George Mockup → **Discharge…** → *Yes* (North) → *Yes, I am sure* → Discharge and refer; then switch to CommCare → 🔔, and ＋ Open a ticket → `0000107D` | The dialog asks "Are you sure?" and "Does George Mockup need CommCare?"; CommCare are notified, George's details now appear for them and they can read the discharge letter | |
| 10 | CommCare | 📂 Opened tickets → Maria Testcase's draft (Other) → Edit the referral → answer the questions and add the two photographs (test pictures only) → *Save and submit* | Submitted, or a clear list of what is still missing | |
| 11 | Stoma Care Team | Send an **Internal** message on any ticket, then switch to CommCare and open the same ticket | CommCare does not see the internal message | |
| 12 | CommCare | 📂 Opened tickets → any ticket → ＋ Add a photograph → upload a test picture (never a patient photograph) with *Taken* set in the future | Refused | |
| 13 | Stoma Care Team | Open any ticket, then the Audit page | The Audit page lists every action, with who did it, their role and when | |
| 14 | Either | Use the prototype on a phone | Everything is readable and nothing is cut off | |
| 15 | CommCare | ＋ Open a ticket → `0000106D` (Carmel Fictive) → *Yes, open a ticket* → tick *Sore skin* → under *Appliance* press *Change*, choose Two-piece, then One-piece, and watch photograph 2 → *Save and submit* without photographs | Photograph 2 changes between the flange and the inspection window, each with a faint outline; the referral is kept as a draft and both photographs are listed as still missing | |
| 16 | CommCare | ＋ Open a ticket → `0000106D` → No | Nothing is opened; the search box is empty and ready for another number | |
| 17 | CommCare, then Stoma Care Team | Open any ticket → write a reply → 📷 Add photographs (a test picture) → Send; switch to the Stoma Care Team and reply to it | Both replies show in the conversation with the picture (tap it to see it large); the referral form is at the top of the ticket for both | |
| 18 | Stoma Care Team | Tickets → **Closed** → open one | The form, every reply and every photograph can be read; there is no reply box until it is reopened | |
| 19 | CommCare, then Stoma Care Team | 👥 Our patients → Carmel Fictive → ⏹ Stop the service… → *Independent with stoma care*; switch to the Stoma Care Team | Carmel leaves the CommCare list and her number no longer comes up; the Stoma Care Team see it under Needs you, press Noted, can refer her again, and can close her open ticket | |
| 20 | CommCare, then Stoma Care Team | 👥 Our patients → Joseph Sample → 📄 Discharge letter; switch to the Stoma Care Team and open the same card | CommCare see one letter only, the latest, marked *Updated since the referral*; the Stoma Care Team also see *Earlier letters (1)*, and when they write an updated letter CommCare see that one instead | |
| 21 | CommCare, then Stoma Care Team | ＋ Open a ticket → `0000120D` (nobody has it) → *＋ Add this patient* → fill in the name, surname and address (made-up), choose the type of stoma → under *What colour is the stoma now?* choose *Aubergine* → Save draft; switch to the Stoma Care Team → that ticket → *Add to the register…* | The same form opens with the ID card number, name, surname, address and type of stoma on top. Saving with one of them empty is refused and says which. The ticket opens as Escalated; the Stoma Care Team see *New patient to check*, and after they add the patient the ticket says *Patient checked* for both | |
| 22 | CommCare, then Stoma Care Team | ＋ Open a ticket → `0000104D` → *＋ Add this patient* → Paul, Example, a made-up address, Ileostomy → tick *Leaking* → Save draft; switch to the Stoma Care Team → that ticket → *Link to a patient on the register…* | CommCare are not told that the team know the number. The Stoma Care Team see that this ID card is on the register (Paul Example, with CommCare South now); after *Link* the ticket is on his record and he is on CommCare North's list | |
| 23 | CommCare | ＋ Open a ticket → `0000103D` (Maria Testcase, urostomy) → Yes, open a ticket → tick *Sore skin* → type a few words under *Description of problem* → Save and submit | The form asks what the urine looks like, never the consistency of stool. It is not submitted: the description must have at least 50 characters, and the count under the box shows how many are there | |
| 24 | CommCare | ＋ Open a ticket → `0000110D` (Nina Twostomas) → *Yes, open a ticket* → tick both stomas → for the End Colostomy: *Healthy*, *Type 4*, *About the same*, tick *Leaking* → press *Open* beside Urostomy → *Dusky*, *Cloudy*, *About the same* → Save draft | The form says that Nina has 2 stomas and shows where each one is. Each one has its own questions: the stool chart for the colostomy, the urine chart for the urostomy. Two tickets are saved, one for each stoma, and each says which stoma it is about and shows the other | |
| 25 | CommCare, then Stoma Care Team | ＋ Open a ticket → `0000102D` (Joseph Sample, ileostomy) → *Yes, open a ticket* → colour *Healthy* → Type 6 → *About the same* → tick *Sore skin* → *Red, but not broken* → under *Check these first*: *No, too wide*, stoma belt *No*, 1/3 full *Yes*, gas *No* → *✓ Fixed — no ticket needed*; switch to the Stoma Care Team | The form asks if the hole is being cut too wide, and says that a stoma belt is on file for Joseph and to put it on. No description or photograph is asked for. The Stoma Care Team get nothing under Needs you; the record is under Tickets → Closed as *Fixed by CommCare*, with what was wrong | |
| 26 | CommCare | After scenario 25: open a ticket for Joseph Sample again, with the same answers | The form says that it was put right before and is back, so this time the ticket is sent; the Fixed button is not offered | |
| 27 | CommCare, then Stoma Care Team | ＋ Open a ticket → `0000102D` (Joseph Sample) → *Yes, open a ticket* → read *Appliance* → *Change* → under *Add what you found* choose *Salts NDS13* → colour *Healthy*, Type 6, *About the same* → tick *Other* → Save draft; switch to the Stoma Care Team and open the ticket | The form says which bag and accessory are on file, and that a stoma belt is on file. When Salts NDS13 is added, the two-piece bag is no longer ticked, One-piece is chosen and photograph 2 becomes the inspection window. The ticket says which appliance is on and which is on file, marked ⚠; the Patient Registry stays as it was | |
| 28 | CommCare | ＋ Open a ticket → `0000101D` (Anna Demo) → *Yes, open a ticket* → colour *Dusky* → Type 4 → *About the same* → tick *Leaking* → under *Check these first*: *No, too tight*, *The patient has no belt*, 1/3 full *Yes*, gas *No* → *✓ Fixed — no ticket needed* | *Dusky* is written down but is not urgent, and needs no ticket by itself. The form asks if the hole is being cut too tight, and says to leave a gap of 1 to 2 mm all round. The record under Tickets → Closed says that the hole was cut too tight | |
| 29 | CommCare | ＋ Open a ticket → `0000111D` (Leo Threestomas) → *Yes, open a ticket* → tick *Urostomy* → choose where it is → untick it → tick *Mucus Fistula* | The form says that Leo has 3 stomas. Where the urostomy is, is not on file, so the form asks. For the mucus fistula *Only mucus* comes first under *Stoma output*, and is normal | |
| 30 | CommCare | ＋ Open a ticket → type `0000121D` (nobody has it) → *＋ Add this patient* → a made-up name, surname and address → tick *Colostomy* and *Urostomy* → under *Which one has a problem?* tick *Urostomy* → choose where it is → *Healthy*, *Cloudy*, *About the same* → Save draft | The form says that this patient has 2 stomas. Only the questions about the urostomy open, with the urine chart. The ticket says that it is about stoma 2 of 2, and where that is | |

The other roles the engine knows (CommCare community nurses, CommCare South, the auditor) are no longer offered in the demo picker. Their rules are still covered by the unit tests in `tools/tests/connect-core.test.cjs` and by the browser suite, which reaches them through a demo-only test hook.

**Testing with real patients (Jason only, from 20 December 2026).** In the demo's CommCare view, a whole ID card number that is not one of the fictional patients is looked up in the Stoma Roster, read-only (spaces, small letters and leading zeros do not matter; a duplicate Roster record is pointed out). The real patient is shown with a blue label and can be taken through the whole flow, but only in that browser tab: nothing about a real patient is written to the browser or to Connect's records, and a reload, closing the tab, switching to Live or *Reset demo data* clears them. Other accounts, and Live, keep CommCare's rule (only patients referred to their service). This is for planning; CommCare will not have it.

**Patients added by hand (from 23 December 2026).** Use made-up details. Demo ID card numbers end in **D** (`0000120D`), which no real one does: a patient added with such a number is kept with the demo records. With any other number the patient and their ticket stay in that browser tab only and are never saved, so a real person typed by mistake is not kept.

Record any fault with: scenario number, view, what you pressed, what you expected, what happened.
