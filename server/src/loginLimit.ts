/**
 * Limits wrong-password attempts, so the login page (which anyone with a share link
 * can find) can't be used to guess passwords at speed.
 *
 * Failures are counted per IP address and per email, in a 15-minute window. The
 * per-email limit is the backstop for guesses spread across many addresses (or a
 * forged X-Forwarded-For): it's higher than the IP limit, so a stranger can't
 * easily lock a real user out, but it still caps guessing at a few thousand a day.
 * A correct password while over a limit is refused too, or the limit wouldn't count.
 * Counts live in memory: one server process, and a restart forgetting them is fine.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_IP = 10;
const MAX_PER_EMAIL = 30;
/** Stop growing past this many tracked keys; the oldest are dropped first. */
const MAX_KEYS = 10_000;

interface Entry {
  count: number;
  /** When the window ends and the count resets. */
  resetAt: number;
}

const failures = new Map<string, Entry>();

function current(key: string, now: number) {
  const entry = failures.get(key);
  if (entry && entry.resetAt <= now) {
    failures.delete(key);
    return undefined;
  }
  return entry;
}

const keys = (ip: string, email: string) => [
  { key: `ip:${ip}`, max: MAX_PER_IP },
  { key: `email:${email}`, max: MAX_PER_EMAIL },
];

/** Seconds until another attempt is allowed, or null when it is allowed now. */
export function loginBlockedFor(ip: string, email: string, now = Date.now()): number | null {
  let wait = 0;
  for (const { key, max } of keys(ip, email)) {
    const entry = current(key, now);
    if (entry && entry.count >= max) wait = Math.max(wait, entry.resetAt - now);
  }
  return wait > 0 ? Math.ceil(wait / 1000) : null;
}

export function recordLoginFailure(ip: string, email: string, now = Date.now()) {
  for (const { key } of keys(ip, email)) {
    const entry = current(key, now);
    if (entry) entry.count++;
    else {
      if (failures.size >= MAX_KEYS) failures.delete(failures.keys().next().value!);
      failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
    }
  }
}

/** A successful login clears that address's and that account's count. */
export function clearLoginFailures(ip: string, email: string) {
  for (const { key } of keys(ip, email)) failures.delete(key);
}

/** For tests. */
export function resetLoginLimits() {
  failures.clear();
}
