# Stoma Care Connect → Dataverse mapping

Export: Members & rollout → *Download Dataverse export* (`stoma-connect-dataverse.json`,
format `stoma-connect-dataverse-v1`). UUIDs from Supabase are kept as the Dataverse
primary keys. Long structured values are JSON text columns (multiline text).

| Export table | Dataverse table (proposed) | Key | Source |
|---|---|---|---|
| `stoma_connectpatient` | `stoma_connectpatient` | `stoma_patientid` (= Stoma Roster `patients.id`) | `connect_patient_files` |
| `stoma_careplan` | `stoma_careplan` | `stoma_patientid` + `stoma_version` | patient file `carePlans` |
| `stoma_communicationepisode` | `stoma_communicationepisode` | `stoma_communicationepisodeid` | `connect_episodes` |
| `stoma_episodeevent` | `stoma_episodeevent` | `stoma_episodeeventid` → episode | episode `events` |
| `stoma_auditentry` | `stoma_auditentry` | (new id) | `connect_audit` |
| `stoma_member` | (map to Entra ID users) | `stoma_userid` | `connect_members` |

Columns by table:

- **stoma_connectpatient**: `stoma_patientid`, `stoma_idcard`, `stoma_service`,
  `stoma_precautions`, `stoma_referral` (JSON), `stoma_independence` (JSON),
  `stoma_appliances` (JSON).
- **stoma_careplan**: `stoma_patientid`, `stoma_version`, `stoma_summary`,
  `stoma_sections` (JSON), `stoma_issuedby`, `stoma_issuedon`,
  `stoma_acknowledgements` (JSON).
- **stoma_communicationepisode**: `stoma_communicationepisodeid`, `stoma_reference`
  (COM-YYYY-NNNNNN), `stoma_patientid`, `stoma_category`, `stoma_form`,
  `stoma_checks`, `stoma_stomachoices` (JSON), `stoma_fixed` (JSON), `stoma_status`, `stoma_level`, `stoma_priority`, `stoma_openedon`, `stoma_resolvedon`,
  `stoma_nextaction`, `stoma_nextowner`, `stoma_reassesson`, `stoma_answers` (JSON),
  `stoma_checklist` (JSON), `stoma_flags` (JSON), `stoma_stomanurse`,
  `stoma_commcarenurse`, `stoma_dueon`.
- **stoma_episodeevent**: `stoma_episodeeventid`, `stoma_communicationepisodeid`,
  `stoma_type`, `stoma_channel` (shared/internal), `stoma_on`, `stoma_byname`,
  `stoma_relayedbyname`, `stoma_via`, `stoma_text`, `stoma_from`, `stoma_to`,
  `stoma_reason`. `stoma_via` is `email` when a Stoma Care nurse logged what a
  CommCare nurse emailed (`stoma_byname` the CommCare nurse,
  `stoma_relayedbyname` the Stoma Care nurse); otherwise it is empty.
- **stoma_auditentry**: `stoma_on`, `stoma_userid`, `stoma_action`, `stoma_target`,
  `stoma_detail`.

Notes for the Power Platform team:
- `stoma_referral` holds the referral: `status` is `published` or `stopped`,
  with who referred and acknowledged it; a stopped one also has the date, the
  reason (`STOP_REASONS`), who recorded it and who noted it. `history` keeps
  earlier referrals and is for the Stoma Care Team only.
- A patient CommCare add by hand (23 December 2026) has no Stoma Roster ID until
  the Stoma Care Team have checked who it is. Dataverse needs `stoma_address` and
  `stoma_added` (JSON: service, who, when, checked by, checked on) on
  `stoma_connectpatient`, and `stoma_newpatient` (JSON: the five details exactly as
  typed) on `stoma_communicationepisode`. The export has none of these: live
  records hold registered patients only (see `docs/connect/commcare-power-app.md` §4).
- Discharge letters are not in the export. They stay in the Stoma Roster
  (`patient_discharge_letters`); CommCare may be given only the newest finished
  one (see `docs/connect/commcare-power-app.md` §8).
- Internal-channel events (`stoma_channel = internal`) must be hidden from
  CommCare security roles in Dataverse: put them in their own table that
  CommCare roles cannot read (see `docs/connect/commcare-power-app.md` §6).
- The CommCare Power App is specified in `docs/connect/commcare-power-app.md`.
- Photographs travel inside the episode record in Supabase; in Dataverse they
  should become file/image columns on a `stoma_episodephoto` table (not yet in the
  export, to keep the file small) — agree before the move.
- Status values and transitions are defined in `assets/connect/connect-core.js`
  (`STATUSES`, `TRANSITIONS`); Dataverse choice values should use the same keys.
- `stoma_form` says which referral rules apply: **2** for the plain-words form
  (from 20 December 2026), **1** for earlier tickets. On form 2,
  `stoma_answers` holds `problems` (every ticked problem, comma-separated, most
  serious first) and the answers named in `FORM_QUESTIONS`; `stoma_category`
  is the most serious problem; `stoma_checklist` is empty. Form 1 tickets keep
  their category fields and checklist.
- `stoma_fixed` is filled only for a problem CommCare put right without a ticket (24
  December 2026): when, by whom, who logged it if it came by email, and `causes` (the
  checks that were not right: `opening`, `belt`, `third`, `gas`). Its status is
  `resolved`. Leave these records out of response times and ticket counts.
- `stoma_checks` says which questions the form had: **3** from build 1119 (24 December 2026), 2
  for build 1118, 1 for build 1117, both of that day, and empty before that. From 2 on,
  `stoma_answers` always hold the stoma assessment and output (`colourNow`, `outputType` or
  `urineLook`, `outputAmount`) and the appliance: `appliance` is what is on and
  `applianceFile` what was on file that day, each as names joined by a semicolon. A difference between the two is a finding, not an error:
  nothing is written back to the Stoma Roster. `problems` includes `colour` and `output`
  when the assessment found a change; nobody ticks those two.
- A patient with two or three stomas has **one ticket for each stoma** that has a problem (24
  December 2026). `stoma_answers.stoma` names the stoma by its type and `where` says where it
  is: `right`, `left` (the patient's own side) or `middle`, or the words in the Stoma Roster
  when they are other words. Both are empty when the patient has one stoma.
  `stoma_stomachoices` lists the patient's stomas on that day, from which the ticket says
  “stoma 1 of 2”; it is empty for a patient with one stoma. “More than one, or not sure”,
  at the end of that list, is not a stoma: leave it out of the count. As the answer
  (`stoma`) it is on tickets from before build 1119 only.
- `opening`, the cut hole, is `right` (a gap of 1 to 2 mm), `wide` or `tight`; `fits` (“Yes, no skin
  shows”) is from builds 1117 and 1118. `outputType` = `mucus` is only mucus, from a mucus fistula.
- Only `black` (and `purple`, on tickets before build 1118) and heavy bleeding set the RED flag.
  `dusky` does not since build 1119; a ticket keeps the level it was given.
- Answer keys in `stoma_answers` that read differently on the screen: `colourNow` =
  `black` is shown as **Aubergine**, `dusky` as **Dusky** (`dark` and `purple`, “Dark red”
  and “Purple or dusky”, are from tickets before 24 December 2026); `outputType` = `t1` to `t7` are the types of the
  Bristol stool chart (`watery`, `loose`, `thick` and `formed` are from tickets before
  24 December 2026).
- The bag and stoma belt on file are read from the Stoma Roster and are not in the export.
- Photograph types (`PHOTO_TYPES`) now include `window` (one-piece bag on,
  through the inspection window), `flange` (two-piece flange on) and `extra`.
