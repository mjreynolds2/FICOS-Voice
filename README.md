# FICOS Voice

FICOS Voice is a browser-first, Texas-only insurance lead and policy operations
platform. Milestone 6 hardens the Milestone 1–5 application with validated
runtime configuration, centralized credential loading, correlation-aware
structured logging, durable local jobs, inbox/outbox records, webhook
verification, observability, privacy controls, and restart recovery.

No real call, live transfer, AI-model request, AgencyZoom write, provider
webhook, or external notification is performed.

## Milestone 6 production-readiness capabilities

- Separate, strongly typed development, test, and production configuration;
  invalid production configuration fails before startup
- Central credential vault for future database, JWT, OpenAI, Twilio, and
  AgencyZoom secrets, plus a verifier-only webhook-secret closure, with safe
  serialization and recursive log redaction
- Request, conversation, and trace correlation propagated through structured
  debug, info, warn, error, and fatal logs
- Provider-neutral durable jobs with atomic idempotent enqueue, per-claim
  fencing tokens, deterministic exponential backoff, bounded crash recovery,
  immutable attempts, and dead-letter evidence
- Durable inbound/outbound messages with provider-neutral delivery and failure
  state, cryptographically random per-claim fencing, due-time enforcement, and
  bounded inbox/outbox crash recovery; these queues have no live dispatcher
- HMAC webhook signature and timestamp verification, canonical signed-data
  replay identity, schema validation, payload limits, constant-time comparison,
  and an environment-issued, runtime-immutable versioned verifier registry.
  Exact signed bytes and the deeply detached/frozen processing payload have
  separate digests.
- One durable webhook-intake transaction reserves replay identity, persists
  immutable verification evidence and an intake receipt, creates the inbox
  row, and permanently binds all four artifacts. A failed transaction consumes
  nothing.
- Case-insensitive persisted-header allowlisting plus bounded recursive payload
  sanitization that excludes nested credentials, cookies, tokens, signatures,
  session identifiers, credential-bearing URLs, raw provider/customer text,
  and serialized credential objects
- Guarded inbox/outbox state machines with terminal delivery, compare-and-set
  claim updates, scheduled/backoff enforcement, immutable inbox attempts, and
  bounded poison-event and expired-lease retries
- Tenant- and operation-scoped inbox, outbox, and durable-job identities prevent
  one agency from receiving another agency's idempotent result
- Local per-agency, caller, endpoint, and provider rate limiting
- Unified machine-readable error hierarchy with explicit recoverability
- Health, readiness, liveness, dependency, metrics, and trace services
- Immutable system audit evidence for configuration, authorization, policy,
  queue, simulation, startup, shutdown, recovery, and provider-boundary events
- Central PII masking, bounded/cycle-safe redaction of free-form provider,
  customer, transcript, error, and cause data, safe logging, and future
  transcript sanitization utilities
- Graceful shutdown coordination, startup verification, and expired-job lease
  recovery
- Mandatory production bootstrap through the bootstrap-first production
  launcher, with server instrumentation as a second guard. The process does not
  create a listener until configuration, migration, schema,
  verifier-registration, live database-invariant, and recovery checks pass.

Milestone 5 policy operations and simulated provider capabilities remain
available, including:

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

| Command                                                                              | Purpose                                                               |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `npm run dev`                                                                        | Start the development server                                          |
| `npm run build`                                                                      | Generate Prisma Client and create a production build                  |
| `env -u NODE_OPTIONS -u NODE_PATH -u npm_config_node_options npm run --silent start` | Start production through the silent, sanitized launcher               |
| `npm run typecheck`                                                                  | Type-check without emitting files                                     |
| `npm run lint`                                                                       | Run ESLint with zero warnings                                         |
| `npm test`                                                                           | Run all unit and SQLite integration tests                             |
| `npm run format`                                                                     | Apply Prettier formatting                                             |
| `npm run format:check`                                                               | Verify formatting                                                     |
| `npm run prisma:generate`                                                            | Generate Prisma Client                                                |
| `npm run db:migrate -- --name <name>`                                                | Create and apply a local migration                                    |
| `npm run db:migrate:deploy`                                                          | Apply committed migrations                                            |
| `npm run seed` / `npm run db:seed`                                                   | Reset and seed fictional development data                             |
| `npm run verify:m3`                                                                  | Verify deterministic decision-engine regression                       |
| `npm run verify:m4`                                                                  | Verify Ava operating-framework regression                             |
| `npm run verify:m5`                                                                  | Verify policy, simulation, isolation, and provider boundary           |
| `npm run verify:m6`                                                                  | Clean-build and verify production-readiness and no-network boundaries |
| `npm run --silent secret:generate -- --out …`                                        | Create a protected production webhook-secret file                     |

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

