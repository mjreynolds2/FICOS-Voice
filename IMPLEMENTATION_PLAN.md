# Implementation plan

## Milestones 1–3

Status: implemented.

- Milestone 1 established the Next.js, TypeScript, Tailwind, Prisma, SQLite,
  access-gate, data, dashboard, and testing foundation.
- Milestone 2 added authorized Texas lead, consent, assignment, callback,
  intake, audit, and immutable timeline commands.
- Milestone 3 added deterministic classification, readiness, question/call
  planning, Texas rules, prompt assets, AgencyZoom planning, immutable plan
  versions, and plan staleness.

## Milestone 4 — Ava operating system framework

Status: implemented.

1. Add an agency-scoped, versioned policy registry for all requested Ava
   behavior categories without inventing policy content.
2. Add a versioned technical conversation-transition registry and pure,
   deterministic state validator.
3. Persist workflows and immutable state transitions transactionally.
4. Add audited call-plan, command, override, rejection, cancellation, and
   resubmission approvals.
5. Add a local-only AgencyZoom execution queue with explicit lifecycle and
   idempotency.
6. Add structured licensed-agent handoff persistence without live transfer.
7. Add append-only persistent conversation memory.
8. Expand dashboard and lead-detail operations for human-controlled workflows.
9. Seed realistic local records while clearly labeling non-executed behavior.
10. Add unit and SQLite integration coverage for every subsystem.

## Recommended Milestone 5 — policy authoring and operator work management

Milestone 5 should remain provider-independent:

- define reviewed agency policy content and precedence with explicit activation
  workflow; do not auto-activate drafts
- add policy validation, comparison, activation/retirement, and rollback
- add handoff accept, reassign, complete, and cancel commands
- add callback work-item completion and disposition
- add queue operator retry/cancel controls while keeping execution adapter-free
- add decision-plan and policy impact previews
- add retention/redaction classification for future transcript and memory data
- add approval separation-of-duties rules only after business owners define them
- document verified compliance sources separately from internal FICOS policy

## Later provider work

Only after policy and security review:

- verified AgencyZoom sandbox contract and adapter
- durable outbox/executor with bounded retry and observability
- Twilio transport boundary
- OpenAI Realtime session boundary
- Ava disclosure enforcement and approved prompt assembly
- live-transfer orchestration
- production identity, secrets, deployment, telemetry, and retention controls

Provider work must not treat approval as execution and must preserve
agency-scoped authorization, idempotency, audit, and explicit consent checks.
