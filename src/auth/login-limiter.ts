import { createHash } from "node:crypto";
import { normalizeUsername } from "../employees/employees.ts";

const MAX_FAILURES = 5;
const LOCK_MS = 60 * 1000;
/** How long fewer than `MAX_FAILURES` failures are remembered. */
const FAILURES_KEPT_MS = 15 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;

/** Limits failed logins per username. The counts are lost on restart. */
export function createLoginLimiter() {
  const entries = new Map<string, { failures: number; expiresAt: number }>();
  let nextCleanupAt = 0;

  function removeExpired(now: number) {
    if (now < nextCleanupAt) {
      return;
    }
    nextCleanupAt = now + CLEANUP_INTERVAL_MS;
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= now) {
        entries.delete(key);
      }
    }
  }

  return {
    /**
     * Counts the attempt as failed until `reset` is called, so that parallel
     * attempts cannot pass the limit while their passwords are being checked.
     * Returns how long to wait if the attempt is refused, otherwise undefined.
     */
    startAttempt(username: string) {
      const now = Date.now();
      removeExpired(now);
      const key = toKey(username);
      const entry = entries.get(key);
      const current = entry && entry.expiresAt > now ? entry : undefined;
      if (current && current.failures >= MAX_FAILURES) {
        return { retryAfterMs: current.expiresAt - now };
      }

      const failures = (current?.failures ?? 0) + 1;
      const keptMs = failures >= MAX_FAILURES ? LOCK_MS : FAILURES_KEPT_MS;
      entries.set(key, { failures, expiresAt: now + keptMs });
      return undefined;
    },

    /** Forgets the failures after a successful login. */
    reset(username: string) {
      entries.delete(toKey(username));
    },
  };
}

/** A hash, because a username in a login request can be very long. */
function toKey(username: string) {
  return createHash("sha256").update(normalizeUsername(username)).digest("hex");
}