## Runtime configuration and secrets

`APP_ENV` is required and explicitly selects `development`, `test`, or
`production`. When `NODE_ENV` is present, both values must match.
`PROVIDER_MODE=simulation` is the only accepted provider mode. Production
configuration rejects the development access gate and requires JWT signing
material plus a protected webhook-secret file named by
`WEBHOOK_SIGNING_SECRET_FILE`. Direct inline webhook secrets are rejected in
production. The file must be a service-owned, non-symlinked regular file in a
service-owned canonical directory; neither may be group- or world-writable.

Production starts with:

```bash
env -u NODE_OPTIONS -u NODE_PATH -u npm_config_node_options npm run --silent start
```

This is the canonical production command. The outer `env` removes inherited
Node preload and module-resolution controls before npm itself starts; the
package launcher removes them again before starting the reviewed application
entry. The quiet npm form adds no lifecycle banner. The launcher forwards
SIGINT and SIGTERM and preserves the application process status.

Startup optionally reads only the fixed project-root `.env`; there is no
configurable environment-file path. Existing process environment values remain
authoritative. `NODE_OPTIONS`, `NODE_PATH`, `npm_config_node_options`,
`DOTENV_KEY`, and every `DOTENV_CONFIG_*` variable are removed before loading
and ignored when present in `.env`. They cannot preload code, change module
resolution, enable debug output, override existing values, redirect file
selection, or change encoding. Missing `.env` is allowed; every other loading
or production-configuration failure uses fixed stderr-only reporting and a
non-zero status.

The file contains exactly 32 machine-generated random bytes encoded as
43-character unpadded Base64URL, with at most one trailing newline. Generate it
with:

```bash
npm run --silent secret:generate -- --out /protected/path/ficos-webhook-signing.secret
```

The generator uses the operating system cryptographic random source, creates
an exclusive same-directory mode-0600 temporary file, and does not print the
generated value. Without `--force`, an atomic hard-link commit succeeds only
when the destination is still absent. Explicit `--force` acquires one canonical
per-destination lock, revalidates the service-owned regular destination, and
atomically replaces only that unchanged inode. Concurrent creation or
replacement fails closed; symlinks and other non-regular targets are rejected
and never followed. These guarantees rely on the already-required
service-owned directory without group or world write access. Production
rejects arbitrary passphrases,
hexadecimal, padding, noncanonical encodings, whitespace, predictable decoded
byte patterns, and practical human-authored patterns. A reviewed password
strength estimator with a FICOS/provider dictionary is an accidental-misuse
guard; value inspection cannot mathematically prove entropy. The deployment
process remains responsible for using the supplied generator or an equivalent
cryptographically secure secret manager.

A successful protected-file command means its atomic link or rename committed,
the final file passed production-loader verification, directory durability was
confirmed, and all required owned temporary or lock entries were removed.
Protected-file generation is silent; exit status `0` is the success signal, and
the generated key is read only from the protected file.
`FICOS_SECRET_GENERATION_FAILED_PRE_COMMIT` means no destination commit
occurred and retry is permitted after correcting the condition. Any
`FICOS_SECRET_CREATION_COMMITTED_*` result means non-force creation crossed the
hard-link commit boundary but verification, temporary-name cleanup, or
directory durability remains unresolved. The installed destination must not be
deleted or regenerated blindly; inspect it through the protected production
loader and remove only a reviewed process-owned temporary hard-link when the
cleanup code requires it. Any `FICOS_SECRET_REPLACEMENT_COMMITTED_*` result
means force replacement crossed the rename boundary. Inspect the canonical
destination, resolve the retained canonical `.lock` file through a reviewed
operator procedure, and confirm the active provider/deployment key before
attempting another rotation. Committed outcome codes never contain the key,
destination contents, or raw filesystem details. Failure codes are best-effort
fixed stderr output: an unavailable stderr does not change the non-zero status
or remove retained recovery protection.

Explicit print mode is the standalone machine-readable command
`npm run --silent secret:generate -- --print`. The npm quiet flag is required:
stdout contains exactly one canonical 43-character key plus one newline, with
no npm lifecycle banner, and stderr is empty on success. The command never
touches the filesystem and can be used with shell capture or redirection when
the operator explicitly needs the key on stdout. It cannot be combined with
`--out`, `--force`, duplicate options, positional arguments, or unknown flags;
invalid combinations exit before key generation or filesystem access. Print
mode exits `0` only after all 44 output bytes are delivered. A short write
continues with the same in-memory key, while zero progress or an output error
exits non-zero without writing the key to stderr or falling back to
protected-file mode. The non-silent `npm run` form is not a machine-readable
interface because npm adds its own lifecycle output.

