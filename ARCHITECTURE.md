# FICOS Voice architecture

## System boundary

The intended future path remains:

```text
Lead source → AgencyZoom → FICOS middleware → Twilio
            → OpenAI Realtime → AgencyZoom → agency owner
```

Milestone 6 adds a production-readiness control plane around the existing
Milestone 5 provider seams. Every
provider adapter is simulated. “Provider event,” “transfer,” “session,” and
“command result” mean a local deterministic record unless explicitly stated
otherwise.

## Application layers

```text
Next.js App Router
├── development-only access gate
├── protected lead operations
└── protected policy/provider operations

Server application layer
├── agency context and explicit permissions
├── Zod command validation
├── transactional command/services
│   ├── lead and decision plans
│   ├── policy lifecycle and impact previews
│   ├── callbacks, handoffs, and structured notes
│   ├── local CRM queue controls
│   ├── simulation/provider events
│   └── retention classification and previews
├── deterministic engines
│   ├── Texas lead decision engine
│   ├── workflow state machines
│   ├── policy validation and comparison
│   └── 15 provider simulation scenarios
└── provider-neutral ports
    ├── TelephonyProvider
    ├── RealtimeVoiceProvider
    └── CrmProvider

Infrastructure adapters
├── SimulatedTelephonyProvider
├── SimulatedRealtimeVoiceProvider
└── SimulatedAgencyZoomAdapter

Production-readiness services
├── validated runtime configuration + centralized secret vault
├── approved versioned webhook-verifier registry + mandatory bootstrap
├── correlation context + structured logger + PII redaction
├── durable jobs + immutable attempts + dead-letter evidence
├── provider-neutral inbox/outbox + webhook verification
├── local scoped rate limiter
├── health + readiness + liveness + dependency status
├── metrics + immutable trace events + system audit
└── graceful shutdown + startup/restart recovery

Prisma + local SQLite
├── tenant, membership, permission, lead, intake, consent, task
├── immutable timeline, audit, decision plans, and conversation history
├── policy versions, lifecycle events, impact previews, objection rules
├── handoff and callback lifecycle records
├── local queue and operator events
├── structured CRM notes
├── simulated sessions and provider events
└── retention policies, metadata, and eligibility previews
    durable jobs, inbox/outbox, replay records, traces, metrics, and system audit
```

UI components do not write to the database. Server actions invoke command
services. Each command rechecks authentication context, agency membership,
permission, and resource agency ownership inside its transaction.

## Production configuration and credential boundary

The runtime configuration parser validates untrusted values, but it does not
issue production verifier trust. The production composition root accepts no
configuration object: it snapshots the real process environment, rejects inline
webhook keys, and opens the protected file named by
`WEBHOOK_SIGNING_SECRET_FILE`. That file and its canonical directory must be
service-owned, non-symlinked, and not group- or world-writable. The encoded
value is read once, validated, decoded, and discarded; general runtime
configuration contains only the secret-file path.

Development, test, and production have explicit modes. Production rejects the
development access gate. The production webhook secret is exactly 32 bytes
represented as canonical 43-character unpadded Base64URL. Structural byte
checks and a reviewed password-strength estimator with a deployment-specific
dictionary reject practical human-created material. This is an accidental
misconfiguration control, not a mathematical proof of randomness; secure
generation remains a deployment responsibility. The verifier uses decoded
bytes for HMAC and fingerprint operations and closes a private copy inside the
single production registry. `simulation` is the only accepted provider mode in
Milestone 6. Before readiness, bootstrap derives the fingerprint from those
bytes and performs the registration's only allowed null-to-value provisioning.
A later mismatch fails closed. Secret rotation is a reviewed deployment
operation, not a general application capability.

Credential loading is centralized in an immutable vault. Secret wrappers redact
serialization and require an explicit `reveal()` at the future adapter boundary.
Structured logs accept only closed-registry root event codes. Metadata uses
exact path/value allowlists, sensitive parent contexts always win, unknown error
classes map to a safe code, and raw messages and stack lines are omitted.

```text
process environment ──→ Zod non-secret configuration
       │
       └── protected secret-file path
                       │
                       ▼
         owned regular file ──invalid──→ fail startup
                       │
                       ├── decoded bytes ──→ closed verifier/HMAC
                       └── encoded temporary ──→ discarded
```

## Correlation and observability

Every production-readiness operation carries `requestId`, `conversationId`, and
`traceId`. Async-local correlation makes these available to structured log
records. Logs always include timestamp, level, component, and all correlation
identifiers. Trace and metric records are append-only in SQLite.

