# FICOS Voice

FICOS Voice is a browser-first business operations platform for Texas insurance
agencies. Milestone 3 adds a deterministic Texas decision engine that produces
versioned call-readiness, intake, question, and future AgencyZoom command plans.
It does **not** place calls, contact an AI model, or connect to external services.

The future assistant identity is **Ava by FICOS**. Ava must never claim to be
human. When acting for an agency, she must truthfully identify herself as an AI
assistant and name the agency relationship.

## Milestone 3 at a glance

- Next.js App Router application with TypeScript and Tailwind CSS
- Prisma 7 data layer with a local SQLite database
- Agency ownership, membership authorization, and strict tenant scoping
- Create, edit, assign, archive, restore, search, filter, sort, and paginate leads
- Append-only granted, denied, revoked, and unknown consent records
- Editable Texas contact, driver, vehicle, and home intake information
- Known, unknown, skipped, and not-asked answer states
- Callback tasks, quote-ready state, immutable business timeline, and audit log
- Transactional command/service layer for every application write
- Operational dashboard and individual lead management pages
- Deterministic Auto, Home, Auto and Home, Unknown, and Conflicting
  classification with evidence and confidence
- Transparent readiness scoring, effective consent evaluation, missing-data
  analysis, and ordered questions
- Structured product, bundle, call-flow, and next-action recommendations
- Central versioned Texas rules registry
- Versioned Texas-only prompt assets stored as internal development content
- Internal AgencyZoom source representation and non-executing command plans
- Immutable, versioned decision plans with stale-plan detection
- Plan-generation audit and timeline events
- Clearly labeled development-only access gate
- Fictional development seed data
- Zod environment validation, Vitest, ESLint, and Prettier

## Local setup

Requirements:

- Node.js 24 or newer
- npm 11 or newer

Install and prepare the project:

```bash
npm install
cp .env.example .env
npm run prisma:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

Open the local URL printed by Next.js. Enter the `DEV_ACCESS_CODE` from your
local `.env`.

### Development access warning

The access gate is intentionally limited to local development. It uses a
server-validated, HTTP-only cookie and keeps its logic under `src/lib/auth` so
it can be replaced later. It is **not production authentication** and makes no
claim of production-grade security. The gate is disabled when `NODE_ENV` is
`production`.

## Commands

| Command                               | Purpose                                               |
| ------------------------------------- | ----------------------------------------------------- |
| `npm run dev`                         | Start the development server                          |
| `npm run build`                       | Generate Prisma Client and create a production build  |
| `npm run start`                       | Start the built application                           |
| `npm run typecheck`                   | Run TypeScript without emitting files                 |
| `npm run lint`                        | Run ESLint with zero allowed warnings                 |
| `npm run test`                        | Run the Vitest suite once                             |
| `npm run test:watch`                  | Run Vitest in watch mode                              |
| `npm run format`                      | Apply Prettier formatting                             |
| `npm run format:check`                | Verify Prettier formatting                            |
| `npm run prisma:generate`             | Generate Prisma Client                                |
| `npm run db:migrate -- --name <name>` | Create and apply a local migration                    |
| `npm run db:migrate:deploy`           | Apply committed migrations                            |
| `npm run db:seed`                     | Reset and seed fictional development records          |
| `npm run db:studio`                   | Open Prisma Studio                                    |
| `npm run verify:m3`                   | Generate four representative plans and test isolation |

## Environment

The server validates all required values with Zod:

```dotenv
DATABASE_URL="file:./prisma/dev.db"
ENABLE_DEV_ACCESS_GATE="true"
DEV_ACCESS_CODE="replace-with-a-local-development-code"
DEV_SESSION_SECRET="replace-with-at-least-32-random-characters"
DEV_USER_EMAIL="dev.owner@ficos.example"
```

`.env` and the SQLite development database are ignored by Git. The checked-in
`.env.example` contains no real credentials.

## Texas-only business rules

- Agency timezone and operational date handling use `America/Chicago`.
- Property intake is fixed to Texas; there is no state selector.
- Driver license state is Texas when the answer is known.
- County fields use Texas county terminology.
- Multi-state abstractions are intentionally not provided.
- Decision rules are centralized under `src/lib/decision-engine` and carry
  explicit engine and Texas-rules versions.
- Readiness is a transparent internal FICOS score, not machine learning, a legal
  conclusion, or an underwriting decision.

## Decision-plan boundaries

Every saved plan is an immutable snapshot of a specific lead version. Generating
again creates a new plan version. A plan is stale when its `leadVersion` no
longer matches the current lead.

AgencyZoom commands remain planned records only. Their lifecycle model
distinguishes recommended, approved, executable, executed, failed, and cancelled
states, but Milestone 3 creates only recommendations and never simulates
execution.

Milestone 3 excludes:

- outbound and inbound calling
- WebRTC and live AI conversations
- OpenAI API and OpenAI Realtime requests
- live transfers
- AgencyZoom authentication, API calls, webhooks, polling, and synchronization
- carrier quoting, underwriting, coverage promises, and policy binding
- production authentication
- deployment infrastructure
- payment systems

See [ARCHITECTURE.md](./ARCHITECTURE.md),
[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md), and
[IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) for the design and
handoff.
