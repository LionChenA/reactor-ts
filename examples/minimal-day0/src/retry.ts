export const MAX_BACKOFF_MS = 30_000;

export function computeBackoffMs(attempt: number, baseMs = 250): number {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError("attempt must be a non-negative integer");
  }
  if (baseMs <= 0) {
    throw new RangeError("baseMs must be positive");
  }
  const raw = baseMs * 2 ** attempt;
  return Math.min(raw, MAX_BACKOFF_MS);
}
