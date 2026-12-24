# Stoma Care Connect — Phases 3 to 5

What is built, what it can and cannot do yet, and the steps to go live.
Status: **built and tested in code; not yet run against the live database.**
Nothing here has been clinically validated or signed off.

## Phase 3 — live records (interim storage on Supabase)

The spec places Phase 3 in Microsoft Dataverse (existing *Stoma Roster Sync*
solution, `stoma_` prefix, Supabase UUIDs kept). Dataverse, Power Apps and the
government Microsoft accounts cannot be reached from this development setup, so
Phase 3 is built in two parts:

1. **Live storage now, on Supabase** (`sql/connect-live.sql`):
   - new tables only: `connect_members`, `connect_settings`,
     `connect_patient_files`, `connect_episodes`, `connect_audit`;
   - row-level security: nobody without Connect access reads a row; the
     auditor reads only; only Stoma Care nurses/administrators write;
   - every episode and patient file carries a `version`; a save made from an
     out-of-date copy is refused (`connect_conflict`) and the page reloads;
   - the audit trail is append-only (no update or delete, even for the owner),
     and the database stamps who and when;
   - patient identity (name, ID card, date of birth, stoma) is **read** from the
     Stoma Roster `patients` table and never written from Connect;
   - all ids are UUIDs and are kept for the Dataverse move.
2. **Dataverse-ready export** (Members & rollout → *Download Dataverse export*):
   the same records with `stoma_` names and the same UUIDs. Mapping:
   `docs/connect/dataverse-mapping.md`. The download is logged.

### How CommCare nurses will work: a Microsoft Power App
Decided on 20 December 2026: CommCare nurses will use a **Microsoft Power App
on Dataverse** with a **one-page form**. The CommCare screens in Connect (Today,
the ticket conversation and the one-page New referral) are its working model;
the build specification is `docs/connect/commcare-power-app.md`.

They are not given Supabase accounts. The Stoma Roster `patients` table is
readable by every signed-in account, so a CommCare account in this Supabase
project could read every patient, which breaks the spec's CommCare visibility
rules. The database refuses CommCare roles in `connect_members`.

Until the Power App is live, CommCare write by email (never by phone) and a
Stoma Care nurse puts what they emailed on the referral, the ticket or the
patient's page, naming the CommCare nurse. The entry follows exactly that
service's rules and names both people; the audit keeps the signed-in account.
See `docs/connect/commcare-power-app.md` §12.

## Phase 4 — pilot
- Jason adds members by their Stoma Roster sign-in email (database function
  `connect_add_member`, owner only) and ticks **Pilot**.
- The rollout switch (`connect_settings.rollout`) starts as **owner** — only
  Jason. Setting it to **pilot** opens live records to pilot members only. Only
  Jason can change it (database policy), and the page asks before each change.
- The 💬 CommCare communication button (classic top bar, 2027 sidebar,
  patient profile) appears only for accounts the database lets in. The top-bar
  and sidebar button opens Connect's ticket list in a new tab (`#tickets`); the
  patient profile's button shows that patient's tickets in a popup.

## Phase 5 — rollout
- Rollout **all**: every active member. Removing a member, or switching back
  to **owner**, closes access at once.
- CommCare direct access comes with the Power App on Dataverse
  (`docs/connect/commcare-power-app.md`) — **blocked** until it is built,
  approved and its prerequisites are met.

## Go-live checklist (each needs Jason's explicit decision)
1. Run `sql/connect-live.sql` in Supabase. The rollout stays **owner**.
2. Jason tries Live with one synthetic or consenting test case, then reviews
   the Audit page.
3. Phase 2 sign-off: the 30 scenarios pass (Test script, Demo).
4. Governance: approve the GREEN/AMBER/RED decision support, the service hours
   used for response times, the use of photographs in Connect, the advice the form
   gives, and what CommCare may put right without a ticket. (Decided by Jason on 24
   December 2026: the wording of the advice, the 14 days, and that a dusky stoma is not
   urgent. The advice for a hole cut too tight came after that, in build 1119, and
   Jason corrected it in build 1121. The hospital's approval is still needed for all of
   it.)
5. Data protection: confirm the export file handling and retention.
6. Add pilot members, tick Pilot, set rollout **pilot**.
7. After the pilot review, set rollout **all**.
8. Dataverse: the Power Platform team imports the export using the mapping and
   builds the CommCare Power App from `docs/connect/commcare-power-app.md`;
   CommCare accounts are created there.

Predictive analytics and AI are not part of Connect and stay off.

## Tests
- `tools/tests/connect-live-sql.test.cjs` — the SQL in PGlite with real
  row-level security: owner-only start, pilot/all, auditor read-only, CommCare
  role refused, version lock, append-only audit, idempotent re-run.
- `tools/tests/connect-live.browser.cjs` — the page in Live against the stub:
  gate, search by ID card, care plan, referral, a whole ticket from CommCare's
  emails with UUIDs, closing a ticket after the service stops, conflict reload, rollout, add member, Dataverse export, axe light/dark, demo
  unaffected, pilot nurse view.
- `tools/tests/connect-core.test.cjs` — relay and UUID tests added; all Phase 2
  tests (permission matrix, simulations) unchanged and passing.
