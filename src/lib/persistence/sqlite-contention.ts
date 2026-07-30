import { InfrastructureContentionError } from "@/lib/commands/errors";

export function isTransientSqliteContention(error: unknown): boolean {
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    code === "P1008" ||
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    /P1008|SQLITE_(?:BUSY|LOCKED)|database is locked|operation has timed out/i.test(
      message,
    )
  );
}

export async function retrySqliteContention<T>(
  operationName: string,
  operation: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 4;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientSqliteContention(error)) throw error;
      if (attempt === attempts - 1) {
        throw new InfrastructureContentionError(operationName);
      }
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          Math.min(baseDelayMs * 2 ** attempt, baseDelayMs * 8),
        ),
      );
    }
  }
  throw new InfrastructureContentionError(operationName);
}