Trace operation names cover policy execution, conversation lifecycle,
callbacks, handoffs, authorization checks, and dashboard operations. The metric
registry defines active conversations, callback/handoff depth, processing
latency, policy execution, errors, and retries without coupling the domain to a
Prometheus client.

## Durable jobs, inbox, and outbox

```text
Pending/Scheduled → Processing → Completed
                         │
                         ├── retryable → Retry Scheduled ──→ Processing
                         └── final/nonretryable → Dead Letter
```

Jobs are unique by queue and idempotency key. Conflict-aware insertion turns
concurrent duplicates into the same idempotent result. Atomic claims increment
a generation and issue a cryptographically random fencing token. Completion or
failure compares job, status, worker, generation, token, attempt count, and an
unexpired lease before committing.

Each completed, failed, or expired lease appends an immutable attempt.
Expiration consumes an attempt, applies deterministic bounded backoff, and
dead-letters after `maxAttempts`; repeated worker death cannot execute forever.
Stale workers cannot report results after recovery or reassignment, even when a
worker ID is reused.

Inbox identities are unique by agency scope plus idempotency key and by agency
scope plus provider/event ID. Outbox identity is unique by agency scope,
provider, operation type, and idempotency key. Conflict-aware resolution uses
every scoped selector, so concurrent duplicates never expose a raw uniqueness
failure or return another tenant's row; incompatible selectors fail closed.

Persisted headers use a case-insensitive metadata allowlist. Payloads, job
payloads, failure evidence, audit metadata, trace attributes, and metric labels
use one bounded, path-local-cycle-safe sanitizer. It applies the header
allowlist to nested containers, removes credential aliases, sanitizes
credential-bearing URLs and bounded serialized JSON, distinguishes shared
references from cycles, and never mutates caller data. Failures persist only a
machine code, generic summary, retryability, class, safe provider category,
correlation, and bounded diagnostic fingerprint.

Only an internally constructed registry backed by a validator-issued runtime
configuration can create a production-trusted verification candidate. Test
registries are isolated and reject production environments. The active
registry and database registration must agree on verifier ID, configuration
version, and provider.

Durable intake separates exact provider bytes from the processing
representation. Signature validation and replay identity use a digest computed
before JSON parsing. Zod may strip, default, coerce, or transform data; the
result receives its own fixed-code-unit-order canonical digest. One database
transaction reserves replay identity, persists immutable evidence, creates the
inbox row, and binds evidence permanently to that row. Rollback leaves no
reservation or evidence.

SQLite triggers require evidence for Validated, Processing, Retry Scheduled,
Processed, Failed, and Dead Letter states. Tenant, provider, authenticated event
ID, exact digest, processing digest, replay identity, verifier ID/version, and
permanent inbox binding must all match. Rejected and Quarantined records are
terminal. Legacy rows without exact-byte provenance retain their former state
in `legacyStatus` and are explicitly quarantined.

Inbox processing issues a cryptographically random claim token and monotonically
increasing generation with a worker and lease. Completion and failure compare
all claim fields, attempt count, status, and unexpired lease. Retry claims
enforce `nextAttemptAt`. Recovery atomically consumes expired processing leases,
appends immutable `LEASE_EXPIRED` attempt evidence, applies deterministic
backoff, and reaches Dead Letter at `maxAttempts`.

Outbox claims enforce `scheduledAt`, status, attempt count, token, generation,
worker, and lease. Success and failure callbacks require the exact claim
returned when delivery began. Delivered is terminal, exact duplicate
acknowledgements are idempotent, and callbacks from an earlier attempt cannot
affect a later attempt even when the worker ID is reused. Expired outbox claims
atomically consume an attempt, retry with deterministic backoff, and dead-letter
at exhaustion with immutable system-audit evidence. Neither subsystem has a
network dispatcher.

## Webhook and request security

The webhook framework verifies HMAC signatures with constant-time comparisons,
validates timestamps, enforces byte limits, parses JSON, and applies the
configured provider schema. A provider-specific extractor obtains the event ID
from the exact signed payload; callers cannot override it. Providers without an
event ID use a deterministic identity derived from provider, timestamp, and
exact-byte digest. Replay identity includes provider, verifier ID/version,
signature version, signed timestamp, and exact-byte digest. Retention remains
active through the inclusive `signed timestamp + tolerance` boundary, including
valid future clock skew. No production webhook endpoint is exposed.

