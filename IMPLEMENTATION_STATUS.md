# Implementation status

Recorded for FICOS Voice Milestone 6: Production Readiness.

## Completed

- [x] Typed development, test, and production runtime configuration
- [x] Production fail-fast invariants and simulation-only provider mode
- [x] Central future-credential vault and recursive secret redaction
- [x] Request, conversation, and trace correlation IDs
- [x] Structured debug/info/warn/error/fatal logging with PII-safe data
- [x] Closed, runtime-immutable log-event registry and path-specific metadata
      allowlists with safe unknown-error mapping
- [x] Unified machine-code error hierarchy with explicit recoverability
- [x] Durable local jobs, atomic leases, bounded deterministic retries,
      idempotency, scheduled retry, restart recovery, and dead-letter records
- [x] Immutable job attempt, dead-letter, trace, metric, and system audit
      evidence
- [x] Provider-neutral inbox and outbox persistence with delivery/failure states
- [x] HMAC webhook verification framework with timestamp, replay, size, JSON,
      and Zod validation
- [x] Local agency/caller/endpoint/provider rate limiting
- [x] Health, readiness, liveness, dependency, and simulation-status services
- [x] Provider-neutral metric registry and immutable trace services
- [x] Central PII masking, redaction, safe logging, and transcript sanitization
- [x] Secure random IDs/tokens, constant-time comparison, normalization, and
      request limits
- [x] Graceful shutdown, pending-work durability, safe-startup checks, and
      expired-lease recovery
- [x] Serialized, bounded signal/fatal shutdown with best-effort cleanup and a
      fixed safe fallback when structured logging is unavailable
- [x] Process-referenced mandatory cleanup deadlines, monotonic fatal exit
      severity, early process handlers, startup cancellation, and one
      incremental reverse-order cleanup stack for startup and runtime
- [x] Lifecycle-issued cancellation identity with fatal escalation for every
      genuine startup rejection observed during or after clean shutdown
- [x] Canonical signed-data webhook replay identity and atomic reservation
- [x] Replay retention through the complete signed timestamp validity window
- [x] Case-insensitive safe-header persistence allowlist
- [x] Fail-closed required `APP_ENV` and `NODE_ENV` consistency checks
- [x] Protected-file production webhook-key provisioning using canonical
      32-byte Base64URL material, practical human-authored-secret rejection,
      and decoded-byte HMAC/fingerprinting
- [x] Exclusive same-directory secret generation with atomic hard-link
      create-if-absent, canonical force-replacement locking, inode
      revalidation, explicit post-rename commit states, distinct recovery
      outcomes, retained recovery locks, directory fsync, and explicit symlink
      rejection; file-generation success is silent and lock unlink is its final
      fallible operation; standalone print mode has side-effect-free argument
      validation and checked complete-payload delivery
- [x] Fenced job claims and compare-and-set completion/failure
- [x] Lease expiry consumes immutable attempts through dead-letter exhaustion
- [x] Guarded verified-inbox and terminal-outbox state transitions
- [x] Bounded inbox retries with immutable processing-attempt evidence
- [x] Ambient request correlation propagated to business audit records
- [x] Bounded, cycle-safe free-form message, error, and cause sanitization
- [x] Opaque, provider- and canonical-payload-bound webhook verification
      evidence required for executable inbox records
- [x] Immutable persisted verification evidence without signatures or secrets
- [x] Bounded recursive sanitization for nested header and credential payloads
- [x] Per-delivery outbox claim tokens, generations, workers, attempts, and
      lease-aware compare-and-set callbacks
- [x] Expired outbox-claim recovery with bounded retries and immutable audit
      evidence
- [x] Scheduled outbox claims and due-time inbox retry enforcement
- [x] Per-processing inbox claims, expired-lease recovery, deterministic
      backoff, and exactly-once crash-attempt evidence
- [x] Independent inbox identity resolution with ambiguous-collision rejection
- [x] Inclusive in-memory and Prisma replay-retention boundaries
- [x] Sensitive provider/customer/transcript container redaction in logs
- [x] Environment-issued production webhook registry with closed construction,
      approved provider ID/version, rotation checks, and test-only isolation
- [x] Exact signed-byte digest separated from canonical processing-payload
      digest, with authenticated provider event extraction
- [x] Atomic replay reservation, evidence persistence, inbox creation, and
      permanent evidence consumption/binding
- [x] Database evidence-content enforcement across every post-verification
      state, including tenant and verifier provenance
- [x] Tenant- and operation-scoped inbox/outbox idempotency
- [x] Legacy unverified inbox history explicitly quarantined with preserved
      historical status
- [x] Central bounded persistence-safe sanitizer for jobs, messages, failure
      evidence, traces, metrics, and audit metadata
- [x] Mandatory production bootstrap with complete migration-set, live schema,
      live trigger behavior, approved verifier, and recovery verification
- [x] Bootstrap-first production server entry point with no listener on fatal
      configuration or database safety failure
- [x] Environment-issued production verifier fingerprint with no signing secret
      in general runtime configuration
- [x] Closed-over runtime-immutable verifier lookup and deeply immutable
      JSON-compatible processing payloads
- [x] One-to-one immutable webhook intake receipts binding replay, evidence,
      inbox, tenant, verifier fingerprint, hashes, event identity, and nonce
- [x] Immutable trusted inbox payload/replay fields and database-enforced
      terminal state graph with claim-result fencing
- [x] Tenant-, queue-, operation-, and idempotency-scoped durable jobs
- [x] Privacy-default durable payload allowlisting and fingerprint-only
      before/after business audit metadata
- [x] Explicitly transactional trusted-intake table rebuild with forced-failure
      rollback coverage
