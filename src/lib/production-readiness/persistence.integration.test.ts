import { randomBytes, randomUUID } from "node:crypto";
import {
  chmod,
  mkdtemp,
  realpath,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  AgencyRole,
  AuditEventType,
  DurableJobStatus,
  InboxProcessingStatus,
  MessageDeliveryStatus,
  MetricKind,
  PrismaClient,
  ProviderKind,
} from "@/generated/prisma/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { appendAudit } from "@/lib/commands/audit";
import {
  AmbiguousInboxIdentityCollisionError,
  InboxRetryNotDueError,
  InfrastructureContentionError,
  InvalidMessageTransitionError,
  LostInboxClaimError,
  LostJobClaimError,
  LostOutboxDeliveryClaimError,
  MessageNotYetScheduledError,
  MissingWebhookVerificationEvidenceError,
  StaleInboxClaimError,
  StaleJobLeaseError,
  UntrustedWebhookVerifierError,
  WebhookVerifierVersionMismatchError,
} from "@/lib/commands/errors";
import { appendSystemAudit } from "@/lib/commands/system-audit";
import { claimFromJob, DurableJobService } from "@/lib/jobs/job-service";
import {
  InboxOutboxService,
  sanitizePersistedHeaders,
  sanitizePersistedPayload,
} from "@/lib/messaging/inbox-outbox";
import {
  runWithCorrelation,
  type CorrelationIds,
} from "@/lib/observability/correlation";
import {
  LOG_EVENTS,
  StructuredLogger,
  type LogRecord,
} from "@/lib/observability/logger";
import { persistMetric } from "@/lib/observability/metrics";
import { traceOperation } from "@/lib/observability/tracing";
import { retrySqliteContention } from "@/lib/persistence/sqlite-contention";
import { applyTestMigrations } from "@/lib/test/database";
import { loadProductionCompositionFromEnvironment } from "@/lib/config/production-composition";
import { resetRuntimeConfigForTests } from "@/lib/config/runtime-config";
import {
  deriveVerifierConfigurationFingerprint,
  type TrustedWebhookVerifierRegistry,
} from "@/lib/webhooks/webhook-framework";
import {
  createIsolatedTestVerifierRegistry,
  signWebhookPayload,
} from "@/lib/webhooks/testing";
import { z } from "zod";

let databasePath: string;
let db: PrismaClient;
let jobs: DurableJobService;
let messages: InboxOutboxService;
let verifierRegistry: TrustedWebhookVerifierRegistry;

const correlation: CorrelationIds = {
  requestId: "req-persistence",
  conversationId: "conv-persistence",
  traceId: "trace-persistence",
};
let epoch: Date;
const PRODUCTION_TEST_WEBHOOK_SECRET_BYTES = randomBytes(32);
const PRODUCTION_TEST_WEBHOOK_SECRET =
  PRODUCTION_TEST_WEBHOOK_SECRET_BYTES.toString("base64url");
let registeredTestFingerprint: string;
let productionSecretDirectory: string;
let productionSecretFile: string;

beforeAll(async () => {
  productionSecretDirectory = await realpath(
    await mkdtemp(path.join(tmpdir(), "ficos-persistence-secret-")),
  );
  await chmod(productionSecretDirectory, 0o700);
  productionSecretFile = path.join(productionSecretDirectory, "webhook.secret");
  await writeFile(productionSecretFile, `${PRODUCTION_TEST_WEBHOOK_SECRET}\n`, {
    mode: 0o600,
  });
  Object.assign(process.env, {
    APP_ENV: "production",
    NODE_ENV: "production",
    DATABASE_URL: "file:./prisma/test.db",
    PROVIDER_MODE: "simulation",
    LOG_LEVEL: "info",
    ENABLE_DEV_ACCESS_GATE: "false",
    DEV_ACCESS_CODE: "local-code",
    DEV_SESSION_SECRET: randomBytes(32).toString("base64url"),
    DEV_USER_EMAIL: "dev.owner@ficos.example",
    JWT_SIGNING_SECRET: randomBytes(32).toString("base64url"),
    WEBHOOK_SIGNING_SECRET_FILE: productionSecretFile,
    WEBHOOK_VERIFIER_ID: "ficos.crm.hmac-sha256",
    WEBHOOK_VERIFIER_CONFIG_VERSION: "1",
  });
  delete process.env.WEBHOOK_SIGNING_SECRET;
  resetRuntimeConfigForTests();
  verifierRegistry =
    loadProductionCompositionFromEnvironment().webhookVerifierRegistry;
  registeredTestFingerprint = deriveVerifierConfigurationFingerprint({
    verifierId: "ficos.crm.hmac-sha256",
    configVersion: "1",
    provider: ProviderKind.CRM,
    toleranceSeconds: 300,
    maximumPayloadBytes: 1_000_000,
    secret: PRODUCTION_TEST_WEBHOOK_SECRET_BYTES,
  });
});

afterAll(async () => {
  await rm(productionSecretDirectory, { recursive: true, force: true });
});

beforeEach(async () => {
  epoch = new Date();
  databasePath = path.join(tmpdir(), `ficos-m6-${randomUUID()}.db`);
  await applyTestMigrations(databasePath);
  db = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  await db.trustedWebhookVerifierRegistration.updateMany({
    where: { configurationFingerprint: null },
    data: { configurationFingerprint: registeredTestFingerprint },
  });
  jobs = new DurableJobService(db, { baseBackoffMs: 1000, leaseMs: 5000 });
  messages = new InboxOutboxService(db, {
    baseBackoffMs: 1000,
    inboxLeaseMs: 5000,
    outboxLeaseMs: 5000,
    verifierRegistry,
  });
});

afterEach(async () => {
  await db.$disconnect();
  await unlink(databasePath).catch(() => undefined);
});

function enqueue(
  key: string = randomUUID(),
  extra: Record<string, unknown> = {},
) {
  return jobs.enqueue({
    queueName: "provider-commands",
    jobType: "SIMULATED_CRM_COMMAND",
    payload: { command: "AddNote" },
    idempotencyKey: key,
    correlation,
    scheduledAt: epoch,
    ...extra,
  });
}

