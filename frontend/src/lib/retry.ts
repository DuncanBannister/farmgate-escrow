// Reading the chain right after a transaction lands: the data provider answers
// from several servers, and for a few seconds some haven't seen it yet. Ask
// again until the answer is there, rather than failing on the first miss.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run `read` until it returns something (not an empty list) without
 * throwing, waiting `waitMs` between tries. After `giveUpAfterMs`, rethrow
 * the last error, or return the last empty answer.
 */
export async function untilFound<T>(
  read: () => Promise<T>,
  { waitMs = 4000, giveUpAfterMs = 180_000 }: { waitMs?: number; giveUpAfterMs?: number } = {},
): Promise<T> {
  const stop = Date.now() + giveUpAfterMs;
  for (;;) {
    let last: unknown;
    let empty: T | undefined;
    try {
      const value = await read();
      if (!(Array.isArray(value) && value.length === 0)) return value;
      empty = value;
    } catch (e) {
      last = e;
    }
    if (Date.now() >= stop) {
      if (last !== undefined) throw last;
      return empty as T;
    }
    await sleep(waitMs);
  }
}
