import { writeSync } from "node:fs";
import {
  LOG_EVENTS,
  type LogEvent,
  type StructuredLogger,
} from "@/lib/observability/logger";

export const FATAL_PROCESS_FALLBACK = "FICOS_FATAL_PROCESS_FAILURE\n";

export type ShutdownReason =
  | "SIGINT"
  | "SIGTERM"
  | "UNHANDLED_REJECTION"
  | "UNCAUGHT_EXCEPTION"
  | "STARTUP_FAILURE";

export type LifecycleState =
  | "initializing"
  | "running"
  | "shutdown-requested"
  | "cleaning"
  | "cleaned"
  | "failed";

export type CleanupOperation =
  | "listener.close"
  | "application.close"
  | "workers.stop"
  | "observability.flush"
  | "database.disconnect";

export type CleanupStep = Readonly<{
  operation: CleanupOperation;
  run(): Promise<void>;
}>;

type SafeLogger = Pick<StructuredLogger, "info" | "error" | "fatal">;

export type ShutdownController = Readonly<{
  request(reason: ShutdownReason, requestedExitCode?: 0 | 1): Promise<void>;
  registerCleanup(step: CleanupStep): void;
  createCancellationError(): Error;
  isCancellationError(error: unknown): boolean;
  markRunning(): boolean;
  inProgress(): boolean;
  canContinueStartup(): boolean;
  reason(): ShutdownReason | undefined;
  state(): LifecycleState;
  signal: AbortSignal;
}>;

export async function handleStartupFailure(options: {
  controller: ShutdownController;
  error: unknown;
  onFatal(error: unknown): void;
}): Promise<void> {
  if (
    options.controller.isCancellationError(options.error) &&
    options.controller.inProgress()
  ) {
    await options.controller.request(
      options.controller.reason() ?? "STARTUP_FAILURE",
    );
    return;
  }

  options.onFatal(options.error);
  await options.controller.request("STARTUP_FAILURE", 1);
}

function fallbackFatalWrite(
  writer: (value: string) => void = (value) => {
    writeSync(2, value);
  },
): void {
  try {
    writer(FATAL_PROCESS_FALLBACK);
  } catch {
    // The final fallback intentionally has no dynamic data and no recursion.
  }
}

function safeLog(
  logger: SafeLogger,
  level: "info" | "error" | "fatal",
  event: LogEvent,
  data: unknown,
  fallbackWriter?: (value: string) => void,
): void {
  try {
    logger[level](event, data);
  } catch {
    fallbackFatalWrite(fallbackWriter);
  }
}

