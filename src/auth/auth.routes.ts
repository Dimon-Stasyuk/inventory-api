import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { toEmployeeBody } from "../employees/employees.ts";
import { ApiError, validationError } from "../errors.ts";
import { bodyField } from "../request-body.ts";
import { LoginLimiter } from "./login-limiter.ts";
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from "./session-cookie.ts";
import { endSession, startSession } from "./sessions.ts";

/** Login works without a session, so it is mounted before `requireSession`. */
export function loginRoutes(db: Db) {
  const router = Router();
  const limiter = new LoginLimiter();

  router.post("/auth/login", express.json(), async (req, res) => {
    const credentials = {
      username: parseNonEmptyString(req.body, "username"),
      password: parseNonEmptyString(req.body, "password"),
    };

    const session = await limiter.attempt(credentials.username, () =>
      startSession(db, credentials, readSessionCookie(req)),
    );
    if (!session) {
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Wrong username or password",
      );
    }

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

function parseNonEmptyString(body: unknown, name: string) {
  const value = bodyField(body, name);
  if (typeof value !== "string" || value === "") {
    throw validationError(`${name} must be a non-empty string`);
  }
  return value;
}