Schema output is normalized to JSON-compatible data, detached from parser and
caller references, sanitized under the provider persistence policy, hashed,
and deeply frozen. Unsupported mutable values such as dates, maps, sets, typed
arrays, class instances, cycles, and non-finite numbers are rejected.

Atomic intake creates a replay reservation, verification evidence, a one-to-one
intake receipt, and the executable inbox row in one SQLite transaction. The
receipt binds tenant, provider event, verifier/version, environment
fingerprint, exact and processing hashes, replay identity, inbox/evidence IDs,
and a transaction nonce. Triggers make accepted trust artifacts permanent,
make the original payload and trust columns immutable, require unexpired fenced
claim completion using database time, and prevent terminal state reopening.
This structure enforces atomicity, relational consistency, replay uniqueness,
tenant scope, and state integrity. It does not prove that an unrestricted SQL
writer performed cryptographic verification. HMAC verification and intake
attestation are responsibilities of the trusted service process.

Production SQLite deployment grants write access only to the service identity
and reviewed database administrators. Bootstrap rejects a database file or
canonical containing directory that is not service-owned or is group/world
writable. Configured paths must be symlink-free; startup validates the canonical
target before SQLite opens and confirms the same device and inode afterward.
Because SQLite has no role-level grants, an actor with unrestricted direct
write access is privileged and outside the cryptographic trust model.
This deployment model currently supports POSIX service runtimes only. If the
effective service UID cannot be obtained, ownership is unverifiable and startup
fails closed.

Production and test webhook verification use disjoint provenance domains. The
production composition root creates exactly one verifier registry, retains its
configuration fingerprint in a private closure, and exposes only verification,
idempotent registration provisioning, and registration matching operations.
Test-only verifier construction is not imported by the production graph, and a
test candidate remains unacceptable even when all visible fields match.

Security helpers also provide cryptographic IDs, URL-safe tokens, input
normalization, schema validation, and bounded payload handling.

The local fixed-window limiter scopes buckets by agency, caller, endpoint, and
provider. It is intentionally a development implementation; a live deployment
will require a distributed atomic backend.

## Health and recovery

Health is a service contract with separate liveness, readiness, dependency, and
simulation status. The canonical
`env -u NODE_OPTIONS -u NODE_PATH -u npm_config_node_options npm run --silent start`
launcher removes inherited Node execution controls before npm, starts the
reviewed entry without lifecycle banners, and completes bootstrap before
constructing the HTTP listener; Next server instrumentation repeats the guard
inside the application runtime. The entry optionally reads only the fixed
project-root `.env`, preserves preexisting values, and discards all
`NODE_OPTIONS`, `NODE_PATH`, `npm_config_node_options`, `DOTENV_CONFIG_*`, and
`DOTENV_KEY` controls. Bootstrap validates environment-issued configuration,
every required migration, schema version, actual
tables/indexes/triggers, the production-approved verifier fingerprint, database
connectivity, restart recovery, and live trigger behavior. Rollback-only probes
attempt unsigned executable inserts and updates, evidence mismatches,
trusted-field mutation, terminal reopening, receipt reuse, cross-tenant
identities, deletion of immutable trust artifacts, valid and expired processing
completion, and stale generation fencing.
Any failure produces a sanitized structured fatal record and a non-zero exit
before traffic is accepted. A single bounded shutdown controller is installed
before asynchronous startup and serializes SIGINT, SIGTERM, unhandled
rejection, uncaught exception, and startup-failure handling. Database,
application, and listener cleanup register as each resource is created.
Shutdown aborts further startup and prevents a later listener bind. The
reverse-order cleanup stack attempts every application, worker, observability,
and Prisma step even if an earlier step fails. Mandatory timeout handles remain
referenced so a handle-free process cannot exit before classifying a hung step.
Repeated events reuse the same cleanup promise, while fatal exit severity is
monotonic and can still escalate after clean cleanup completes. Expected
startup cancellation is identified by an object issued by the exact aborted
lifecycle; error names, messages, generic abort errors, and shutdown state do
not confer cancellation status. Cleanup
failures emit only closed-registry events and sanitized codes; logger failure
falls back to a fixed literal. Pending work remains durable in SQLite.

