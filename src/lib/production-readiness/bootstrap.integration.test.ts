import { randomBytes, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { HealthService } from "@/lib/health/health-service";
import { applyTestMigrations } from "@/lib/test/database";

let databasePath: string;
let databaseDirectory: string;
let db: PrismaClient;
let secretDirectory: string;
let secretFilePath: string;
const productionWebhookSecret = randomBytes(32).toString("base64url");
let FatalStartupError: typeof import("@/lib/commands/errors").FatalStartupError;
let loadProductionCompositionFromEnvironment: typeof import("@/lib/config/production-composition").loadProductionCompositionFromEnvironment;
let resetRuntimeConfigForTests: typeof import("@/lib/config/runtime-config").resetRuntimeConfigForTests;
let DurableJobService: typeof import("@/lib/jobs/job-service").DurableJobService;
let InboxOutboxService: typeof import("@/lib/messaging/inbox-outbox").InboxOutboxService;
let REQUIRED_MIGRATIONS: typeof import("@/lib/recovery/production-bootstrap").REQUIRED_MIGRATIONS;
let productionBootstrapComplete: typeof import("@/lib/recovery/production-bootstrap").productionBootstrapComplete;
let runProductionBootstrap: typeof import("@/lib/recovery/production-bootstrap").runProductionBootstrap;
let validateProductionDatabasePath: typeof import("@/lib/recovery/production-bootstrap").validateProductionDatabasePath;

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not reserve a release-test port.");
  }
  const port = address.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function portIsConnectable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.setTimeout(150);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    const unavailable = () => {
      socket.destroy();
      resolve(false);
    };
    socket.once("error", unavailable);
    socket.once("timeout", unavailable);
  });
}

function launchProductionEntry(
  port: number,
  environment: Record<string, string | undefined> = {},
): {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  output: () => string;
} {
  let capturedStdout = "";
  let capturedStderr = "";
  const childEnvironment: NodeJS.ProcessEnv = {
    ...process.env,
    ...productionEnvironment,
    DATABASE_URL: `file:${databasePath}`,
    PORT: String(port),
    FICOS_HOST: "127.0.0.1",
  };
  for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) delete childEnvironment[key];
    else childEnvironment[key] = value;
  }
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/start-production.ts"],
    {
      cwd: process.cwd(),
      env: childEnvironment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (chunk) => {
    capturedStdout += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    capturedStderr += String(chunk);
  });
  return {
    child,
    stdout: () => capturedStdout,
    stderr: () => capturedStderr,
    output: () => capturedStdout + capturedStderr,
  };
}

function launchProductionCommand(
  port: number,
  environment: Record<string, string | undefined> = {},
): {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  output: () => string;
} {
  let capturedStdout = "";
  let capturedStderr = "";
  const childEnvironment: NodeJS.ProcessEnv = {
    ...process.env,
    ...productionEnvironment,
    DATABASE_URL: `file:${databasePath}`,
    PORT: String(port),
    FICOS_HOST: "127.0.0.1",
  };
  for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) delete childEnvironment[key];
    else childEnvironment[key] = value;
  }
  const child = spawn(
    "env",
    [
      "-u",
      "NODE_OPTIONS",
      "-u",
      "NODE_PATH",
      "-u",
      "npm_config_node_options",
      "npm",
      "run",
      "--silent",
      "start",
    ],
    {
      cwd: process.cwd(),
      env: childEnvironment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (chunk) => {
    capturedStdout += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    capturedStderr += String(chunk);
  });
  return {
    child,
    stdout: () => capturedStdout,
    stderr: () => capturedStderr,
    output: () => capturedStdout + capturedStderr,
  };
}

async function waitForExit(
  child: ChildProcess,
  timeoutMs = 5_000,
): Promise<number | null> {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Production entry point did not exit in time."));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      resolve(code);
    });
  });
}

async function waitForPort(
  port: number,
  expected: boolean,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await portIsConnectable(port)) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(
    `Port ${port} did not become ${expected ? "available" : "unavailable"}.`,
  );
}

const productionEnvironment = {
  APP_ENV: "production",
  NODE_ENV: "production",
  DATABASE_URL: "file:./prisma/test.db",
  PROVIDER_MODE: "simulation",
  LOG_LEVEL: "info",
  ENABLE_DEV_ACCESS_GATE: "false",
  DEV_ACCESS_CODE: "local-code",
  DEV_SESSION_SECRET: "12345678901234567890123456789012",
  DEV_USER_EMAIL: "dev.owner@ficos.example",
  JWT_SIGNING_SECRET: "j".repeat(32),
  WEBHOOK_VERIFIER_ID: "ficos.crm.hmac-sha256",
  WEBHOOK_VERIFIER_CONFIG_VERSION: "1",
} as const;

