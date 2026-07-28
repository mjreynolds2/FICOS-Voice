# FICOS Voice architecture

## System boundary

The intended future path remains:

```text
Lead source → AgencyZoom → FICOS middleware → Twilio
            → OpenAI Realtime → AgencyZoom → agency owner
```

Milestone 5 implements the local control plane and provider seams. Every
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

Prisma + local SQLite
├── tenant, membership, permission, lead, intake, consent, task
├── immutable timeline, audit, decision plans, and conversation history
├── policy versions, lifecycle events, impact previews, objection rules
├── handoff and callback lifecycle records
├── local queue and operator events
├── structured CRM notes
├── simulated sessions and provider events
└── retention policies, metadata, and eligibility previews
```

UI components do not write to the database. Server actions invoke command
services. Each command rechecks authentication context, agency membership,
permission, and resource agency ownership inside its transaction.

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

No Twilio, OpenAI, AgencyZoom, or other provider credential, SDK, URL, HTTP
client, webhook listener, or production request is present. Provider
authentication, live calls, live voice, live transfer, real CRM synchronization,
autonomous execution, and production authentication remain deferred.
