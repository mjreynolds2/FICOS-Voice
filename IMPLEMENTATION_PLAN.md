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

## Milestone 2 — Texas business operations

Status: implemented.

Milestone 2 remains provider-independent and implements first-party workflow
commands:

1. Membership-derived agency authorization for reads and writes.
2. Zod-validated transactional command service.
3. Lead lifecycle, assignment, status, contact, intake, callback, and consent
   commands.
4. Explicit known, unknown, skipped, and not-asked answer handling.
5. Transactional audit and immutable timeline events.
6. Optimistic version checks and duplicate detection.
7. Accessible server-action forms and integration tests.

Milestone 2 does not place calls. Calling should be a later milestone after
consent evaluation, jurisdictional policy, provider error handling, transfer
policy, Ava disclosure rules, and operational observability are specified.

## Milestone 3 — Texas decision engine

Status: implemented.

1. Centralized and versioned Texas-only rules registry.
2. Multi-signal Auto, Home, Auto and Home, Unknown, and Conflicting
   classification.
3. Transparent readiness and append-only consent evaluation.
4. Missing-information and ordered question plans using explicit answer states.
5. Product, bundle, call-flow, and next-action recommendations.
6. Internal AgencyZoom source metadata and non-executing command plans.
7. Versioned internal prompt assets with no OpenAI request.
8. Immutable persisted plan versions, staleness checks, audit, and timeline.
9. Authorized operational UI and deterministic unit/integration coverage.

Milestone 3 produces no legal conclusion, underwriting decision, quote, call,
CRM update, or AI-model output.

## Recommended Milestone 4 — approval and operator workflow

- Human approval/cancellation commands for planned AgencyZoom actions
- Task completion and disposition workflows
- Agency-specific, code-reviewed configuration overlays that preserve Texas
  scope
- Decision-plan comparison and printable licensed-staff handoff
- Verified compliance-policy review with sources clearly separated from
  internal FICOS rules
- Adapter contracts, retry policy, and sandbox-only AgencyZoom integration
  design without live production execution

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
