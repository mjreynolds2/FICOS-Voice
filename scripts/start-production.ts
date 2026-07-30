import { readFileSync, writeSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PRE_LIFECYCLE_FAILURE = "FICOS_PRODUCTION_CONFIGURATION_FAILED\n";
const DATABASE_OWNERSHIP_FAILURE = "DATABASE_OWNERSHIP_UNVERIFIABLE\n";

type PreLifecycleFailureCode =
  typeof PRE_LIFECYCLE_FAILURE | typeof DATABASE_OWNERSHIP_FAILURE;

function isStartupControlVariable(key: string): boolean {
  return (
    key === "DOTENV_KEY" ||
    key.startsWith("DOTENV_CONFIG_") ||
    key === "NODE_OPTIONS" ||
    key === "NODE_PATH" ||
    key === "npm_config_node_options"
  );
}

function ignoreStreamFailure(): void {
  // Output failures must never replace the production process result.
}

process.stdout.on("error", ignoreStreamFailure);
process.stderr.on("error", ignoreStreamFailure);

function reportPreLifecycleFailure(code: PreLifecycleFailureCode): void {
  process.exitCode = 1;
  try {
    writeSync(2, code);
  } catch {
    // Closed stderr terminates quietly with the already-applied failure status.
  }
}

type FatalProcessEvent = "uncaughtException" | "unhandledRejection";

function installEarlyFatalProcessSafety(): () => void {
  let active = true;
  const handleFatalProcessFailure = () => {
    if (!active) return;
    active = false;
    reportPreLifecycleFailure(PRE_LIFECYCLE_FAILURE);
    setImmediate(() => process.exit(1));
  };
  process.on("uncaughtException", handleFatalProcessFailure);
  process.on("unhandledRejection", handleFatalProcessFailure);
  return () => {
    active = false;
    process.off("uncaughtException", handleFatalProcessFailure);
    process.off("unhandledRejection", handleFatalProcessFailure);
  };
}

const removeEarlyFatalProcessSafety = installEarlyFatalProcessSafety();

async function loadEnvironmentConfiguration(): Promise<void> {
  for (const key of Object.keys(process.env)) {
    if (isStartupControlVariable(key)) delete process.env[key];
  }
  const environmentPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    ".env",
  );
  const { parse } = await import("dotenv");
  let contents: string;
  try {
    contents = readFileSync(environmentPath, { encoding: "utf8" });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    throw new Error("Production environment loading failed.");
  }

  let parsed: Record<string, string>;
  try {
    parsed = parse(contents);
  } catch {
    throw new Error("Production environment loading failed.");
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (isStartupControlVariable(key)) continue;
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function retainSafeFatalProcessHandlers(
  safeHandlers: Readonly<Record<FatalProcessEvent, ReadonlySet<object>>>,
): void {
  for (const event of [
    "uncaughtException",
    "unhandledRejection",
  ] as const satisfies readonly FatalProcessEvent[]) {
    for (const listener of process.listeners(event)) {
      if (!safeHandlers[event].has(listener)) {
        process.off(event, listener);
      }
    }
  }
}

async function start(): Promise<void> {
  await loadEnvironmentConfiguration();
  const [
    { createServer },
    { PrismaBetterSqlite3 },
    { PrismaClient },
    commandErrors,
    { loadProductionCompositionFromEnvironment },
    { createCorrelationIds },
    loggerModule,
    productionBootstrap,
    shutdownController,
  ] = await Promise.all([
    import("node:http"),
    import("@prisma/adapter-better-sqlite3"),
    import("../src/generated/prisma/client"),
    import("../src/lib/commands/errors"),
    import("../src/lib/config/production-composition"),
    import("../src/lib/observability/correlation"),
    import("../src/lib/observability/logger"),
    import("../src/lib/recovery/production-bootstrap"),
    import("../src/lib/recovery/shutdown-controller"),
  ]);
  const { DatabaseOwnershipUnverifiableError, FatalStartupError } =
    commandErrors;
  const { LOG_EVENTS, StructuredLogger } = loggerModule;
  const {
    assertProductionDatabaseIdentity,
    runProductionBootstrap,
    validateProductionDatabasePath,
  } = productionBootstrap;
  const {
    createShutdownController,
    FATAL_PROCESS_FALLBACK,
    handleStartupFailure,
    installProductionProcessHandlers,
  } = shutdownController;

  const correlation = createCorrelationIds();
  const logger = new StructuredLogger(
    "production-startup",
    "info",
    undefined,
    correlation,
  );
  const safeStartupFailureLog = (error: unknown): void => {
    try {
      const fatalError =
        error instanceof FatalStartupError
          ? error
          : new FatalStartupError(
              "Production startup failed before traffic acceptance.",
            );
      logger.fatal(LOG_EVENTS.BOOTSTRAP_FAILED, {
        error: fatalError,
        status: "FAILED",
      });
    } catch {
      try {
        writeSync(2, FATAL_PROCESS_FALLBACK);
      } catch {
        // The terminal fallback deliberately contains no runtime data.
      }
    }
  };

  let composition: ReturnType<typeof loadProductionCompositionFromEnvironment>;
  try {
    composition = loadProductionCompositionFromEnvironment();
  } catch (error) {
    removeEarlyFatalProcessSafety();
    reportPreLifecycleFailure(
      error instanceof DatabaseOwnershipUnverifiableError
        ? DATABASE_OWNERSHIP_FAILURE
        : PRE_LIFECYCLE_FAILURE,
    );
    return;
  }

  const { runtimeConfig: config } = composition;
  const controller = createShutdownController({
    logger,
    timeoutMs: config.SHUTDOWN_TIMEOUT_MS,
    setExitCode: (code) => {
      if (process.exitCode !== 1 || code === 1) process.exitCode = code;
    },
    forceExit: (code) => {
      setImmediate(() => process.exit(code));
    },
  });
  installProductionProcessHandlers({
    processTarget: process,
    logger,
    controller,
  });
  removeEarlyFatalProcessSafety();
  const safeFatalHandlers = Object.freeze({
    uncaughtException: new Set(process.listeners("uncaughtException")),
    unhandledRejection: new Set(process.listeners("unhandledRejection")),
  });
  const assertStartupActive = (): void => {
    if (!controller.canContinueStartup()) {
      throw controller.createCancellationError();
    }
  };

  try {
    const databaseIdentityBeforeOpen = await validateProductionDatabasePath(
      config.DATABASE_URL,
    );
    assertStartupActive();

    const db = new PrismaClient({
      adapter: new PrismaBetterSqlite3({ url: config.DATABASE_URL }),
    });
    controller.registerCleanup({
      operation: "database.disconnect",
      run: async () => {
        await db.$disconnect();
      },
    });

    assertStartupActive();
    const databaseIdentityAfterOpen = await validateProductionDatabasePath(
      config.DATABASE_URL,
    );
    assertStartupActive();
    assertProductionDatabaseIdentity(
      databaseIdentityBeforeOpen,
      databaseIdentityAfterOpen,
    );

    assertStartupActive();
    await runProductionBootstrap({ db });
    assertStartupActive();

    const port = Number(process.env.PORT ?? "3000");
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new FatalStartupError(
        "Production startup failed before traffic acceptance.",
      );
    }
    const hostname = process.env.FICOS_HOST ?? "0.0.0.0";

    assertStartupActive();
    process.env.NEXT_UNHANDLED_REJECTION_FILTER = "silent";
    const { default: next } = await import("next");
    assertStartupActive();
    const application = next({
      dev: false,
      dir: process.cwd(),
      hostname,
      port,
    });
    controller.registerCleanup({
      operation: "application.close",
      run: async () => {
        await application.close();
      },
    });
    await application.prepare();
    // Next installs development-oriented fatal reporters during preparation.
    // The production lifecycle owns fatal reporting and shutdown, so retain only
    // the handlers that were installed before application initialization.
    retainSafeFatalProcessHandlers(safeFatalHandlers);
    assertStartupActive();
    const handler = application.getRequestHandler();
    const server = createServer((request, response) => {
      void handler(request, response);
    });

    assertStartupActive();
    controller.registerCleanup({
      operation: "listener.close",
      run: async () => {
        if (!server.listening) return;
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      },
    });

    assertStartupActive();
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        controller.signal.removeEventListener("abort", onAbort);
        reject(error);
      };
      const onAbort = () => {
        server.off("error", onError);
        reject(controller.createCancellationError());
      };
      server.once("error", onError);
      controller.signal.addEventListener("abort", onAbort, { once: true });
      server.listen({ port, host: hostname, signal: controller.signal }, () => {
        server.off("error", onError);
        controller.signal.removeEventListener("abort", onAbort);
        resolve();
      });
    });
    assertStartupActive();
    if (!controller.markRunning()) {
      throw controller.createCancellationError();
    }

    logger.info(LOG_EVENTS.SERVER_READY, {
      operation: "server.listen",
      status: "READY",
      port,
      simulation: true,
      externalProvidersConnected: false,
    });
  } catch (error) {
    await handleStartupFailure({
      controller,
      error,
      onFatal: safeStartupFailureLog,
    });
  }
}

await start().catch(() => {
  removeEarlyFatalProcessSafety();
  reportPreLifecycleFailure(PRE_LIFECYCLE_FAILURE);
});
