import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  LOG_EVENTS,
  StructuredLogger,
  type LogRecord,
} from "@/lib/observability/logger";
import {
  createShutdownController,
  FATAL_PROCESS_FALLBACK,
  handleStartupFailure,
  installProductionProcessHandlers,
  type CleanupStep,
} from "@/lib/recovery/shutdown-controller";

function harness(
  steps: readonly CleanupStep[],
  options: { timeoutMs?: number; loggerFails?: boolean } = {},
) {
  const records: LogRecord[] = [];
  const fallback: string[] = [];
  const exitCodes: number[] = [];
  const forced: number[] = [];
  const logger = options.loggerFails
    ? ({
        info: () => {
          throw new Error("private logger failure");
        },
        error: () => {
          throw new Error("private logger failure");
        },
        fatal: () => {
          throw new Error("private logger failure");
        },
      } as unknown as StructuredLogger)
    : new StructuredLogger("shutdown-test", "debug", (record) =>
        records.push(record),
      );
  const controller = createShutdownController({
    logger,
    steps,
    timeoutMs: options.timeoutMs ?? 50,
    setExitCode: (code) => exitCodes.push(code),
    forceExit: (code) => forced.push(code),
    fallbackWriter: (value) => fallback.push(value),
  });
  return { controller, records, fallback, exitCodes, forced, logger };
}

