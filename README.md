# FICOS Voice

FICOS Voice is a browser-first business operations platform for Texas insurance
agencies. Milestone 4 adds Ava’s configurable operating framework around the
existing lead operations and deterministic decision engine.

The future assistant identity is **Ava by FICOS**. Ava must never claim to be
human and must truthfully identify the agency relationship. Milestone 4 does
not place calls, run a live conversation, contact an AI model, or send a CRM
request.

## Milestone 4 at a glance

- Next.js App Router, TypeScript, Tailwind CSS, Prisma 7, and local SQLite
- Agency-scoped Texas lead operations and development-only access gate
- Deterministic, versioned Texas decision plans from Milestone 3
- Versioned Ava policy registry covering identity, greeting, conversation,
  escalation, transfer, callback, objection, compliance, goals, and metrics
- Only the already-established Ava identity policy is active; all unspecified
  behavior categories are disabled drafts
- Data-driven, deterministic conversation-state transition registry
- Immutable state-transition history with optimistic concurrency
- Audited approval, rejection, cancellation, override, and resubmission
- Local-only AgencyZoom execution queue with explicit lifecycle states
- Structured licensed-agent handoff records with no live transfer
- Append-only persistent conversation memory
- Dashboard metrics for approvals, callbacks, handoffs, command queue, stale
  plans, and ready-to-call leads
- Transactional command/service layer for all application writes
- Immutable audit and business timeline history
- Vitest unit and SQLite integration coverage

## Local setup

Requirements:

- Node.js 24 or newer
- npm 11 or newer

```bash
npm install
cp .env.example .env
npm run prisma:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

Open the local URL printed by Next.js and enter `DEV_ACCESS_CODE` from `.env`.

### Development access warning

The access gate is intentionally limited to local development. It uses a
server-validated, HTTP-only cookie and is isolated under `src/lib/auth` for
later replacement. It is **not production authentication** and makes no
production-grade security claim.

## Commands

| Command                               | Purpose                                              |
| ------------------------------------- | ---------------------------------------------------- |
| `npm run dev`                         | Start the development server                         |
| `npm run build`                       | Generate Prisma Client and create a production build |
| `npm run start`                       | Start the built application                          |
| `npm run typecheck`                   | Run TypeScript without emitting files                |
| `npm run lint`                        | Run ESLint with zero allowed warnings                |
| `npm run test`                        | Run unit and integration tests                       |
| `npm run test:watch`                  | Run Vitest in watch mode                             |
| `npm run format`                      | Apply Prettier formatting                            |
| `npm run format:check`                | Verify Prettier formatting                           |
| `npm run prisma:generate`             | Generate Prisma Client                               |
| `npm run db:migrate -- --name <name>` | Create and apply a local migration                   |
| `npm run db:migrate:deploy`           | Apply committed migrations                           |
| `npm run db:seed`                     | Reset and seed fictional development records         |
| `npm run db:studio`                   | Open Prisma Studio                                   |
| `npm run verify:m3`                   | Verify four representative deterministic plans       |
| `npm run verify:m4`                   | Verify local Ava operating records and isolation     |

## Configuration boundaries

The `AvaPolicy` registry stores stable key, category, version, enabled state,
effective date, description, JSON configuration, status, and supersession.
Seed data activates only the product identity facts already approved:

- name: Ava by FICOS
- identity: AI assistant
- may not claim to be human
- agency relationship disclosure required

Greeting, conversation, escalation, transfer, callback, objection, compliance,
goal, and metric records are disabled draft placeholders with no behavior
content. Adding a record does not execute it automatically.

`ConversationTransitionRule` is a separate versioned technical registry. It
defines possible lifecycle edges, not conversation selection criteria, dialogue,
or business policy. Commands reject any transition absent from the current
active registry and preserve every accepted transition immutably.

## Local queue boundary

AgencyZoom commands remain internal plans. A human can request and record
approval, which may move a local queue item from `QUEUED` to `APPROVED`.
Technical states for executing, completed, failed, cancelled, and retry pending
are modeled for a future adapter, but the product exposes no executor and makes
no external request. Approval is not execution.

## Explicitly deferred

- OpenAI API and OpenAI Realtime
- Twilio, WebRTC, voice, speech, inbound or outbound calling
- live or AI-generated conversations
- AgencyZoom authentication, API calls, webhooks, polling, and synchronization
- automatic command execution
- live transfer
- prompt generation
- carrier quoting, underwriting, binding, and legal conclusions
- production authentication, payments, deployment infrastructure

See [ARCHITECTURE.md](./ARCHITECTURE.md),
[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md), and
[IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md).
