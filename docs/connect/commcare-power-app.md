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
  readable by every signed-in account and by the anon key (see §11).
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
   Closed tickets stay here for both teams to read.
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
(version 2) in `connect-core.js`: `FORM_PROBLEMS`, `FORM_QUESTIONS`,
`prepareForm`, `formMissing`, `formPhotoSlots` and `referralGaps`. A ticket made
with it stores `form = 2`. Tickets saved before 20 December 2026 keep the
earlier rules (15 categories, details per category and a nine-item checklist).

1. **Patient.** Already chosen and confirmed on **Open a ticket** (§3), so the
   form shows the name and ID card, the bag on file and any open ticket.
   **Change patient** goes back to the ID card search.

   When the patient has **more than one stoma**, the form asks **Which stoma has
   the problem?** (`stomaChoices`): each stoma by its type, and “More than one,
   or not sure”. An answer is needed, except for an urgent ticket, and it decides
   whether urine or stool is asked about in part 3. Two tickets for the same
   problem can be open together only when they name different stomas.

   For a patient who is **not on the list**, this first part is five details to
   fill in instead (`NEW_PATIENT`): **ID card number** (already there from the
   search), **name**, **surname**, **address** and **type of stoma** (Colostomy,
   Ileostomy, Urostomy or Not sure, each with a plain hint). All five are needed,
   also for a draft and for an urgent ticket, because a ticket has to belong to
   somebody; the urgent instruction shows at once and does not wait for them. What
   is missing is said beside each one. A number already on the service's list is
   refused, and that patient is offered instead.
2. **What has been noticed?** Tick all that apply. The form is filled in by the
   CommCare (home care) nurse from what the Healthmark nurse reports, so it asks
   what *was* noticed, not what *you* noticed. Each has a one-line hint:
   Leaking, Sore skin, Colour change, Bulge or swelling, Size or shape change,
   Bleeding, Output change, Other. Then:
   - Colour change asks what colour the stoma is now; Bleeding asks how much.
   - **Purple or dusky, black, or heavy bleeding makes the level RED**
     (`prepareForm`). The form says at once to get urgent medical help and not to
     wait for a reply; saving opens the ticket as **Escalated**, priority urgent,
     and nothing else is required.
   - There is no separate “Is it urgent?” part (removed at Jason's request, 23
     December 2026). No output, or watery output, shows advice to get urgent help
     if the patient is also unwell, but does not change the level by itself.
   - **Description of problem** — always required, at least 50 characters
     (`describeLength`: spaces at the ends or repeated do not count). Show how
     many so far.
   - **When was it noticed?** (a date, not in the future).
3. **Output and leaks.**
   - The consistency of the output: watery, loose, thick, formed or nothing,
     each with a plain comparison ("like porridge"). For a urostomy, what the
     urine looks like instead: clear, dark yellow, cloudy, with mucus, pink or
     red, or no urine. The stoma on file decides which is asked (`outputKind`);
     when it is not known, or there are both, the nurse chooses. The question
     waits until the patient (or the type of stoma) is chosen. “On file” means
     every stoma the patient has now in the Registry, not only the first.
   - The amount compared with usual, and how many times a day the bag is
     emptied or changed (both optional).
   - Has the bag leaked? (Not asked when Leaking is ticked.) If yes, how often:
     every bag, about once a day, a few times a week, or once.
   - How long a bag usually stays on (optional).
4. **Which kind of bag?** One-piece or two-piece, each with a small drawing.
   It decides the second photograph.
5. **Photographs.** Two every time, each with a faint outline to copy:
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
6. **Anything else?** (optional)
   - What has been tried so far.
   - What the nurse wants from the Stoma Care Team.
   - Four plain boxes (`PLAIN_AMBER`): it is hard to get the bag to stick; I am
     not sure what the care plan says to do; nurses are doing it in different
     ways; I need someone to show me.
7. **Send.**
   - What is still missing is listed in plain words, folded.
   - **Save draft** is open to any CommCare nurse.
   - **Save and submit** is for the charge nurse only. RED is never held back.
   - The proposed level is shown as decision support, subject to governance.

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
- at least one problem ticked;
- when it was first noticed;
- the colour now (Colour change), how much bleeding (Bleeding);
- the description of the problem, at least 50 characters;
- the consistency of the output, or what the urine looks like;
- whether the bag has leaked, and how often if it has;
- one-piece or two-piece;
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

- **One open ticket per patient per problem.** A second one is refused with a
  link to the open ticket. A closed ticket cannot be reopened while another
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
outcome is recorded after the intervention.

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
  deadline; and `stoma_form` (1 or 2), which says which referral rules apply.
  These are already in the Connect export.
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
- one open ticket per patient and problem;
- photographs cannot be dated in the future;
- a referral is submitted only with what §4 lists as needed (never holding
  back RED);
- only the charge nurse submits;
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
5. **Supabase exposure fixed first.** The anon key can read clinical tables,
   and every signed-in account can read `patients`.
   `sql/proposed-remove-anon-clinical-access.sql` is **proposed, not run**, and
   waits for Jason's approval. No outside system connects to Supabase until
   this is resolved.
6. **Clinical governance:** the red/amber/green decision support, the response
   times and service hours, the use of photographs, and which
   answers make a ticket urgent (§4).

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
   the 23 clinical scenarios in `docs/connect/phase2-testing.md`.
4. Notifications.
5. Sync, or the full move, as decided in §10.
6. Pilot with one CommCare service, then extend service by service.
