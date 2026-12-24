# CommCare Power App — build specification

**Decision (20 December 2026, Jason):** CommCare nurses will use a **Microsoft
Power App on Dataverse**, and the referral is a **one-page form**. The Stoma Care
Team keeps working in Stoma Care Connect.

**Status:** specification only. Nothing is built in the Power Platform yet. The
rules, the red/amber/green decision support and the response times are
proposals. None of them is clinically validated or signed off.

The working model is the CommCare view of Stoma Care Connect. Open the demo,
choose **CommCare** in **Viewing as** (it acts as the CommCare North charge
nurse), and every screen below can be tried with fictional records. The rules come from
`assets/connect/connect-core.js`, which is unit-tested. Where this document and
that file differ, the file is right and this document must be corrected.

## 1. Why a Power App

- CommCare nurses already have government Microsoft accounts. They sign in with
  Entra ID, so there are no new passwords and leavers lose access with their
  account.
- Dataverse security roles can limit each CommCare service to its own referred
  patients and keep internal Stoma Care entries out of reach. The current
  Supabase project cannot guarantee this: the Stoma Roster `patients` table is
  readable by every signed-in account (see §11).
- Dataverse was already the planned home for Connect (Phase 3 spec: *Stoma
  Roster Sync* solution, `stoma_` prefix, Supabase UUIDs kept;
  `docs/connect/dataverse-mapping.md`).

## 2. Who uses what

| | Stoma Care nurse / administrator | CommCare charge nurse | CommCare community nurse | Auditor |
|---|---|---|---|---|
| Works in | Stoma Care Connect | Power App | Power App | Connect (read-only) |
| Sees patients | all with a Connect file | referred to **their** service only | referred to **their** service only | all, read-only |
| Starts a referral (draft) | yes | yes | yes | no |
| Adds a patient who is not on the list | checks who it is (§4) | yes, with a ticket | yes, with a ticket | no |
| Submits a referral | — | **yes** (only role that can) | no | no |
| Puts an easy problem right without a ticket (§4) | reads it | yes | yes | reads |
| Internal notes and photographs | writes and reads | **never** | **never** | reads |
| Specialist instructions | writes (confirms sharing) | reads, acknowledges | reads, acknowledges | reads |
| Takes / takes over a ticket | yes | sees who has it | sees who has it | sees |
| Resolves a ticket | yes, after an outcome (or directly once CommCare have stopped the service) | no | no | no |
| Refers a patient to CommCare | yes, at discharge or later | no | no | no |
| Stops the service for a patient | records it from a CommCare email until the app is live | yes, own service | yes, own service | no |
| Audit trail | reads | no | no | reads |

## 3. Screens (phone and tablet first)

The Power App follows the calm Connect layout. Each screen has one list or form,
and colour is used only for the level (red, amber, green) and status.

1. **Home** — three large buttons side by side in the middle of the screen:
   **Open a ticket**, **Opened tickets** (with how many are still open) and
   **Our patients** (with how many are on the list). Under them, one button says how many things need this nurse and opens that
   list: one card per ticket, the coloured edge showing the level and short
   tags saying why (Urgent, Not acknowledged, Information requested,
   Reassessment overdue, Draft — not yet submitted). The order is the engine's
   `attention()`: RED first, then the most serious reason, the earliest
   deadline, then the latest activity.
2. **Open a ticket** — one box for the patient's ID card number, with the
   cursor already in it. Spaces and small letters are ignored.
   - As soon as the whole number matches a patient referred to this nurse's
     service, the details appear by themselves: name, ID card, date of birth,
     stoma, bag on file with product code, the CommCare service and whether
     the referral is acknowledged, the current care plan, and any ticket
     already open (with a reminder to add to it if it is the same problem).
   - Then: **Are you sure you want to open a ticket for <name>?** **Yes** opens
     the referral form (§4) for that patient. **No** opens nothing, clears the
     box and puts the cursor back for another number.
   - Exact match only, so the box cannot be used to browse patients. The
     lookup runs on the server and returns only patients referred to the
     nurse's service (§7, §8).
   - When nothing matches, the answer is the same whatever the reason (never
     referred, referred to another service, or a mistyped number): "not on
     your list", check the number against the ID card, and if it is right,
     **＋ Add this patient**. The same form opens, with the patient's details to
     fill in on top (§4). The answer never says whether the Stoma Care Team know
     the patient.