describe("durable job persistence", () => {
  it("deduplicates enqueue by queue and idempotency key", async () => {
    const first = await enqueue("same-key");
    const second = await enqueue("same-key");
    expect(first.duplicate).toBe(false);
    expect(second).toMatchObject({
      duplicate: true,
      job: { id: first.job.id },
    });
  });

  it("scopes durable-job idempotency by agency, queue, and job type", async () => {
    const [agencyA, agencyB] = await Promise.all([
      db.agency.create({
        data: { name: "Job Agency A", slug: `job-a-${randomUUID()}` },
      }),
      db.agency.create({
        data: { name: "Job Agency B", slug: `job-b-${randomUUID()}` },
      }),
    ]);
    const shared = "tenant-scoped-job-key";
    const first = await enqueue(shared, { agencyId: agencyA.id });
    const second = await enqueue(shared, {
      agencyId: agencyB.id,
      payload: { command: "AgencyBOnly" },
    });
    const differentType = await enqueue(shared, {
      agencyId: agencyA.id,
      jobType: "DIFFERENT_OPERATION",
    });
    const differentQueue = await enqueue(shared, {
      agencyId: agencyA.id,
      queueName: "different-queue",
    });
    expect(
      new Set([
        first.job.id,
        second.job.id,
        differentType.job.id,
        differentQueue.job.id,
      ]).size,
    ).toBe(4);
    expect(second.job.agencyId).toBe(agencyB.id);
    expect(second.job.payload).not.toEqual(first.job.payload);
  });

  it("claims and completes work with immutable attempt evidence", async () => {
    const { job } = await enqueue();
    const claimed = await jobs.claimNext(
      "provider-commands",
      "worker-1",
      epoch,
    );
    expect(claimed?.id).toBe(job.id);
    const claim = claimFromJob(claimed!);
    const completed = await jobs.complete(
      job.id,
      claim,
      new Date(epoch.getTime() + 20),
    );
    expect(completed.status).toBe(DurableJobStatus.COMPLETED);
    expect(await db.durableJobAttempt.count({ where: { jobId: job.id } })).toBe(
      1,
    );
    await expect(
      db.durableJobAttempt.updateMany({
        where: { jobId: job.id },
        data: { durationMs: 999 },
      }),
    ).rejects.toThrow();
  });

  it("schedules retry with deterministic backoff", async () => {
    const { job } = await enqueue();
    const claimed = await jobs.claimNext(
      "provider-commands",
      "worker-1",
      epoch,
    );
    const failed = await jobs.fail(
      job.id,
      claimFromJob(claimed!),
      {
        code: "TEMPORARY",
        message: "Simulated outage",
        retryable: true,
      },
      epoch,
    );
    expect(failed.status).toBe(DurableJobStatus.RETRY_SCHEDULED);
    expect(failed.scheduledAt).toEqual(new Date(epoch.getTime() + 1000));
  });

  it("moves non-retryable work to the dead-letter queue", async () => {
    const { job } = await enqueue();
    const claimed = await jobs.claimNext(
      "provider-commands",
      "worker-1",
      epoch,
    );
    await jobs.fail(
      job.id,
      claimFromJob(claimed!),
      {
        code: "INVALID_MAPPING",
        message: "Operator review required",
        retryable: false,
      },
      epoch,
    );
    expect(
      await db.deadLetterJob.findUnique({ where: { jobId: job.id } }),
    ).toMatchObject({
      failureCode: "INVALID_MAPPING",
    });
  });

  it("recovers an expired processing lease after restart", async () => {
    await enqueue();
    await jobs.claimNext("provider-commands", "worker-1", epoch);
    expect(
      await jobs.recoverExpiredLeases(new Date(epoch.getTime() + 6000)),
    ).toBe(1);
    expect(
      await db.durableJob.count({
        where: { status: DurableJobStatus.RETRY_SCHEDULED },
      }),
    ).toBe(1);
    expect(await db.durableJobAttempt.count()).toBe(1);
  });

  it("atomically deduplicates concurrent enqueue calls", async () => {
    const results = await Promise.all([
      enqueue("concurrent-key"),
      enqueue("concurrent-key"),
      enqueue("concurrent-key"),
    ]);
    expect(await db.durableJob.count()).toBe(1);
    expect(results.filter((result) => result.duplicate)).toHaveLength(2);
  });

  it("rejects completion after lease expiry", async () => {
    const { job } = await enqueue();
    const claimed = await jobs.claimNext(
      "provider-commands",
      "worker-1",
      epoch,
    );
    await expect(
      jobs.complete(
        job.id,
        claimFromJob(claimed!),
        new Date(epoch.getTime() + 5000),
      ),
    ).rejects.toBeInstanceOf(StaleJobLeaseError);
  });

  it("rejects an old claim after recovery and reassignment", async () => {
    const { job } = await enqueue();
    const first = await jobs.claimNext("provider-commands", "worker", epoch);
    const oldClaim = claimFromJob(first!);
    const recoveryTime = new Date(epoch.getTime() + 5000);
    await jobs.recoverExpiredLeases(recoveryTime);
    const second = await jobs.claimNext(
      "provider-commands",
      "worker-2",
      new Date(recoveryTime.getTime() + 1000),
    );
    expect(second?.claimGeneration).toBe(oldClaim.claimGeneration + 1);
    await expect(
      jobs.complete(job.id, oldClaim, new Date(recoveryTime.getTime() + 1010)),
    ).rejects.toBeInstanceOf(LostJobClaimError);
  });

  it("rejects worker ID reuse with an old fencing token", async () => {
    const { job } = await enqueue();
    const first = await jobs.claimNext("provider-commands", "worker", epoch);
    const oldClaim = claimFromJob(first!);
    const recoveryTime = new Date(epoch.getTime() + 5000);
    await jobs.recoverExpiredLeases(recoveryTime);
    const second = await jobs.claimNext(
      "provider-commands",
      "worker",
      new Date(recoveryTime.getTime() + 1000),
    );
    expect(claimFromJob(second!).claimToken).not.toBe(oldClaim.claimToken);
    await expect(
      jobs.fail(
        job.id,
        oldClaim,
        { code: "LATE", message: "late", retryable: true },
        new Date(recoveryTime.getTime() + 1010),
      ),
    ).rejects.toBeInstanceOf(LostJobClaimError);
  });

  it("counts repeated worker death and dead-letters at exhaustion", async () => {
    const { job } = await enqueue(randomUUID(), { maxAttempts: 2 });
    await jobs.claimNext("provider-commands", "worker-1", epoch);
    const firstRecovery = new Date(epoch.getTime() + 5000);
    await jobs.recoverExpiredLeases(firstRecovery);
    await jobs.claimNext(
      "provider-commands",
      "worker-2",
      new Date(firstRecovery.getTime() + 1000),
    );
    const secondRecovery = new Date(firstRecovery.getTime() + 6000);
    await jobs.recoverExpiredLeases(secondRecovery);
    expect(
      await db.durableJob.findUniqueOrThrow({ where: { id: job.id } }),
    ).toMatchObject({
      status: DurableJobStatus.DEAD_LETTER,
      attemptCount: 2,
      lastErrorCode: "RETRY_EXHAUSTED",
    });
    expect(await db.durableJobAttempt.count({ where: { jobId: job.id } })).toBe(
      2,
    );
    expect(
      await db.deadLetterJob.findUnique({ where: { jobId: job.id } }),
    ).toMatchObject({ attempts: 2, failureCode: "RETRY_EXHAUSTED" });
  });

  it("never persists raw job payload or failure text through dead letter", async () => {
    const rawSecret = "job-secret-value-should-never-persist";
    const customerText = "customer disclosed private medical history";
    const { job } = await jobs.enqueue({
      queueName: "provider-commands",
      jobType: "SENSITIVE_FIXTURE",
      payload: {
        command: "AddNote",
        providerPayload: { customerMessage: customerText },
        callbackUrl: `https://user:pass@example.test/run?access_token=${rawSecret}`,
        headers: { Authorization: `Bearer ${rawSecret}` },
      },
      idempotencyKey: "sensitive-job",
      correlation,
      scheduledAt: epoch,
      maxAttempts: 1,
    });
    const persisted = JSON.stringify(job.payload);
    expect(persisted).toContain("AddNote");
    expect(persisted).not.toMatch(
      /job-secret-value|private medical history|user:pass/,
    );
    const claimed = await jobs.claimNext("provider-commands", "worker", epoch);
    await jobs.fail(
      job.id,
      claimFromJob(claimed!),
      {
        code: "PROVIDER_FAILED",
        message: `Bearer ${rawSecret} ${customerText}`,
        retryable: false,
      },
      epoch,
    );
    const [storedJob, attempt, deadLetter] = await Promise.all([
      db.durableJob.findUniqueOrThrow({ where: { id: job.id } }),
      db.durableJobAttempt.findFirstOrThrow({ where: { jobId: job.id } }),
      db.deadLetterJob.findUniqueOrThrow({ where: { jobId: job.id } }),
    ]);
    const durableText = JSON.stringify({ storedJob, attempt, deadLetter });
    expect(durableText).not.toMatch(
      /job-secret-value|private medical history|user:pass/,
    );
    expect(attempt.errorFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(deadLetter.failureFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("writes immutable system audit evidence for queue operations", async () => {
    await enqueue();
    const audit = await db.systemAuditEvent.findFirstOrThrow();
    expect(audit).toMatchObject({
      requestId: "req-persistence",
      component: "jobs",
    });
    await expect(
      db.systemAuditEvent.delete({ where: { id: audit.id } }),
    ).rejects.toThrow();
  });
});

function verifiedInboundInput(
  eventId: string,
  options: {
    providerKind?: ProviderKind;
    idempotencyKey?: string;
    payload?: Record<string, unknown>;
    maxAttempts?: number;
  } = {},
) {
  const providerKind = options.providerKind ?? ProviderKind.CRM;
  const payload = options.payload ?? { eventId, value: "business-data" };
  const rawPayload = JSON.stringify(payload);
  const timestamp = Math.floor(epoch.getTime() / 1000);
  if (providerKind !== ProviderKind.CRM) {
    throw new Error("The default integration verifier is CRM-scoped.");
  }
  const verification = verifierRegistry.verify(
    "ficos.crm.hmac-sha256",
    {
      payload: rawPayload,
      timestamp,
      signature: signWebhookPayload(
        PRODUCTION_TEST_WEBHOOK_SECRET_BYTES,
        timestamp,
        rawPayload,
      ),
    },
    epoch,
  );
  return {
    eventType: "VERIFIED_EVENT",
    idempotencyKey: options.idempotencyKey ?? `inbox-${eventId}`,
    verification,
    maxAttempts: options.maxAttempts,
    correlation,
  };
}

describe("persistence sanitization", () => {
  it("filters top-level headers case-insensitively", () => {
    expect(
      sanitizePersistedHeaders({
        "Content-Type": "application/json",
        AUTHORIZATION: "Bearer secret",
        "X-Webhook-Signature": "secret",
        "x-provider-request-id": "safe-id",
      }),
    ).toEqual({
      "content-type": "application/json",
      "x-provider-request-id": "safe-id",
    });
  });

  it("sanitizes nested header containers and credential aliases", () => {
    expect(
      sanitizePersistedPayload({
        metadata: {
          providerHeaders: {
            Authorization: "Bearer secret",
            "X-Provider-Request-ID": "safe",
          },
        },
        requestHeaders: { Cookie: "secret" },
        api_Key: "secret",
        "X-API-Key": "provider-alias-secret",
        twilioAuthToken: "provider-token-secret",
        businessValue: "preserved",
      }),
    ).toEqual({
      metadata: {
        providerHeaders: { "x-provider-request-id": "safe" },
      },
      requestHeaders: {},
      api_Key: "[REDACTED]",
      "X-API-Key": "[REDACTED]",
      twilioAuthToken: "[REDACTED]",
      businessValue: "[REDACTED_SENSITIVE_TEXT]",
    });
  });

  it("sanitizes arrays, cycles, and oversized values without mutation", () => {
    const payload: Record<string, unknown> = {
      items: [{ accessToken: "secret", value: "kept" }],
      large: "x".repeat(11_000),
    };
    payload.self = payload;
    const sanitized = sanitizePersistedPayload(payload) as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(sanitized)).not.toContain("secret");
    expect(sanitized.self).toBe("[CIRCULAR]");
    expect(sanitized.large).toBe("[REDACTED_SENSITIVE_TEXT]");
    expect(payload.self).toBe(payload);
  });

  it("sanitizes nested credentials in both inbox and outbox storage", async () => {
    const sensitivePayload = {
      eventId: "sanitized",
      metadata: {
        headers: {
          Authorization: "Bearer nested-secret",
          "X-Request-ID": "safe-request",
        },
      },
      credentials: [{ refreshToken: "token-secret" }],
      businessValue: "preserved",
    };
    const outbox = await messages.enqueueOutbound({
      providerKind: ProviderKind.CRM,
      messageType: "SANITIZE",
      payload: sensitivePayload,
      idempotencyKey: "sanitize-outbox",
      correlation,
    });
    const inboxInput = await verifiedInboundInput("sanitized", {
      payload: sensitivePayload,
    });
    const inbox = await messages.acceptVerifiedInbound(inboxInput);
    for (const stored of [outbox.message.payload, inbox.message.payload]) {
      expect(JSON.stringify(stored)).not.toMatch(/nested-secret|token-secret/);
      expect(stored).toMatchObject({
        businessValue: "[REDACTED_SENSITIVE_TEXT]",
      });
    }
  });

  it("redacts ordinary customer fields across durable provider and job records", async () => {
    const customerPayload = {
      eventId: "ordinary-pii",
      firstName: "Jennifer",
      lastName: "Martinez",
      fullName: "Jennifer Martinez",
      address: "1234 Private Oak Lane",
      city: "Austin",
      postalCode: 78701,
      dateOfBirth: 19840712,
      driverLicense: 12345678,
      phoneNumber: 5125550100,
      vin: "1FTFW1E50JFA00001",
      occupation: "Cardiologist",
      employer: "Private Medical Group",
      statement: "I have private medical and financial circumstances.",
      operation: "CUSTOMER_INTAKE",
      status: "PENDING",
    };
    const outbox = await messages.enqueueOutbound({
      providerKind: ProviderKind.CRM,
      messageType: "PII_REDACTION",
      payload: customerPayload,
      idempotencyKey: "ordinary-pii-outbox",
      correlation,
    });
    const inbox = await messages.acceptVerifiedInbound(
      verifiedInboundInput("ordinary-pii", { payload: customerPayload }),
    );
    const job = await jobs.enqueue({
      queueName: "privacy",
      jobType: "PII_REDACTION",
      payload: customerPayload,
      idempotencyKey: "ordinary-pii-job",
      correlation,
      scheduledAt: epoch,
      maxAttempts: 1,
    });
    const rootOutbox = await messages.enqueueOutbound({
      providerKind: ProviderKind.CRM,
      messageType: "ROOT_TEXT_REDACTION",
      payload: "customer root-level private statement",
      idempotencyKey: "root-text-outbox",
      correlation,
    });
    const rootJob = await jobs.enqueue({
      queueName: "privacy",
      jobType: "ROOT_NUMERIC_REDACTION",
      payload: 999887777n,
      idempotencyKey: "root-numeric-job",
      correlation,
      scheduledAt: epoch,
      maxAttempts: 1,
    });
    const claimed = await jobs.claimNext("privacy", "privacy-worker", epoch);
    await jobs.fail(
      job.job.id,
      claimFromJob(claimed!),
      { code: "TERMINAL_TEST", message: "terminal", retryable: false },
      epoch,
    );
    const durable = JSON.stringify({
      inbox: inbox.message.payload,
      outbox: outbox.message.payload,
      job: job.job.payload,
      deadLetter: await db.deadLetterJob.findUniqueOrThrow({
        where: { jobId: job.job.id },
      }),
      rootOutbox: rootOutbox.message.payload,
      rootJob: rootJob.job.payload,
    });
    for (const rawValue of [
      "Jennifer",
      "Martinez",
      "1234 Private Oak Lane",
      "Austin",
      "78701",
      "19840712",
      "12345678",
      "5125550100",
      "999887777",
      "1FTFW1E50JFA00001",
      "Cardiologist",
      "Private Medical Group",
      "private medical and financial circumstances",
      "customer root-level private statement",
    ]) {
      expect(durable).not.toContain(rawValue);
    }
    expect(durable).toContain("CUSTOMER_INTAKE");
  });

  it("never persists raw inbox or outbox failure text", async () => {
    const secret = "provider-failure-secret-value";
    const customerText = "customer disclosed an unrecognized private concern";
    const outbox = await messages.enqueueOutbound({
      providerKind: ProviderKind.CRM,
      messageType: "FAILURE_PRIVACY",
      payload: { operation: "safe" },
      idempotencyKey: "failure-privacy-outbox",
      correlation,
      scheduledAt: epoch,
      maxAttempts: 1,
    });
    const outboundClaim = await messages.beginOutboundDelivery(
      outbox.message.id,
      "privacy-worker",
      epoch,
    );
    await messages.markOutboundFailed(
      outbox.message.id,
      outboundClaim.claim,
      {
        code: "PROVIDER_FAILED",
        message: `Bearer ${secret}; ${customerText}`,
        retryable: false,
      },
      epoch,
    );

    const inbox = await messages.acceptVerifiedInbound(
      verifiedInboundInput("failure-privacy-inbox", { maxAttempts: 1 }),
    );
    const inboundClaim = await messages.beginInboundProcessing(
      inbox.message.id,
      "privacy-worker",
      epoch,
    );
    await messages.markInboundFailed(
      inbox.message.id,
      inboundClaim.claim,
      {
        code: "PROVIDER_FAILED",
        message: `https://example.test/fail?access_token=${secret} ${customerText}`,
        retryable: false,
      },
      epoch,
    );

    const persisted = JSON.stringify({
      inbox: await db.inboxMessage.findUniqueOrThrow({
        where: { id: inbox.message.id },
      }),
      attempts: await db.inboxMessageAttempt.findMany({
        where: { inboxMessageId: inbox.message.id },
      }),
      outbox: await db.outboxMessage.findUniqueOrThrow({
        where: { id: outbox.message.id },
      }),
      audits: await db.systemAuditEvent.findMany({
        where: {
          entityId: { in: [inbox.message.id, outbox.message.id] },
        },
      }),
    });
    expect(persisted).not.toMatch(
      /provider-failure-secret|unrecognized private concern/,
    );
    expect(persisted).toContain("PROVIDER_FAILED");
  });
});

describe("outbox delivery fencing and scheduling", () => {
  async function outbox(key: string, scheduledAt = epoch, maxAttempts = 5) {
    return (
      await messages.enqueueOutbound({
        providerKind: ProviderKind.CRM,
        messageType: "DELIVER",
        payload: {},
        idempotencyKey: key,
        scheduledAt,
        maxAttempts,
        correlation,
      })
    ).message;
  }

  it("scopes idempotency by agency, provider, and message type", async () => {
    const [agencyA, agencyB] = await Promise.all([
      db.agency.create({ data: { name: "Outbox A", slug: randomUUID() } }),
      db.agency.create({ data: { name: "Outbox B", slug: randomUUID() } }),
    ]);
    const shared = {
      payload: { operation: "safe" },
      idempotencyKey: "caller-shared-key",
      correlation,
    };
    const rows = await Promise.all([
      messages.enqueueOutbound({
        ...shared,
        agencyId: agencyA.id,
        providerKind: ProviderKind.CRM,
        messageType: "NOTE",
      }),
      messages.enqueueOutbound({
        ...shared,
        agencyId: agencyB.id,
        providerKind: ProviderKind.CRM,
        messageType: "NOTE",
      }),
      messages.enqueueOutbound({
        ...shared,
        agencyId: agencyA.id,
        providerKind: ProviderKind.TELEPHONY,
        messageType: "NOTE",
      }),
      messages.enqueueOutbound({
        ...shared,
        agencyId: agencyA.id,
        providerKind: ProviderKind.CRM,
        messageType: "TASK",
      }),
    ]);
    expect(new Set(rows.map((row) => row.message.id)).size).toBe(4);
    expect(rows.every((row) => !row.duplicate)).toBe(true);
    const duplicate = await messages.enqueueOutbound({
      ...shared,
      agencyId: agencyA.id,
      providerKind: ProviderKind.CRM,
      messageType: "NOTE",
    });
    expect(duplicate).toMatchObject({
      duplicate: true,
      message: { id: rows[0]?.message.id, agencyId: agencyA.id },
    });
  });

  it("claims and delivers normally with a fenced claim", async () => {
    const message = await outbox("normal-delivery");
    const { claim } = await messages.beginOutboundDelivery(
      message.id,
      "worker-1",
      epoch,
    );
    const delivered = await messages.markOutboundDelivered(
      message.id,
      claim,
      new Date(epoch.getTime() + 1),
    );
    expect(delivered).toMatchObject({
      status: MessageDeliveryStatus.DELIVERED,
      attemptCount: 1,
    });
  });

  it("rejects future scheduling and accepts exact or past boundaries", async () => {
    const future = await outbox(
      "future-delivery",
      new Date(epoch.getTime() + 1000),
    );
    await expect(
      messages.beginOutboundDelivery(future.id, "worker", epoch),
    ).rejects.toBeInstanceOf(MessageNotYetScheduledError);
    expect(
      (
        await messages.beginOutboundDelivery(
          future.id,
          "worker",
          new Date(epoch.getTime() + 1000),
        )
      ).claim.attemptNumber,
    ).toBe(1);
    const past = await outbox(
      "past-delivery",
      new Date(epoch.getTime() - 1000),
    );
    await expect(
      messages.beginOutboundDelivery(past.id, "worker", epoch),
    ).resolves.toHaveProperty("claim");
  });

  it("allows exactly one concurrent claim at the due boundary", async () => {
    const message = await outbox("concurrent-claim");
    const claims = await Promise.allSettled([
      messages.beginOutboundDelivery(message.id, "worker-1", epoch),
      messages.beginOutboundDelivery(message.id, "worker-2", epoch),
    ]);
    expect(claims.filter((item) => item.status === "fulfilled")).toHaveLength(
      1,
    );
  });

  it("fences delayed attempt-one callbacks from attempt two", async () => {
    const message = await outbox("stale-outbox");
    const first = await messages.beginOutboundDelivery(
      message.id,
      "same-worker",
      epoch,
    );
    await messages.markOutboundFailed(
      message.id,
      first.claim,
      { code: "TEMP", message: "retry", retryable: true },
      epoch,
    );
    const secondTime = new Date(epoch.getTime() + 1000);
    const second = await messages.beginOutboundDelivery(
      message.id,
      "same-worker",
      secondTime,
    );
    expect(second.claim.claimToken).not.toBe(first.claim.claimToken);
    await expect(
      messages.markOutboundFailed(
        message.id,
        first.claim,
        { code: "LATE", message: "late", retryable: true },
        new Date(secondTime.getTime() + 1),
      ),
    ).rejects.toBeInstanceOf(LostOutboxDeliveryClaimError);
    await expect(
      messages.markOutboundDelivered(
        message.id,
        first.claim,
        new Date(secondTime.getTime() + 1),
      ),
    ).rejects.toBeInstanceOf(LostOutboxDeliveryClaimError);
    expect(
      await db.outboxMessage.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      status: MessageDeliveryStatus.PROCESSING,
      attemptCount: 1,
      deliveryGeneration: 2,
    });
  });

  it("handles duplicate success and concurrent success/failure safely", async () => {
    const duplicate = await outbox("duplicate-success");
    const duplicateClaim = (
      await messages.beginOutboundDelivery(duplicate.id, "worker", epoch)
    ).claim;
    const first = await messages.markOutboundDelivered(
      duplicate.id,
      duplicateClaim,
      new Date(epoch.getTime() + 1),
    );
    const second = await messages.markOutboundDelivered(
      duplicate.id,
      duplicateClaim,
      new Date(epoch.getTime() + 2),
    );
    expect(second.id).toBe(first.id);
    expect(second.attemptCount).toBe(1);

    const racing = await outbox("success-failure-race");
    const racingClaim = (
      await messages.beginOutboundDelivery(racing.id, "worker", epoch)
    ).claim;
    const outcomes = await Promise.allSettled([
      messages.markOutboundDelivered(
        racing.id,
        racingClaim,
        new Date(epoch.getTime() + 1),
      ),
      messages.markOutboundFailed(
        racing.id,
        racingClaim,
        { code: "TEMP", message: "temporary", retryable: true },
        new Date(epoch.getTime() + 1),
      ),
    ]);
    expect(outcomes.filter((item) => item.status === "fulfilled")).toHaveLength(
      1,
    );
    expect(
      (await db.outboxMessage.findUniqueOrThrow({ where: { id: racing.id } }))
        .attemptCount,
    ).toBe(1);
  });

  it("recovers expired delivery claims and exhausts repeated worker crashes", async () => {
    const message = await outbox("outbox-crash-exhaustion", epoch, 2);
    const first = await messages.beginOutboundDelivery(
      message.id,
      "same-worker",
      epoch,
    );
    const firstRecovery = new Date(epoch.getTime() + 5000);
    const recoveries = await Promise.all([
      messages.recoverExpiredOutboxClaims(firstRecovery),
      messages.recoverExpiredOutboxClaims(firstRecovery),
    ]);
    expect(recoveries.reduce((sum, count) => sum + count, 0)).toBe(1);
    const second = await messages.beginOutboundDelivery(
      message.id,
      "same-worker",
      new Date(firstRecovery.getTime() + 1000),
    );
    expect(second.claim.claimToken).not.toBe(first.claim.claimToken);
    await expect(
      messages.markOutboundDelivered(
        message.id,
        first.claim,
        new Date(firstRecovery.getTime() + 1001),
      ),
    ).rejects.toBeInstanceOf(LostOutboxDeliveryClaimError);
    expect(
      await messages.recoverExpiredOutboxClaims(
        new Date(firstRecovery.getTime() + 6000),
      ),
    ).toBe(1);
    expect(
      await db.outboxMessage.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      status: MessageDeliveryStatus.DEAD_LETTER,
      attemptCount: 2,
      lastErrorCode: "RETRY_EXHAUSTED",
    });
    expect(
      await db.systemAuditEvent.count({
        where: {
          entityId: message.id,
          eventType: {
            in: ["OUTBOX_RETRIED", "OUTBOX_DEAD_LETTERED"],
          },
        },
      }),
    ).toBe(2);
  });
});

describe("verified inbox evidence and identity", () => {
  it("treats legacy signatureVerified=true as unverified", async () => {
    const result = await messages.recordInbound({
      providerKind: ProviderKind.CRM,
      externalEventId: "legacy-boolean",
      eventType: "UNTRUSTED",
      payload: { eventId: "legacy-boolean" },
      idempotencyKey: "legacy-boolean",
      signatureVerified: true,
      correlation,
    } as never);
    expect(result.message).toMatchObject({
      status: InboxProcessingStatus.REJECTED,
      signatureVerified: false,
      verificationEvidenceId: null,
    });
  });

  it("rejects candidates from attacker-controlled and unregistered verifiers", async () => {
    const attackerSecret = "attacker-controlled-secret-value-00000001";
    const attackerRegistry = createIsolatedTestVerifierRegistry(
      [
        {
          verifierId: "ficos.crm.hmac-sha256",
          configVersion: "1",
          provider: ProviderKind.CRM,
          secret: attackerSecret,
          schema: z.record(z.string(), z.unknown()),
          eventId: {
            mode: "required",
            extract: (value) =>
              value && typeof value === "object" && "eventId" in value
                ? value.eventId
                : undefined,
          },
        },
      ],
      { configurationFingerprint: registeredTestFingerprint },
    );
    const raw = '{"eventId":"attacker-event"}';
    const attackerCandidate = attackerRegistry.verify(
      "ficos.crm.hmac-sha256",
      {
        payload: raw,
        timestamp: Math.floor(epoch.getTime() / 1000),
        signature: signWebhookPayload(
          attackerSecret,
          Math.floor(epoch.getTime() / 1000),
          raw,
        ),
      },
      epoch,
    );
    const originalAppEnvironment = process.env.APP_ENV;
    const originalNodeEnvironment = process.env.NODE_ENV;
    Object.assign(process.env, { APP_ENV: "test", NODE_ENV: "test" });
    try {
      await expect(
        messages.acceptVerifiedInbound({
          verification: attackerCandidate,
          eventType: "ATTACKER",
          idempotencyKey: "attacker",
          correlation,
        }),
      ).rejects.toBeInstanceOf(UntrustedWebhookVerifierError);
    } finally {
      Object.assign(process.env, {
        APP_ENV: originalAppEnvironment,
        NODE_ENV: originalNodeEnvironment,
      });
    }

    const sameSecretRegistry = createIsolatedTestVerifierRegistry(
      [
        {
          verifierId: "ficos.crm.hmac-sha256",
          configVersion: "1",
          provider: ProviderKind.CRM,
          secret: PRODUCTION_TEST_WEBHOOK_SECRET_BYTES,
          schema: z.record(z.string(), z.unknown()),
          eventId: {
            mode: "required",
            extract: (value) =>
              value && typeof value === "object" && "eventId" in value
                ? value.eventId
                : undefined,
          },
        },
      ],
      { configurationFingerprint: registeredTestFingerprint },
    );
    const sameSecretCandidate = sameSecretRegistry.verify(
      "ficos.crm.hmac-sha256",
      {
        payload: raw,
        timestamp: Math.floor(epoch.getTime() / 1000),
        signature: signWebhookPayload(
          PRODUCTION_TEST_WEBHOOK_SECRET_BYTES,
          Math.floor(epoch.getTime() / 1000),
          raw,
        ),
      },
      epoch,
    );
    await expect(
      messages.acceptVerifiedInbound({
        verification: sameSecretCandidate,
        eventType: "FOREIGN_REGISTRY",
        idempotencyKey: "foreign-registry",
        correlation,
      }),
    ).rejects.toBeInstanceOf(UntrustedWebhookVerifierError);

    const unregisteredRegistry = createIsolatedTestVerifierRegistry([
      {
        verifierId: "test.unregistered",
        configVersion: "1",
        provider: ProviderKind.CRM,
        secret: "unregistered-test-secret-value-00000001",
        schema: z.record(z.string(), z.unknown()),
        eventId: { mode: "derived" },
      },
    ]);
    const unregistered = unregisteredRegistry.verify(
      "test.unregistered",
      {
        payload: raw,
        timestamp: Math.floor(epoch.getTime() / 1000),
        signature: signWebhookPayload(
          "unregistered-test-secret-value-00000001",
          Math.floor(epoch.getTime() / 1000),
          raw,
        ),
      },
      epoch,
    );
    const unregisteredMessages = new InboxOutboxService(db, {
      verifierRegistry: unregisteredRegistry,
    });
    await expect(
      unregisteredMessages.acceptVerifiedInbound({
        verification: unregistered,
        eventType: "UNREGISTERED",
        idempotencyKey: "unregistered",
        correlation,
      }),
    ).rejects.toBeInstanceOf(UntrustedWebhookVerifierError);
  });

  it("rejects a structurally forged verifier registry", async () => {
    const real = verifiedInboundInput("forged-registry").verification;
    const forgedRegistry = {
      registryId: "attacker",
      productionApproved: true,
      verifierIds: ["ficos.crm.hmac-sha256"],
      verify: () => real,
      accepts: () => true,
      assertActive: () => undefined,
    } as unknown as TrustedWebhookVerifierRegistry;
    const forgedService = new InboxOutboxService(db, {
      verifierRegistry: forgedRegistry,
    });
    await expect(
      forgedService.acceptVerifiedInbound({
        verification: real,
        eventType: "FORGED_REGISTRY",
        idempotencyKey: "forged-registry",
        correlation,
      }),
    ).rejects.toBeInstanceOf(UntrustedWebhookVerifierError);
  });

  it("rejects verifier configuration rotation before persistence", async () => {
    const v2 = createIsolatedTestVerifierRegistry([
      {
        verifierId: "ficos.crm.hmac-sha256",
        configVersion: "2",
        provider: ProviderKind.CRM,
        secret: "rotated-test-secret-value-000000000002",
        schema: z.record(z.string(), z.unknown()),
        eventId: { mode: "derived" },
      },
    ]);
    const raw = '{"eventId":"rotation"}';
    const candidate = v2.verify(
      "ficos.crm.hmac-sha256",
      {
        payload: raw,
        timestamp: Math.floor(epoch.getTime() / 1000),
        signature: signWebhookPayload(
          "rotated-test-secret-value-000000000002",
          Math.floor(epoch.getTime() / 1000),
          raw,
        ),
      },
      epoch,
    );
    await expect(
      messages.acceptVerifiedInbound({
        verification: candidate,
        eventType: "ROTATED",
        idempotencyKey: "rotated",
        correlation,
      }),
    ).rejects.toBeInstanceOf(WebhookVerifierVersionMismatchError);
  });

  it("persists transaction-bound evidence and ignores caller event overrides", async () => {
    const input = verifiedInboundInput("trusted");
    const { message } = await messages.acceptVerifiedInbound({
      ...input,
      externalEventId: "caller-override",
    } as typeof input);
    expect(message).toMatchObject({
      status: InboxProcessingStatus.VALIDATED,
      signatureVerified: true,
      externalEventId: "trusted",
      verifierId: "ficos.crm.hmac-sha256",
      verifierConfigVersion: "1",
    });
    expect(await db.webhookVerificationEvidence.count()).toBe(1);
    expect(await db.webhookReplayRecord.count()).toBe(1);
  });

  it("keeps unsigned records permanently ineligible", async () => {
    const { message } = await messages.recordInbound({
      providerKind: ProviderKind.CRM,
      externalEventId: "unsigned",
      eventType: "UNSIGNED",
      payload: { eventId: "unsigned" },
      idempotencyKey: "unsigned",
      correlation,
    });
    await expect(
      messages.beginInboundProcessing(message.id, "worker", epoch),
    ).rejects.toBeInstanceOf(InvalidMessageTransitionError);
    expect(
      await db.inboxMessage.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      status: InboxProcessingStatus.REJECTED,
      attemptCount: 0,
    });
    await expect(
      db.inboxMessage.update({
        where: { id: message.id },
        data: { status: InboxProcessingStatus.RECEIVED },
      }),
    ).rejects.toThrow();
  });

  it("returns a typed error when verified evidence is required but missing", async () => {
    await expect(
      messages.recordInbound({
        providerKind: ProviderKind.CRM,
        externalEventId: "required-evidence",
        eventType: "REQUIRED",
        payload: {},
        idempotencyKey: "required-evidence",
        requireVerifiedEvidence: true,
        correlation,
      }),
    ).rejects.toBeInstanceOf(MissingWebhookVerificationEvidenceError);
  });

  it("enforces evidence-backed executable states in SQLite", async () => {
    await expect(
      db.inboxMessage.create({
        data: {
          providerKind: ProviderKind.CRM,
          agencyScopeKey: "__system__",
          externalEventId: "tampered-eligible",
          eventType: "TAMPERED",
          payload: {},
          headers: {},
          status: InboxProcessingStatus.VALIDATED,
          signatureVerified: true,
          replayKey: "tampered-replay",
          idempotencyKey: "tampered-eligible",
          ...correlation,
        },
      }),
    ).rejects.toThrow();
  });

  it("rejects directly fabricated evidence and intake receipts", async () => {
    await expect(
      db.webhookVerificationEvidence.create({
        data: {
          id: "fabricated-evidence",
          agencyScopeKey: "__system__",
          providerKind: ProviderKind.CRM,
          providerEventId: "fabricated-event",
          verifierId: "ficos.crm.hmac-sha256",
          verifierConfigVersion: "1",
          configurationFingerprint: registeredTestFingerprint,
          signatureVersion: "v1",
          signedTimestamp: epoch,
          exactSignedPayloadHash: "a".repeat(64),
          processingPayloadHash: "b".repeat(64),
          replayIdentity: "fabricated-replay",
          inboxBindingId: "fabricated-inbox",
          intakeNonce: "fabricated-nonce",
          verifiedAt: epoch,
        },
      }),
    ).rejects.toThrow();
    await expect(
      db.webhookIntakeReceipt.create({
        data: {
          id: "fabricated-receipt",
          agencyScopeKey: "__system__",
          providerKind: ProviderKind.CRM,
          externalEventId: "fabricated-event",
          replayRecordId: "missing-replay",
          verificationEvidenceId: "missing-evidence",
          inboxId: "fabricated-inbox",
          verifierId: "ficos.crm.hmac-sha256",
          verifierConfigVersion: "1",
          configurationFingerprint: registeredTestFingerprint,
          exactSignedPayloadHash: "a".repeat(64),
          processingPayloadHash: "b".repeat(64),
          replayIdentity: "fabricated-replay",
          intakeNonce: "fabricated-nonce",
        },
      }),
    ).rejects.toThrow();
  });

  it("returns duplicates only when both identities resolve to one row", async () => {
    const input = verifiedInboundInput("same-identity");
    const first = await messages.acceptVerifiedInbound(input);
    const second = await messages.acceptVerifiedInbound(input);
    expect(second).toMatchObject({
      duplicate: true,
      message: { id: first.message.id },
    });
  });

  it("rejects idempotency and provider-event identity ambiguity", async () => {
    await messages.recordInbound({
      providerKind: ProviderKind.CRM,
      externalEventId: "identity-one",
      eventType: "REJECTED",
      payload: {},
      idempotencyKey: "identity-key-one",
      correlation,
    });
    await messages.recordInbound({
      providerKind: ProviderKind.CRM,
      externalEventId: "identity-two",
      eventType: "REJECTED",
      payload: {},
      idempotencyKey: "identity-key-two",
      correlation,
    });
    await expect(
      messages.recordInbound({
        providerKind: ProviderKind.CRM,
        externalEventId: "identity-two",
        eventType: "CONFLICT",
        payload: {},
        idempotencyKey: "identity-key-one",
        correlation,
      }),
    ).rejects.toBeInstanceOf(AmbiguousInboxIdentityCollisionError);
    await expect(
      messages.recordInbound({
        providerKind: ProviderKind.CRM,
        externalEventId: "identity-one",
        eventType: "REUSED_EVENT",
        payload: {},
        idempotencyKey: "new-key",
        correlation,
      }),
    ).rejects.toBeInstanceOf(AmbiguousInboxIdentityCollisionError);
    await expect(
      messages.recordInbound({
        providerKind: ProviderKind.CRM,
        externalEventId: "new-event",
        eventType: "REUSED_KEY",
        payload: {},
        idempotencyKey: "identity-key-one",
        correlation,
      }),
    ).rejects.toBeInstanceOf(AmbiguousInboxIdentityCollisionError);
  });

  it("rejects one side of a concurrent conflicting creation", async () => {
    const first = verifiedInboundInput("concurrent-a", {
      idempotencyKey: "concurrent-conflict",
    });
    const second = verifiedInboundInput("concurrent-b", {
      idempotencyKey: "concurrent-conflict",
    });
    const outcomes = await Promise.allSettled([
      messages.acceptVerifiedInbound(first),
      messages.acceptVerifiedInbound(second),
    ]);
    expect(outcomes.filter((item) => item.status === "fulfilled")).toHaveLength(
      1,
    );
    expect(outcomes.filter((item) => item.status === "rejected")).toHaveLength(
      1,
    );
  });

  it("isolates identical inbox identities across agencies", async () => {
    const [agencyA, agencyB] = await Promise.all([
      db.agency.create({ data: { name: "A", slug: randomUUID() } }),
      db.agency.create({ data: { name: "B", slug: randomUUID() } }),
    ]);
    const candidate = verifiedInboundInput("shared-event", {
      idempotencyKey: "shared-key",
    });
    const first = await messages.acceptVerifiedInbound({
      ...candidate,
      agencyId: agencyA.id,
    });
    const second = await messages.acceptVerifiedInbound({
      ...candidate,
      agencyId: agencyB.id,
    });
    expect(first.message.id).not.toBe(second.message.id);
    expect(first.message.agencyId).toBe(agencyA.id);
    expect(second.message.agencyId).toBe(agencyB.id);
  });

  it("rolls back replay reservation, evidence, and inbox on intake failure", async () => {
    const triggerName = "test_abort_verified_evidence_insert";
    await db.$executeRawUnsafe(`
      CREATE TRIGGER "${triggerName}"
      BEFORE INSERT ON "WebhookVerificationEvidence"
      BEGIN
        SELECT RAISE(ABORT, 'test transaction rollback');
      END
    `);
    const input = verifiedInboundInput("rollback");
    let rejected = false;
    try {
      await messages.acceptVerifiedInbound(input);
    } catch {
      rejected = true;
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER "${triggerName}"`);
    }
    expect(rejected).toBe(true);
    expect(await db.webhookReplayRecord.count()).toBe(0);
    expect(await db.webhookVerificationEvidence.count()).toBe(0);
    expect(await db.inboxMessage.count()).toBe(0);
    await expect(messages.acceptVerifiedInbound(input)).resolves.toMatchObject({
      duplicate: false,
    });
  });

  it("keeps the verified payload immutable while atomic intake is pending", async () => {
    const input = verifiedInboundInput("pending-immutable", {
      payload: {
        eventId: "pending-immutable",
        nested: { values: [1, 2, 3] },
      },
    });
    const accepting = messages.acceptVerifiedInbound(input);
    const payload = input.verification.processingPayload as {
      nested: { values: number[] };
    };
    expect(() => payload.nested.values.push(4)).toThrow();
    const accepted = await accepting;
    expect(accepted.message.payload).toMatchObject({
      nested: { values: "[REDACTED_SENSITIVE_VALUE]" },
    });
  });

  it("does not execute unrecognized constructor callbacks inside verified intake", async () => {
    let callbackExecuted = false;
    const optionsWithUnknownCallback = {
      verifierRegistry,
      transactionBarrier: () => {
        callbackExecuted = true;
      },
    } as ConstructorParameters<typeof InboxOutboxService>[1];
    const service = new InboxOutboxService(db, optionsWithUnknownCallback);
    await service.acceptVerifiedInbound(
      verifiedInboundInput("unknown-constructor-option"),
    );
    expect(callbackExecuted).toBe(false);
  });

  it("rejects direct Prisma evidence-content mismatches and evidence deletion", async () => {
    const accepted = await messages.acceptVerifiedInbound(
      verifiedInboundInput("db-binding"),
    );
    for (const data of [
      { providerKind: ProviderKind.TELEPHONY },
      { externalEventId: "different-event" },
      { agencyScopeKey: "different-agency" },
      { exactSignedPayloadHash: "different-exact-hash" },
      { processingPayloadHash: "different-processing-hash" },
      { verifierId: "different-verifier" },
      { verifierConfigVersion: "999" },
      { evidenceReplayIdentity: "different-replay" },
    ]) {
      await expect(
        db.inboxMessage.update({
          where: { id: accepted.message.id },
          data,
        }),
      ).rejects.toThrow();
    }
    await expect(
      db.inboxMessage.delete({ where: { id: accepted.message.id } }),
    ).rejects.toThrow();
    await expect(
      db.webhookVerificationEvidence.delete({
        where: { id: accepted.message.verificationEvidenceId! },
      }),
    ).rejects.toThrow();
    await expect(
      db.webhookIntakeReceipt.delete({
        where: { id: accepted.message.intakeReceiptId! },
      }),
    ).rejects.toThrow();
    const receipt = await db.webhookIntakeReceipt.findUniqueOrThrow({
      where: { id: accepted.message.intakeReceiptId! },
    });
    await expect(
      db.webhookReplayRecord.delete({
        where: { id: receipt.replayRecordId },
      }),
    ).rejects.toThrow();
  });

  it("requires evidence for every accepted or attempted state", async () => {
    for (const status of [
      InboxProcessingStatus.VALIDATED,
      InboxProcessingStatus.PROCESSING,
      InboxProcessingStatus.RETRY_SCHEDULED,
      InboxProcessingStatus.PROCESSED,
      InboxProcessingStatus.FAILED,
      InboxProcessingStatus.DEAD_LETTER,
    ]) {
      await expect(
        db.inboxMessage.create({
          data: {
            agencyScopeKey: "__system__",
            providerKind: ProviderKind.CRM,
            externalEventId: `direct-${status}`,
            eventType: "DIRECT",
            payload: {},
            headers: {},
            status,
            signatureVerified: false,
            replayKey: `direct-${status}`,
            idempotencyKey: `direct-${status}`,
            ...correlation,
          },
        }),
      ).rejects.toThrow();
    }
  });
});

describe("inbox claim fencing, retry timing, and recovery", () => {
  it("enforces the terminal-state transition matrix in SQLite", async () => {
    const terminalIds = new Map<InboxProcessingStatus, string>();
    for (const status of [
      InboxProcessingStatus.REJECTED,
      InboxProcessingStatus.QUARANTINED,
    ]) {
      const message = await db.inboxMessage.create({
        data: {
          agencyScopeKey: "__system__",
          providerKind: ProviderKind.CRM,
          externalEventId: `terminal-${status}`,
          eventType: "TERMINAL_MATRIX",
          payload: {},
          headers: {},
          status,
          signatureVerified: false,
          replayKey: `terminal-${status}`,
          idempotencyKey: `terminal-${status}`,
          ...correlation,
        },
      });
      terminalIds.set(status, message.id);
    }

    const processed = await messages.acceptVerifiedInbound(
      verifiedInboundInput("terminal-processed"),
    );
    const processedClaim = await messages.beginInboundProcessing(
      processed.message.id,
      "matrix-worker",
      epoch,
    );
    await messages.markInboundProcessed(
      processed.message.id,
      processedClaim.claim,
      new Date(epoch.getTime() + 1),
    );
    terminalIds.set(InboxProcessingStatus.PROCESSED, processed.message.id);

    const dead = await messages.acceptVerifiedInbound(
      verifiedInboundInput("terminal-dead", { maxAttempts: 1 }),
    );
    const deadClaim = await messages.beginInboundProcessing(
      dead.message.id,
      "matrix-worker",
      epoch,
    );
    await messages.markInboundFailed(
      dead.message.id,
      deadClaim.claim,
      { code: "MATRIX", message: "terminal", retryable: true },
      new Date(epoch.getTime() + 1),
    );
    terminalIds.set(InboxProcessingStatus.DEAD_LETTER, dead.message.id);

    const failed = await messages.acceptVerifiedInbound(
      verifiedInboundInput("terminal-failed"),
    );
    const failedClaim = await messages.beginInboundProcessing(
      failed.message.id,
      "matrix-worker",
      epoch,
    );
    await db.inboxMessage.update({
      where: { id: failed.message.id },
      data: {
        status: InboxProcessingStatus.FAILED,
        attemptCount: { increment: 1 },
        processingClaimToken: null,
        processingResultClaimToken: failedClaim.claim.claimToken,
        processingWorkerId: null,
        processingStartedAt: null,
        processingLeaseExpiresAt: null,
      },
    });
    terminalIds.set(InboxProcessingStatus.FAILED, failed.message.id);

    const allStatuses = Object.values(InboxProcessingStatus);
    for (const [source, id] of terminalIds) {
      for (const target of allStatuses) {
        const transition = db.inboxMessage.update({
          where: { id },
          data: { status: target },
        });
        if (source === target) {
          await expect(transition).resolves.toMatchObject({ status: source });
        } else {
          await expect(transition).rejects.toThrow();
        }
      }
    }
  });

  it("completes successfully before the lease expires", async () => {
    const { message } = await messages.acceptVerifiedInbound(
      verifiedInboundInput("complete"),
    );
    const { claim } = await messages.beginInboundProcessing(
      message.id,
      "worker-1",
      epoch,
    );
    await expect(
      messages.markInboundProcessed(
        message.id,
        claim,
        new Date(epoch.getTime() + 4999),
      ),
    ).resolves.toMatchObject({
      status: InboxProcessingStatus.PROCESSED,
      attemptCount: 1,
    });
  });

  it("rejects completion at or after lease expiry", async () => {
    const { message } = await messages.acceptVerifiedInbound(
      verifiedInboundInput("stale-completion"),
    );
    const { claim } = await messages.beginInboundProcessing(
      message.id,
      "worker",
      epoch,
    );
    await expect(
      messages.markInboundProcessed(
        message.id,
        claim,
        new Date(epoch.getTime() + 5000),
      ),
    ).rejects.toBeInstanceOf(StaleInboxClaimError);
  });

  it("enforces inbox completion fencing and lease time in database triggers", async () => {
    const valid = await messages.acceptVerifiedInbound(
      verifiedInboundInput("direct-valid-completion"),
    );
    const validClaim = await messages.beginInboundProcessing(
      valid.message.id,
      "direct-worker",
      epoch,
    );
    await expect(
      db.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'PROCESSED',
                "processedAt" = CURRENT_TIMESTAMP,
                "attemptCount" = "attemptCount" + 1,
                "processingClaimToken" = NULL,
                "processingResultClaimToken" = ?,
                "processingWorkerId" = NULL,
                "processingStartedAt" = NULL,
                "processingLeaseExpiresAt" = NULL
          WHERE "id" = ?`,
        validClaim.claim.claimToken,
        valid.message.id,
      ),
    ).resolves.toBe(1);

    for (const [suffix, leaseExpression] of [
      ["exact", "CURRENT_TIMESTAMP"],
      ["after", "datetime('now', '-1 second')"],
    ] as const) {
      const accepted = await messages.acceptVerifiedInbound(
        verifiedInboundInput(`direct-expired-${suffix}`),
      );
      const token = `direct-${suffix}-token`;
      await db.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'PROCESSING',
                "processingClaimToken" = ?,
                "processingWorkerId" = 'direct-worker',
                "processingStartedAt" = CURRENT_TIMESTAMP,
                "processingLeaseExpiresAt" = ${leaseExpression},
                "processingGeneration" = "processingGeneration" + 1
          WHERE "id" = ?`,
        token,
        accepted.message.id,
      );
      await expect(
        db.$executeRawUnsafe(
          `UPDATE "InboxMessage"
              SET "status" = 'PROCESSED',
                  "attemptCount" = "attemptCount" + 1,
                  "processingClaimToken" = NULL,
                  "processingResultClaimToken" = ?,
                  "processingWorkerId" = NULL,
                  "processingStartedAt" = NULL,
                  "processingLeaseExpiresAt" = NULL
            WHERE "id" = ?`,
          token,
          accepted.message.id,
        ),
      ).rejects.toThrow(/processing completion transition is invalid/i);
    }
  });

  it("rejects stale generations, stale tokens, and active-claim clearing in database triggers", async () => {
    const cases = ["generation", "token", "clear"] as const;
    for (const kind of cases) {
      const accepted = await messages.acceptVerifiedInbound(
        verifiedInboundInput(`direct-fence-${kind}`),
      );
      const { claim } = await messages.beginInboundProcessing(
        accepted.message.id,
        "reused-worker",
        epoch,
      );
      if (kind === "clear") {
        await expect(
          db.inboxMessage.update({
            where: { id: accepted.message.id },
            data: { processingClaimToken: null },
          }),
        ).rejects.toThrow();
        continue;
      }
      await expect(
        db.$executeRawUnsafe(
          `UPDATE "InboxMessage"
              SET "status" = 'PROCESSED',
                  "attemptCount" = "attemptCount" + 1,
                  "processingClaimToken" = NULL,
                  "processingResultClaimToken" = ?,
                  "processingWorkerId" = NULL,
                  "processingStartedAt" = NULL,
                  "processingLeaseExpiresAt" = NULL,
                  "processingGeneration" =
                    "processingGeneration" + ?
            WHERE "id" = ?`,
          kind === "token" ? `${claim.claimToken}-stale` : claim.claimToken,
          kind === "generation" ? 1 : 0,
          accepted.message.id,
        ),
      ).rejects.toThrow(/processing completion transition is invalid/i);
    }
  });

  it("recovers a crash, respects retry timing, and fences the stale worker", async () => {
    const { message } = await messages.acceptVerifiedInbound(
      verifiedInboundInput("recover"),
    );
    const first = await messages.beginInboundProcessing(
      message.id,
      "same-worker",
      epoch,
    );
    const recoveryTime = new Date(epoch.getTime() + 5000);
    expect(await messages.recoverExpiredInboxClaims(recoveryTime)).toBe(1);
    await expect(
      messages.beginInboundProcessing(
        message.id,
        "same-worker",
        new Date(recoveryTime.getTime() + 999),
      ),
    ).rejects.toBeInstanceOf(InboxRetryNotDueError);
    const second = await messages.beginInboundProcessing(
      message.id,
      "same-worker",
      new Date(recoveryTime.getTime() + 1000),
    );
    expect(second.claim.claimToken).not.toBe(first.claim.claimToken);
    await expect(
      messages.markInboundProcessed(
        message.id,
        first.claim,
        new Date(recoveryTime.getTime() + 1001),
      ),
    ).rejects.toBeInstanceOf(LostInboxClaimError);
  });

  it("repeated early retries do not mutate state", async () => {
    const { message } = await messages.acceptVerifiedInbound(
      verifiedInboundInput("early-retry"),
    );
    const first = await messages.beginInboundProcessing(
      message.id,
      "worker",
      epoch,
    );
    await messages.markInboundFailed(
      message.id,
      first.claim,
      { code: "TEMP", message: "retry", retryable: true },
      epoch,
    );
    for (const offset of [1, 500, 999]) {
      await expect(
        messages.beginInboundProcessing(
          message.id,
          "worker",
          new Date(epoch.getTime() + offset),
        ),
      ).rejects.toBeInstanceOf(InboxRetryNotDueError);
    }
    expect(
      await db.inboxMessage.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      status: InboxProcessingStatus.RETRY_SCHEDULED,
      attemptCount: 1,
      processingGeneration: 1,
    });
    await expect(
      messages.beginInboundProcessing(
        message.id,
        "worker",
        new Date(epoch.getTime() + 1000),
      ),
    ).resolves.toHaveProperty("claim");
  });

  it("counts repeated crashes through retry exhaustion exactly once", async () => {
    const { message } = await messages.acceptVerifiedInbound(
      verifiedInboundInput("crash-exhaustion", { maxAttempts: 2 }),
    );
    await messages.beginInboundProcessing(message.id, "worker-1", epoch);
    const firstRecovery = new Date(epoch.getTime() + 5000);
    await Promise.all([
      messages.recoverExpiredInboxClaims(firstRecovery),
      messages.recoverExpiredInboxClaims(firstRecovery),
    ]);
    await messages.beginInboundProcessing(
      message.id,
      "worker-2",
      new Date(firstRecovery.getTime() + 1000),
    );
    const secondRecovery = new Date(firstRecovery.getTime() + 6000);
    await Promise.all([
      messages.recoverExpiredInboxClaims(secondRecovery),
      messages.recoverExpiredInboxClaims(secondRecovery),
    ]);
    expect(
      await db.inboxMessage.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      status: InboxProcessingStatus.DEAD_LETTER,
      attemptCount: 2,
      failureCode: "RETRY_EXHAUSTED",
    });
    expect(
      await db.inboxMessageAttempt.count({
        where: { inboxMessageId: message.id },
      }),
    ).toBe(2);
    expect(
      await db.inboxMessageAttempt.findMany({
        where: { inboxMessageId: message.id },
        orderBy: { attemptNumber: "asc" },
        select: { errorCode: true },
      }),
    ).toEqual([{ errorCode: "LEASE_EXPIRED" }, { errorCode: "LEASE_EXPIRED" }]);
  });
});

describe("persistent webhook replay reservation", () => {
  it("atomically accepts one concurrent webhook and resolves the duplicate", async () => {
    const input = verifiedInboundInput("persistent-1");
    const results = await Promise.allSettled([
      messages.acceptVerifiedInbound(input),
      messages.acceptVerifiedInbound(input),
    ]);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const values = results
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value);
    expect(new Set(values.map((result) => result.message.id)).size).toBe(1);
    expect(values.filter((result) => result.duplicate)).toHaveLength(1);
    expect(await db.webhookReplayRecord.count()).toBe(1);
    expect(await db.webhookVerificationEvidence.count()).toBe(1);
    expect(await db.webhookIntakeReceipt.count()).toBe(1);
    expect(await db.inboxMessage.count()).toBe(1);
  });

  it("normalizes duplicate intake races across independent SQLite connections", async () => {
    const secondDb = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: `file:${databasePath}`,
        timeout: 250,
      }),
    });
    const thirdDb = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: `file:${databasePath}`,
        timeout: 250,
      }),
    });
    try {
      const firstService = new InboxOutboxService(secondDb, {
        verifierRegistry,
      });
      const secondService = new InboxOutboxService(thirdDb, {
        verifierRegistry,
      });
      const input = verifiedInboundInput("independent-connections");
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const contenders = [firstService, secondService].map(async (service) => {
        await barrier;
        return service.acceptVerifiedInbound(input);
      });
      release();
      const results = await Promise.all(contenders);
      expect(new Set(results.map((result) => result.message.id)).size).toBe(1);
      expect(results.filter((result) => result.duplicate)).toHaveLength(1);
      expect(await db.inboxMessage.count()).toBe(1);
      expect(await db.webhookReplayRecord.count()).toBe(1);
      expect(await db.webhookVerificationEvidence.count()).toBe(1);
      expect(await db.webhookIntakeReceipt.count()).toBe(1);
    } finally {
      await Promise.all([secondDb.$disconnect(), thirdDb.$disconnect()]);
    }
  });

  it("normalizes scoped job and outbox duplicates across independent connections", async () => {
    const secondDb = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: `file:${databasePath}`,
        timeout: 250,
      }),
    });
    const thirdDb = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: `file:${databasePath}`,
        timeout: 250,
      }),
    });
    try {
      const services = [secondDb, thirdDb].map((client) => ({
        jobs: new DurableJobService(client),
        messages: new InboxOutboxService(client),
      }));
      const jobResults = await Promise.all(
        services.map(({ jobs: jobService }) =>
          jobService.enqueue({
            queueName: "independent",
            jobType: "TEST",
            payload: { operation: "safe" },
            idempotencyKey: "independent-job-key",
            correlation,
          }),
        ),
      );
      expect(new Set(jobResults.map((result) => result.job.id)).size).toBe(1);
      expect(jobResults.filter((result) => result.duplicate)).toHaveLength(1);

      const outboxResults = await Promise.all(
        services.map(({ messages: messageService }) =>
          messageService.enqueueOutbound({
            providerKind: ProviderKind.CRM,
            messageType: "INDEPENDENT",
            payload: { operation: "safe" },
            idempotencyKey: "independent-outbox-key",
            correlation,
          }),
        ),
      );
      expect(
        new Set(outboxResults.map((result) => result.message.id)).size,
      ).toBe(1);
      expect(outboxResults.filter((result) => result.duplicate)).toHaveLength(
        1,
      );
    } finally {
      await Promise.all([secondDb.$disconnect(), thirdDb.$disconnect()]);
    }
  });

  it("normalizes durable-job claims and expired-lease recovery across independent connections", async () => {
    const clients = [0, 1].map(
      () =>
        new PrismaClient({
          adapter: new PrismaBetterSqlite3({
            url: `file:${databasePath}`,
            timeout: 50,
          }),
        }),
    );
    try {
      const services = clients.map(
        (client) =>
          new DurableJobService(client, {
            leaseMs: 5000,
            baseBackoffMs: 1000,
            contentionAttempts: 8,
            contentionBaseDelayMs: 2,
          }),
      );
      const firstJob = await enqueue("independent-claim");
      const claims = await Promise.all(
        services.map((service, index) =>
          service.claimNext("provider-commands", `worker-${index}`, epoch),
        ),
      );
      expect(claims.filter(Boolean)).toHaveLength(1);
      expect(claims.find(Boolean)?.id).toBe(firstJob.job.id);
      await jobs.complete(
        firstJob.job.id,
        claimFromJob(claims.find(Boolean)!),
        new Date(epoch.getTime() + 1),
      );

      const recoveryJob = await enqueue("independent-recovery", {
        queueName: "recovery-race",
      });
      await services[0]!.claimNext("recovery-race", "crashed-worker", epoch);
      const recovered = await Promise.all(
        services.map((service) =>
          service.recoverExpiredLeases(new Date(epoch.getTime() + 5000)),
        ),
      );
      expect(recovered.reduce((total, count) => total + count, 0)).toBe(1);
      expect(
        await db.durableJob.findUniqueOrThrow({
          where: { id: recoveryJob.job.id },
        }),
      ).toMatchObject({
        status: DurableJobStatus.RETRY_SCHEDULED,
        attemptCount: 1,
      });
      expect(
        await db.durableJobAttempt.count({
          where: { jobId: recoveryJob.job.id },
        }),
      ).toBe(1);
    } finally {
      await Promise.all(clients.map((client) => client.$disconnect()));
    }
  });

  it("normalizes inbox and outbox recovery across independent connections", async () => {
    const clients = [0, 1].map(
      () =>
        new PrismaClient({
          adapter: new PrismaBetterSqlite3({
            url: `file:${databasePath}`,
            timeout: 50,
          }),
        }),
    );
    try {
      const services = clients.map(
        (client) =>
          new InboxOutboxService(client, {
            inboxLeaseMs: 5000,
            outboxLeaseMs: 5000,
            baseBackoffMs: 1000,
            contentionAttempts: 8,
            contentionBaseDelayMs: 2,
            verifierRegistry,
          }),
      );
      const { message: inbox } = await messages.acceptVerifiedInbound(
        verifiedInboundInput("independent-inbox-recovery"),
      );
      await services[0]!.beginInboundProcessing(
        inbox.id,
        "crashed-inbox-worker",
        epoch,
      );
      const inboxRecovery = await Promise.all(
        services.map((service) =>
          service.recoverExpiredInboxClaims(new Date(epoch.getTime() + 5000)),
        ),
      );
      expect(inboxRecovery.reduce((total, count) => total + count, 0)).toBe(1);
      expect(
        await db.inboxMessageAttempt.count({
          where: { inboxMessageId: inbox.id },
        }),
      ).toBe(1);

      const { message: outbox } = await messages.enqueueOutbound({
        providerKind: ProviderKind.CRM,
        messageType: "RECOVERY_RACE",
        payload: { operation: "safe" },
        idempotencyKey: "independent-outbox-recovery",
        correlation,
        scheduledAt: epoch,
      });
      await services[0]!.beginOutboundDelivery(
        outbox.id,
        "crashed-outbox-worker",
        epoch,
      );
      const outboxRecovery = await Promise.all(
        services.map((service) =>
          service.recoverExpiredOutboxClaims(new Date(epoch.getTime() + 5000)),
        ),
      );
      expect(outboxRecovery.reduce((total, count) => total + count, 0)).toBe(1);
      expect(
        await db.outboxMessage.findUniqueOrThrow({ where: { id: outbox.id } }),
      ).toMatchObject({
        status: MessageDeliveryStatus.RETRY_SCHEDULED,
        attemptCount: 1,
      });
      expect(
        await db.systemAuditEvent.count({
          where: {
            entityId: outbox.id,
            eventType: "OUTBOX_RETRIED",
          },
        }),
      ).toBe(1);
    } finally {
      await Promise.all(clients.map((client) => client.$disconnect()));
    }
  });

  it("normalizes durable-job recovery races with completion and dead-letter failure", async () => {
    const clients = [0, 1].map(
      () =>
        new PrismaClient({
          adapter: new PrismaBetterSqlite3({
            url: `file:${databasePath}`,
            timeout: 50,
          }),
        }),
    );
    try {
      const services = clients.map(
        (client) =>
          new DurableJobService(client, {
            leaseMs: 5000,
            baseBackoffMs: 1000,
            contentionAttempts: 8,
            contentionBaseDelayMs: 2,
          }),
      );
      const completionRace = await enqueue("job-completion-recovery-race", {
        queueName: "job-completion-race",
      });
      const claimed = await services[0]!.claimNext(
        "job-completion-race",
        "race-worker",
        epoch,
      );
      const completionOutcomes = await Promise.allSettled([
        services[1]!.complete(
          completionRace.job.id,
          claimFromJob(claimed!),
          new Date(epoch.getTime() + 4999),
        ),
        services[0]!.recoverExpiredLeases(new Date(epoch.getTime() + 5000)),
      ]);
      expect(
        completionOutcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            outcome.reason instanceof LostJobClaimError ||
            outcome.reason instanceof StaleJobLeaseError,
        ),
      ).toBe(true);
      expect(
        await db.durableJobAttempt.count({
          where: { jobId: completionRace.job.id },
        }),
      ).toBe(1);

      const failureRace = await enqueue("job-dead-letter-race", {
        queueName: "job-failure-race",
        maxAttempts: 1,
      });
      const failureClaim = await services[0]!.claimNext(
        "job-failure-race",
        "failure-worker",
        epoch,
      );
      const failureOutcomes = await Promise.allSettled(
        services.map((service) =>
          service.fail(
            failureRace.job.id,
            claimFromJob(failureClaim!),
            { code: "FINAL", message: "safe failure", retryable: false },
            new Date(epoch.getTime() + 1),
          ),
        ),
      );
      expect(
        failureOutcomes.filter((outcome) => outcome.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        failureOutcomes
          .filter((outcome) => outcome.status === "rejected")
          .every((outcome) => outcome.reason instanceof LostJobClaimError),
      ).toBe(true);
      expect(
        await db.deadLetterJob.count({
          where: { jobId: failureRace.job.id },
        }),
      ).toBe(1);
    } finally {
      await Promise.all(clients.map((client) => client.$disconnect()));
    }
  });

  it("normalizes inbox and outbox recovery races with delayed callbacks", async () => {
    const clients = [0, 1].map(
      () =>
        new PrismaClient({
          adapter: new PrismaBetterSqlite3({
            url: `file:${databasePath}`,
            timeout: 50,
          }),
        }),
    );
    try {
      const services = clients.map(
        (client) =>
          new InboxOutboxService(client, {
            inboxLeaseMs: 5000,
            outboxLeaseMs: 5000,
            baseBackoffMs: 1000,
            contentionAttempts: 8,
            contentionBaseDelayMs: 2,
            verifierRegistry,
          }),
      );
      const inbox = await messages.acceptVerifiedInbound(
        verifiedInboundInput("inbox-callback-recovery-race"),
      );
      const inboxClaim = await services[0]!.beginInboundProcessing(
        inbox.message.id,
        "inbox-race-worker",
        epoch,
      );
      const inboxOutcomes = await Promise.allSettled([
        services[1]!.markInboundProcessed(
          inbox.message.id,
          inboxClaim.claim,
          new Date(epoch.getTime() + 4999),
        ),
        services[0]!.recoverExpiredInboxClaims(
          new Date(epoch.getTime() + 5000),
        ),
      ]);
      expect(
        inboxOutcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            outcome.reason instanceof LostInboxClaimError ||
            outcome.reason instanceof StaleInboxClaimError,
        ),
      ).toBe(true);
      expect(
        await db.inboxMessageAttempt.count({
          where: { inboxMessageId: inbox.message.id },
        }),
      ).toBe(1);

      for (const callback of ["success", "failure"] as const) {
        const queued = await messages.enqueueOutbound({
          providerKind: ProviderKind.CRM,
          messageType: `OUTBOX_${callback.toUpperCase()}_RACE`,
          payload: { operation: "safe" },
          idempotencyKey: `outbox-${callback}-recovery-race`,
          correlation,
          scheduledAt: epoch,
        });
        const delivery = await services[0]!.beginOutboundDelivery(
          queued.message.id,
          "outbox-race-worker",
          epoch,
        );
        const callbackPromise =
          callback === "success"
            ? services[1]!.markOutboundDelivered(
                queued.message.id,
                delivery.claim,
                new Date(epoch.getTime() + 4999),
              )
            : services[1]!.markOutboundFailed(
                queued.message.id,
                delivery.claim,
                { code: "TEMP", message: "safe failure", retryable: true },
                new Date(epoch.getTime() + 4999),
              );
        const outcomes = await Promise.allSettled([
          callbackPromise,
          services[0]!.recoverExpiredOutboxClaims(
            new Date(epoch.getTime() + 5000),
          ),
        ]);
        expect(
          outcomes.every(
            (outcome) =>
              outcome.status === "fulfilled" ||
              outcome.reason instanceof LostOutboxDeliveryClaimError,
          ),
        ).toBe(true);
        expect(
          (
            await db.outboxMessage.findUniqueOrThrow({
              where: { id: queued.message.id },
            })
          ).attemptCount,
        ).toBe(1);
      }
    } finally {
      await Promise.all(clients.map((client) => client.$disconnect()));
    }
  });

  it("maps exhausted SQLite contention to a sanitized typed error", async () => {
    await expect(
      retrySqliteContention(
        "release-test",
        async () => {
          throw Object.assign(new Error("database is locked: raw-path"), {
            code: "P1008",
          });
        },
        { attempts: 2, baseDelayMs: 1 },
      ),
    ).rejects.toBeInstanceOf(InfrastructureContentionError);
    await expect(
      retrySqliteContention(
        "release-test",
        async () => {
          throw Object.assign(new Error("database is locked: raw-path"), {
            code: "P1008",
          });
        },
        { attempts: 1 },
      ),
    ).rejects.not.toThrow(/raw-path|P1008|database is locked/);
  });

  it("retains Prisma replay reservations at the inclusive expiry boundary", async () => {
    await db.webhookReplayRecord.create({
      data: {
        agencyScopeKey: "__system__",
        providerKind: ProviderKind.CRM,
        verifierId: "ficos.crm.hmac-sha256",
        verifierConfigVersion: "1",
        replayKey: "inclusive-boundary",
        signatureHash: "8f986b7e4cae967f1be0fa506f6db26d",
        expiresAt: epoch,
      },
    });
    await expect(
      messages.removeExpiredWebhookReplays(new Date(epoch.getTime() - 1)),
    ).resolves.toBe(0);
    await expect(messages.removeExpiredWebhookReplays(epoch)).resolves.toBe(0);
    await expect(
      messages.removeExpiredWebhookReplays(new Date(epoch.getTime() + 1)),
    ).resolves.toBe(1);
  });
});

describe("correlation joins", () => {
  it("sanitizes immutable trace, metric, and system-audit attributes before insert", async () => {
    const secret = "immutable-record-secret-value";
    const customerText = "private customer medical description";
    await traceOperation(
      db,
      {
        component: "privacy",
        operation: "privacy.test",
        correlation,
        attributes: {
          providerPayload: { customerMessage: customerText },
          callbackUrl: `https://example.test/cb?api_key=${secret}`,
          status: "SIMULATED",
        },
      },
      async () => true,
    );
    await persistMetric(db, correlation, {
      key: "privacy.test",
      kind: MetricKind.COUNTER,
      value: 1,
      labels: {
        customerText,
        callbackUrl: `https://example.test/cb?signature=${secret}`,
        provider: "SIMULATED",
      },
    });
    await appendSystemAudit(db, {
      eventType: "SIMULATION_EVENT",
      component: "privacy",
      entityType: "Test",
      entityId: "privacy",
      summary: "Static privacy verification event.",
      metadata: {
        providerResponse: { body: customerText },
        authorization: `Bearer ${secret}`,
      },
      correlation,
    });
    const immutableText = JSON.stringify({
      traces: await db.traceEvent.findMany(),
      metrics: await db.metricEvent.findMany(),
      audits: await db.systemAuditEvent.findMany(),
    });
    expect(immutableText).toContain("SIMULATED");
    expect(immutableText).not.toMatch(
      /immutable-record-secret|private customer medical/,
    );
  });

  it("joins logs, traces, business audit, and system audit to ambient IDs", async () => {
    const user = await db.user.create({
      data: { email: `${randomUUID()}@example.test`, name: "Correlation User" },
    });
    const agency = await db.agency.create({
      data: {
        name: "Correlation Agency",
        slug: randomUUID(),
        memberships: {
          create: { userId: user.id, role: AgencyRole.OWNER },
        },
      },
    });
    const records: LogRecord[] = [];
    await runWithCorrelation(correlation, async () => {
      new StructuredLogger("correlation", "debug", (record) =>
        records.push(record),
      ).info(LOG_EVENTS.SERVER_READY);
      await traceOperation(
        db,
        {
          agencyId: agency.id,
          component: "test",
          operation: "correlation.join",
          correlation,
        },
        async () => true,
      );
      await db.$transaction(async (tx) => {
        await appendAudit(
          tx,
          { agencyId: agency.id, userId: user.id },
          {
            eventType: AuditEventType.CREATED,
            entityType: "Test",
            entityId: "joined",
            summary: "Correlation audit.",
          },
        );
        await appendSystemAudit(tx, {
          agencyId: agency.id,
          actorUserId: user.id,
          eventType: "CONFIGURATION_VALIDATED",
          component: "test",
          entityType: "Test",
          entityId: "joined",
          summary: "Correlation system audit.",
          correlation,
        });
      });
    });
    expect(records[0]).toMatchObject(correlation);
    expect(await db.traceEvent.count({ where: correlation })).toBe(2);
    expect(await db.auditEvent.count({ where: correlation })).toBe(1);
    expect(await db.systemAuditEvent.count({ where: correlation })).toBe(1);
  });
});
