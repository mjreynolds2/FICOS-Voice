# Implementation status

Recorded for FICOS Voice Milestone 5: Policy Operations and Provider-Ready
Integration Architecture.

## Completed

- [x] Agency-scoped policy authoring and version creation
- [x] Draft, Submitted for Review, Changes Requested, Approved, Scheduled,
      Active, Superseded, Retired, and Rejected lifecycle states
- [x] Separate author/reviewer/administrator duties and emergency permission
- [x] Approved-only activation, active-version immutability, supersession, and
      rollback candidate versions
- [x] Immutable policy lifecycle and deterministic impact preview history
- [x] Seeded supplied business rules without invented final scripts
- [x] Twelve normalized objection types with approved intents only where given
- [x] Configurable transfer timeout at system, district, and agency scope
- [x] Full handoff disposition lifecycle and append-only events
- [x] Callback lifecycle, immutable attempts, and Texas Central/Mountain time
- [x] Failed-transfer callback, local task, handoff summary, and CRM plan
- [x] Twenty structured CRM note categories and immutable note records
- [x] Provider-neutral telephony, realtime voice, and CRM contracts
- [x] Simulated telephony, realtime voice, and AgencyZoom adapters
- [x] Shared provider error taxonomy, retry classification, and idempotency
- [x] Fifteen deterministic end-to-end simulations with persisted reports
- [x] Provider-event idempotency and duplicate-ignore audit
- [x] Queue review, approve, reject, cancel, retry, fail, hold, and release
      service controls
- [x] No real execute control in the dashboard
- [x] Explicit agency permission grants and seeded author, reviewer,
      administrator, queue operator, operational, and read-only users
- [x] Data classification and retention metadata for requested record types
- [x] Immutable retention eligibility reports; no automatic deletion
- [x] Agency-scoped operations dashboard with clear simulated/draft/approved
      labels
- [x] Command-layer writes, audit records, timeline records, and cross-agency
      denial
- [x] Draft business-owner source at
      `docs/AVA_OPERATING_MANUAL_SOURCE.md`

## Migrations

- `20260727212601_policy_operations_provider_architecture`
- `20260727212800_policy_operations_immutability`

The first migration adds permissions, policy lifecycle and previews, objections,
queue/operator metadata, handoff/callback history, structured notes, provider
sessions/events, transfer-timeout precedence, and retention records. It maps
the previous Milestone 4 enum values without discarding data.

The second migration enforces active policy-content and active objection-rule
immutability plus update/delete prevention for lifecycle, preview, queue,
handoff, callback, note, provider, simulation-session, and retention-preview
history.

## Seed data

- 7 development users and 2 isolated fictional Texas agencies
- explicit author, reviewer, administrator, queue, handoff, callback,
  simulation, retention, and read-only demonstrations
- system, district, and agency transfer timeout configurations
- 9 active approved supplied-policy categories
- an awaiting-review version, a draft CRM-note mapping, and a scheduled policy
- all 12 supplied objection types
- callback recovery and complete local handoff metadata
- structured bundle and callback notes
- local reviewed AgencyZoom queue record with zero attempts
- 8 retention policies and classified callback metadata
- 15 passing deterministic simulation sessions and provider-event history
- all prior lead, intake, consent, decision-plan, workflow, and audit fixtures

No seed record contains a production credential or claims a live provider
action occurred.

## Verification results

Final executed results are recorded at completion. Required checks:

| Check                          | Result                                                                 |
| ------------------------------ | ---------------------------------------------------------------------- |
| Prisma Client generation       | Passed — Prisma Client 7.9.0 generated                                 |
| Migration deployment           | Passed — 9 migrations, no pending migrations                           |
| Database seed                  | Passed — Milestone 1–5 fictional records recreated                     |
| Unit and integration tests     | Passed — 13 files, 75 tests                                            |
| Milestone 3 regression         | Passed — Auto, Home, bundle, Unknown, isolation                        |
| Milestone 4 regression         | Passed — workflow, approval, queue, handoff, isolation                 |
| Milestone 5 verifier           | Passed — policy, simulation, retention, provider boundary              |
| Type checking                  | Passed — `tsc --noEmit`                                                |
| ESLint                         | Passed — zero warnings                                                 |
| Formatting                     | Passed — all files match Prettier                                      |
| Production build               | Passed — optimized Next.js 16.2.11 build                               |
| Development runtime            | Passed — sign-in 200, unauthenticated redirect, authenticated page 200 |
| Production runtime             | Passed — server ready, sign-in 200, protected route redirected         |
| Authenticated operations route | Passed — policy, queue, simulation, and retention labels rendered      |
| Cross-agency authorization     | Passed — authenticated other-agency lead route returned 404            |
| External-integration review    | Passed — no production SDK or network client in adapters               |

## Deferred

- real Twilio, OpenAI, OpenAI Realtime, or AgencyZoom calls
- provider credentials, production SDKs, webhooks, polling, and synchronization
- outbound/inbound calls, live voice, recordings, whisper, conferences, DTMF
- live transfer and external notifications
- autonomous policy activation or command execution
- automatic deletion or production redaction
- final production prompts and unapproved objection scripts
- unapproved Farmers product data, sales claims, or underwriting rules
- carrier quotes, underwriting, eligibility, binding, and legal conclusions
- production authentication, payments, and deployment infrastructure

## Known limitations

- Development authentication is intentionally unsuitable for production.
- SQLite is the local development database.
- Seeded active policies represent supplied source material in a development
  implementation; business-owner review is still required before production.
- Direct-AI-question exact wording remains intentionally unconfigured.
- Unknown objection response arrays remain empty pending approval.
- Provider simulators validate application contracts, not actual provider APIs.
- Queue execution fields remain for a future adapter, but no executor exists.
- The local notification framework uses agency tasks; it sends no external
  notification.
- Retention durations are development configuration for preview architecture,
  not a legal retention conclusion.
- Role administration UI, production secrets, observability, and deployment
  remain absent.

## Recommended Milestone 6

Complete business-owner policy review, compliance-source verification, threat
modeling, production identity/authorization design, provider sandbox contract
tests, durable outbox/inbox and webhook-validation design, reconciliation,
observability, privacy/redaction review, and load/concurrency testing before
introducing live provider credentials.