3. **Opened tickets** — the service's tickets. Search by name, ID card or COM
   number, then choose **All**, **Needs review** (Submitted, Escalated,
   Reopened), **Pending** (every other open status) or **Closed** (Resolved).
   Closed tickets stay here for both teams to read, and so do the problems CommCare
   put right themselves, marked **Fixed by CommCare** (§4).
4. **Ticket** — reference, status, level and patient.
   - **Referral form**: at the top, the same form for CommCare and the Stoma
     Care Team.
   - **Next box**: the next action, who is responsible, and the due or
     reassess-by time, marked overdue when passed.
   - **Acknowledge receipt**: shown when instructions are waiting.
   - **Move to**: only the moves this role may make (§5).
   - **Conversation**: CommCare on one side, the Stoma Care Team on the other,
     status changes as lines between. Shared entries only.
   - **Reply box**: plain text, with up to four photographs per reply
     (`REPLY_PHOTOS_MAX`), from either side. **As** offers the entry types
     allowed for the role and the ticket's state. A closed ticket has no reply
     box: it is read-only until it is reopened.
   - **Photographs**: add one with the camera, or tick two to compare.
5. **Our patients** — the active patients referred to this service for stoma
   care, with when they were referred and whether that is acknowledged, and any
   this service added itself ("the Stoma Care Team are checking the details").
   The same ID card search narrows the list.
6. **Patient** — the patient's tickets, then the current care plan (acknowledge
   it), the referral (acknowledge it), stoma and appliances with product codes,
   precautions, independence (record an assessment) and the discharge letter:
   **one letter only, the latest finished one** (§8), with its date and who
   signed it. **＋ Open a ticket for this patient** goes to the same question as
   screen 2, with the ID card filled in. **Stop the service…** asks why, the
   date and a note (needed for "Other reason"). The patient and their tickets
   leave this service's view at once, and the Stoma Care Team is told
   (`stopService`). A ticket still open is then the Stoma Care Team's to close
   (`closeStopped`).
7. **Referral form** — the one-page form (§4). It is reached only through
   **Yes** or **＋ Add this patient** on screen 2, so the patient is always
   confirmed or filled in first.

## 4. The one-page referral form

Written for community nurses who rarely see a stoma: plain words, a few short
questions and two guided photographs. It is one scrolling screen, in the same
order as the referral form in Connect. The rules are the plain-words form
(version 2) in `connect-core.js`: `FORM_PROBLEMS`, `FORM_QUESTIONS`, `CHECKS`,
`prepareForm`, `formMissing`, `easyFix`, `formPhotoSlots`, `referralGaps` and `saveForm`. A ticket
made with it stores `form = 2`. Tickets saved before 20 December 2026 keep the
earlier rules (15 categories, details per category and a nine-item checklist).

