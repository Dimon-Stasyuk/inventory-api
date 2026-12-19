import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, sessions } from "../db/schema.ts";
import { findEmployeeByUsername } from "../employees/employees.ts";
import { hashPassword, verifyPassword } from "./password.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** Starts a session, or returns undefined when the credentials are wrong. */
export async function logIn(
  db: Db,
  credentials: { username: string; password: string },
) {
  const employee = findEmployeeByUsername(db, credentials.username);
  if (!employee) {
    // Takes as long as checking a real password, so timing reveals nothing.
    await hashPassword(credentials.password);
    return undefined;
  }
  if (!(await verifyPassword(credentials.password, employee.passwordHash))) {
    return undefined;
  }

  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      employeeId: employee.id,
      expiresAt: new Date(now + SESSION_LIFETIME_MS),
      createdAt: new Date(now),
    })
    .run();
  return { employee, token };
}

export function findSessionEmployee(db: Db, token: string) {
  return db
    .select({ employee: employees })
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .get()?.employee;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
