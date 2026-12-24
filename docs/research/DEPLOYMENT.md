# Deployment and rollback — Holistic Summary (Release 1) and research platform (Release 2)

Nothing here has been done on the live system. Each step needs Jason's approval.

## What changes for whom

| Change | Who sees it | When |
|---|---|---|
| Holistic Summary Release 1 (two-paragraph story with evidence labels, oncology history, current situation per stoma) | **Jason in testing mode only** (Stoma Roster 2027 chosen with the Profile button); every other nurse keeps the current summary (`assets/holistic-summary.js`, unchanged) | live from build 966; the new module is `assets/holistic-summary-next.js` |
| 🔬 Research workspace | **testing mode and a study member** | after the migration is applied **and** a study with members exists; until then the button never appears |
| Release to every nurse | — | later, on Jason's decision: make `holistic-summary-next.js` the default and drop the testing gate (`RosterVersion.testing`) |
| Power BI views | whoever is given the BI login | after the owner creates it |

## A. Database (Supabase) — research platform

1. **Staging first.** Create a Supabase branch (or a copy project), then in its
   SQL editor run `sql/research-platform.sql` (one transaction; safe to run
   twice).
2. Post-deployment checks (read-only, run on staging, then on live):
   ```sql
   select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'research\_%';   -- expect 16
   select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'stoma_research' and c.relkind = 'r' and not c.relrowsecurity;   -- expect no rows
   select grantee, table_name from information_schema.role_table_grants where table_schema in ('stoma_research','stoma_research_bi') and grantee in ('anon','authenticated');   -- expect no rows
   select has_function_privilege('anon', 'public.research_my_memberships()', 'execute');   -- expect false
   ```
3. Create the study and its first administrator (owner, SQL editor). Use the
   approval reference of the study; take user ids from Authentication → Users:
   ```sql
   insert into stoma_research.study(title, approval_ref, methodology) values ('<study title>', '<approval reference>', 'mixed') returning id;
   insert into stoma_research.study_member(study_id, user_id, role) values ('<study id>', '<Jason user id>', 'administrator');
   ```
   Further members are added in the app (🔬 → Audit & members), which is audited.
4. Repeat 1–2 on the live project only after staging looks right.

## B. App (GitHub Pages)

1. Confirm the pull request checks are green (research regression, database
   security, browser tests).
2. Merge PR #267 into `main` (or fast-forward `main` to the branch). GitHub
   Pages publishes within a few minutes; open pages show "a newer version is
   ready — Reload now" (build 2026.12.02-964 or later).
3. Smoke test on the live site as Jason: open a patient → Holistic summary shows
   the story with evidence labels; 🔬 appears only after step A.3.

## C. Power BI (optional, after A)
Follow `power-bi.md` → "Secure access and connection".

## Rollback

| What | How | Data kept? |
|---|---|---|
| Hide research from everyone, instantly | `update stoma_research.study_member set active = false;` (button disappears at next sign-in / refresh) | yes |
| Stop the app using research functions | for each of the 16 `research_*` functions: `revoke execute on function public.<name>(<args>) from authenticated;` (copy the names and arguments from the grant block at the end of the migration; never revoke all functions in `public`) | yes |
| Remove the research platform | export anything needed (Power BI or SQL), then run `sql/research-platform-rollback.sql` | **no** — deletes all research data; clinical tables untouched (tested) |
| App release | on `main`: `git revert -m 1 <merge commit of PR #267>` and push; Pages republishes the previous build | n/a |
| Stoma Roster 2027 preview (already live, Jason only) | set `ENABLED = false` in `assets/roster-version.js` and push | n/a |

## Remaining limitations

- Extraction covers a narrow set of rules (see `VALIDATION-FINDINGS.md` C10);
  findings outside them cannot yet be added by hand in the workspace (the
  database supports `origin = 'manual'`; a manual-entry form is a next step).
- Follow-up time = latest verified finding or recorded encounter (no death /
  transfer registry link); survival treats only the first complication, with no
  competing risks.
- Associations are unadjusted except the logistic model (age, sex, two most
  common exposures); missing data are handled complete-case, no imputation.
- Clustering is exploratory; hypotheses are screening output only.
- The SQL has not run on Supabase itself (see `TEST-REPORT.md`).
- Grounded-theory identifier checks do not detect names.

## Decisions needed (Jason)

| # | Decision |
|---|---|
| D1 | Approve running `sql/research-platform.sql` on a Supabase staging branch, then on live. |
| D2 | When testing is done: release the new Holistic summary (and later the Research workspace) to every nurse. |
| D3 | Name the first study: title, approval / ethics reference, members and roles, retention period. |
| D4 | Power BI: who owns the BI login and gateway; tenant export settings; whether Dataverse is the target. |
| D5 | Run `sql/close-public-access.sql` on live: only signed-in nurses can reach the clinic tables. `sql/check-anon-access.sql` (read-only) then gives no rows. |
| D6 | Clinical sign-off of the recognised-association table used for "possible contributing factor". |
| D7 | Remove the committed `node_modules/` from `main` (housekeeping, no app change). |
| D8 | Predictive models stay off. Turning them on needs a study authorisation, a validation dataset and governance sign-off — not just a setting. |
| D9 | SNOMED CT mapping of research codes (licence and subset). |