1. **Patient.** Already chosen and confirmed on **Open a ticket** (§3), so the
   form shows the name and ID card and any open ticket.
   **Change patient** goes back to the ID card search. Whatever was filled in is about the
   first patient: the form asks, then clears it. No answer, word or photograph is ever
   carried over to another patient.

   Parts 2 to 9 open once the patient is chosen. Until then the form says “Choose the
   patient first” and lists what will open.

   When the patient has **two or three stomas** (24 December 2026), the form says so (“Nina
   has 2 stomas.”) and shows a tile for each one (`stomaNames`): its type, a drawing of the
   tummy with the stoma where it is, and the side in words, **the patient's own right or
   left** (`placeOf`, from RIF or LIF in the Stoma Roster). The nurse **ticks each stoma that
   has a problem**.

   - Each ticked stoma has **parts 2 to 9 of its own**: appliance, assessment, output, what
     was noticed, the checks, the description and the photographs. One is open at a time,
     under a band that says which (“Stoma 1 of 2 · End Colostomy · Patient's left side”); the
     others show how much is still missing, and **Open**. No answer is carried from one stoma
     to another.
   - When the Stoma Roster does not say where a stoma is, the form asks: the patient's right
     side, left side, or the middle of the tummy (`where`).
   - Saving makes **one ticket for each ticked stoma** (`saveForm`), each with its own number,
     level and answers, so that each problem is followed until it is solved. They are saved
     together or not at all. Each ticket says how many stomas the patient has, which one it is
     about and where that is, and links to the open tickets of the others.
   - A ticked stoma with nothing noticed is refused (“If this stoma has no problem, untick it at
     the top.”), unless another one is RED: that one is sent at once, and the empty one is left out.
   - **Fixed** (below) is about the stoma that is open; the form then goes on with the next one.
   - Two tickets for the same problem can be open together only when they name different stomas.
   - “More than one, or not sure” was an answer on 24 December 2026 only (builds 1116 to 1118). It is
     no longer offered; tickets that have it keep it.

   For a patient who is **not on the list**, this first part is five details to
   fill in instead (`NEW_PATIENT`): **ID card number** (already there from the
   search), **name**, **surname**, **address** and **type of stoma** (Colostomy,
   Ileostomy, Urostomy or Not sure, each with a plain hint; tick each one the patient has).
   All five are needed, also for a draft and for an urgent ticket, because a ticket has to
   belong to somebody; the urgent instruction shows at once and does not wait for them. What
   is missing is said beside each one. A number already on the service's list is
   refused, and that patient is offered instead.
2. **Appliance** (24 December 2026). What the Stoma Roster has on file is stated, with
   nothing to fill in: the **bag** (one-piece or two-piece, with a large drawing), the
   **accessories**, and the **stoma belt**: “Yes, on file” or “None on file”, with the
   date. With more than one stoma it is the appliance of the stoma this part is about.
   - **Change** is for when something else is on. Every item on file is listed with a
     tick: the nurse unticks what is not on and adds what they found, from the same list
     as the Patient Registry (`APPLIANCE_LIST`) or by typing a name. A new bag takes the
     place of the one on file (`addAppliance`). **Go back to what is on file** undoes it.
   - One-piece or two-piece follows from the names (`systemOfNames`). It is asked, with
     two large drawings, only when nothing is on file, when the names do not say, or after
     **Change**. It decides the second photograph.
   - The ticket keeps both (`appliance`, what is on, and `applianceFile`, what was on file
     that day; `applianceRows`) and marks a difference with ⚠. Nothing is changed in the
     Patient Registry: that stays with the Stoma Care Team.
   - When the file cannot be read, the form says so. It never says “none on file” then.
3. **Stoma assessment** (24 December 2026: asked on every ticket, whatever the problem
   is). A large picture or colour stands above every answer.
   - **What colour is the stoma now?** Healthy (pink or red, and moist), dusky, aubergine
     (or darker), very pale, another colour. The word “black” is not used (Jason, 24
     December 2026); the stored key of Aubergine is still `black`. “Dark red” and “Purple
     or dusky” were on tickets before build 1118; those keep their words.
   - **Aubergine, or heavy bleeding (part 5), makes the level RED** (`prepareForm`). The
     form says at once to get urgent medical help and not to wait for a reply; saving
     opens the ticket as **Escalated**, priority urgent, and nothing else is required.
   - **Dusky is not urgent and is not a problem by itself** (Jason, 24 December 2026). It is
     written on the ticket, and the other answers decide. Published guidance found on the
     web asks for a dusky stoma to be reported soon, above all after surgery, so this is one
     of the points for the clinical sign-off. Tickets from builds before 1119 keep the level
     they were given.
4. **Stoma output** (a step of its own since 24 December 2026, on every ticket): what comes
   out, with a large picture above every answer.
   - **Stool chart** (ileostomy or colostomy): types 1 to 7 of the Bristol stool
     chart, each with a few plain words (“loose, like porridge”), then only gas, and
     nothing.
   - **Urine chart** (urostomy): clear, pale yellow, dark yellow, orange or brown,
     cloudy, with mucus, pink or red, another colour, or no urine.
   - **Mucus fistula:** the stool chart with “Only mucus” first. Only mucus, or nothing, is
     normal there, and is no output change.
   - The stoma on file decides which is asked (`outputKind`); when its type is not known,
     the nurse chooses.
   - The colours and drawings are our own (`PICS` in
     `assets/connect/connect-guides.js`, SVG). Do not copy the published Bristol
     chart into the app: it is under copyright (Rome Foundation).
   - **The amount compared with usual:** more, about the same, or less. Not asked when
     nothing, only gas or only mucus is coming out.
   - **Colour change** and **Output change** are worked out from parts 3 and 4
     (`assessed`): a colour that is not Healthy or Dusky; output more or less than usual, watery
     (unless that is usual), only gas, or nothing; or urine that does not look right.
     Nobody ticks them.
5. **What else has been noticed?** Tick all that apply; it may be left empty when the
   answers above already show a change. The form is filled in by the CommCare (home care)
   nurse from what the Healthmark nurse reports, so it asks what *was* noticed, not what
   *you* noticed. Each has a one-line hint (`FORM_TICKS`): Leaking, Sore skin, Bulge or
   swelling, Size or shape change, Bleeding, Other. Then:
   - Leaking asks how often: every bag, about once a day, a few times a week, or once.
     When it is not ticked, the form asks if the bag has leaked.
   - Bleeding asks how much. Sore skin asks how the skin looks (`skinLook`): red but
     not broken, or broken, weepy or bleeding.
   - There is no separate “Is it urgent?” part (removed at Jason's request, 23
     December 2026). No output, only gas, or watery output shows advice to get
     urgent help if the patient is also unwell, but does not change the level by
     itself.
6. **Check these first** (24 December 2026). Four things that often cause leaks and
   sore skin (`CHECKS`), all needed:
   - **Opening:** does the cut hole (aperture) fit the stoma? Three large drawings: **Yes**, a
     gap of 1 to 2 mm all round; **No, too wide**, more than 2 mm of skin shows; **No, too
     tight**, it touches or presses on the stoma. The nurse compares with the drawings;
     nobody is asked to measure the stoma. (“Yes, no skin shows”, stored as `fits`, was the
     answer in builds 1117 and 1118.)
   - **Belt:** is the stoma belt on: yes, no, or the patient has no belt. When a belt
     is on file (`beltOnFile`), the form says so, with the date; when none is, it says that.
   - **1/3 full:** is the bag emptied (or changed) when it is 1/3 full?
   - **Gas:** was the bag full of gas? Gas is output too. Not asked for a urostomy,
     nor when the output is “Only gas” or “Only mucus”.

   When an answer is not right, what to do shows straight under it (`checkTip`), in
   the wording of the clinic's own care plans. For the opening it starts with a
   question. “Do you think it is being cut too wide?” names what is wetting the skin (loose
   stool from the ileostomy, stool, or urine). “Do you think it is being cut too tight?” says
   that a tight hole can cause bottling: it squeezes the stoma, which swells above the
   hole. (It does not say that the hole cuts the stoma: Jason, 24 December 2026.) Both ask
   for a gap of 1 to 2 mm all round and for the cutting template to be adjusted.
   When all four are answered, a box under them says one of three things (`easyFix`):
   - **This looks easy to fix**, with **✓ Fixed — no ticket needed**;
   - **Put this right now and send the ticket as well**, and why;
   - **The basics are right. Carry on with the ticket.**
7. **Description of problem** — required for a ticket, at least 50 characters
   (`describeLength`: spaces at the ends or repeated do not count). Show how many so
   far. Then **When was it noticed?** (a date, not in the future).
8. **Photographs.** Two every time, each with a faint outline to copy:
   1. the stoma with the bag off;
   2. the newly fitted appliance showing the cut hole. For a one-piece bag,
      through the inspection window. For a two-piece, the flange on its own,
      before the bag is clipped on. Until the bag type is chosen, this slot
      asks for it first.

   More photographs are optional: the skin close up, the tummy from the side
   (bulge), the back of the removed bag or flange, or anything else.
   Each photograph records what it shows and when it was taken. A time in the
   future is refused. Pictures go straight into Dataverse from the app's
   camera, never through the phone's gallery (§11).

   The outlines and tips are in `assets/connect/connect-guides.js` (SVG,
   320 × 240). In the Power App, show the outline beside the camera button, or
   over the live view as an image placed on top of the Camera control. Test
   both on the nurses' phones and keep the one that gives sharp pictures.
9. **Anything else?** (optional)
   - How many times a day the bag is emptied or changed, and how long a bag usually
     stays on.
   - What has been tried so far.
   - What the nurse wants from the Stoma Care Team.
   - Four plain boxes (`PLAIN_AMBER`): it is hard to get the bag to stick; I am
     not sure what the care plan says to do; nurses are doing it in different
     ways; I need someone to show me.
10. **Send.**
   - What is still missing is listed in plain words, folded, for each stoma that is ticked.
   - **Save draft** is open to any CommCare nurse.
   - **Save and submit** is for the charge nurse only. RED is never held back.
   - The proposed level is shown as decision support, subject to governance.

**An easy problem, put right without a ticket** (`easyFix`, `closeFixed`; asked for
by Jason on 24 December 2026, so that a leak with a plain cause is not sent every time):

- It is offered only for **Leaking** or **Sore skin** (red, not broken), when at least
  one of the four checks is not right and parts 3 and 4 are filled in, with a healthy
  or dusky colour and the usual amount of output. No description, photograph or charge
  nurse is needed.
- **Fixed** keeps a record: who, when and what was wrong (“The hole was cut too wide.”),
  status Resolved, with `fixed` on the ticket. Nothing is sent, nobody is notified, and
  nothing waits for the Stoma Care Team. Both teams can read it under **Closed**.
- The record cannot be reopened or added to. If it is not better, or it is back, a
  new ticket is opened.
- The ticket goes to the Stoma Care Team instead, and the form says why, when: the
  skin is broken; the stoma is very pale or another colour; another problem is ticked too;
  nothing or only gas is coming out; the output is more or less than usual; the urine is
  orange or brown, cloudy, pink or red, another colour, or there is none; a “show me” box (`PLAIN_AMBER`) is
  ticked; the same problem already has an open ticket; or the same problem was put
  right in the last 14 days (`FIX_AGAIN_DAYS`). It is never offered when the level is
  RED.
- For a patient typed in by hand who is not on the list yet, Fixed closes the form and
  nothing is saved.
- The counts leave these records out and show how many there were (`fixedByCommCare`).

**A patient added by hand** (`createEpisode` with `newPatient`,
`registerMatches`, `linkNewPatient`, `registerNewPatient`):

- The patient is saved only together with the ticket. The ticket works at once;
  nobody waits for the check. The patient is on that service's own list and no
  other service sees them.
- The Stoma Care Team see **New patient to check** and do one of two things. They
  **link** the ticket to the patient they already have (the same ID card or the
  same name is found for them, with what differs), or they **add** the patient to
  the register, correcting a detail if needed. The ticket keeps the details as
  CommCare typed them, and says **Patient checked** to both sides.
- After a link, the service that asked sees that patient like any other, with the
  care plan and the latest discharge letter. If the patient was with another
  service they move, and that service no longer sees them; the window says so
  before anything is linked.
- A link is refused when the patient is deceased or reversed on the register, or
  has an open ticket for the same problem.
- Until the check there is no care plan, discharge letter or referral for the
  patient, and the service cannot be stopped.
- While the ticket is a draft, CommCare can correct the details.

**Needed before submitting** (`formMissing` and `formMissingPhotos`):

- for a patient added by hand, the five details (a draft needs them too);
- when the patient has more than one stoma: which one the ticket is about, and where it is
  when the Stoma Roster does not say;
- the colour of the stoma now;
- the consistency of the output, or what the urine looks like, and the amount compared
  with usual (not when nothing, only gas or only mucus is coming out);
- at least one problem: ticked, or shown by the colour or the output;
- how much bleeding (Bleeding), how the skin looks (Sore skin);
- whether the bag has leaked, and how often if it has;
- the four checks (three for a urostomy, or when only gas or only mucus is coming out);
- the description of the problem, at least 50 characters;
- when it was noticed;
- one-piece or two-piece, when the appliance on file or found does not say;
- both photographs.

**Worked out, not asked** (`prepareForm`):

- Amber: repeated leakage when the bag leaks more than once, and early skin
  deterioration when Sore skin is ticked. Any `PLAIN_AMBER` box is also amber.
- Answers that no longer apply are dropped on save, such as how often it
  leaks once the answer is "No".
- The ticket is filed under its most serious problem (`PROBLEM_ORDER`: colour,
  bleeding, bulge, shape, output, skin, leakage, other). Every ticked problem
  is kept in the answers.

Rules the form must keep:

- **One open ticket per patient per problem** (and per stoma, when the patient has more
  than one). A second one is refused with a link to the open ticket. A closed ticket cannot be reopened while another
  open ticket covers the same problem.
- The **COM-YYYY-NNNNNN** reference comes from the server.
- Response time starts at submission: urgent 60, soon 240 and routine 480
  working minutes, counting service hours only (Mon–Sat 07:30–15:30). These are
  proposals.

## 5. What CommCare may do on a ticket (from `TRANSITIONS` and `addEvent`)

**Status moves:**

| From | To | Who |
|---|---|---|
| Draft | Submitted | charge nurse only |
| Awaiting information | Submitted | CommCare (send the requested information first; not yet checked by the engine) |
| Advice issued | Monitoring | CommCare or Stoma Care, only after acknowledgement **and** the intervention |
| Resolved | Reopened | CommCare or Stoma Care |
| Draft, Submitted, Under review, Awaiting information, Advice issued, Monitoring, Reopened | Escalated | CommCare or Stoma Care |

What every status move needs:

- **Always:** a reason.
- **Except when moving to Resolved:** the next action and who is responsible.
- **Moving to Advice issued or Monitoring:** a reassess-by date.

Only the Stoma Care Team moves a ticket to Resolved, and only after a clinical
outcome is recorded after the intervention. One thing is not a status move: a draft
that CommCare close as **Fixed** (§4) goes straight to Resolved and stays there.

**Entries CommCare can add:** message, information provided (while Awaiting
information), acknowledgement (once per set of instructions), intervention
implemented (after acknowledgement), clinical outcome (after an intervention)
and photographs. A message needs text or a photograph. All of them are shared.
CommCare cannot write internal entries, and nobody adds to a closed ticket.

## 6. Dataverse tables

Use the tables in `docs/connect/dataverse-mapping.md`. The same UUIDs are kept,
and choice values use the engine's keys (`draft`, `submitted` and so on).

Add:

- `stoma_episodephoto`: an image or file column, plus what it shows (the
  `PHOTO_TYPES` keys, including `nobag`, `window` and `flange`), when it was
  taken, by whom, the ticket and the channel.
- **Internal entries in their own tables**: `stoma_internalnote` and
  `stoma_internalphoto`. CommCare roles get **no privilege at all** on them.
  Do not hide internal rows with a filter in the app: a filter can be bypassed
  through the Web API, Excel export or Advanced Find. A table the role cannot
  read cannot leak.
- On `stoma_communicationepisode`: `stoma_stomanurse` and
  `stoma_commcarenurse`, so the Power App can show who has the ticket;
  `stoma_flags` for the safety check; `stoma_dueon` for the response
  deadline; `stoma_form` (1 or 2), which says which referral rules apply; and
  `stoma_fixed`, filled only when CommCare put the problem right without a ticket (§4).
  These are already in the Connect export.
- The **bag and stoma belt on file** (`onFile`: for each stoma the bags, the accessories,
  the date, one-piece or two-piece). They are read from the Stoma Roster each time — the
  newest review, appliance record or attended visit — and never copied into Connect, so
  the app needs them with the other Roster details of a patient (§10).
- For a patient added by hand (§4): `stoma_newpatient` on the ticket (the five
  details as typed), and `stoma_address` and `stoma_added` (service, who, when,
  checked by, checked on) on the patient file. Such a file has no Stoma Roster ID
  until the check.

## 7. Security roles

- **One business unit (or owner team) per CommCare service** (North, South and
  so on). A patient file and its tickets are owned by the team of the service
  the patient is referred to.
- **CommCare Charge Nurse** and **CommCare Nurse** roles:
  - business-unit read on patient files, tickets, shared events and photographs;
  - create and append on tickets, events and photographs;
  - a new patient file only through **＋ Add this patient**, which the server
    creates together with its ticket (§8);
  - no access to internal tables or the audit table.
- The charge nurse's extra right (submitting) is checked server-side (§8), not
  only by hiding the button.
- **Stoma Care** and **Auditor** roles cover the Connect side if it moves to
  Dataverse. Auditor is read-only, including the audit table.
- Column security on identifiers that CommCare does not need.

## 8. Rules enforced on the server, not only in the app

A canvas app's own checks can be bypassed. These rules need a synchronous
Dataverse plug-in or low-code plug-in, so a bad write is refused whatever sends
it:

- the ID card lookup on **Open a ticket** returns a patient only on an exact
  match and only when the patient is referred to the nurse's own service (or was
  added by it), with the same "not on your list" answer otherwise;
