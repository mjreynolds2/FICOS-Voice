import { serializePersistenceSafeFailure } from "@/lib/privacy/persistence-sanitizer";

export class GracefulShutdown {
  private accepting = true;
  private active = 0;
  private waiters: Array<() => void> = [];

  isAcceptingWork(): boolean {
    return this.accepting;
  }

  async track<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.accepting)
      throw new Error("Shutdown is in progress; new work is not accepted.");
    this.active += 1;
    try {
      return await operation();
    } finally {
      this.active -= 1;
      if (this.active === 0) {
        this.waiters.splice(0).forEach((resolve) => resolve());
      }
    }
  }

  async shutdown(
    timeoutMs: number,
  ): Promise<{ graceful: boolean; pendingOperations: number }> {
    this.accepting = false;
    if (this.active === 0) return { graceful: true, pendingOperations: 0 };
    let timeout: NodeJS.Timeout | undefined;
    const drained = new Promise<boolean>((resolve) => {
      this.waiters.push(() => resolve(true));
      timeout = setTimeout(() => resolve(false), timeoutMs);
    });
    const graceful = await drained;
    if (timeout) clearTimeout(timeout);
    return { graceful, pendingOperations: this.active };
  }
}

export type StartupCheck = { name: string; verify: () => Promise<void> };

export async function verifySafeStartup(checks: StartupCheck[]) {
  const results: Array<{ name: string; ok: boolean; error?: string }> = [];
  for (const check of checks) {
    try {
      await check.verify();
      results.push({ name: check.name, ok: true });
    } catch (error) {
      const safeFailure = serializePersistenceSafeFailure(error);
      results.push({
        name: check.name,
        ok: false,
        error: safeFailure.summary,
      });
    }
  }
  return { ready: results.every((result) => result.ok), results };
}

export async function enforceSafeStartup(
  checks: StartupCheck[],
): Promise<void> {
  const result = await verifySafeStartup(checks);
  if (!result.ready) {
    const { FatalStartupError } = await import("@/lib/commands/errors");
    throw new FatalStartupError("Mandatory startup verification failed.", {
      failedChecks: result.results
        .filter((item) => !item.ok)
        .map((item) => item.name),
    });
  }
}
