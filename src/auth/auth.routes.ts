import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { toEmployeeBody } from "../employees/employees.ts";
import { ApiError, validationError } from "../errors.ts";
import { createLoginLimiter } from "./login-limiter.ts";
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from "./session-cookie.ts";
import { endSession, logIn } from "./sessions.ts";

/** Login works without a session, so it is mounted before `requireSession`. */
export function loginRoutes(db: Db) {
  const router = Router();
  const limiter = createLoginLimiter();

  router.post("/auth/login", express.json(), async (req, res) => {
    const credentials = {
      username: parseNonEmptyString(req.body, "username"),
      password: parseNonEmptyString(req.body, "password"),
    };
    const refusal = limiter.startAttempt(credentials.username);
    if (refusal) {
      res.set("Retry-After", String(Math.ceil(refusal.retryAfterMs / 1000)));
      throw new ApiError(
        429,
        "TOO_MANY_ATTEMPTS",
        "Too many failed logins, try again later",
      );
    }

    const session = await logIn(db, credentials, readSessionCookie(req));
    if (!session) {
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Wrong username or password",
      );
    }

    limiter.reset(credentials.username);
    setSessionCookie(res, session.token);
    res.json({ employee: toEmployeeBody(session.employee) });
  });

  return router;
}

export function authRoutes(db: Db) {
  const router = Router();

  router.post("/auth/logout", (_req, res) => {
    endSession(db, res.locals.sessionToken);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get("/auth/me", (_req, res) => {
    res.json({ employee: toEmployeeBody(res.locals.employee) });
  });

  return router;
}

/** The body can be missing or not an object. */
function parseNonEmptyString(body: unknown, name: string) {
  const value =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)[name]
      : undefined;
  if (typeof value !== "string" || value === "") {
    throw validationError(`${name} must be a non-empty string`);
  }
  return value;
}