- a patient is added by hand only with all five details, only together with a
  ticket, and never when the number is already on that service's list. Only the
  Stoma Care Team link or register the patient;
- allowed status moves and the fields each move needs;
- the closed loop (instructions ≠ acknowledged ≠ implemented ≠ outcome);
- a closed ticket takes no entry or photograph until it is reopened;
- once a service is stopped, that service can no longer read the patient or
  their tickets; earlier referrals (`referral.history`) are never sent to CommCare;
- CommCare can read one discharge letter per patient, the newest finished one.
  An updated letter takes the place of the one before; a letter with parts still
  to be filled in does not count until it is finished. Earlier and unfinished
  letters are never sent to CommCare, and the app never mentions them
  (`patientView` in `connect-core.js`, `latestLetter` in `connect-live.js`);
- RED escalates at once;
- one open ticket per patient, stoma and problem;
- photographs cannot be dated in the future;
- a referral is submitted only with what §4 lists as needed (never holding
  back RED);
- only the charge nurse submits;
- **Fixed** only when the server works out the same answer as the form (`easyFix` says
  “offer”), from a draft, by CommCare; after that the record cannot be changed;
- a version number on each ticket. A save made from an out-of-date copy is
  refused and the app reloads the ticket. This is the same rule as
  `connect_conflict` in Supabase.