beforeAll(async () => {
  secretDirectory = await mkdtemp(
    path.join(tmpdir(), "ficos-webhook-secret-private-"),
  );
  secretDirectory = await realpath(secretDirectory);
  await chmod(secretDirectory, 0o700);
  secretFilePath = path.join(secretDirectory, "webhook.secret");
  await writeFile(secretFilePath, `${productionWebhookSecret}\n`, {
    mode: 0o600,
  });
});

beforeEach(async () => {
  vi.resetModules();
  const [
    commandErrors,
    productionComposition,
    runtimeConfig,
    durableJobs,
    messaging,
    productionBootstrap,
  ] = await Promise.all([
    import("@/lib/commands/errors"),
    import("@/lib/config/production-composition"),
    import("@/lib/config/runtime-config"),
    import("@/lib/jobs/job-service"),
    import("@/lib/messaging/inbox-outbox"),
    import("@/lib/recovery/production-bootstrap"),
  ]);
  FatalStartupError = commandErrors.FatalStartupError;
  loadProductionCompositionFromEnvironment =
    productionComposition.loadProductionCompositionFromEnvironment;
  resetRuntimeConfigForTests = runtimeConfig.resetRuntimeConfigForTests;
  DurableJobService = durableJobs.DurableJobService;
  InboxOutboxService = messaging.InboxOutboxService;
  REQUIRED_MIGRATIONS = productionBootstrap.REQUIRED_MIGRATIONS;
  productionBootstrapComplete = productionBootstrap.productionBootstrapComplete;
  runProductionBootstrap = productionBootstrap.runProductionBootstrap;
  validateProductionDatabasePath =
    productionBootstrap.validateProductionDatabasePath;
  resetRuntimeConfigForTests();
  for (const [key, value] of Object.entries(productionEnvironment)) {
    vi.stubEnv(key, value);
  }
  vi.stubEnv("WEBHOOK_SIGNING_SECRET_FILE", secretFilePath);
  vi.stubEnv("WEBHOOK_SIGNING_SECRET", undefined);
  databaseDirectory = await mkdtemp(
    path.join(tmpdir(), "ficos-bootstrap-private-"),
  );
  databaseDirectory = await realpath(databaseDirectory);
  await chmod(databaseDirectory, 0o700);
  databasePath = path.join(databaseDirectory, `${randomUUID()}.db`);
  vi.stubEnv("DATABASE_URL", `file:${databasePath}`);
  await applyTestMigrations(databasePath);
  await chmod(databasePath, 0o600);
  db = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  await db.$executeRawUnsafe(`
    CREATE TABLE "_prisma_migrations" (
      "id" TEXT PRIMARY KEY,
      "checksum" TEXT NOT NULL,
      "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL,
      "logs" TEXT,
      "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "applied_steps_count" INTEGER NOT NULL DEFAULT 0
    )
  `);
  for (const migration of REQUIRED_MIGRATIONS) {
    await db.$executeRawUnsafe(
      `INSERT INTO "_prisma_migrations"
        ("id", "checksum", "finished_at", "migration_name", "applied_steps_count")
       VALUES (?, 'test-checksum', CURRENT_TIMESTAMP, ?, 1)`,
      randomUUID(),
      migration,
    );
  }
});

