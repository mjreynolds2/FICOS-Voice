import { spawnSync } from "node:child_process";
import { writeSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import { getRuntimeConfig } from "../src/lib/config/runtime-config";
import {
  inspectProductionDatabase,
  SUPPORTED_RUNTIME_SCHEMA_VERSION,
} from "../src/lib/recovery/production-bootstrap";
import {
  ArtifactVerificationError,
  assertCompleteProductionArtifact,
  fingerprintProductionInputs,
  removeExistingBuild,
  scanForProhibitedSymbols,
  BUILD_FAILURE,
  SOURCE_CHANGED_FAILURE,
} from "./verify-milestone-6-artifact";

const VERIFIER_FAILURE = "FICOS_M6_VERIFICATION_FAILED";
const projectRoot = process.cwd();
let prisma: PrismaClient | undefined;

function reportFailure(code: string): void {
  process.exitCode = 1;
  try {
    writeSync(2, `${code}\n`);
  } catch {
    // A closed stderr must not change the failure status or produce a stack.
  }
}

function loadProjectEnvironment(): void {
  const result = loadDotenv({
    path: path.join(projectRoot, ".env"),
    override: false,
    quiet: true,
  });
  if (
    result.error &&
    (result.error as NodeJS.ErrnoException).code !== "ENOENT"
  ) {
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  }
}

async function buildAndScanArtifact(): Promise<void> {
  const before = await fingerprintProductionInputs(projectRoot);
  await removeExistingBuild(projectRoot);
  const buildEnvironment = { ...process.env };
  delete buildEnvironment.NODE_OPTIONS;
  delete buildEnvironment.NODE_PATH;
  delete buildEnvironment.npm_config_node_options;
  const executable = process.platform === "win32" ? "npm.cmd" : "npm";
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync(executable, ["run", "build"], {
      cwd: projectRoot,
      env: buildEnvironment,
      shell: false,
      stdio: "ignore",
    });
  } catch {
    throw new ArtifactVerificationError(BUILD_FAILURE);
  }
  if (result.error || result.status !== 0) {
    throw new ArtifactVerificationError(BUILD_FAILURE);
  }
  const after = await fingerprintProductionInputs(projectRoot);
  if (before !== after) {
    throw new ArtifactVerificationError(SOURCE_CHANGED_FAILURE);
  }
  const files = await assertCompleteProductionArtifact(projectRoot);
  await scanForProhibitedSymbols(files);
}

async function main(): Promise<void> {
  loadProjectEnvironment();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new ArtifactVerificationError(VERIFIER_FAILURE);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: databaseUrl }),
  });
  const config = getRuntimeConfig();
  if (config.PROVIDER_MODE !== "simulation") {
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  }
  const packageJson = JSON.parse(
    await readFile(path.join(projectRoot, "package.json"), "utf8"),
  ) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const dependencies = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  };
  if (
    ["openai", "twilio", "axios", "@agencyzoom/sdk"].some(
      (name) => name in dependencies,
    )
  ) {
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  }
  await buildAndScanArtifact();
  const [startupSource, launcherSource, bootstrapSource, packageSource] =
    await Promise.all([
      readFile(path.join(projectRoot, "scripts/start-production.ts"), "utf8"),
      readFile(path.join(projectRoot, "scripts/launch-production.mjs"), "utf8"),
      readFile(
        path.join(projectRoot, "src/lib/recovery/production-bootstrap.ts"),
        "utf8",
      ),
      readFile(path.join(projectRoot, "package.json"), "utf8"),
    ]);
  if (
    /(?:import|require)\s*\(?["']dotenv\/config|process\.env\.DOTENV_CONFIG_PATH/.test(
      startupSource,
    ) ||
    !launcherSource.includes("delete childEnvironment.NODE_OPTIONS") ||
    !launcherSource.includes("delete childEnvironment.NODE_PATH") ||
    !packageSource.includes(
      "env -u NODE_OPTIONS -u NODE_PATH -u npm_config_node_options",
    )
  )
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  if (
    /resetProductionBootstrapForTests|resetBootstrap|recoveryOverrideForTest|skipRecovery/.test(
      bootstrapSource,
    )
  ) {
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  }
  const files = await assertCompleteProductionArtifact(projectRoot);
  await scanForProhibitedSymbols(files);
  const verifierRegistration =
    await prisma.trustedWebhookVerifierRegistration.findUniqueOrThrow({
      where: {
        verifierId_configVersion: {
          verifierId: config.WEBHOOK_VERIFIER_ID,
          configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        },
      },
    });
  if (!verifierRegistration.configurationFingerprint)
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
  await inspectProductionDatabase(prisma, {
    WEBHOOK_VERIFIER_ID: config.WEBHOOK_VERIFIER_ID,
    WEBHOOK_VERIFIER_CONFIG_VERSION: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
    registrationMatches: (registration) =>
      registration?.id === verifierRegistration.id &&
      registration.configurationFingerprint ===
        verifierRegistration.configurationFingerprint,
  });
  const schemaVersion = await prisma.runtimeSchemaMetadata.findUnique({
    where: { key: "schemaVersion" },
  });
  if (schemaVersion?.value !== SUPPORTED_RUNTIME_SCHEMA_VERSION)
    throw new ArtifactVerificationError(VERIFIER_FAILURE);
}

async function run(): Promise<void> {
  try {
    await main();
  } catch (error) {
    reportFailure(
      error instanceof ArtifactVerificationError
        ? error.code
        : VERIFIER_FAILURE,
    );
    return;
  } finally {
    try {
      await prisma?.$disconnect();
    } catch {
      if (process.exitCode === undefined) reportFailure(VERIFIER_FAILURE);
    }
  }
  if (process.exitCode === undefined) {
    try {
      writeSync(1, "Milestone 6 verification passed.\n");
    } catch {
      process.exitCode = 1;
      reportFailure(VERIFIER_FAILURE);
    }
  }
}

void run();