Port `connect-core.js` rule by rule. Re-use its unit tests
(`tools/tests/connect-core.test.cjs`, `connect-phase2.test.cjs`) as the
acceptance list.

## 9. Notifications (Power Automate)

Notifications go to the CommCare service's Teams channel or email. The text
carries **no patient identifiers**: only "A Stoma Care Connect ticket needs
your attention: COM-…" and a link into the app.

Send one when:

- a patient is referred to the service (at discharge or later); no referral
  email is needed;
- new specialist instructions are issued;
- information is requested;
- a reassessment is due;
- a care plan version is issued.

The Stoma Care Team is told when a service is stopped, until a nurse marks it
noted.

Send nothing for a problem CommCare put right themselves (§4).

A RED ticket is never left to a notification. The form tells the nurse to start
the local urgent escalation at once.

## 10. Keeping Stoma Care Connect and the Stoma Roster in step

The Roster's 💬 CommCare communication button, its live alerts and the
Daily Clinic and patient-profile buttons read Supabase `connect_episodes`. Until
Connect itself moves to Dataverse, tickets must exist in both systems.

**Sync contract:**

- The same UUID and COM reference are used on both sides.
- Each ticket carries an integer `version`. A change is applied only if it was
  made from the current version. Otherwise it is refused and flagged to both
  sides, never silently overwritten.
