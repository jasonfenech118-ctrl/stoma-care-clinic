# Power BI and Dataverse — research data

Status: **ready to connect once `sql/research-platform.sql` has been applied**
(not yet run on the live database — see `DEPLOYMENT.md`). Synthetic data only
in this repository.

## What Power BI can see

Power BI connects to PostgreSQL (Supabase) directly through the read-only views
in schema `stoma_research_bi`. It never reads the patient tables, the research
base tables, or this website.

| Rule | How it is enforced |
|---|---|
| Verified findings only | every view joins the latest review decision and keeps `verified` only |
| Pseudonymised | subjects are random UUIDs / `S-XXXXXXXX` codes; no name, ID card, date of birth, patient id or source id column exists in any view (tested: SQL test PASS 10) |
| No exact dates | `event_month` = first day of the month; age is a 10-year band at first surgery |
| No free text | notes, excerpts, rationales and memos are not in any view |
| Small cells | `agg_findings_by_year` withholds counts of 1–4 subjects (`subjects` null, `suppressed` true) |
| Read-only, least privilege | role `stoma_research_bi_reader` (NOLOGIN) has `usage` on the schema and `select` on these views only |

## Star schema

```
dim_study 1───* fact_observation *───1 dim_subject
                      │  *
                      ├───1 dim_code   (kind + code)
                      └───1 dim_month  (event_month = month_start)
agg_findings_by_year  (pre-aggregated, suppressed; use for published tables)
```

Relationships to create in Power BI (single direction, dimension → fact):

| From (one) | To (many) | Columns |
|---|---|---|
| `dim_study` | `fact_observation` | `study_id` |
| `dim_subject` | `fact_observation` | `subject_id` (also filter `study_id` = the study) |
| `dim_code` | `fact_observation` | composite `kind` + `code` → create a `code_key = kind & "|" & code` column in both |
| `dim_month` | `fact_observation` | `month_start` → `event_month` |

## Data dictionary

| View | Column | Type | Meaning |
|---|---|---|---|
| dim_study | study_id | uuid | Study identifier |
| dim_study | title, methodology | text | Title; quantitative / qualitative / mixed |
| dim_subject | study_id, subject_id | uuid | Pseudonymised subject (no link to the patient outside the database) |
| dim_subject | research_code | text | Display code `S-XXXXXXXX` |
| dim_subject | age_band_at_first_surgery | text | `50–59` style band; `Not recorded` |
| dim_subject | sex | text | Female / Male / Not recorded |
| dim_code | kind | text | clinical_event, treatment_exposure, complication, nursing_intervention, outcome, laboratory, risk_factor, appliance_change, pathway_step |
| dim_code | code | text | Standard code (`lower_case_with_underscores`), verified codes only |
| dim_code | label | text | Readable label |
| fact_observation | study_id, subject_id | uuid | Keys |
| fact_observation | kind, code | text | Keys to dim_code |
| fact_observation | event_month | date | Month of the event (null when unknown) |
| fact_observation | numeric_value, unit | numeric, text | Laboratory value and unit |
| fact_observation | stoma_attributed | boolean | Linked to a specific stoma |
| dim_month | month_start, year, quarter, month, label | date / int / text | Calendar |
| agg_findings_by_year | study_id, kind, code, year | | Grain: one row per finding per year |
| agg_findings_by_year | subjects | int | Distinct subjects; **null when suppressed** |
| agg_findings_by_year | suppressed | boolean | True when 1–4 subjects |

The same dictionary downloads as CSV from the app (🔬 → Power BI & exports).

### Standard terminology
Codes are the platform's controlled vocabulary (lower-case, underscores, checked
by the database: `^[a-z][a-z0-9_]{1,79}$`). Reviewers map extracted *mentions*
(`parastomal_hernia_mention`) to a verified code (`parastomal_hernia`); a
mention can never be verified. A mapping table to SNOMED CT can be added as an
extra dimension (`dim_code_snomed`: code → conceptId, preferred term) once the
clinic's licence and preferred subset are confirmed — **decision needed**.

## Measures and denominators (DAX)

Always state the denominator next to a rate.