Fingerprinting and HMAC verification use only the decoded 32 bytes. The encoded
value is not retained in public runtime configuration. Test verifier
construction lives outside the production dependency graph and uses a separate
provenance domain that production intake never accepts. The approved verifier
ID and configuration version are explicit settings; structurally forged
configuration objects cannot construct a trusted production registry.
Bootstrap derives a non-secret fingerprint from the deployment secret and
provisions an empty verifier registration exactly once before readiness.
Concurrent starts use a conditional first-write and matching refetch, so the
same deployment secret converges while different secrets fail closed.
Subsequent starts must match it; rotation has no generic application API and
requires an explicit reviewed deployment operation. Migrations contain no
deployment fingerprint. Future provider credentials are optional, are loaded
only by the credential vault, and are never included in `.env.example`.

The configured SQLite path must be canonical and symlink-free. The regular
database file and canonical containing directory must be owned by the service
identity and must not be group- or world-writable; unsafe non-sticky ancestors
are rejected. The production entry validates the target before opening SQLite
and rechecks its device and inode afterward. WAL and SHM files therefore remain
in the same protected directory. Only the trusted service process and reviewed
database administrators may write there. An unrestricted direct SQL writer is
privileged and is outside the cryptographic provenance guarantee.
The current production SQLite architecture requires a POSIX runtime that exposes
an effective service UID. Platforms without that ownership primitive are
unsupported and fail before readiness or listener creation.

Production logging accepts root messages only from a closed, immutable event
registry. Dynamic customer, provider, database, and error values are confined
to strict path-specific metadata allowlists; everything else is redacted.
Unknown error class names are mapped to `UNKNOWN_ERROR_CLASS`, raw error
messages are never emitted, and raw stack lines are omitted.

The production entry point owns a single serialized, bounded shutdown
controller installed before asynchronous startup begins. Resources register
cleanup immediately as they are created, startup observes the controller abort
signal before every later stage and listener bind, and startup failures use the
same reverse-order cleanup stack as runtime failures. Signals and fatal process
events share it, every cleanup step is attempted even after another step fails,
mandatory cleanup timeouts remain process-referenced until settlement, repeated
signals do not overlap cleanup, and fatal exit severity can only increase. Only
a cancellation object issued by that exact aborted lifecycle is non-fatal; a
genuine startup failure observed during or after clean shutdown escalates the
final process status without rerunning cleanup.
Failures emit only registered events with sanitized metadata. A final
logger-failure fallback writes only the fixed literal
`FICOS_FATAL_PROCESS_FAILURE`.

The production schema is intentionally stricter even though production
authentication and provider adapters remain deferred. No production credential
is needed or used in this milestone.

## Reliability flow

```text
validated request + correlation
              │
              ▼
 durable job / verified inbox / outbox
              │
      ┌───────┼────────┐
      ▼       ▼        ▼
  completed  retry   dead letter
      │       │        │
      └───────┴────────┘
       immutable evidence
```

There is no outbound dispatcher or webhook route. Provider messages remain
local records until a later reviewed milestone supplies a live adapter.
An inbound message becomes executable only through an environment-issued
approved registry and a single durable intake transaction. The exact raw-byte
digest drives signature and replay identity; a separate canonical digest binds
the sanitized, deeply immutable schema-produced processing payload. SQLite
triggers require the replay reservation, evidence, one-to-one intake receipt,
and inbox to agree on tenant, provider, provider event, both digests, replay
identity, verifier ID/version, deployment configuration fingerprint, and
transaction nonce. Trusted intake fields are immutable, and terminal inbox
states cannot reopen. These constraints prove relational consistency and
atomic persistence, not that SQLite independently verified an HMAC.
Cryptographic verification and application attestation occur in the trusted
service boundary; unrestricted database writers are privileged administrators.
Durable records never contain raw signed bytes, a signature, or a signing
secret.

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
- production queue workers, distributed rate limiting, and automatic
  dead-letter replay
- production health/webhook endpoint exposure and monitoring export

See [ARCHITECTURE.md](./ARCHITECTURE.md),
[IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md),
[IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), and
[the draft Ava source material](./docs/AVA_OPERATING_MANUAL_SOURCE.md).
`verify:m6` removes any prior `.next` output, runs the canonical production build, fingerprints the production inputs before and after that build, and scans only the resulting complete server artifact. Missing, unreadable, empty, stale, or incomplete output fails closed; the verifier never trusts a pre-existing build and does not modify, stage, or commit source files.
