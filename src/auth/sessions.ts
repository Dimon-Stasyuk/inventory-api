import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, sessions } from "../db/schema.ts";
import { findEmployeeByUsername } from "../employees/employees.ts";
import { hashPassword, verifyPassword } from "./password.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Starts a session and ends the one behind `currentToken`, if there is one.
 * Returns undefined, and ends nothing, when the credentials are wrong, the
 * employee is deactivated or the password changes while it is being checked.
 */
export async function logIn(
  db: Db,
  credentials: { username: string; password: string },
  currentToken: string | undefined,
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
  const started = db.transaction(
    (tx) => {
      // The employee can be deactivated, or their password changed, while the
      // password is being checked. A session started after that would outlive
      // the change.
      const current = tx
        .select({
          passwordHash: employees.passwordHash,
          deactivatedAt: employees.deactivatedAt,
        })
        .from(employees)
        .where(eq(employees.id, employee.id))
        .get();
      if (
        current?.passwordHash !== employee.passwordHash ||
        current.deactivatedAt !== null
      ) {
        return false;
      }

      tx.delete(sessions)
        .where(lte(sessions.expiresAt, new Date(now)))
        .run();
      if (currentToken) {
        tx.delete(sessions)
          .where(eq(sessions.tokenHash, hashToken(currentToken)))
          .run();
      }
      tx.insert(sessions)
        .values({
          tokenHash: hashToken(token),
          employeeId: employee.id,
          expiresAt: new Date(now + SESSION_LIFETIME_MS),
          createdAt: new Date(now),
        })
        .run();
      return true;
    },
    // Locks the database before the check, because a command in another process
    // can change the password too.
    { behavior: "immediate" },
  );
  return started ? { employee, token } : undefined;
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

export function endSession(db: Db, token: string) {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .run();
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