```DAX
Study subjects = DISTINCTCOUNT ( dim_subject[subject_id] )                       -- denominator
Subjects with finding = DISTINCTCOUNT ( fact_observation[subject_id] )           -- numerator (filtered by dim_code)
Period prevalence % = DIVIDE ( [Subjects with finding], CALCULATE ( [Study subjects], ALL ( dim_code ), ALL ( dim_month ) ) )
-- Wilson 95% interval
Prev lower % =
  VAR k = [Subjects with finding]  VAR n = CALCULATE ( [Study subjects], ALL ( dim_code ), ALL ( dim_month ) )
  VAR z = 1.96  VAR p = DIVIDE ( k, n )
  RETURN DIVIDE ( p + z*z/(2*n) - z * SQRT ( p*(1-p)/n + z*z/(4*n*n) ), 1 + z*z/n )
Prev upper % =
  VAR k = [Subjects with finding]  VAR n = CALCULATE ( [Study subjects], ALL ( dim_code ), ALL ( dim_month ) )
  VAR z = 1.96  VAR p = DIVIDE ( k, n )
  RETURN DIVIDE ( p + z*z/(2*n) + z * SQRT ( p*(1-p)/n + z*z/(4*n*n) ), 1 + z*z/n )
-- Disclosure control: never show 1–4
Subjects (safe) = VAR k = [Subjects with finding] RETURN IF ( k > 0 && k < 5, BLANK (), k )
Prevalence (safe) % = IF ( ISBLANK ( [Subjects (safe)] ), BLANK (), [Period prevalence %] )
-- Monthly process control (p-chart): active subjects that month and those with a complication
Active subjects = CALCULATE ( DISTINCTCOUNT ( fact_observation[subject_id] ), ALL ( dim_code ) )
Complication subjects = CALCULATE ( DISTINCTCOUNT ( fact_observation[subject_id] ), dim_code[kind] = "complication" )
Complication proportion = DIVIDE ( [Complication subjects], [Active subjects] )
```

Use `Subjects (safe)` / `Prevalence (safe) %` in every visual that is shared.
Survival, regression and multiple-comparison corrections are calculated in the
app's Clinical Intelligence tab (tested library), not re-implemented in DAX.

## Secure access and connection

1. Database owner (Supabase SQL editor), once approved:
   `create role pbi_reader login password '<strong, from a password manager>' in role stoma_research_bi_reader;`
   Never reuse a staff password; store it in the organisation's secret store.
2. Supabase → Database → **SSL enforcement on**; restrict network access to the
   gateway's address if the plan allows.
3. Power BI Desktop → Get data → PostgreSQL database → host from Supabase
   (Session pooler, port 5432), database `postgres`, **Import** mode → user
   `pbi_reader`. Load the six views only.
4. Publish to a **restricted workspace** (named researchers). Tenant / workspace
   settings: turn off *Export data* of underlying rows, *Publish to web* and
   *Analyze in Excel* for this dataset; share reports, not the dataset.

## Refresh procedure

- Scheduled refresh through an on-premises data gateway (or a cloud connection if
  the tenant allows PostgreSQL over the internet) — once a day out of hours.
- Refresh failures notify the dataset owner; credentials rotate every 90 days
  (`alter role pbi_reader password '…';` then update the gateway).
- Each refresh only sees findings verified at that moment; a reviewer's later
  revision (e.g. verified → rejected) removes the row at the next refresh.

## Dataverse compatibility

The views map one-to-one to Dataverse tables if the research data is moved to
Power Platform (as planned for correspondence, `docs/dataverse/`):

| View | Dataverse table (publisher prefix `msc_`) | Primary key | Notes |
|---|---|---|---|
| dim_study | msc_researchstudy | msc_researchstudyid (GUID = study_id) | |
| dim_subject | msc_researchsubject | GUID = subject_id | alternate key `msc_researchcode`; lookup to study |
| dim_code | msc_researchcode | autonumber; alternate key kind + code | `kind` as a Choice column |
| fact_observation | msc_researchfinding | GUID (new) | lookups to subject / study / code; `event_month` Date only |
| agg_findings_by_year | (not copied) | | rebuild as a Power BI aggregate |

- PostgreSQL `uuid` → Dataverse *Unique identifier*; `date` → *Date only*;
  `numeric` → *Decimal*; `boolean` → *Yes/No*.
- Load with a Dataflow (Power Query) from the same views through the gateway;
  upsert on the alternate keys so reruns do not duplicate rows.
- Dataverse security roles: a "Research reader" role with organisation-level
  read on these tables only; no access to clinical tables.
- No patient identifiers or free text are moved, so Dataverse holds pseudonymised
  data only — the identity map stays in Supabase.
