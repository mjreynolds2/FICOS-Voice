# FICOS Voice architecture

## Product direction

The eventual workflow is:

```text
Lead source
  → AgencyZoom
  → FICOS middleware
  → Twilio
  → OpenAI Realtime
  → AgencyZoom
  → Agency owner
```

Milestone 3 implements a deterministic Texas planning layer inside the FICOS
browser application. External-system boundaries remain explicit data contracts
and recommendations, not adapters, network clients, or simulated integrations.

## Application boundaries

```text
Next.js App Router
├── public sign-in page
├── development session endpoint
└── protected dashboard layout
    ├── Texas operations dashboard
    ├── lead directory, search, filters, sorting, and pagination
    ├── create and edit lead pages
    └── lead operations
        ├── assignment, status, callbacks, archive, and restore
        ├── append-only consent
        ├── contacts, drivers, vehicles, and Texas home intake
        ├── deterministic decision-plan generation and history
        ├── readiness, questions, call flow, and AgencyZoom recommendations
        ├── immutable timeline and audit history
        └── call-history placeholder

Server-only application layer
├── development access policy and configured development actor
├── membership-derived agency authorization
├── agency-scoped read queries
├── Zod command schemas
├── transactional command/service layer
├── versioned Texas rules and deterministic decision engine
├── AgencyZoom command planner with no execution capability
└── Prisma client lifecycle

Prisma + SQLite
├── tenant, user, and membership data
├── leads and structured intake
├── explicit consent and answer-state history
├── callback tasks and immutable timeline events
├── AgencyZoom source metadata and versioned prompt assets
├── immutable decision plans and planned CRM commands
├── call, event, and transcript history
└── immutable audit and idempotency records
```

Server components perform agency-scoped reads through small server-only data
modules. Native server-action forms call a single command/service layer. Route
handlers and UI components contain no database write logic.

## Texas-only scope

Texas is a product invariant, not a configurable tenant preference:

- operational timezone is `America/Chicago`
- home property state is written as `TX`
- known driver license state is written as `TX`
- lead and property county fields use Texas county terminology
- forms do not expose state selection

Nationwide or multi-state abstractions are intentionally out of scope.

## Tenant and authorization foundation

`Agency` is the tenant boundary. `AgencyMembership` joins users to agencies with
owner, admin, or member roles. Leads, consent records, calls, audit events, and
idempotency records all carry an agency relationship.

The development session maps to a configured development user. The application
derives agency context from that user's `AgencyMembership`. Every read includes
the agency identifier, and every command re-checks membership inside its
database transaction. Assignment targets must also be members of the same
agency. Tests exercise both actor and target cross-agency denial.

## Development access gate

The access implementation is isolated under `src/lib/auth`:

1. The sign-in endpoint compares the submitted development code on the server.
2. It writes an HTTP-only, same-site cookie containing a deterministic HMAC,
   not the code itself.
3. The protected dashboard layout validates the cookie before rendering.
4. The entire mechanism is unavailable when `NODE_ENV` is `production`.

This mechanism is a convenience for local development only. It is not
production authentication. For Milestone 2, the configured development email
establishes the local actor used to resolve real membership authorization.

## Command and transaction boundary

All application writes live in `src/lib/commands`. Lead operations use
`lead-service.ts`; decision-plan generation uses `decision-plan-service.ts`.
Both follow the same transaction boundary:

1. validate input with a Zod command schema
2. verify actor membership for the agency
3. verify the target lead belongs to that agency
4. apply the business mutation
5. append a reconstructable `AuditEvent`
6. append an immutable `TimelineEvent`

Decision-plan generation additionally loads one authorized lead snapshot,
executes the pure decision engine, inserts the next immutable plan version and
its planned AgencyZoom commands, and records generation/supersession history.

Profile edits use a version predicate to prevent stale overwrites. Create and
contact commands normalize phone/email values and reject practical active-lead
duplicates. Seed setup is the only direct-write exception; it resets fictional
local data and reinstalls immutable database triggers.

## Data design

### Identity and tenancy

- `User`
- `Agency`
- `AgencyMembership`

### Lead and intake

- `Lead` stores agency, assignment, workflow status, source, and timestamps.
- `LeadContact` stores contact points without implying consent.
- `ConsentRecord` is an append-only history with method, explicit status,
  source, actor, and capture time.
- `AutoIntake` and `HomeIntake` are optional one-to-one lead extensions.
- `Driver` and `Vehicle` are normalized children of `AutoIntake`.
- `Lead.explicitProductType` records an explicit FICOS product signal without
  forcing the classifier to ignore other evidence.
- Texas auto garaging and home ownership, construction, and requested-effective
  fields are modeled intentionally for current decision planning.

