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

Milestone 2 implements Texas business operations inside the FICOS browser
application. The three external-system boundaries remain explicit placeholders,
not adapters or mock network clients.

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
        ├── immutable timeline and audit history
        └── call-history placeholder

Server-only application layer
├── development access policy and configured development actor
├── membership-derived agency authorization
├── agency-scoped read queries
├── Zod command schemas
├── transactional command/service layer
└── Prisma client lifecycle

Prisma + SQLite
├── tenant, user, and membership data
├── leads and structured intake
├── explicit consent and answer-state history
├── callback tasks and immutable timeline events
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

All application writes live in `src/lib/commands/lead-service.ts` and follow the
same transaction:

1. validate input with a Zod command schema
2. verify actor membership for the agency
3. verify the target lead belongs to that agency
4. apply the business mutation
5. append a reconstructable `AuditEvent`
6. append an immutable `TimelineEvent`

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

Intake values pair nullable data with an `AnswerState`: `KNOWN`, `UNKNOWN`,
`SKIPPED`, or `NOT_ASKED`. Legacy Milestone 1 unknown flags remain during this
migration for compatibility, but Milestone 2 commands and forms use the explicit
state fields.

### Voice and integration readiness

- `Call` stores direction, state, outcome, actor, timing, transfer fields, and
  CRM sync state.
- `CallEvent` stores ordered lifecycle events and optional provider metadata.
- `TranscriptEntry` stores speaker-attributed, ordered transcript segments.
- `IdempotencyRecord` provides an agency-scoped command key, request hash,
  execution status, and retained response.

These models support later integrations but no provider is invoked in Milestone 2.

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

## Ava identity invariant

Future prompt and call policy must require Ava to:

- say she is **Ava by FICOS**
- state that she is an AI assistant
- name the agency she represents
- never claim or imply that she is human

The fictional transcript in the seed demonstrates this wording. It is stored
history only and does not constitute a calling implementation.

## Deferred architecture

Provider adapters, queues, calling, production identity, payment systems, and
CRM sync remain deferred until their security, compliance, retry, and
observability policies are designed.