- [x] Rollback-only live startup probes for actual trust and state triggers
- [x] Independent-connection SQLite idempotency races and real production-entry
      fail-closed port tests
- [x] Production/test webhook provenance separation, canonical 32-byte Base64URL
      production signing secrets, and private verifier-fingerprint handling
- [x] Canonical symlink-free SQLite path validation before open with
      device/inode confirmation and protected-directory enforcement
- [x] Privacy-sensitive primitive persistence defaults and concurrency-safe
      first-start verifier registration provisioning
- [x] Allowlist-based structured-log metadata with root-text and numeric-PII
      redaction
- [x] Fail-closed production SQLite ownership validation on runtimes without an
      effective service UID
- [x] All Milestone 1–5 behavior and simulation boundaries preserved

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

- `20260728023943_production_readiness`
- `20260728032945_production_readiness_review_hardening`
- `20260728035949_verified_inbox_and_message_claim_fencing`
- `20260728043000_enforce_verified_inbox_eligibility`
- `20260728050000_trusted_atomic_webhook_intake`
- `20260728060000_release_trust_integrity`
- `20260728070000_inbox_completion_lease_enforcement`

This migration adds durable jobs and immutable attempt/dead-letter evidence,
provider-neutral inbox/outbox records, webhook replay records, correlation
columns on business audit, trace events, metric events, and infrastructure
system audit. SQLite triggers prevent modification or deletion of operational
evidence.

The review-hardening migration adds per-claim token/generation fencing, bounded
inbox retry configuration, immutable inbox processing attempts, and update/
delete prevention triggers for that attempt evidence.

The verification-and-message-fencing migration adds immutable webhook
verification evidence; provider/payload lookup indexes; outbox delivery claims,
generations, workers, and leases; and inbox processing claims, generations,
workers, and leases. It also adds indexes for due delivery, due retry, expired
claim recovery, and claim lookup.

The inbox-eligibility migration quarantines unfinished legacy messages that
lack trusted evidence and adds database triggers requiring evidence for every
executable inbox state and making Rejected terminal.

The trusted-intake migration scopes inbox and outbox identity by tenant and
operation, separates exact and processing digests, adds immutable versioned
verifier registrations and runtime schema metadata, permanently binds evidence
to one inbox row, rebuilds failure storage with fingerprints, and enforces the
complete evidence-content join with SQLite triggers. Existing unverifiable
inbox history is retained as terminal Rejected or Quarantined history; it is not
silently promoted or attached to new evidence.

The release-trust migration scopes durable-job idempotency by agency, queue,
job type, and caller key; adds verifier configuration fingerprints and
one-to-one immutable intake receipts; binds accepted replay, evidence, payload,
provider-event, and verifier fields; adds processing-result claim fencing; and
enforces the legal inbox state graph. Both final trust migrations execute in
explicit SQLite transactions.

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

| Check                       | Result                                                                    |
| --------------------------- | ------------------------------------------------------------------------- |
| Prisma Client generation    | Passed — Prisma Client 7.9.0 generated                                    |
| Migration deployment        | Passed — 16 migrations, no pending migrations                             |
| Database seed               | Passed — Milestone 1–5 data recreated with hardened M6 schema             |
| Unit and integration tests  | Passed — 20 files, 376 tests                                              |
| Focused remediation tests   | Passed — 2 files, 90 generator, recovery, and real-production-entry tests |
| Milestone 3 regression      | Passed — Auto, Home, bundle, Unknown, isolation                           |
| Milestone 4 regression      | Passed — workflow, approval, queue, handoff, isolation                    |
| Milestone 5 verifier        | Passed — policy, simulation, retention, provider boundary                 |
| Type checking               | Passed — `tsc --noEmit`                                                   |
| ESLint                      | Passed — zero warnings                                                    |
| Formatting                  | Passed — all files match Prettier                                         |
| Production build            | Passed — optimized Next.js 16.2.11 build                                  |
| Development runtime         | Passed — sign-in 200, unauthenticated redirect, authenticated page 200    |
| Production runtime          | Passed — sanitized silent launcher, sign-in 200, graceful shutdown        |
| Fail-closed runtime         | Passed — missing `APP_ENV` exited 1 and port remained unbound             |
| Cross-agency authorization  | Passed — authenticated other-agency lead route returned 404               |
| Milestone 6 verifier        | Passed — runtime, persistence, and no-network boundaries                  |
| External-integration review | Passed — no production SDK or source network client                       |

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
- production queue workers, distributed rate limiting, live webhook routes,
  monitoring exporters, and automated dead-letter replay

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
- Structured observability is local; no external log, trace, or metric exporter
  is configured.
- SQLite leasing is appropriate for local validation, not a distributed worker
  fleet.
- Health and webhook components are services only; production endpoints remain
  deliberately unexposed.
- The production entry handles `SIGTERM` and `SIGINT`; deployment-specific
  drain deadlines and orchestration hooks remain deferred.
- SQLite has no role-level write privileges or native HMAC function; database
  triggers enforce relational consistency, replay uniqueness, tenant scope,
  immutability, and legal state transitions. Cryptographic verification remains
  in the trusted service boundary; unrestricted SQL writers are privileged
  administrators outside that guarantee.
- Bootstrap provisions the environment-derived verifier fingerprint once on a
  fresh registration. A changed secret fails closed and requires an explicit
  reviewed rotation operation; migrations contain no deployment fingerprint.
- The bounded sanitizer does not claim to identify arbitrary encoded or
  encrypted secrets such as unknown Base64 blobs.

## Recommended Milestone 7

Complete business-owner policy review, compliance-source verification, threat
modeling, production identity/authorization, secret-manager integration,
provider sandbox contract tests, queue reconciliation and operator recovery,
observability exporters, privacy review, and load/concurrency testing before
introducing live provider credentials.