- Shared entries and photographs sync both ways. Internal entries stay on the
  Stoma Care side only.
- Every synced change is written to the audit on both sides, naming the
  person.
- The sync runs as a service identity with the least privilege that works,
  approved by MITA. It is never a nurse's account.

A ticket in Supabase must belong to a registered patient
(`connect_episodes.patient_id`). A ticket for a patient added by hand (§4)
therefore reaches the Stoma Care Team on a **to be checked** list, urgent ones
first, with the details as typed. It is written to `connect_episodes` with the
patient's ID once a nurse links it, or registers the patient with **Add Patient**
in the Stoma Roster. A RED ticket must alert the team the moment it arrives, not
after the check.

The alternative is to move Connect fully to Dataverse and have the Roster read
ticket summaries only. The Power Platform team and Jason choose between the
two before the build starts.

## 11. Before anything is built (each needs a named approval)

1. **MITA:** a Power Platform environment with Dataverse for this service,
   data-loss-prevention policy and any connector to Supabase.
2. **Licences:** Dataverse needs premium Power Apps licences for every CommCare
   user.
3. **DPIA** (data protection impact assessment) covering:
   - patient photographs on phones;
   - the sync between Dataverse and Supabase;
   - retention;
   - the Dataverse export file.
4. **Device policy (Intune or app protection):** photographs are taken in the
   app and are not kept in the phone's gallery.