describe("serialized production shutdown", () => {
  it("continues mandatory cleanup after application and database failures", async () => {
    const operations: string[] = [];
    const { controller, records, exitCodes, forced } = harness([
      {
        operation: "database.disconnect",
        run: async () => {
          operations.push("database");
          throw new Error("P1008 file:/private/customer.db");
        },
      },
      {
        operation: "application.close",
        run: async () => {
          operations.push("application");
          throw new Error(
            "customer diagnosis file=/private/customer.db https://user:pass@example.test",
          );
        },
      },
      {
        operation: "listener.close",
        run: async () => {
          operations.push("listener");
        },
      },
    ]);
    await expect(controller.request("SIGTERM")).resolves.toBeUndefined();
    expect(operations).toEqual(["listener", "application", "database"]);
    expect(exitCodes).toEqual([1]);
    expect(forced).toEqual([1]);
    const output = JSON.stringify(records);
    expect(output).not.toMatch(
      /customer diagnosis|private\/customer|user:pass|P1008/,
    );
    expect(
      records.filter(
        (record) => record.message === LOG_EVENTS.SHUTDOWN_STEP_FAILED,
      ),
    ).toHaveLength(2);
  });

  it("bounds hung cleanup and still attempts later operations", async () => {
    const later = vi.fn(async () => undefined);
    const { controller, records } = harness(
      [
        { operation: "database.disconnect", run: later },
        {
          operation: "application.close",
          run: () => new Promise<void>(() => undefined),
        },
      ],
      { timeoutMs: 5 },
    );
    await expect(controller.request("SIGINT")).resolves.toBeUndefined();
    expect(later).toHaveBeenCalledOnce();
    expect(records).toContainEqual(
      expect.objectContaining({
        message: LOG_EVENTS.SHUTDOWN_TIMED_OUT,
        data: expect.objectContaining({
          operation: "application.close",
          status: "TIMED_OUT",
        }),
      }),
    );
  });

  it("serializes repeated mixed signals into one cleanup run", async () => {
    const cleanup = vi.fn(async () => undefined);
    const { controller, records } = harness([
      { operation: "listener.close", run: cleanup },
    ]);
    const first = controller.request("SIGINT");
    const second = controller.request("SIGTERM");
    expect(first).toBe(second);
    await expect(first).resolves.toBeUndefined();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(controller.reason()).toBe("SIGINT");
    expect(
      records.filter(
        (record) => record.message === LOG_EVENTS.SHUTDOWN_REQUESTED,
      ),
    ).toHaveLength(1);
  });

  it("handles unhandled rejection and uncaught exception through one controller", async () => {
    const target = Object.assign(new EventEmitter(), {
      exitCode: undefined as number | undefined,
    });
    const cleanup = vi.fn(async () => undefined);
    const { controller, logger, records } = harness([
      { operation: "listener.close", run: cleanup },
    ]);
    const remove = installProductionProcessHandlers({
      processTarget: target as never,
      logger,
      controller,
    });
    target.emit(
      "unhandledRejection",
      new Error(
        "customer cancer diagnosis https://user:pass@example.test/private.db",
      ),
    );
    target.emit(
      "uncaughtException",
      new Error("P1008 file:/private/customer.db"),
    );
    await controller.request("UNHANDLED_REJECTION", 1);
    remove();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(JSON.stringify(records)).not.toMatch(
      /cancer diagnosis|user:pass|private\/customer|P1008/,
    );
    expect(records.map((record) => record.message)).toContain(
      LOG_EVENTS.UNHANDLED_REJECTION,
    );
  });

  it("uses only the fixed fallback when the logger fails", async () => {
    const { controller, fallback } = harness(
      [
        {
          operation: "database.disconnect",
          run: async () => {
            throw new Error("private database path /private/customer.db");
          },
        },
      ],
      { loggerFails: true },
    );
    await expect(controller.request("SIGTERM")).resolves.toBeUndefined();
    expect(fallback.length).toBeGreaterThan(0);
    expect(new Set(fallback)).toEqual(new Set([FATAL_PROCESS_FALLBACK]));
    expect(fallback.join("")).not.toContain("customer.db");
  });

  it.each([
    ["SIGTERM", "UNHANDLED_REJECTION"],
    ["SIGINT", "UNCAUGHT_EXCEPTION"],
  ] as const)(
    "escalates a completed clean %s shutdown after late %s",
    async (signal, fatalReason) => {
      const cleanup = vi.fn(async () => undefined);
      const { controller, exitCodes, forced } = harness([
        { operation: "listener.close", run: cleanup },
      ]);
      await controller.request(signal);
      expect(exitCodes).toEqual([0]);
      await controller.request(fatalReason, 1);
      await controller.request(fatalReason, 1);
      await controller.request("SIGTERM");
      expect(exitCodes).toEqual([0, 1]);
      expect(forced).toEqual([1]);
      expect(cleanup).toHaveBeenCalledOnce();
      expect(controller.reason()).toBe(signal);
      expect(controller.state()).toBe("failed");
    },
  );

  it("treats only cancellation objects issued by the active lifecycle as non-fatal", async () => {
    const cleanup = vi.fn(async () => undefined);
    const cancellationHarness = harness([
      { operation: "listener.close", run: cleanup },
    ]);
    const shutdown = cancellationHarness.controller.request("SIGTERM");
    const cancellation =
      cancellationHarness.controller.createCancellationError();
    await handleStartupFailure({
      controller: cancellationHarness.controller,
      error: cancellation,
      onFatal: vi.fn(),
    });
    await shutdown;
    expect(cancellationHarness.exitCodes).toEqual([0]);
    expect(cancellationHarness.forced).toEqual([]);
    expect(cleanup).toHaveBeenCalledOnce();

    for (const forged of [
      Object.assign(new Error("Production startup was cancelled."), {
        name: "StartupCancelledError",
      }),
      Object.assign(new Error("unrelated abort"), { name: "AbortError" }),
    ]) {
      const fatalHarness = harness([]);
      await fatalHarness.controller.request("SIGINT");
      const onFatal = vi.fn();
      await handleStartupFailure({
        controller: fatalHarness.controller,
        error: forged,
        onFatal,
      });
      expect(onFatal).toHaveBeenCalledWith(forged);
      expect(fatalHarness.exitCodes).toEqual([0, 1]);
      expect(fatalHarness.forced).toEqual([1]);
      expect(fatalHarness.controller.state()).toBe("failed");
    }
  });

  it("escalates a genuine startup failure while clean cleanup is still running", async () => {
    let releaseCleanup!: () => void;
    const cleanupGate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    const cleanup = vi.fn(() => cleanupGate);
    const { controller, exitCodes, forced } = harness([
      { operation: "database.disconnect", run: cleanup },
    ]);
    const cleanShutdown = controller.request("SIGTERM");
    const failure = handleStartupFailure({
      controller,
      error: new Error("genuine database bootstrap failure"),
      onFatal: vi.fn(),
    });
    releaseCleanup();
    await Promise.all([cleanShutdown, failure]);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exitCodes).toEqual([1]);
    expect(forced).toEqual([1]);
  });

  it("keeps a minimal child alive through a hung cleanup timeout", async () => {
    const timeoutMs = 120;
    const source = `
      import { createShutdownController } from "./src/lib/recovery/shutdown-controller.ts";
      const logger = { info() {}, error() {}, fatal() {} };
      const controller = createShutdownController({
        logger,
        timeoutMs: ${timeoutMs},
        steps: [
          { operation: "database.disconnect", run: async () => process.stdout.write("LATER_CLEANUP\\\\n") },
          { operation: "application.close", run: () => new Promise(() => {}) }
        ],
        setExitCode: (code) => { process.exitCode = code; },
        forceExit: (code) => { process.exit(code); }
      });
      controller.request("SIGTERM").catch(() => { process.exitCode = 1; });
    `;
    const startedAt = Date.now();
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", source],
      { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    const exitCode = await new Promise<number | null>((resolve) =>
      child.once("exit", resolve),
    );
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(timeoutMs - 20);
    expect(exitCode).not.toBe(0);
    expect(output).toContain("LATER_CLEANUP");
    expect(output).not.toMatch(/Error:|at createShutdownController|Unhandled/);
  });

  it("exits a real child non-zero after fatality follows clean shutdown", async () => {
    const source = `
      import { createShutdownController } from "./src/lib/recovery/shutdown-controller.ts";
      const logger = { info() {}, error() {}, fatal() {} };
      const controller = createShutdownController({
        logger,
        timeoutMs: 50,
        setExitCode: (code) => { process.exitCode = code; },
        forceExit: (code) => { process.exit(code); }
      });
      await controller.request("SIGTERM");
      await controller.request("UNHANDLED_REJECTION", 1);
    `;
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", source],
      { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
    );
    const exitCode = await new Promise<number | null>((resolve) =>
      child.once("exit", resolve),
    );
    expect(exitCode).not.toBe(0);
  });

  it("exits a real child non-zero when pending initialization rejects after clean shutdown", async () => {
    const source = `
      import {
        createShutdownController,
        handleStartupFailure
      } from "./src/lib/recovery/shutdown-controller.ts";
      const logger = { info() {}, error() {}, fatal() {} };
      let cleanupCount = 0;
      const controller = createShutdownController({
        logger,
        timeoutMs: 100,
        steps: [{
          operation: "database.disconnect",
          run: async () => {
            cleanupCount += 1;
            process.stdout.write("CLEANUP_COUNT_" + cleanupCount + "\\\\n");
          }
        }],
        setExitCode: (code) => { process.exitCode = code; },
        forceExit: (code) => { process.exit(code); }
      });
      const pendingInitialization = new Promise((_, reject) => {
        setTimeout(() => reject(new Error("P1008 file:/private/customer.db")), 80);
      });
      await controller.request("SIGTERM");
      try {
        await pendingInitialization;
      } catch (error) {
        await handleStartupFailure({
          controller,
          error,
          onFatal: () => process.stdout.write("SAFE_FATAL\\\\n")
        });
      }
    `;
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", source],
      { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      output += String(chunk);
    });
    const exitCode = await new Promise<number | null>((resolve) =>
      child.once("exit", resolve),
    );
    expect(exitCode).not.toBe(0);
    expect(output).toContain("SAFE_FATAL");
    expect(output).toContain("CLEANUP_COUNT_1");
    expect(output).not.toMatch(/P1008|private\/customer|Error:|node:internal/);
  });
});
