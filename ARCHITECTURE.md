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

Milestone 1 implements only the FICOS browser application and its local data
foundation. The three external-system boundaries are represented as explicit
placeholders, not adapters or mock network clients.

## Application boundaries

```text
Next.js App Router
├── public sign-in page
├── development session endpoint
└── protected dashboard layout
    ├── agency overview
    └── lead detail
        ├── contacts and consent history
        ├── auto and home intake
        ├── call-history placeholder
        └── audit history

Server-only application layer
├── development access policy
├── environment validation
├── agency-scoped read queries
└── Prisma client lifecycle

Prisma + SQLite
├── tenant, user, and membership data
├── leads and structured intake
├── explicit consent history
├── call, event, and transcript history
└── audit and idempotency records
```

Server components perform read queries directly through small server-only data
modules. There is no client-side authoritative state and no Milestone 2 command
layer yet.

## Tenant and authorization foundation

`Agency` is the tenant boundary. `AgencyMembership` joins users to agencies with
owner, admin, or member roles. Leads, consent records, calls, audit events, and
idempotency records all carry an agency relationship.

The current dashboard deliberately selects the seeded Summit Shield agency.
Every lead detail query also constrains the lead to that agency. A future
production authorization service must derive agency access from the authenticated
principal and enforce the tenant boundary on every query and command.

## Development access gate

The access implementation is isolated under `src/lib/auth`:

1. The sign-in endpoint compares the submitted development code on the server.
2. It writes an HTTP-only, same-site cookie containing a deterministic HMAC,
   not the code itself.
3. The protected dashboard layout validates the cookie before rendering.
4. The entire mechanism is unavailable when `NODE_ENV` is `production`.

This mechanism is a convenience for local development only. It is not
production authentication, does not establish a user identity, and does not
provide tenant authorization.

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

Optional answers distinguish two conditions:

- incomplete: nullable value with its unknown marker set to `false`
- explicitly unknown: nullable value with its unknown marker set to `true`

This prevents “not yet collected” from being collapsed into “the lead does not
know.”

### Voice and integration readiness

- `Call` stores direction, state, outcome, actor, timing, transfer fields, and
  CRM sync state.
- `CallEvent` stores ordered lifecycle events and optional provider metadata.
- `TranscriptEntry` stores speaker-attributed, ordered transcript segments.
- `IdempotencyRecord` provides an agency-scoped command key, request hash,
  execution status, and retained response.

These models support later integrations but no provider is invoked in Milestone 1.

### Audit

`AuditEvent` records agency, optional lead and user, actor type, event type,
entity reference, human-readable summary, optional metadata, and occurrence
time. Both human and AI actors are representable. Application commands in later
milestones should create business changes and their audit events in one
transaction.

## Consent invariant

Contact information never establishes permission. A phone number can exist while
phone consent is denied, unknown, withdrawn, or absent. Any future communication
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

Milestone 2 should add a server-side command layer, transactional audit writes,
optimistic concurrency, tenant authorization checks, and Zod command schemas.
Provider adapters, queues, calling, and CRM sync should remain deferred until
their security, compliance, retry, and observability policies are designed.