Secret generation prepares and fsyncs a same-directory protected temporary
file. Non-force creation commits with an atomic hard link, so an existing or
concurrently created destination is never replaced. The successful link is
recorded immediately as `COMMITTED_UNVERIFIED`; later verification,
temporary-name cleanup, and directory-durability failures use distinct
`FICOS_SECRET_CREATION_COMMITTED_*` outcomes and never claim that retry is
pre-commit-safe. Force replacement is
serialized by an exclusively created canonical destination lock, revalidates
the original device/inode under that lock, atomically renames the prepared
inode, records the rename immediately as `COMMITTED_UNVERIFIED`, verifies the
committed identity and production-loadable contents, advances to
`COMMITTED_VERIFIED`, and fsyncs the directory. The owned lock is removed only
after those checks succeed. A post-rename verification, durability, or lock
cleanup failure returns a distinct committed recovery code and retains the
canonical lock whenever safely possible, preventing a blind second rotation.
A pre-commit failure uses a separate retryable-after-correction code.
Protected-file success is silent: the fully prepared in-memory success result
precedes owned-lock unlink, unlink is the final fallible success-path operation,
and exit status `0` is authoritative. Fixed failure codes use synchronous
best-effort stderr writes only after the exit status and filesystem recovery
state are established, so unavailable output cannot alter lock retention. This
assumes the required service-owned, non-group-writable, non-world-writable
directory and does not claim protection from root or malicious code running as
the service identity.

Generator arguments are parsed completely before entropy or filesystem work.
The public machine-readable command is
`npm run --silent secret:generate -- --print`; npm quiet mode prevents lifecycle
banner contamination. Standalone `--print` is mutually exclusive with file
options and emits one validated 44-byte payload through a checked synchronous
write loop. Short writes continue from the same buffer; zero progress or
descriptor failure is a non-zero print-delivery failure with no disk or stderr
secret fallback.

## Immutable operational evidence

`DurableJobAttempt`, `DeadLetterJob`, `TraceEvent`, `MetricEvent`, and
`SystemAuditEvent` are protected by SQLite update/delete triggers.
`SystemAuditEvent` expands the existing business audit with infrastructure
events such as configuration validation, authorization change, queue action,
simulation, startup/shutdown, retry, dead-letter, inbox, outbox, webhook
rejection, and rate-limit breach.

## Versioned Ava policy control plane

`AvaPolicy` is unique by `(agencyId, stableKey, version)`. A version stores
category, title, description, enabled state, effective/expiration dates, JSON
configuration, status, approval status, author, reviewer, lifecycle timestamps,
content revision, supersession, and rollback references.

Lifecycle:

```text
Draft ──submit──→ Submitted for Review
  ↑                    ├──request changes──→ Changes Requested
  │                    ├──reject───────────→ Rejected
  │                    └──approve──────────→ Approved
  │                                               ├──schedule──→ Scheduled
  │                                               └──activate──→ Active
  └──────────── new version from Active/Superseded/Retired ─────┘

Active ──new approved activation──→ Superseded
Approved historical version ──rollback request──→ new Approved version
```

An author cannot approve their own policy. Approval and activation are
different operations. Activation needs an approved status and a valid impact
preview for the current `contentRevision`. Emergency override cannot bypass
approval; it only permits an explicitly reasoned early activation and requires
its own permission.

SQLite triggers reject changes to active policy content and to objection rules
belonging to active policies. Status and supersession metadata may change.
Lifecycle events and impact previews are immutable.

## Deterministic policy impact preview

`analyzePolicyImpact` maps a proposed category to affected conversation states,
objections, transfer/callback rules, and relevant simulations. It reports
required-configuration gaps, conflicts, warnings, active replacement, and
rollback target.

The same 15 fixtures run against:

1. the current active policy set; and
2. the proposed set with the candidate version substituted by stable key.

The preview stores both outputs and deterministic differences. No AI model
generates, summarizes, or judges the comparison.

## Objection and cross-sell data

`ObjectionPolicyRule` is a normalized child of a versioned
`OBJECTION_HANDLING` policy. It stores intent class, approved response variants,
attempt limit, follow-up action, transfer/callback eligibility, terminal
condition, compliance flags, and CRM disposition. Empty response arrays
explicitly mean exact language has not been approved.

Cross-sell concepts remain structured policy JSON because they are policy
configuration, not independent executable systems. Pure evaluators enforce the
approved two-decline bundle limit and three-attempt callback-time limit.

## Handoff lifecycle

`LicensedAgentHandoff` is the current snapshot. Every state change appends
`HandoffDispositionEvent` with reason, destination, accepting employee,
customer status, duration, delivered-summary flag, completion/failure reason,
retry eligibility, and metadata.