afterAll(async () => {
  await rm(secretDirectory, { recursive: true, force: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.$disconnect();
  await rm(databaseDirectory, { recursive: true, force: true });
  resetRuntimeConfigForTests();
  vi.unstubAllEnvs();
});

describe("mandatory production bootstrap", () => {
  it("accepts a regular service-owned database in a protected canonical directory", async () => {
    await expect(
      validateProductionDatabasePath(`file:${databasePath}`),
    ).resolves.toMatchObject({ canonicalPath: databasePath });
  });

  it("rejects direct, chained, and broken database symlinks", async () => {
    const direct = path.join(databaseDirectory, "direct.db");
    const chained = path.join(databaseDirectory, "chained.db");
    const broken = path.join(databaseDirectory, "broken.db");
    await symlink(databasePath, direct);
    await symlink(direct, chained);
    await symlink(path.join(databaseDirectory, "missing.db"), broken);
    for (const candidate of [direct, chained, broken]) {
      await expect(
        validateProductionDatabasePath(`file:${candidate}`),
      ).rejects.toBeInstanceOf(FatalStartupError);
    }
  });

  it("rejects non-regular targets and unsafe canonical directories", async () => {
    const directoryTarget = path.join(databaseDirectory, "directory.db");
    await mkdir(directoryTarget, { mode: 0o700 });
    await expect(
      validateProductionDatabasePath(`file:${directoryTarget}`),
    ).rejects.toBeInstanceOf(FatalStartupError);

    const unsafeDirectory = path.join(databaseDirectory, "unsafe");
    await mkdir(unsafeDirectory, { mode: 0o700 });
    const unsafeDatabase = path.join(unsafeDirectory, "unsafe.db");
    await writeFile(unsafeDatabase, "");
    await chmod(unsafeDatabase, 0o600);
    await chmod(unsafeDirectory, 0o777);
    await expect(
      validateProductionDatabasePath(`file:${unsafeDatabase}`),
    ).rejects.toBeInstanceOf(FatalStartupError);
  });

  it("rejects canonical directory ownership mismatches", async () => {
    const uid = process.getuid!();
    const getuid = vi.spyOn(process, "getuid").mockReturnValue(uid + 1);
    await expect(
      validateProductionDatabasePath(`file:${databasePath}`),
    ).rejects.toBeInstanceOf(FatalStartupError);
    getuid.mockRestore();
  });

  it("fails closed when the effective service UID cannot be determined", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(process, "getuid");
    Object.defineProperty(process, "getuid", {
      configurable: true,
      value: undefined,
    });
    try {
      await expect(
        validateProductionDatabasePath(`file:${databasePath}`),
      ).rejects.toMatchObject({
        machineCode: "DATABASE_OWNERSHIP_UNVERIFIABLE",
      });
    } finally {
      if (descriptor) Object.defineProperty(process, "getuid", descriptor);
    }
  });

  it("completes only after live database invariants and recovery pass", async () => {
    const health = new HealthService([], () => new Date(), true);
    await expect(health.snapshot()).resolves.toMatchObject({
      readiness: false,
      status: "UNHEALTHY",
    });
    await expect(runProductionBootstrap({ db })).resolves.toBeUndefined();
    await expect(health.snapshot()).resolves.toMatchObject({
      readiness: true,
      status: "HEALTHY",
    });
  });

  it("provisions the verifier fingerprint once and accepts the same deployment secret", async () => {
    const before =
      await db.trustedWebhookVerifierRegistration.findFirstOrThrow();
    expect(before.configurationFingerprint).toBeNull();
    await runProductionBootstrap({ db });
    const provisioned =
      await db.trustedWebhookVerifierRegistration.findFirstOrThrow();
    expect(provisioned.configurationFingerprint).toMatch(/^[a-f0-9]{64}$/);
    await expect(
      loadProductionCompositionFromEnvironment().provisionWebhookVerifierRegistration(
        db,
      ),
    ).resolves.toBeUndefined();
    expect(
      (await db.trustedWebhookVerifierRegistration.findFirstOrThrow())
        .configurationFingerprint,
    ).toBe(provisioned.configurationFingerprint);
  });

  it("normalizes simultaneous first provisioning across independent connections", async () => {
    const second = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: `file:${databasePath}`,
        timeout: 50,
      }),
    });
    try {
      const composition = loadProductionCompositionFromEnvironment();
      await expect(
        Promise.all([
          composition.provisionWebhookVerifierRegistration(db),
          composition.provisionWebhookVerifierRegistration(second),
        ]),
      ).resolves.toHaveLength(2);
      const registrations = await Promise.all([
        db.trustedWebhookVerifierRegistration.findFirstOrThrow(),
        second.trustedWebhookVerifierRegistration.findFirstOrThrow(),
      ]);
      expect(registrations[0].configurationFingerprint).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(registrations[1].configurationFingerprint).toBe(
        registrations[0].configurationFingerprint,
      );
    } finally {
      await second.$disconnect();
    }
  });

  it("does not expose test registry construction or recreate the production registry after environment mutation", async () => {
    const exports = await import("@/lib/webhooks/webhook-framework");
    expect(exports).not.toHaveProperty(
      "createProductionWebhookVerifierRegistry",
    );
    expect(exports).not.toHaveProperty("createIsolatedTestVerifierRegistry");
    const first = loadProductionCompositionFromEnvironment();
    vi.stubEnv(
      "WEBHOOK_SIGNING_SECRET_FILE",
      path.join(secretDirectory, "different-secret-file"),
    );
    expect(() => loadProductionCompositionFromEnvironment()).toThrow(
      "configuration changed",
    );
    expect(first).not.toHaveProperty("webhookVerifierConfigurationFingerprint");
  });

  it("keeps test verifier construction out of the production dependency graph", async () => {
    for (const relativePath of [
      "scripts/start-production.ts",
      "src/lib/config/production-composition.ts",
      "src/lib/recovery/production-bootstrap.ts",
      "src/lib/webhooks/webhook-framework.ts",
    ]) {
      const source = await readFile(
        path.join(process.cwd(), relativePath),
        "utf8",
      );
      expect(source).not.toMatch(
        /webhooks\/testing|createIsolatedTestVerifierRegistry/,
      );
    }
  });

  it("keeps synthetic startup switches out of the production entry point", async () => {
    const source = await readFile(
      path.join(process.cwd(), "scripts/start-production.ts"),
      "utf8",
    );
    expect(source).not.toMatch(
      /FICOS_RELEASE_SERVER_TEST|FICOS_RELEASE_STARTUP_DELAY|process\.env\.VITEST|synthetic/i,
    );
    expect(source).toContain('await import("next")');
    expect(source).toContain("await application.prepare()");
    expect(source).toContain("application.getRequestHandler()");
  });

  it("keeps automatic dotenv loading and transaction test callbacks out of production source", async () => {
    const [startupSource, launcherSource, inboxOutboxSource, packageSource] =
      await Promise.all([
        readFile(
          path.join(process.cwd(), "scripts/start-production.ts"),
          "utf8",
        ),
        readFile(
          path.join(process.cwd(), "scripts/launch-production.mjs"),
          "utf8",
        ),
        readFile(
          path.join(process.cwd(), "src/lib/messaging/inbox-outbox.ts"),
          "utf8",
        ),
        readFile(path.join(process.cwd(), "package.json"), "utf8"),
      ]);
    expect(startupSource).not.toMatch(
      /(?:import|require)\s*\(?["']dotenv\/config|DOTENV_CONFIG_DEBUG|process\.env\.DOTENV_CONFIG_PATH/,
    );
    expect(startupSource).toContain(
      "if (isStartupControlVariable(key)) continue;",
    );
    expect(launcherSource).toContain("delete childEnvironment.NODE_OPTIONS");
    expect(launcherSource).toContain("delete childEnvironment.NODE_PATH");
    expect(launcherSource).not.toMatch(
      /dotenv|FICOS_RELEASE_SERVER_TEST|VITEST|synthetic/i,
    );
    expect(packageSource).toContain(
      "env -u NODE_OPTIONS -u NODE_PATH -u npm_config_node_options node scripts/launch-production.mjs",
    );
    expect(inboxOutboxSource).not.toMatch(
      /afterReplayReserved|ReservedForTest|process\.env\.VITEST/,
    );
  });

  it("keeps deployment-specific verifier fingerprints out of migrations and rejects generic overwrite", async () => {
    const migration = await readFile(
      path.join(
        process.cwd(),
        "prisma/migrations/20260728060000_release_trust_integrity/migration.sql",
      ),
      "utf8",
    );
    expect(migration).not.toContain("ab86eb3d");
    expect(migration).not.toContain('"w".repeat');
    await runProductionBootstrap({ db });
    await expect(
      db.trustedWebhookVerifierRegistration.updateMany({
        data: { configurationFingerprint: "0".repeat(64) },
      }),
    ).rejects.toThrow();
  });

  it("fails closed when the database is unavailable", async () => {
    const unavailable = {
      $queryRaw: async () => {
        throw new Error("database unavailable");
      },
    } as unknown as PrismaClient;
    await expect(
      runProductionBootstrap({ db: unavailable }),
    ).rejects.toBeInstanceOf(FatalStartupError);
  });

  it("fails closed when the required migration is pending", async () => {
    await db.$executeRawUnsafe(
      `DELETE FROM "_prisma_migrations" WHERE migration_name = ?`,
      REQUIRED_MIGRATIONS[0],
    );
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("fails closed when any migration is incomplete", async () => {
    await db.$executeRawUnsafe(
      `UPDATE "_prisma_migrations"
          SET finished_at = NULL
        WHERE migration_name = ?`,
      REQUIRED_MIGRATIONS[1],
    );
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it.each([
    ["table", `DROP TABLE "RuntimeSchemaMetadata"`],
    ["index", `DROP INDEX "InboxMessage_agencyScopeKey_idempotencyKey_key"`],
    ["trigger", `DROP TRIGGER "InboxMessage_require_intake_receipt_insert"`],
  ])("fails closed when a required %s is missing", async (_kind, sql) => {
    await db.$executeRawUnsafe(sql);
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("fails closed when a named security trigger no longer enforces its invariant", async () => {
    await db.$executeRawUnsafe(
      `DROP TRIGGER "WebhookVerificationEvidence_prevent_update"`,
    );
    await db.$executeRawUnsafe(`
      CREATE TRIGGER "WebhookVerificationEvidence_prevent_update"
      BEFORE UPDATE ON "WebhookVerificationEvidence"
      BEGIN
        SELECT 1;
      END
    `);
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("fails closed when the completion-fencing trigger is a named no-op", async () => {
    await db.$executeRawUnsafe(
      `DROP TRIGGER "InboxMessage_processing_completion_transition"`,
    );
    await db.$executeRawUnsafe(`
      CREATE TRIGGER "InboxMessage_processing_completion_transition"
      BEFORE UPDATE ON "InboxMessage"
      BEGIN
        SELECT 1;
      END
    `);
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("fails closed for an unsupported schema version", async () => {
    await db.runtimeSchemaMetadata.update({
      where: { key: "schemaVersion" },
      data: { value: "unsupported" },
    });
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("fails closed when the production verifier registration is unavailable", async () => {
    await db.$executeRawUnsafe(
      `DROP TRIGGER "TrustedWebhookVerifierRegistration_prevent_update"`,
    );
    await db.trustedWebhookVerifierRegistration.updateMany({
      data: { productionApproved: false },
    });
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
  });

  it("executes every mandatory recovery phase before bootstrap completion", async () => {
    const durableRecovery = vi
      .spyOn(DurableJobService.prototype, "recoverExpiredLeases")
      .mockResolvedValue(0);
    const inboxRecovery = vi
      .spyOn(InboxOutboxService.prototype, "recoverExpiredInboxClaims")
      .mockResolvedValue(0);
    const outboxRecovery = vi
      .spyOn(InboxOutboxService.prototype, "recoverExpiredOutboxClaims")
      .mockResolvedValue(0);

    await expect(runProductionBootstrap({ db })).resolves.toBeUndefined();
    expect(durableRecovery).toHaveBeenCalledOnce();
    expect(inboxRecovery).toHaveBeenCalledOnce();
    expect(outboxRecovery).toHaveBeenCalledOnce();
    expect(productionBootstrapComplete()).toBe(true);
  });

  it("shares concurrent bootstrap work and makes repeated success idempotent", async () => {
    const durableRecovery = vi
      .spyOn(DurableJobService.prototype, "recoverExpiredLeases")
      .mockResolvedValue(0);
    const inboxRecovery = vi
      .spyOn(InboxOutboxService.prototype, "recoverExpiredInboxClaims")
      .mockResolvedValue(0);
    const outboxRecovery = vi
      .spyOn(InboxOutboxService.prototype, "recoverExpiredOutboxClaims")
      .mockResolvedValue(0);

    const first = runProductionBootstrap({ db });
    const concurrent = runProductionBootstrap({ db });
    expect(concurrent).toBe(first);
    await expect(Promise.all([first, concurrent])).resolves.toEqual([
      undefined,
      undefined,
    ]);
    await expect(runProductionBootstrap({ db })).resolves.toBeUndefined();
    expect(durableRecovery).toHaveBeenCalledOnce();
    expect(inboxRecovery).toHaveBeenCalledOnce();
    expect(outboxRecovery).toHaveBeenCalledOnce();
    expect(productionBootstrapComplete()).toBe(true);
  });

  it("keeps bootstrap incomplete when durable-job recovery fails", async () => {
    vi.spyOn(
      DurableJobService.prototype,
      "recoverExpiredLeases",
    ).mockRejectedValue(new Error("recovery failed"));
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
    expect(productionBootstrapComplete()).toBe(false);
  });

  it("keeps bootstrap incomplete when inbox recovery fails", async () => {
    vi.spyOn(
      InboxOutboxService.prototype,
      "recoverExpiredInboxClaims",
    ).mockRejectedValue(new Error("recovery failed"));
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
    expect(productionBootstrapComplete()).toBe(false);
  });

  it("keeps bootstrap incomplete when outbox recovery fails", async () => {
    vi.spyOn(
      InboxOutboxService.prototype,
      "recoverExpiredOutboxClaims",
    ).mockRejectedValue(new Error("recovery failed"));
    await expect(runProductionBootstrap({ db })).rejects.toMatchObject({
      machineCode: "FATAL_STARTUP_FAILURE",
    });
    expect(productionBootstrapComplete()).toBe(false);
  });

  it("does not expose a production recovery override", async () => {
    const source = await readFile(
      path.join(process.cwd(), "src/lib/recovery/production-bootstrap.ts"),
      "utf8",
    );
    expect(source).not.toMatch(
      /recoveryOverrideForTest|skipRecovery|resetProductionBootstrap|resetBootstrap|resetForTests/,
    );
  });
});

describe("canonical production package command", () => {
  async function createPreloadFixture(): Promise<{
    markerPath: string;
    preloadPath: string;
  }> {
    const markerPath = path.join(databaseDirectory, "preload-executed");
    const preloadPath = path.join(databaseDirectory, "preload.cjs");
    await writeFile(
      preloadPath,
      [
        'const { writeFileSync } = require("node:fs");',
        `writeFileSync(${JSON.stringify(markerPath)}, "executed");`,
        'process.stdout.write("PRELOAD_STDOUT_MARKER\\n");',
        'process.stderr.write("PRELOAD_STDERR_MARKER\\n");',
      ].join("\n"),
      { mode: 0o600 },
    );
    return { markerPath, preloadPath };
  }

  it("keeps configuration-failure output free of npm lifecycle text", async () => {
    const port = await reservePort();
    const launched = launchProductionCommand(port, { APP_ENV: "" });
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.stdout()).toBe("");
    expect(launched.stderr()).toBe("FICOS_PRODUCTION_CONFIGURATION_FAILED\n");
  });

  it("removes every inherited NODE_OPTIONS preload form before npm and the application start", async () => {
    const { markerPath, preloadPath } = await createPreloadFixture();
    const attempts = [
      `--import=${preloadPath}`,
      `--require ${preloadPath}`,
      `-r ${preloadPath}`,
      `--trace-warnings --import=${preloadPath}`,
      "--import=/private/tmp/ficos-nonexistent-production-preload.mjs",
      "--import=dotenv/config",
    ];

    for (const nodeOptions of attempts) {
      await rm(markerPath, { force: true });
      const port = await reservePort();
      const launched = launchProductionCommand(port, {
        APP_ENV: "",
        DOTENV_CONFIG_DEBUG: "true",
        DOTENV_CONFIG_PATH: databaseDirectory,
        NODE_OPTIONS: nodeOptions,
        NODE_PATH: databaseDirectory,
        npm_config_node_options: nodeOptions,
      });
      await expect(waitForExit(launched.child)).resolves.toBe(1);
      expect(launched.stdout()).toBe("");
      expect(launched.stderr()).toBe("FICOS_PRODUCTION_CONFIGURATION_FAILED\n");
      await expect(access(markerPath)).rejects.toThrow();
      expect(launched.output()).not.toMatch(
        /PRELOAD_|dotenv|ENOENT|node:internal|Cannot find|databaseDirectory/,
      );
    }
  });

  it("does not execute inherited preload code with stdout closed", async () => {
    const { markerPath, preloadPath } = await createPreloadFixture();
    const port = await reservePort();
    const launched = launchProductionCommand(port, {
      APP_ENV: "",
      NODE_OPTIONS: `--import=${preloadPath}`,
    });
    launched.child.stdout?.destroy();
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.stderr()).toBe("FICOS_PRODUCTION_CONFIGURATION_FAILED\n");
    expect(launched.output()).not.toMatch(/EPIPE|EBADF|node:internal|PRELOAD_/);
    await expect(access(markerPath)).rejects.toThrow();
  });

  it("does not execute inherited preload code with stderr closed", async () => {
    const { markerPath, preloadPath } = await createPreloadFixture();
    const port = await reservePort();
    const launched = launchProductionCommand(port, {
      APP_ENV: "",
      NODE_OPTIONS: `--import=${preloadPath}`,
    });
    launched.child.stderr?.destroy();
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.stdout()).toBe("");
    expect(launched.output()).not.toMatch(/EPIPE|EBADF|node:internal|PRELOAD_/);
    await expect(access(markerPath)).rejects.toThrow();
  });

  it("terminates quietly when inherited preload code is supplied and both streams are closed", async () => {
    const { markerPath, preloadPath } = await createPreloadFixture();
    const port = await reservePort();
    const launched = launchProductionCommand(port, {
      APP_ENV: "",
      NODE_OPTIONS: `--import=${preloadPath}`,
    });
    launched.child.stdout?.destroy();
    launched.child.stderr?.destroy();
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.output()).toBe("");
    await expect(access(markerPath)).rejects.toThrow();
  });

  it("starts real Next without lifecycle or inherited-preload output", async () => {
    const { markerPath, preloadPath } = await createPreloadFixture();
    const port = await reservePort();
    const launched = launchProductionCommand(port, {
      DOTENV_CONFIG_DEBUG: "true",
      DOTENV_CONFIG_PATH: databaseDirectory,
      NODE_OPTIONS: `--import=${preloadPath}`,
    });
    try {
      await waitForPort(port, true);
      const response = await fetch(`http://127.0.0.1:${port}/sign-in`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(launched.stderr()).toBe("");
      expect(launched.output()).not.toMatch(
        /> ficos-voice|> env -u|PRELOAD_|dotenv|ENOENT/,
      );
      await expect(access(markerPath)).rejects.toThrow();
    } finally {
      launched.child.kill("SIGTERM");
      await expect(waitForExit(launched.child)).resolves.toBe(0);
      await waitForPort(port, false);
    }
  });

  it.each(["SIGTERM", "SIGINT"] as const)(
    "forwards %s and preserves the clean child status",
    async (signal) => {
      const port = await reservePort();
      const launched = launchProductionCommand(port);
      await waitForPort(port, true);
      launched.child.kill(signal);
      await expect(waitForExit(launched.child)).resolves.toBe(0);
      await waitForPort(port, false);
    },
  );
});

describe("real production server fail-closed entry point", () => {
  async function expectFatalEntry(
    environment: Record<string, string | undefined> = {},
    expectedCode = "FATAL_STARTUP_FAILURE",
  ) {
    const port = await reservePort();
    const launched = launchProductionEntry(port, environment);
    const code = await waitForExit(launched.child);
    expect(code).not.toBe(0);
    expect(await portIsConnectable(port)).toBe(false);
    expect(launched.output()).toContain(expectedCode);
    expect(launched.output()).not.toContain(productionWebhookSecret);
    return launched.output();
  }

  it("never binds when APP_ENV is missing", async () => {
    await expectFatalEntry(
      { APP_ENV: undefined },
      "FICOS_PRODUCTION_CONFIGURATION_FAILED",
    );
  });

  it("never binds when the deployment webhook secret file is missing", async () => {
    await expectFatalEntry(
      { WEBHOOK_SIGNING_SECRET_FILE: undefined },
      "FICOS_PRODUCTION_CONFIGURATION_FAILED",
    );
  });

  it("never binds when the production runtime cannot verify service ownership", async () => {
    const preload = path.join(databaseDirectory, "disable-getuid.mjs");
    await writeFile(
      preload,
      'Object.defineProperty(process, "getuid", { configurable: true, value: undefined });',
      { mode: 0o600 },
    );
    const output = await expectFatalEntry(
      { NODE_OPTIONS: `--import=${preload}` },
      "DATABASE_OWNERSHIP_UNVERIFIABLE",
    );
    expect(output).not.toContain(databasePath);
    expect(output).not.toMatch(/\b(?:uid|username|fileMode|directoryMode)\b/i);
  });

  it("never binds when a migration is missing", async () => {
    await db.$executeRawUnsafe(
      `DELETE FROM "_prisma_migrations" WHERE migration_name = ?`,
      REQUIRED_MIGRATIONS[0],
    );
    await expectFatalEntry();
  });

  it("never binds when a security trigger is missing", async () => {
    await db.$executeRawUnsafe(`DROP TRIGGER "InboxMessage_terminal_states"`);
    await expectFatalEntry();
  });

  it("never binds when a correctly named trigger is a no-op", async () => {
    await db.$executeRawUnsafe(
      `DROP TRIGGER "InboxMessage_processing_completion_transition"`,
    );
    await db.$executeRawUnsafe(`
      CREATE TRIGGER "InboxMessage_processing_completion_transition"
      BEFORE UPDATE ON "InboxMessage"
      BEGIN
        SELECT 1;
      END
    `);
    await expectFatalEntry();
  });

  it("never binds when verifier configuration does not match deployment registration", async () => {
    const controlPort = await reservePort();
    const control = launchProductionEntry(controlPort);
    await waitForPort(controlPort, true);
    control.child.kill("SIGTERM");
    await expect(waitForExit(control.child)).resolves.toBe(0);
    const alternateSecret = randomBytes(32).toString("base64url");
    const alternatePath = path.join(secretDirectory, "alternate.secret");
    await writeFile(alternatePath, `${alternateSecret}\n`, { mode: 0o600 });
    const output = await expectFatalEntry({
      WEBHOOK_SIGNING_SECRET_FILE: alternatePath,
    });
    expect(output).not.toContain(alternateSecret);
  });

  it("never binds when the database cannot be opened", async () => {
    await expectFatalEntry({
      DATABASE_URL: `file:${path.join(
        tmpdir(),
        `missing-parent-${randomUUID()}`,
        "database.db",
      )}`,
    });
  });

  it("binds only after successful bootstrap and releases the port on shutdown", async () => {
    const port = await reservePort();
    expect(await portIsConnectable(port)).toBe(false);
    const launched = launchProductionEntry(port);
    await waitForPort(port, true);
    const response = await fetch(`http://127.0.0.1:${port}/sign-in`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(launched.output()).toContain("server.listen");
    launched.child.kill("SIGTERM");
    await expect(waitForExit(launched.child)).resolves.toBe(0);
    await waitForPort(port, false);
  });

  it("serializes repeated production signals without overlapping cleanup", async () => {
    const port = await reservePort();
    const launched = launchProductionEntry(port);
    await waitForPort(port, true);
    launched.child.kill("SIGINT");
    launched.child.kill("SIGTERM");
    await expect(waitForExit(launched.child)).resolves.toBe(0);
    expect(
      launched.output().match(/PRODUCTION_SHUTDOWN_REQUESTED/g),
    ).toHaveLength(1);
    await waitForPort(port, false);
  });

  it.each([
    [
      "release flag alone",
      { FICOS_RELEASE_SERVER_TEST: "true", VITEST: undefined },
    ],
    [
      "Vitest flag alone",
      { FICOS_RELEASE_SERVER_TEST: undefined, VITEST: "true" },
    ],
    [
      "both legacy flags",
      { FICOS_RELEASE_SERVER_TEST: "true", VITEST: "true" },
    ],
    [
      "arbitrary related values",
      { FICOS_RELEASE_SERVER_TEST: "yes", VITEST: "1" },
    ],
  ])(
    "ignores obsolete synthetic-server switches: %s",
    async (_case, environment) => {
      const port = await reservePort();
      const launched = launchProductionEntry(port, environment);
      try {
        await waitForPort(port, true);
        const response = await fetch(
          `http://127.0.0.1:${port}/health/readiness`,
        );
        const body = await response.text();
        expect(response.status).toBe(404);
        expect(response.headers.get("content-type")).toContain("text/html");
        expect(body).not.toContain('"readiness":true');
        expect(launched.output()).toContain("server.listen");
      } finally {
        launched.child.kill("SIGTERM");
        await waitForExit(launched.child);
      }
    },
  );

  it("ignores inherited dotenv controls and does not read their selected file", async () => {
    const controlledEnvironmentPath = path.join(
      databaseDirectory,
      "canary.env",
    );
    await writeFile(
      controlledEnvironmentPath,
      [
        "LOG_LEVEL=not-a-production-log-level",
        "DOTENV_CONFIG_DEBUG=true",
        "DOTENV_CONFIG_QUIET=false",
        "DOTENV_CONFIG_OVERRIDE=true",
      ].join("\n"),
      { mode: 0o600 },
    );
    const port = await reservePort();
    const launched = launchProductionEntry(port, {
      DOTENV_CONFIG_DEBUG: "true",
      DOTENV_CONFIG_QUIET: "false",
      DOTENV_CONFIG_ENCODING: "invalid-encoding",
      DOTENV_CONFIG_OVERRIDE: "true",
      DOTENV_CONFIG_PATH: controlledEnvironmentPath,
      DOTENV_KEY: "caller-controlled-dotenv-key",
      LOG_LEVEL: undefined,
    });
    try {
      await waitForPort(port, true);
      const response = await fetch(`http://127.0.0.1:${port}/sign-in`);
      expect(response.status).toBe(200);
      expect(launched.output()).not.toMatch(
        /\[dotenv|injecting env|DOTENV_CONFIG|ENOENT|controlled\.env/,
      );
    } finally {
      launched.child.kill("SIGTERM");
      await expect(waitForExit(launched.child)).resolves.toBe(0);
    }
  });

  it("does not let an invalid DOTENV_CONFIG_PATH redirect environment loading", async () => {
    const port = await reservePort();
    const launched = launchProductionEntry(port, {
      DOTENV_CONFIG_DEBUG: "true",
      DOTENV_CONFIG_PATH: databaseDirectory,
    });
    try {
      await waitForPort(port, true);
      expect(launched.output()).not.toMatch(
        /\[dotenv|EISDIR|database directory|node:internal|at file:/,
      );
    } finally {
      launched.child.kill("SIGTERM");
      await expect(waitForExit(launched.child)).resolves.toBe(0);
    }
  });

  it("reports pre-lifecycle configuration failure safely when stdout is closed", async () => {
    const port = await reservePort();
    const launched = launchProductionEntry(port, {
      DOTENV_CONFIG_DEBUG: "true",
      DOTENV_CONFIG_PATH: databaseDirectory,
      APP_ENV: "",
    });
    launched.child.stdout?.destroy();
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.stdout()).toBe("");
    expect(launched.stderr()).toBe("FICOS_PRODUCTION_CONFIGURATION_FAILED\n");
    expect(launched.output()).not.toMatch(
      /EPIPE|EBADF|node:internal|at file:|scripts\/start-production/,
    );
  });

  it("terminates quietly when both output streams are closed before configuration failure", async () => {
    const port = await reservePort();
    const launched = launchProductionEntry(port, {
      DOTENV_CONFIG_DEBUG: "true",
      DOTENV_CONFIG_PATH: databaseDirectory,
      APP_ENV: "",
    });
    launched.child.stdout?.destroy();
    launched.child.stderr?.destroy();
    await expect(waitForExit(launched.child)).resolves.toBe(1);
    expect(launched.output()).toBe("");
  });

  it("routes an occupied-port startup failure through bounded cleanup", async () => {
    const occupiedPort = await reservePort();
    const occupyingServer = createServer();
    await new Promise<void>((resolve, reject) => {
      occupyingServer.once("error", reject);
      occupyingServer.listen(occupiedPort, "127.0.0.1", resolve);
    });
    try {
      const launched = launchProductionEntry(occupiedPort);
      await expect(waitForExit(launched.child)).resolves.not.toBe(0);
      const output = launched.output();
      expect(output).toContain("PRODUCTION_BOOTSTRAP_FAILED");
      expect(output).toContain("PRODUCTION_SHUTDOWN_REQUESTED");
      expect(output).not.toMatch(
        /EADDRINUSE|listen EADDRINUSE|node:net|at Server|private\/customer|P1008/,
      );
      expect(await portIsConnectable(occupiedPort)).toBe(true);
    } finally {
      await new Promise<void>((resolve) =>
        occupyingServer.close(() => resolve()),
      );
    }
  });

  it.each([
    [
      "unhandled-rejection",
      `setTimeout(() => Promise.reject(new Error("customer cancer diagnosis https://user:pass@example.test/private.db")), 1000);`,
      "PRODUCTION_UNHANDLED_REJECTION",
    ],
    [
      "uncaught-exception",
      `setTimeout(() => { throw new Error("P1008 file:/private/customer.db"); }, 1000);`,
      "PRODUCTION_UNCAUGHT_EXCEPTION",
    ],
  ])(
    "handles a real %s without raw fatal output",
    async (_name, source, event) => {
      const preload = path.join(databaseDirectory, `${_name}.mjs`);
      await writeFile(preload, source, { mode: 0o600 });
      const port = await reservePort();
      const launched = launchProductionEntry(port, {
        NODE_OPTIONS: `--import=${preload}`,
      });
      await waitForPort(port, true);
      await expect(waitForExit(launched.child)).resolves.not.toBe(0);
      await waitForPort(port, false);
      const output = launched.output();
      expect(output).toContain(event);
      expect(output).not.toMatch(
        /customer cancer|user:pass|private\/customer|P1008|file:\/private/,
      );
    },
  );
});
