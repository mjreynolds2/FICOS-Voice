# Implementation plan

## Milestone 1 — foundation and read-only operations

Status: implemented.

1. Establish the Next.js, TypeScript, Tailwind, Prisma, SQLite, Zod, Vitest,
   ESLint, and Prettier foundation.
2. Model agency tenancy, lead intake, consent, call history, transcripts, audit
   history, and idempotency.
3. Create and apply an initial migration.
4. Seed fictional multi-agency development data.
5. Isolate a development-only access gate.
6. Build the agency overview and lead detail experience.
7. Document architecture, boundaries, and verification.

## Recommended Milestone 2 — safe lead operations

Milestone 2 should remain provider-independent and focus on first-party workflow
commands:

1. Replace fixed agency selection with membership-derived agency context.
2. Add a server-side command service with Zod input schemas.
3. Add lead assignment and status-transition commands.
4. Add structured auto/home intake update commands with explicit unknown
   handling.
5. Add append-only consent-recording and consent-withdrawal commands.
6. Write audit events transactionally with every business mutation.
7. Add optimistic concurrency or version checks to prevent stale overwrites.
8. Add agency-scoped authorization tests and command idempotency tests.
9. Add accessible forms, validation feedback, and read-after-write updates.
10. Define import contracts for leads without connecting AgencyZoom yet.

Milestone 2 should not place calls. Calling should be a later milestone after
consent evaluation, jurisdictional policy, provider error handling, transfer
policy, Ava disclosure rules, and operational observability are specified.

## Later milestones

### Provider adapters

- AgencyZoom ingestion and synchronization behind an adapter boundary
- Twilio call orchestration behind a transport boundary
- OpenAI Realtime session orchestration behind an assistant boundary
- durable retries and agency-scoped idempotent commands

### Production access and operations

- production identity provider
- membership-based authorization
- secret management
- deployment and environment strategy
- structured telemetry, alerting, and retention controls
- billing and plan enforcement

### Voice operations

- pre-call consent and policy evaluation
- outbound and inbound calling
- Ava identity and agency disclosure enforcement
- live transfer state machine
- transcript redaction and retention
- failure recovery and human escalation
