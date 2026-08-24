/**
 * Tiny assertion helpers.
 *
 * Deliberately local rather than jsr:@std/assert — this build has zero third-party
 * dependencies (spec §2), and that should hold for the test tree too, so `deno test` works
 * on any machine with no network and no lockfile drift.
 */
export function assert(cond: unknown, msg = "assertion failed"): asserts cond {
  if (!cond) throw new Error(msg);
}

export function assertFalse(cond: unknown, msg = "expected false"): void {
  if (cond) throw new Error(msg);
}

export function assertEquals<T>(actual: T, expected: T, msg?: string): void {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(msg ?? `expected ${b}, got ${a}`);
}

export function assertMatch(actual: string, re: RegExp, msg?: string): void {
  if (!re.test(actual)) throw new Error(msg ?? `expected ${actual} to match ${re}`);
}

export function assertThrows(fn: () => unknown, msg = "expected throw"): void {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error(msg);
}

export async function assertRejects(fn: () => Promise<unknown>, msg = "expected rejection") {
  try {
    await fn();
  } catch {
    return;
  }
  throw new Error(msg);
}
