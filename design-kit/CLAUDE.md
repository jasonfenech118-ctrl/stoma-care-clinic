# Stoma Roster 2027 — implementation contract
Read this file, design/spec.md, design/tokens.json, prototype.html and references/ before coding. Screenshots are visual targets, not production data. The prototype is standalone and deliberately uses synthetic data. Do not copy its mock clinical logic into production.

## Objective
Modernise the existing Stoma Roster into a responsive clinical database application without removing or changing existing clinical functionality. Use the existing repository stack; do not rewrite it unnecessarily. Keep Classic as default for all users. Provide a server-authorised Jason-only preview switch in profile; do not rely on display name or client-side hiding. Both interfaces should ultimately use the same authorised data services, but develop and test against synthetic staging data first.

## Execution
1. Inspect repository, routes, authentication, Supabase schema/policies, existing tests and deployment configuration. Inventory every feature and map old routes/actions to new ones. Record baseline and blockers. Never expose secrets or patient data in logs, screenshots or AI context.
2. Create a feature branch; establish baseline tests. No production migrations or deployments without explicit approval. Preserve existing audit, role, retention and validation behaviour. Review clinical governance and privacy requirements with owner.
3. Implement tokens, accessible components, responsive shell, navigation, global permission-filtered search, quick actions and profile switch. Use feature flag and server-side authorization. Keep classic routes functional.
4. Implement workspaces incrementally: overview, staff roster, appointments, patient register/profile, episodes/encounters, handover, orders/catalogue, analytics, administration. Reuse existing validated data services. Test each before proceeding.
5. Implement Jason-only visual designer: draggable layout nodes, keyboard alternative, connectors, draft/preview/publish/rollback; layout configuration only, never modify clinical rules, access policies or data schema from designer.
6. Run unit, integration, end-to-end, visual regression, accessibility and permission tests; document actual commands/results and unresolved defects. Test desktop/tablet/mobile, reduced motion, slow network, expired sessions, concurrent edits, failure/retry, timezone Europe/Malta and date formats. No false success messages or silent data loss.
7. Deliver preview build, feature parity matrix, screenshots, test report and rollback instructions. Stop before production rollout for owner approval. Do not claim tests passed unless executed. If blocked, identify exact dependency and continue independent safe work.

## V2 motion design extension
Read motion/gallery.html, motion/motion.css, motion/motion.js and motion/SPEC.md. These are executable standalone reference components, not production clinical controls. Adapt to the existing framework. Audit every existing action and map it to an accessible icon and component before implementation. Never replace existing behaviour with demo handlers.
