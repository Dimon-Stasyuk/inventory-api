import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, sessions } from "../db/schema.ts";
import {
  type Employee,
  findEmployeeByUsername,
} from "../employees/employees.ts";
import { hashPassword, verifyPassword } from "./password.ts";

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Starts a session and ends the one behind `currentToken`, if there is one.
 * Returns undefined when the credentials do not give access.
 */
export async function startSession(
  db: Db,
  credentials: { username: string; password: string },
  currentToken: string | undefined,
): Promise<{ employee: Employee; token: string } | undefined> {
  const candidate = findEmployeeByUsername(db, credentials.username);
  if (!candidate) {
    // Takes as long as checking a real password, so timing reveals nothing.
    await hashPassword(credentials.password);
    return undefined;
  }
  if (!(await verifyPassword(credentials.password, candidate.passwordHash))) {
    return undefined;
  }

  return db.transaction(
    (tx) => {
      // The employee may have been deactivated or got a new password while the
      // password was being checked.
      const employee = tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, candidate.id),
            eq(employees.passwordHash, candidate.passwordHash),
            isNull(employees.deactivatedAt),
          ),
        )
        .get();
      if (!employee) {
        return undefined;
      }

      const now = Date.now();
      tx.delete(sessions)
        .where(lte(sessions.expiresAt, new Date(now)))
        .run();
      if (currentToken) {
        tx.delete(sessions)
          .where(eq(sessions.tokenHash, hashToken(currentToken)))
          .run();
      }

      const token = randomBytes(32).toString("base64url");
      tx.insert(sessions)
        .values({
          tokenHash: hashToken(token),
          employeeId: employee.id,
          expiresAt: new Date(now + SESSION_LIFETIME_MS),
          createdAt: new Date(now),
        })
        .run();
      return { employee, token };
    },
    { behavior: "immediate" },
  );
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