```text
Prepared → Dialing Agency → Agency Answered → Introduced → Accepted
         → Customer Connected → Ava Disconnected → Completed

Dialing/introduced/connected states may instead reach No Answer,
Rejected by Agency, Customer Disconnected, Technical Failure,
Callback Required, or Cancelled through defined legal edges.
```

A no-answer recovery can transactionally create a callback, a local callback
task, a local AgencyZoom command recommendation, and the append-only disposition
record. It never initiates a transfer or sends a notification externally.

## Callback lifecycle and Texas time

Callbacks store customer-requested time, IANA timezone, reason, agency,
assignee, source workflow, preferred method, notes, attempt history,
disposition, and local AgencyZoom references.

Legal callback states are validated centrally. Attempts are immutable and may
append both `Attempted` and outcome transitions. Only `America/Chicago` and
`America/Denver` are accepted, covering relevant Texas zones without pretending
Texas has one timezone.

## Structured CRM notes

`StructuredCrmNote` supports the 20 supplied categories. It stores structured
fields, concise summary, source workflow/session, confidence,
customer-confirmed flag, visibility, creator type, and a local AgencyZoom
command mapping. Notes are immutable and never sent externally.

A do-not-contact note transactionally changes the lead status and clears its
next callback while preserving audit and timeline events.

## Provider-neutral ports and simulated adapters

All provider commands use an agency ID, command ID, idempotency key, timestamp,
and typed payload. All provider events have an external event ID, neutral event
type, agency, idempotency key, timestamp, and payload.

The shared error taxonomy covers validation, authentication, authorization,
not-found, conflict, rate limit, unavailable, timeout, mapping, and unknown
errors. Retry classes are Never, Safe Immediate, Safe With Backoff, and Operator
Review.

- `TelephonyProvider` models outbound/inbound setup, status, recording status,
  transfer, conference, whisper, disconnect, DTMF, and webhook validation.
- `RealtimeVoiceProvider` models sessions, audio input/output, transcripts,
  interruptions, tool requests/responses, model error, and usage accounting.
- `CrmProvider` models lookup, update, stage, tasks, notes, assignment, callback,
  do-not-contact, command status, and webhook ingestion.

The three simulated adapters use in-memory idempotency and deterministic IDs.
They import no production provider SDK and issue no network request.

## Local queue and approval controls

`AgencyZoomExecutionQueueItem` stores the immutable planned-command reference,
approval request, local payload, validation, idempotency key, status, hold
state, review metadata, and future-executor fields.

`QueueOperatorEvent` appends review, approve, reject, cancel, retry, failure,
hold, or release decisions. The operations UI intentionally excludes execute.
Queue approval requires an already approved request and cannot be performed by
that request’s author.

## Simulation architecture

The 15 scenarios are pure deterministic fixture evaluations. Persisting a run
creates one `SimulationRun`, 15 immutable `SimulatedProviderSession` records,
and applicable `ProviderEvent` records. Each session explicitly stores:

- `externalCallsMade = false`
- `externalCrmWrites = false`
- `aiModelContacted = false`

Database provider-event idempotency uses unique agency/provider/external-event
and agency/provider/idempotency keys. A duplicate returns the original and
appends an audit event rather than inserting a conflicting second provider
record.

## Retention foundation

`RetentionPolicy` versions a record type, classification, duration, and
description. `RetentionMetadata` attaches classification, policy key, start and
scheduled dates, legal hold, deletion status, and redaction status to an entity.
`RetentionEligibilityPreview` is immutable and reports eligible, approaching,
legal-hold-blocked, and missing-policy records as of a selected time.

No service deletes or redacts a record in Milestone 5.

## Authorization and audit

Agency remains the tenant boundary. An operation requires development
authentication, agency membership, explicit permission or owner authority, and
same-agency resource ownership. Cross-agency IDs are denied using the existing
not-found/authorization convention.

Policy lifecycle, queue operation, callback/handoff state, notes, provider
events, simulations, and retention previews append audit history. Lead-scoped
operations also append immutable timeline history.

## External-integration boundary

No Twilio, OpenAI, AgencyZoom, or other provider SDK, URL, HTTP client, webhook
listener, or production request is present. Future credential fields are
configuration contracts only and no credential is stored in source. Provider
authentication, live calls, live voice, live transfer, real CRM synchronization,
autonomous execution, and production authentication remain deferred.