Intake values pair nullable data with an `AnswerState`: `KNOWN`, `UNKNOWN`,
`SKIPPED`, or `NOT_ASKED`. Legacy Milestone 1 unknown flags remain during this
migration for compatibility, but Milestone 2 commands and forms use the explicit
state fields.

### Decision planning

- `AgencyZoomLeadProfile` stores only future synchronization identifiers and
  decision-relevant source, vendor, pipeline, stage, status, assignment, tags,
  custom fields, import metadata, raw product value, synchronization time, and
  external record version.
- `PromptAsset` stores stable key, version, status, content, category, product
  context, Texas-only marker, activation time, and optional supersession.
- `DecisionPlan` stores a complete immutable JSON snapshot plus queryable
  classification, readiness, consent, product, plan-version, rule-version, and
  lead-version fields.
- `PlannedAgencyZoomCommand` records reason, required inputs, known values,
  missing inputs, readiness, deterministic idempotency basis, timing, approval
  requirement, and lifecycle state.

SQLite triggers reject update and delete operations for `DecisionPlan`.
Generating a plan inserts the next `(leadId, planVersion)` and links it to the
prior version. A plan is stale whenever its saved `leadVersion` differs from the
current `Lead.version`.

### Voice and integration readiness

- `Call` stores direction, state, outcome, actor, timing, transfer fields, and
  CRM sync state.
- `CallEvent` stores ordered lifecycle events and optional provider metadata.
- `TranscriptEntry` stores speaker-attributed, ordered transcript segments.
- `IdempotencyRecord` provides an agency-scoped command key, request hash,
  execution status, and retained response.

These models support later integrations but no provider is invoked in Milestone 3.

### Audit

`AuditEvent` records agency, lead, actor, entity reference, summary, and
before/after metadata. `TimelineEvent` provides the immutable business-facing
history. SQLite triggers reject update and delete operations for both tables.
Commands create the business mutation, audit event, and timeline event in one
transaction.

## Consent invariant

Contact information never establishes permission. A phone number can exist while
phone consent is denied, unknown, revoked, or absent. Any future communication
command must evaluate the latest applicable consent record for its specific
contact method before dispatch.

## Deterministic Texas decision engine

The pure engine lives under `src/lib/decision-engine`. It accepts a structured,
serialization-safe lead snapshot and returns structured data. It has no database
or network access.

### Classification priority

Signals are evaluated together using deterministic weights:

1. Explicit FICOS product type
2. Raw external product type
3. AgencyZoom pipeline and structured driver, vehicle, or property evidence
4. AgencyZoom stage, tags, custom fields, and imported field mappings
5. Original import metadata
6. Lead source and vendor language
7. Imported filename as a low-confidence secondary signal only

High-priority auto and home metadata conflicts produce `CONFLICTING`. Insufficient
evidence produces `UNKNOWN`. Both require confirmation; the engine does not
silently guess.

### Readiness scoring

Readiness starts at 100. The versioned internal rule subtracts:

- 35 for unknown or conflicting product
- 25 for unknown consent, or 60 for denied/revoked consent
- 20 for no contact route
- 5 per unresolved required intake item, capped at 35
- 50 for an archived lead
- 100 for an internal Do Not Contact status

`75` is the internal contact-readiness threshold and `85` is the internal
quote-preparation threshold. Hard consent/status/archive blocks override the
score. This is a transparent operational rubric—not AI, underwriting, a quote,
or a legal conclusion.

### Texas rules registry

`texas-rules.ts` exports a single version and typed code registry. Each rule has
a key, version, description, category, enabled state, configuration, effective
date, rationale, and authority classification. Current entries are internal
business policies or technical requirements; none is presented as an externally
verified legal requirement.

### Prompt assets

The seed creates ten active version-1 Texas-only prompt assets as clearly
labeled internal development content. Decision plans reference stable prompt
keys and versions. No prompt is sent to OpenAI and no AI-generated text is
stored as a decision-engine result.

### AgencyZoom planning versus execution

The planner supports all ten requested command types. Generated commands remain
`RECOMMENDED`, require human approval, disclose missing inputs, and include a
deterministic idempotency basis derived from agency, lead, lead version, engine
version, command type, and sequence. No command is approved, executed, or
reported as successful in this milestone.

## Ava identity invariant

Future prompt and call policy must require Ava to:

- say she is **Ava by FICOS**
- state that she is an AI assistant
- name the agency she represents
- never claim or imply that she is human

The fictional transcript in the seed demonstrates this wording. It is stored
history only and does not constitute a calling implementation.

## Deferred architecture

Provider adapters, queues, calling, production identity, payment systems, CRM
sync, quoting, underwriting, binding, AI-generated dialogue, and deployment
remain deferred until their security, compliance, retry, approval, and
observability policies are designed.