5. **Supabase closed first.** `sql/close-public-access.sql` is run on the live
   database, so that only signed-in nurses can reach the clinic tables; every
   signed-in account can still read `patients`. No outside system connects to
   Supabase until this is done.
6. **Clinical governance:** the red/amber/green decision support, the response
   times and service hours, the use of photographs, which answers make a ticket
   urgent, the advice shown beside the four checks, and what CommCare may put right
   without a ticket, including the 14 days (§4). Jason decided on the wording of the
   advice, the 14 days, and that a dusky stoma is not urgent, on 24 December 2026; the
   advice for a hole cut too tight came after that, in build 1119, and Jason corrected it
   in build 1121. The hospital's approval is still needed for all of it.
7. **Is it a medical device?** Software that gives advice about one patient's care can
   count as one under EU rules (Regulation 2017/745; guidance MDCG 2019-11). Ask the
   hospital's governance, and the Malta Medicines Authority if they say so, before
   CommCare use the advice with real patients.

## 12. Until the Power App is live

CommCare always write by email, never by phone. In Live, a Stoma Care nurse puts
what they emailed where it belongs, naming the CommCare nurse each time:

- **＋ New referral** has "CommCare nurse who emailed". **Save and submit** opens
  the ticket for that nurse (the email counts as their submission).
- **A patient who is not in the Stoma Roster** is registered there first (**Add
  Patient**), because a live ticket belongs to a registered patient. ＋ Add this
  patient is in the demo and in this specification, not in Live.
- **On a ticket**, the reply box has **As → From a CommCare email**: what they
  wrote, that they acknowledge or carried out the instructions, the information
  asked for, or the outcome.
- **On the patient's page**: they acknowledged the referral or a care plan, or
  the service has stopped.

Each entry names the CommCare nurse and the Stoma Care nurse ("by email, logged
by …") and follows exactly that service's rules; the audit keeps the signed-in
account.

## 13. Build order

1. Tables, choices and security roles. Import the Connect export into a test
   environment with fictional records only.
2. Server-side rules (§8), passing the Connect unit tests.
3. The one-page referral and ticket screens, for one service. Test them against
   the 26 clinical scenarios in `docs/connect/phase2-testing.md`.
4. Notifications.
5. Sync, or the full move, as decided in §10.
6. Pilot with one CommCare service, then extend service by service.
