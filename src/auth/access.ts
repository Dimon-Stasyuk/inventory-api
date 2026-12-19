import type { RequestHandler } from "express";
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
      /** The token of the current session. Set together with `employee`. */
      sessionToken: string;
    }
  }
}

export function requireSession(db: Db): RequestHandler {
  return (req, res, next) => {
    const token = readSessionCookie(req);
    const employee = token ? findSessionEmployee(db, token) : undefined;
    if (!token || !employee) {
      throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue");
    }
    res.locals.employee = employee;
    res.locals.sessionToken = token;
    next();
  };
}
