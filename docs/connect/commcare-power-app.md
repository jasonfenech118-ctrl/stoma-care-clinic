# CommCare Power App — build specification

**Decision (20 December 2026, Jason):** CommCare nurses will use a **Microsoft
Power App on Dataverse**, and the referral is a **one-page form**. The Stoma Care
Team keeps working in Stoma Care Connect.

**Status:** specification only. Nothing is built in the Power Platform yet. The
rules, the red/amber/green decision support and the response times are
proposals. None of them is clinically validated or signed off.

The working model is the CommCare view of Stoma Care Connect. Open the demo,
choose a CommCare charge or community nurse in **Viewing as**, and every screen
below can be tried with fictional records. The rules come from
`assets/connect/connect-core.js`, which is unit-tested. Where this document and
that file differ, the file is right and this document must be corrected.

## 1. Why a Power App

- CommCare nurses already have government Microsoft accounts. They sign in with
  Entra ID, so there are no new passwords and leavers lose access with their
  account.
- Dataverse security roles can limit each CommCare service to its own referred
  patients and keep internal Stoma Care entries out of reach. The current
  Supabase project cannot guarantee this: the Stoma Roster `patients` table is
  readable by every signed-in account and by the anon key (see §9).
- Dataverse was already the planned home for Connect (Phase 3 spec: *Stoma
  Roster Sync* solution, `stoma_` prefix, Supabase UUIDs kept;
  `docs/connect/dataverse-mapping.md`).

## 2. Who uses what

| | Stoma Care nurse / administrator | CommCare charge nurse | CommCare community nurse | Auditor |
|---|---|---|---|---|
| Works in | Stoma Care Connect | Power App | Power App | Connect (read-only) |
| Sees patients | all with a Connect file | referred to **their** service only | referred to **their** service only | all, read-only |
| Starts a referral (draft) | yes | yes | yes | no |
| Submits a referral | — | **yes** (only role that can) | no | no |
| Internal notes and photographs | writes and reads | **never** | **never** | reads |
| Specialist instructions | writes (confirms sharing) | reads, acknowledges | reads, acknowledges | reads |
| Takes / takes over a ticket | yes | sees who has it | sees who has it | sees |
| Resolves a ticket | yes, after an outcome | no | no | no |
| Audit trail | reads | no | no | reads |

## 3. Screens (phone and tablet first)

The Power App follows the calm Connect layout. Each screen has one list or form,
and colour is used only for the level (red, amber, green) and status.

1. **Today** — one card per ticket that needs this nurse. The coloured edge
   shows the level, and short tags say why (Urgent, Not acknowledged,
   Information requested, Reassessment overdue, Draft — not yet submitted).
   Under it, folded: tickets waiting on the Stoma Care Team, Monitoring, and
   patients whose referral or care plan is still to acknowledge. The order is
   the engine's `attention()`: RED first, then the most serious reason, the
   earliest deadline, then the latest activity.
2. **Tickets** — search by name, ID card or COM number. Then choose **All**,
   **Needs review** (Submitted, Escalated, Reopened), **Pending** (every other
   open status) or **Closed** (Resolved).
3. **Ticket** — reference, status, level and patient.
   - **Next box**: the next action, who is responsible, and the due or
     reassess-by time, marked overdue when passed.
   - **Acknowledge receipt**: shown when instructions are waiting.
   - **Move to**: only the moves this role may make (§5).
   - **Conversation**: CommCare on one side, the Stoma Care Team on the other,
     status changes as lines between. Shared entries only.
   - **Message box**: entry types allowed for the role and the ticket's state.
   - **Photographs**: add one with the camera, or tick two to compare.
4. **Patient** — the patient's tickets, then the current care plan (acknowledge
   it), the referral (acknowledge it), stoma and appliances with product codes,
   precautions, independence (record an assessment) and the approved discharge
   letter.
5. **New referral** — the one-page form (§4).

## 4. The one-page referral form

One scrolling screen with numbered sections. This is the same order as
**＋ New referral** in Connect.

1. **Patient and problem.**
   - Patient: only patients referred to the nurse's service.
   - Clinical issue: one of the 15 categories in `CATEGORIES`, such as Appliance
     leakage, Peristomal skin deterioration, Stoma colour changes, Stoma
     bleeding or Patient education.
