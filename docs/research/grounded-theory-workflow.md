# Grounded Theory research workspace — proposed specification

Status: implemented in `sql/research-platform.sql` (research_gt_save / research_gt_snapshot) and the app's 🔬 Research workspace → Grounded theory; tested on synthetic data (SQL test 8, research-workspace browser test). Not yet deployed — see `DEPLOYMENT.md`.

## Workflow
1. Define approved study scope and sampling criteria.
2. Review pseudonymised source excerpts in an access-controlled workspace.
3. Apply initial codes manually; machine suggestions remain unverified.
4. Compare incidents within and across cases, including negative cases.
5. Group codes into provisional categories and record analytic memos.
6. Use emerging categories to guide theoretical sampling subject to governance.
7. Refine category properties, dimensions and relationships; retain contradictory evidence.
8. Record rationale for theoretical sufficiency; do not infer saturation from frequency.
9. Develop provisional explanatory propositions and separately test quantitative hypotheses.

## Proposed entities
- Study: scope, methodology, approval reference, access policy.
- Excerpt: pseudonymous subject key, restricted source pointer, source version.
- Code: label, definition, inclusion/exclusion criteria, version.
- Assignment: excerpt, code, reviewer, status, timestamp.
- Category: label, properties, dimensions, linked codes.
- Memo: author, date, analytic reasoning, linked evidence and counterexamples.
- Sampling decision: rationale, category gap, eligibility criteria.
- Proposition: supporting and contradictory evidence, status, limitations.
- Audit: actor, timestamp, action and version.

## Safeguards
No automatic causal claims. No external model transmission of patient records without explicit institutional approval. No raw notes in Power BI exports. Pseudonymisation is not anonymisation. Keep identity mapping separate and restricted. Require role-based access, retention policy, audit and approved research purpose. No production changes until Phase 6 schema and permissions are validated.

## Acceptance criteria
Synthetic cases demonstrate code revision history, negative case comparison, memo linkage, rejection of suggested codes, and separation of qualitative propositions from verified clinical findings. No patient data in public repository. Clinical and research governance review before deployment.
