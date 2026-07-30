export type BackoffOptions = {
  baseDelayMs: number;
  maximumDelayMs?: number;
  multiplier?: number;
};

export function calculateBackoff(
  attemptNumber: number,
  options: BackoffOptions,
): number {
  if (!Number.isInteger(attemptNumber) || attemptNumber < 1) {
    throw new RangeError("Attempt number must be a positive integer.");
  }
  const maximum = options.maximumDelayMs ?? 3_600_000;
  const multiplier = options.multiplier ?? 2;
  return Math.min(
    maximum,
    Math.round(options.baseDelayMs * multiplier ** (attemptNumber - 1)),
  );
}