async function runBoundedStep(
  step: CleanupStep,
  timeoutMs: number,
): Promise<"completed" | "failed" | "timed-out"> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve()
        .then(() => step.run())
        .then(
          () => "completed" as const,
          () => "failed" as const,
        ),
      new Promise<"timed-out">((resolve) => {
        // This timeout is deliberately referenced. It is the handle that keeps
        // a minimal process alive long enough to classify a hung mandatory
        // cleanup as a failure and continue the remaining cleanup stack.
        timeout = setTimeout(() => resolve("timed-out"), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function createShutdownController(options: {
  logger: SafeLogger;
  steps?: readonly CleanupStep[];
  timeoutMs: number;
  setExitCode(code: 0 | 1): void;
  forceExit?(code: 1): void;
  fallbackWriter?(value: string): void;
}): ShutdownController {
  const cleanupStack = [...(options.steps ?? [])];
  const abortController = new AbortController();
  const cancellationErrors = new WeakSet<object>();
  let lifecycleState: LifecycleState = "initializing";
  let shutdownPromise: Promise<void> | undefined;
  let firstReason: ShutdownReason | undefined;
  let desiredExitCode: 0 | 1 = 0;
  let appliedExitCode: 0 | 1 | undefined;
  let forcedExitRequested = false;

  const requestForcedExit = (): void => {
    if (forcedExitRequested) return;
    forcedExitRequested = true;
    options.forceExit?.(1);
  };

  const escalateExitCode = (code: 0 | 1): void => {
    if (code !== 1 || desiredExitCode === 1) return;
    desiredExitCode = 1;
    // Fatal severity is applied immediately even when the shared cleanup
    // promise has already settled.
    if (appliedExitCode !== 1) {
      appliedExitCode = 1;
      options.setExitCode(1);
    }
    if (lifecycleState === "cleaned" || lifecycleState === "failed") {
      lifecycleState = "failed";
      requestForcedExit();
    }
  };

  const request = (
    reason: ShutdownReason,
    requestedExitCode: 0 | 1 = 0,
  ): Promise<void> => {
    escalateExitCode(requestedExitCode);
    if (shutdownPromise) return shutdownPromise;

    firstReason = reason;
    lifecycleState = "shutdown-requested";
    abortController.abort();
    shutdownPromise = (async () => {
      safeLog(
        options.logger,
        "info",
        LOG_EVENTS.SHUTDOWN_REQUESTED,
        {
          operation: "server.shutdown",
          status: "STARTED",
          signal: firstReason,
        },
        options.fallbackWriter,
      );

      lifecycleState = "cleaning";
      let mandatoryFailure = false;
      for (const step of [...cleanupStack].reverse()) {
        const result = await runBoundedStep(step, options.timeoutMs);
        if (result === "completed") continue;
        mandatoryFailure = true;
        escalateExitCode(1);
        safeLog(
          options.logger,
          result === "timed-out" ? "fatal" : "error",
          result === "timed-out"
            ? LOG_EVENTS.SHUTDOWN_TIMED_OUT
            : LOG_EVENTS.SHUTDOWN_STEP_FAILED,
          {
            operation: step.operation,
            status: result === "timed-out" ? "TIMED_OUT" : "FAILED",
            errorCode:
              result === "timed-out"
                ? "CLEANUP_OPERATION_TIMED_OUT"
                : "CLEANUP_OPERATION_FAILED",
          },
          options.fallbackWriter,
        );
      }

      lifecycleState =
        mandatoryFailure || desiredExitCode === 1 ? "failed" : "cleaned";
      if (appliedExitCode !== desiredExitCode) {
        appliedExitCode = desiredExitCode;
        options.setExitCode(desiredExitCode);
      }
      if (desiredExitCode === 1) {
        requestForcedExit();
      } else {
        safeLog(
          options.logger,
          "info",
          LOG_EVENTS.SHUTDOWN_COMPLETED,
          { operation: "server.shutdown", status: "COMPLETED" },
          options.fallbackWriter,
        );
      }
    })().catch(() => {
      lifecycleState = "failed";
      desiredExitCode = 1;
      if (appliedExitCode !== 1) {
        appliedExitCode = 1;
        options.setExitCode(1);
      }
      fallbackFatalWrite(options.fallbackWriter);
      requestForcedExit();
    });
    return shutdownPromise;
  };

  return Object.freeze({
    request,
    createCancellationError: (): Error => {
      if (!abortController.signal.aborted) {
        throw new Error("Lifecycle cancellation has not been requested.");
      }
      const error = new Error("Production startup was cancelled.");
      cancellationErrors.add(error);
      return error;
    },
    isCancellationError: (error: unknown): boolean =>
      abortController.signal.aborted &&
      typeof error === "object" &&
      error !== null &&
      cancellationErrors.has(error),
    registerCleanup: (step: CleanupStep): void => {
      if (lifecycleState !== "initializing" && lifecycleState !== "running") {
        throw new Error("Cleanup registration is closed.");
      }
      cleanupStack.push(Object.freeze({ ...step }));
    },
    markRunning: (): boolean => {
      if (lifecycleState !== "initializing") return false;
      lifecycleState = "running";
      return true;
    },
    inProgress: () => shutdownPromise !== undefined,
    canContinueStartup: () => lifecycleState === "initializing",
    reason: () => firstReason,
    state: () => lifecycleState,
    signal: abortController.signal,
  });
}

export function installProductionProcessHandlers(options: {
  processTarget: Pick<NodeJS.Process, "on" | "off" | "exitCode">;
  logger: SafeLogger;
  controller: ShutdownController;
  fallbackWriter?(value: string): void;
}): () => void {
  const request = (
    reason: ShutdownReason,
    exitCode: 0 | 1,
    event?: LogEvent,
  ) => {
    if (event) {
      safeLog(
        options.logger,
        "fatal",
        event,
        {
          operation:
            reason === "UNHANDLED_REJECTION"
              ? "process.unhandledRejection"
              : "process.uncaughtException",
          status: "FAILED",
          errorCode: "UNKNOWN_ERROR_CODE",
        },
        options.fallbackWriter,
      );
    }
    options.controller.request(reason, exitCode).catch(() => {
      options.processTarget.exitCode = 1;
      fallbackFatalWrite(options.fallbackWriter);
    });
  };
  const onSigterm = () => request("SIGTERM", 0);
  const onSigint = () => request("SIGINT", 0);
  const onUnhandledRejection = () =>
    request("UNHANDLED_REJECTION", 1, LOG_EVENTS.UNHANDLED_REJECTION);
  const onUncaughtException = () =>
    request("UNCAUGHT_EXCEPTION", 1, LOG_EVENTS.UNCAUGHT_EXCEPTION);

  options.processTarget.on("SIGTERM", onSigterm);
  options.processTarget.on("SIGINT", onSigint);
  options.processTarget.on("unhandledRejection", onUnhandledRejection);
  options.processTarget.on("uncaughtException", onUncaughtException);

  return () => {
    options.processTarget.off("SIGTERM", onSigterm);
    options.processTarget.off("SIGINT", onSigint);
    options.processTarget.off("unhandledRejection", onUnhandledRejection);
    options.processTarget.off("uncaughtException", onUncaughtException);
  };
}
