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

## Milestone 6 — production readiness

Status: implemented and awaiting review.

1. Centralize strongly typed development, test, and production runtime
   configuration with fail-fast production invariants.
2. Centralize future credential loading in a redacting vault without adding
   provider SDKs or credentials.
3. Add request, conversation, and trace correlation plus structured,
   privacy-safe logging.
4. Add provider-neutral durable local jobs with atomic leases, deterministic
   backoff, idempotency, immutable attempts, dead-letter evidence, and restart
   recovery.
5. Add durable inbox/outbox records without a network dispatcher.
6. Add provider-neutral webhook signature, timestamp, replay, size, and schema
   validation without exposing production endpoints.
7. Add a local scoped rate limiter, unified recoverable error hierarchy,
   security helpers, and PII utilities.
8. Add health/readiness/liveness, metrics, traces, infrastructure audit,
   graceful shutdown, and safe-startup services.
9. Preserve all Milestone 1–5 behavior and expand regression coverage beyond
   100 tests.
10. Document the provider boundary and run migration, seed, regression,
    production build, runtime, and external-network reviews.
11. Apply review hardening for signed-data replay identity, atomic reservation,
    safe header persistence, fail-closed environment selection, fenced job
    claims, bounded crash recovery, guarded message transitions, and ambient
    correlation propagation.
12. Bind inbox eligibility to opaque persisted webhook evidence, recursively
    sanitize persisted provider payloads, fence every inbox/outbox callback,
    enforce scheduled and retry times, recover expired inbox claims, reject
    ambiguous inbound identities, retain replay reservations through the
    inclusive boundary, and redact sensitive free-form log containers.
13. Replace raw-secret verifier construction with a validator-issued,
    versioned trusted registry; split exact signed-byte and transformed payload
    digests; commit replay, evidence, inbox, and binding atomically.
14. Scope message identities by tenant and operation, enforce evidence contents
    in SQLite, quarantine unverifiable history, centralize persistence-safe
    payload/failure sanitization, and fail production startup on live database
    or recovery invariant failures.
15. Bind production verifiers to the real environment, close definitions inside
    a runtime-immutable registry, and deeply detach/freeze processing payloads.
16. Add one-to-one intake receipts, immutable trusted payload fields, terminal
    inbox transitions, tenant-scoped durable jobs, and privacy-default durable
    persistence.
17. Verify the security boundary with transactional migration rollback,
    rollback-only live trigger probes, independent SQLite connections, and the
    actual production server entry point.
18. Provision verifier fingerprints from the deployment secret at bootstrap,
    enforce service-owned SQLite permissions, use database-time inbox completion
    fencing, and normalize multi-connection SQLite contention.
19. Separate production and test verifier trust, reject predictable signing
    secrets, validate canonical symlink-free SQLite paths before open, redact
    unapproved primitive durable data, and converge concurrent first-start
    verifier provisioning.
20. Require decoded 32-byte canonical Base64URL webhook keys, apply strict
    allowlist-oriented structured logging, and fail closed when the production
    service UID cannot be verified.
21. Require protected-file webhook-key provisioning, reject practical
    human-authored key material with a reviewed strength estimator, close the
    root log-event registry, enforce path-specific metadata privacy, and
    serialize bounded signal/fatal shutdown cleanup.
22. Keep mandatory cleanup timeouts process-referenced, make fatal exit
    severity monotonic, install handlers before asynchronous startup, unify
    incremental startup/runtime resource cleanup, and atomically replace only
    validated regular secret files.
23. Bind expected startup cancellation to the exact lifecycle instance,
    escalate every other late startup rejection, use atomic hard-link
    create-if-absent semantics, and serialize force replacement with a
    canonical exclusive destination lock.
24. Record the force-rename commit boundary explicitly, distinguish
    verification/durability/lock-cleanup outcomes, and retain recovery locks
    after unresolved committed replacements.
25. Make protected-file generation success silent, set failure status
    independently of fixed best-effort stderr output, and keep owned-lock unlink
    as the final fallible force-success operation.
26. Parse print and protected-file commands as mutually exclusive modes before
    side effects, and require complete checked delivery of one validated print
    payload.

## Recommended Milestone 7

Milestone 7 should validate production architecture under concurrency before
any live-provider rollout:

- business-owner review and signed activation of final policy versions;
- verified compliance-source registry and legal review workflow;
- production identity, session hardening, and fine-grained role administration;
- deployment secret-manager adapter returning references rather than storing
  credentials in application records;
- provider contract conformance suites using documented sandbox fixtures;
- queue concurrency/load tests, operator dead-letter recovery, reconciliation,
  and distributed rate-limit design;
- redaction and retention dry-run expansion with exportable reports;
- observability exporter and incident/audit export design;
- threat model, privacy review, abuse cases, and authorization penetration tests;
- explicit go/no-go checklist before any live Twilio, OpenAI, or AgencyZoom
  credential is introduced.

Any later live-provider milestone must preserve approval-versus-execution
separation, consent checks, Texas scope, tenant isolation, idempotency, and
auditability.