2. **Safety check.**
   - **Red flags** (any one makes the level RED). Choosing one shows
     straight away: *start the local urgent medical escalation now*. Saving then
     opens the ticket as **Escalated**, priority urgent, with no other field
     required:
     - suspected ischaemia or necrosis;
     - significant bleeding;
     - suspected obstruction;
     - severe dehydration;
     - acute concerning prolapse;
     - significant clinical deterioration.
   - **Amber**: repeated leakage, early peristomal skin deterioration,
     difficulty keeping a seal, uncertainty about care instructions,
     inconsistent nursing interventions, needs additional clinical supervision.
   - The proposed level is shown as decision support, subject to governance.
3. **Details.** Only the fields the chosen issue needs (`CATEGORIES[x].fields`,
   labels in `FIELDS`). For example, Appliance leakage asks for the appliance,
   product code, one- or two-piece system, flat or convex flange, aperture,
   change and leak frequency, accessories, skin, output and measurements, plus
   the six common fields:
   - when the problem was identified;
   - the latest assessment;
   - whether it is improving, stable or deteriorating;
   - what was tried, and how that turned out;
   - what is being asked of the specialist.
4. **Photographs.** The views the issue needs (`CATEGORIES[x].photos`: stoma
   without the appliance, surrounding skin, cut aperture, underside of the
   removed flange, appliance in situ, abdominal contours). Each one records
   what it shows, when it was taken and a description. A time in the future is
   refused. Pictures go straight into Dataverse from the app's camera control,
   never through the phone's gallery (§9).
5. **Before referring.** The nine checklist items (`CHECKLIST`). Each is ticked,
   or left unticked with the clinical reason it was not done.
6. **Send.**
   - The missing items are listed, folded.
   - **Save draft** is open to any CommCare nurse.
   - **Save and submit** is for the charge nurse only. Submitting needs every
     field, photograph and checklist item for that issue. RED is never held
     back.

Rules the form must keep:

- **One open ticket per patient per problem.** A second one is refused with a
  link to the open ticket.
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
and photographs. All of them are shared. CommCare cannot write internal entries.

## 6. Dataverse tables

Use the tables in `docs/connect/dataverse-mapping.md`. The same UUIDs are kept,
and choice values use the engine's keys (`draft`, `submitted` and so on).

Add:

- `stoma_episodephoto`: an image or file column, plus what it shows, when it
  was taken, by whom, the ticket and the channel.
- **Internal entries in their own tables**: `stoma_internalnote` and
  `stoma_internalphoto`. CommCare roles get **no privilege at all** on them.
  Do not hide internal rows with a filter in the app: a filter can be bypassed
  through the Web API, Excel export or Advanced Find. A table the role cannot
  read cannot leak.
- On `stoma_communicationepisode`: `stoma_stomanurse` and
  `stoma_commcarenurse`, so the Power App can show who has the ticket;
  `stoma_flags` for the safety check; and `stoma_dueon` for the response
  deadline. These are already in the Connect export.

## 7. Security roles

- **One business unit (or owner team) per CommCare service** (North, South and
  so on). A patient file and its tickets are owned by the team of the service
  the patient is referred to.
- **CommCare Charge Nurse** and **CommCare Nurse** roles:
  - business-unit read on patient files, tickets, shared events and photographs;
  - create and append on tickets, events and photographs;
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

- allowed status moves and the fields each move needs;
- the closed loop (instructions ≠ acknowledged ≠ implemented ≠ outcome);
- RED escalates at once;
- one open ticket per patient and problem;
- photographs cannot be dated in the future;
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

- new specialist instructions are issued;
- information is requested;
- a reassessment is due;
- a care plan version is issued.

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
   times and service hours, and the use of photographs.

## 12. Until the Power App is live

A Stoma Care nurse records CommCare calls and emails in Connect with
**📞 Record for CommCare**. Each entry names the CommCare nurse and the Stoma
Care nurse, and the nurse acts with exactly that service's permissions.

## 13. Build order

1. Tables, choices and security roles. Import the Connect export into a test
   environment with fictional records only.
2. Server-side rules (§8), passing the Connect unit tests.
3. The one-page referral and ticket screens, for one service. Test them against
   the 14 clinical scenarios in `docs/connect/phase2-testing.md`.
4. Notifications.
5. Sync, or the full move, as decided in §10.
6. Pilot with one CommCare service, then extend service by service.
