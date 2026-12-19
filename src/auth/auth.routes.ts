import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { toEmployeeBody } from "../employees/employees.ts";
import { ApiError, validationError } from "../errors.ts";
import { setSessionCookie } from "./session-cookie.ts";
import { startSession } from "./sessions.ts";

/** Login works without a session, so it is mounted before `requireSession`. */
export function loginRoutes(db: Db) {
  const router = Router();

  router.post("/auth/login", express.json(), async (req, res) => {
    const session = await startSession(db, {
      username: parseNonEmptyString(req.body, "username"),
      password: parseNonEmptyString(req.body, "password"),
    });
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

export function authRoutes() {
  const router = Router();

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
