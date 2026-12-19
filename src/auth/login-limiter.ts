import { createHash } from "node:crypto";
import { normalizeUsername } from "../employees/employees.ts";
import { ApiError } from "../errors.ts";

const MAX_FAILURES = 5;
const REFUSAL_MS = 60 * 1000;
/** A username with no failed login for this long is forgotten. */
const RETENTION_MS = 15 * 60 * 1000;

interface Failures {
  count: number;
  lastAt: number;
}

/** Refuses login for a username after too many consecutive failures. */
export class LoginLimiter {
  /** In the order of the last failure, oldest first. */
  readonly #failures = new Map<string, Failures>();
  /** The last attempt in progress for each username. */
  readonly #queues = new Map<string, Promise<unknown>>();

  /**
   * Runs a login that returns undefined when it fails. Attempts for one
   * username run one at a time, so parallel requests cannot pass the limit.
   */
  async attempt<T>(username: string, logIn: () => Promise<T | undefined>) {
    // A hash has a fixed size, while a client can send a very long username.
    const key = createHash("sha256")
      .update(normalizeUsername(username))
      .digest("base64");

    const previous = this.#queues.get(key) ?? Promise.resolve();
    const result = previous.then(() => this.#run(key, logIn));
    const settled = result.catch(() => {});
    this.#queues.set(key, settled);
    try {
      return await result;
    } finally {
      if (this.#queues.get(key) === settled) {
        this.#queues.delete(key);
      }
    }
  }

  async #run<T>(key: string, logIn: () => Promise<T | undefined>) {
    this.#refuseIfLimited(key);
    const session = await logIn();
    if (session === undefined) {
      this.#recordFailure(key);
    } else {
      this.#failures.delete(key);
    }
    return session;
  }

  #refuseIfLimited(key: string) {
    const failures = this.#failures.get(key);
    if (!failures || failures.count < MAX_FAILURES) {
      return;
    }
    const remainingMs = failures.lastAt + REFUSAL_MS - Date.now();
    if (remainingMs <= 0) {
      this.#failures.delete(key);
      return;
    }
    const seconds = Math.ceil(remainingMs / 1000);
    throw new ApiError(
      429,
      "TOO_MANY_ATTEMPTS",
      `Too many failed logins. Try again in ${seconds} seconds`,
      { "Retry-After": String(seconds) },
    );
  }

  #recordFailure(key: string) {
    const now = Date.now();
    const count = (this.#failures.get(key)?.count ?? 0) + 1;
    // Deleting first moves the entry to the end of the map.
    this.#failures.delete(key);
    this.#failures.set(key, { count, lastAt: now });

    for (const [oldKey, { lastAt }] of this.#failures) {
      if (now - lastAt < RETENTION_MS) {
        break;
      }
      this.#failures.delete(oldKey);
    }
  }
}
