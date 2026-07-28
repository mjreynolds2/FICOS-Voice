# Implementation plan

## Milestones 1–4

Status: implemented and retained.

- Milestone 1: Next.js, TypeScript, Tailwind, Prisma/SQLite, development access,
  initial insurance data, dashboard, and verification.
- Milestone 2: authorized Texas lead, consent, assignment, callback, intake,
  audit, and immutable timeline operations.
- Milestone 3: deterministic Texas lead classification, readiness, question and
  call plans, AgencyZoom command planning, prompt assets, immutable plan
  versions, and staleness.
- Milestone 4: Ava workflow states, versioned behavior placeholders, human
  approvals, local CRM queue, handoffs, and append-only conversation memory.

## Milestone 5 — policy operations and provider architecture

Status: implemented.

1. Extend rather than replace Milestone 4 policy, approval, queue, handoff, and
   authorization models.
2. Add explicit agency permissions and development users demonstrating author,
   reviewer, administrator, queue operator, operational, and read-only roles.
3. Add complete policy lifecycle metadata, active-content immutability,
   lifecycle events, approval separation, scheduling, activation, retirement,
   and rollback versions.
4. Add deterministic policy validation and current/proposed simulation impact
   comparison.
5. Store the supplied identity, greeting, conversation, verification,
   objection, cross-sell, callback, transfer, and compliance rules as versioned
   structured policy data.
6. Add normalized objection rule data while leaving unapproved exact responses
   empty.
7. Add full append-only handoff disposition and callback state/attempt
   histories, Texas timezone validation, and failed-transfer recovery.
8. Add immutable structured CRM notes and local-only command mappings.
9. Add provider-neutral telephony, realtime voice, and CRM contracts with
   shared errors, retries, idempotency, and simulated adapters.
10. Add and persist 15 deterministic end-to-end sessions.
11. Add queue review/reject/cancel/retry/fail/hold/release controls without an
    execution control.
12. Add data classifications, retention policy/metadata, and immutable
    eligibility reports without deletion.
13. Add an agency-scoped operations dashboard and server actions through the
    command layer.
14. Add unit/integration coverage, regression verifiers, documentation, and
    external-integration review.

## Recommended Milestone 6

Milestone 6 should be a security and integration-readiness hardening milestone,
not live provider rollout:

- business-owner review and signed activation of final policy versions;
- verified compliance-source registry and legal review workflow;
- production identity and fine-grained role administration design;
- durable encrypted provider credential references without storing credentials
  in application records;
- provider contract conformance suites using documented sandbox fixtures;
- durable outbox/inbox design, webhook signature test harness, bounded retry,
  dead-letter/operator review, and reconciliation;
- redaction and retention dry-run expansion with exportable reports;
- observability and incident/audit export design;
- threat model, privacy review, abuse cases, and authorization penetration tests;
- load and concurrency testing for callbacks, handoffs, idempotency, and queue
  operators;
- explicit go/no-go checklist before any live Twilio, OpenAI, or AgencyZoom
  credential is introduced.

Any later live-provider milestone must preserve approval-versus-execution
separation, consent checks, Texas scope, tenant isolation, idempotency, and
auditability.
