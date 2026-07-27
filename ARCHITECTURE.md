# FICOS Voice architecture

## Product boundary

The eventual direction remains:

```text
Lead source → AgencyZoom → FICOS middleware → Twilio
            → OpenAI Realtime → AgencyZoom → agency owner
```

Milestone 4 implements only the local FICOS operating framework. External
systems are represented by plans and lifecycle records, not provider adapters,
network clients, or simulated success.

## Application layers

```text
Next.js App Router
├── development-only sign-in
└── protected, agency-scoped dashboard
    ├── Texas lead operations
    ├── deterministic call plans
    ├── Ava workflow and memory
    ├── human approvals
    ├── licensed-agent handoffs
    └── local AgencyZoom queue visibility

Server-only application layer
├── development session and agency membership context
├── agency-scoped reads
├── Zod command schemas
├── transactional lead commands
├── deterministic Texas decision engine
├── Ava operating commands
└── pure state-machine validators

Prisma + SQLite
├── tenant, user, lead, consent, intake, task, audit, and timeline data
├── immutable decision plans and planned AgencyZoom commands
├── versioned Ava policies and transition rules
├── conversation workflows and immutable transitions
├── approval requests and immutable decisions
├── local execution queue
├── structured licensed-agent handoffs
└── append-only conversation memory
```

UI components contain no database writes. Native server-action forms call the
command/service layer. Every business operation checks membership and target
agency inside its transaction before mutation.

## Ava policy registry

`AvaPolicy` is agency-scoped and versioned by `(agencyId, stableKey, version)`.
It contains:

- `category`
- `enabled`
- `effectiveDate`
- `description`
- JSON `configuration`
- `status`: Draft, Active, or Retired
- optional supersession relationship

The categories cover identity, greeting strategy, conversation, escalation,
transfer, callback, objection, compliance, conversation goal, and success
metric. The registry is deliberately content-neutral. Milestone 4 seeds only
the previously established Ava identity constraints as active. Every other
category is a disabled, unconfigured draft.

Policy presence does not imply automatic execution. A future policy resolver
must define conflict handling, precedence, activation review, and runtime
evaluation before behavior can consume these records.

## Deterministic conversation state machine

`ConversationTransitionRule` stores versioned, effective-dated technical edges
between:

- New
- Awaiting Contact
- Greeting
- Product Confirmation
- Consent Review
- Auto Intake
- Home Intake
- Bundle Discussion
- Quote Preparation
- Human Transfer
- Callback Scheduled
- Completed
- Closed
- Do Not Contact

The pure engine selects only enabled, active, effective rules for the current
state, chooses the newest version per stable key, and deterministically orders
the result. The command rejects an absent edge, checks an optimistic workflow
version, updates the workflow, appends an immutable transition, and appends
audit and timeline records in one transaction.

Transition rules describe possible technical paths only. They do not decide
when a path is appropriate, what Ava says, or any legal/compliance requirement.

`ConversationStateTransition` has SQLite update/delete prevention triggers.
Terminal states mark a workflow completed or closed; prior transition history
remains immutable.

## Human approval framework

`ApprovalRequest` targets a decision plan, planned AgencyZoom command,
conversation workflow, or applicable combination. Supported request types are:

- AgencyZoom command execution
- call-plan review
- human override

`ApprovalDecision` is append-only and records the prior/resulting status,
decision type, reason, actor, and time. Commands support approve, explicit
override approval, reject, cancel, and resubmit. Resubmission creates a new
pending request and supersedes the earlier record instead of rewriting it.

Human overrides require the explicit `APPROVE_OVERRIDE` decision. Every request
and decision creates audit and timeline history. SQLite triggers prevent update
or delete of approval decisions.

## Local AgencyZoom execution queue

An AgencyZoom execution approval request creates one
`AgencyZoomExecutionQueueItem` with:

- planned command and approval references
- local payload snapshot
- deterministic idempotency key
- status, attempt count, timestamps, retry time, and last error

The pure queue state machine allows:

```text
Queued → Approved → Executing → Completed
   │          │          └──→ Failed → Retry Pending → Queued
   └──────────┴────────────────────────────────────────→ Cancelled
```

These are technical persistence states for a future adapter. The current UI
permits request, approval, rejection, and cancellation only. It exposes no
execute action. The queue payload and every queue audit event explicitly record
that no external request was sent.

## Licensed-agent handoff

`LicensedAgentHandoff` persists reason, urgency, summary, completed intake,
missing information, customer preferences, planned AgencyZoom actions,
decision-plan/workflow references, status, and optional agency-member
assignment. The command derives structured snapshots from current lead,
decision-plan, and memory data.

Creating a handoff records a local work item only. It does not transfer a call
or contact licensed staff.

## Conversation memory

`ConversationMemoryEntry` is an append-only agency and lead record for:

- customer preferences
- previous objections
- callback requests
- communication preferences
- discussion history
- unresolved questions

Each entry stores a category, summary, JSON details, source, human actor, and
time. Existing entries are never overwritten; SQLite triggers reject update or
delete. Memory is not sent to an AI model.

## Authorization and audit invariants

`Agency` remains the tenant boundary. Reads always filter by agency. Commands
re-check actor membership and target ownership within the same transaction.
Assigned handoff staff must be members of the same agency.

Each workflow, approval, queue, handoff, and memory command appends an
`AuditEvent` and immutable `TimelineEvent` with enough metadata to reconstruct
the operation. Metadata explicitly records that no network request or automatic
execution occurred.

## Texas and integration boundaries

The existing decision engine remains Texas-only and deterministic. Ava policy
configuration does not add a multi-state rules abstraction and makes no legal,
underwriting, pricing, eligibility, or coverage conclusion.

OpenAI, Twilio, WebRTC, voice, speech, live conversation, live transfer,
AgencyZoom APIs, CRM synchronization, automatic execution, prompt generation,
production identity, payments, and deployment remain deferred.
