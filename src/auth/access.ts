import type { RequestHandler, Response } from "express";
import type { Db } from "../db/client.ts";
import type { Employee } from "../employees/employees.ts";
import { ApiError } from "../errors.ts";
import { readSessionCookie } from "./session-cookie.ts";
import { findSessionEmployee } from "./sessions.ts";

declare global {
  namespace Express {
    interface Locals {
      /** The signed-in employee. Set on every route after `requireSession`. */
      employee: Employee;
      /** The token of their current session. */
      sessionToken: string;
    }
  }
}

export function requireSession(db: Db): RequestHandler {
  return (req, res, next) => {
    const token = readSessionCookie(req) ?? "";
    res.locals.employee = getSessionEmployee(db, token);
    res.locals.sessionToken = token;
    next();
  };
}

/**
 * Checks that the session has not ended since the request started. A write that
 * happens after waiting, for example for the body or for hashing, needs this:
 * the employee may have been deactivated in the meantime.
 */
export function recheckSession(db: Db, res: Response) {
  getSessionEmployee(db, res.locals.sessionToken);
}

function getSessionEmployee(db: Db, token: string) {
  const employee = findSessionEmployee(db, token);
  if (!employee) {
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue");
  }
  return employee;
}

/** Goes before anything that reads the input, so the role is checked first. */
export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (res.locals.employee.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only an admin can do this");
  }
  next();
};
