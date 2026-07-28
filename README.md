# FICOS Voice

FICOS Voice is a browser-first, Texas-only insurance lead and policy operations
platform. Milestone 5 adds reviewed Ava policy operations, provider-neutral
contracts, deterministic provider simulations, licensed handoff dispositions,
callbacks, queue controls, structured CRM notes, and retention classification
to the Milestone 1–4 lead and decision-engine foundation.

No real call, live transfer, AI-model request, AgencyZoom write, provider
webhook, or external notification is performed.

## Milestone 5 capabilities

- Agency-scoped, immutable versioned Ava policies with Draft, Submitted for
  Review, Changes Requested, Approved, Scheduled, Active, Superseded, Retired,
  and Rejected lifecycle states
- Separate policy author, reviewer, administrator, emergency override, queue,
  handoff, callback, retention, and simulation permissions
- Deterministic policy impact previews comparing current and proposed policy
  sets across 15 local simulation fixtures
- Active-policy content immutability, new-version editing, approval gates,
  scheduling, activation, retirement, and rollback candidates
- Structured objection policies for the 12 supplied objection types
- Approved Texas business-rule source stored in versioned policy configuration
  rather than conversation code
- Full licensed-agent handoff and callback lifecycles with append-only event and
  attempt history
- Local AgencyZoom queue review, reject, cancel, retry, failure, hold, and
  release controls; no real execute control
- Provider-neutral telephony, realtime voice, and CRM interfaces with explicit
  commands, events, results, error taxonomy, retry classification, and
  idempotency
- `SimulatedTelephonyProvider`, `SimulatedRealtimeVoiceProvider`, and
  `SimulatedAgencyZoomAdapter`
- Deterministic transcript fixtures and 15 end-to-end session reports
- Structured, immutable CRM note records mapped to local AgencyZoom command
  recommendations
- Data classification, retention policy metadata, legal holds, redaction state,
  and eligibility previews without deletion
- Protected operations dashboard at `/dashboard/operations`

## Local setup

Requirements:

- Node.js 24 or newer
- npm 11 or newer

```bash
npm install
cp .env.example .env
npm run prisma:generate
npm run db:migrate:deploy
npm run seed
npm run dev
```

Open the local URL printed by Next.js and enter `DEV_ACCESS_CODE` from `.env`.

### Development access warning

The access gate is local-development infrastructure. It uses a
server-validated, HTTP-only cookie and isolates authentication under
`src/lib/auth` for later replacement. It is **not production authentication**
and makes no production security claim.

## Commands

| Command                               | Purpose                                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| `npm run dev`                         | Start the development server                                |
| `npm run build`                       | Generate Prisma Client and create a production build        |
| `npm run start`                       | Start the built application                                 |
| `npm run typecheck`                   | Type-check without emitting files                           |
| `npm run lint`                        | Run ESLint with zero warnings                               |
| `npm test`                            | Run all unit and SQLite integration tests                   |
| `npm run format`                      | Apply Prettier formatting                                   |
| `npm run format:check`                | Verify formatting                                           |
| `npm run prisma:generate`             | Generate Prisma Client                                      |
| `npm run db:migrate -- --name <name>` | Create and apply a local migration                          |
| `npm run db:migrate:deploy`           | Apply committed migrations                                  |
| `npm run seed` / `npm run db:seed`    | Reset and seed fictional development data                   |
| `npm run verify:m3`                   | Verify deterministic decision-engine regression             |
| `npm run verify:m4`                   | Verify Ava operating-framework regression                   |
| `npm run verify:m5`                   | Verify policy, simulation, isolation, and provider boundary |

## Policy lifecycle

An author creates or versions a draft and submits it. A different reviewer
approves, rejects, or requests changes. Approval does not activate a policy.
Before activation, a current deterministic impact preview must validate the
same `contentRevision`. An administrator can then schedule or manually activate
the approved version. Activation supersedes the prior active version while
preserving it. A rollback creates another immutable version; it does not rewrite
history or activate itself.

Active content cannot be edited in place. Lifecycle records and previews are
append-only. Emergency activation still requires prior approval plus a separate
emergency-override permission and reason.

## Provider boundary

Provider interfaces live under `src/lib/providers`. Simulated adapters return
provider-neutral results and local events using deterministic IDs. They contain
no provider credentials, production SDK, HTTP client, or provider URL.

The queue models future command execution states but the operations UI has no
execute button. “Completed” results in simulation reports mean only that a local
fixture met its expected result; they do not represent a live provider outcome.

## Texas callback time

Callbacks accept the relevant Texas IANA zones:

- `America/Chicago`
- `America/Denver`

Local-time conversion validates daylight-saving gaps. The platform does not
assume all Texas customers share a timezone.

## Retention boundary

Retention configuration describes classification, start date, scheduled
eligibility, legal hold, deletion state, and redaction state. Milestone 5 only
creates reports. It never automatically deletes or redacts records.

## Explicitly deferred

- real Twilio, OpenAI, OpenAI Realtime, or AgencyZoom API calls
- provider authentication, credentials, webhooks, polling, and synchronization
- live inbound/outbound calls, voice, recordings, whisper, conference, or DTMF
- live transfers, AI-generated dialogue, and final production prompts
- autonomous policy activation or command execution
- automatic deletion
- carrier quotes, underwriting, binding, product promises, or legal conclusions
- unapproved sales scripts, Farmers product information, or underwriting rules
- production authentication, payments, deployment infrastructure

See [ARCHITECTURE.md](./ARCHITECTURE.md),
[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md),
[IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), and
[the draft Ava source material](./docs/AVA_OPERATING_MANUAL_SOURCE.md).
