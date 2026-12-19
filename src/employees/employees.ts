import { eq, sql } from "drizzle-orm";
import { hashPassword } from "../auth/password.ts";
import type { Db } from "../db/client.ts";
import { employees, sessions } from "../db/schema.ts";
import { ApiError, validationError } from "../errors.ts";

export type Employee = typeof employees.$inferSelect;

export function parseUsername(value: unknown) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{3,32}$/.test(value)) {
    throw validationError(
      "username must be 3-32 characters: Latin letters, digits, '.', '_' or '-'",
    );
  }
  return normalizeUsername(value);
}

export function parsePassword(value: unknown) {
  // Counts characters, not UTF-16 units.
  const length = typeof value === "string" ? [...value].length : 0;
  if (typeof value !== "string" || length < 12 || length > 128) {
    throw validationError("password must be 12-128 characters");
  }
  return value;
}

export function parseRole(value: unknown) {
  const role = employees.role.enumValues.find((name) => name === value);
  if (!role) {
    throw validationError(
      `role must be one of: ${employees.role.enumValues.join(", ")}`,
    );
  }
  return role;
}

/** Parses an id from a URL. A value that cannot be an id is an unknown one. */
export function parseEmployeeId(value: unknown) {
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) {
    throw employeeNotFound();
  }
  return Number(value);
}

export function employeeNotFound() {
  return new ApiError(404, "EMPLOYEE_NOT_FOUND", "There is no such employee");
}

export function normalizeUsername(username: string) {
  // Only Latin letters: toLowerCase() on the whole string would also turn some
  // other characters into Latin ones.
  return username.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export function findEmployeeByUsername(db: Db, username: string) {
  return db
    .select()
    .from(employees)
    .where(eq(employees.username, normalizeUsername(username)))
    .get();
}

/** All employees, in the order they were created. */
export function listEmployees(db: Db) {
  return db.select().from(employees).orderBy(employees.id).all();
}

/** Takes a username and password that have already been parsed. */
export async function createEmployee(
  db: Db,
  input: { username: string; password: string; role: Employee["role"] },
) {
  const passwordHash = await hashPassword(input.password);
  const employee = db
    .insert(employees)
    .values({
      username: input.username,
      passwordHash,
      role: input.role,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: employees.username })
    .returning()
    .get();
  if (!employee) {
    throw new ApiError(409, "USERNAME_TAKEN", "This username is taken");
  }
  return employee;
}

/**
 * Also ends all sessions of the employee. Takes a password that has already
 * been parsed.
 */
export async function setEmployeePassword(
  db: Db,
  id: number,
  password: string,
) {
  const passwordHash = await hashPassword(password);
  db.transaction((tx) => {
    const { changes } = tx
      .update(employees)
      .set({ passwordHash })
      .where(eq(employees.id, id))
      .run();
    if (changes === 0) {
      throw employeeNotFound();
    }
    tx.delete(sessions).where(eq(sessions.employeeId, id)).run();
  });
}

/**
 * Also ends all sessions of the employee. Keeps the original time when they are
 * already deactivated.
 */
export function deactivateEmployee(db: Db, id: number) {
  return db.transaction((tx) => {
    const employee = tx
      .update(employees)
      .set({
        deactivatedAt: sql`coalesce(${employees.deactivatedAt}, ${Date.now()})`,
      })
      .where(eq(employees.id, id))
      .returning()
      .get();
    if (!employee) {
      throw employeeNotFound();
    }
    tx.delete(sessions).where(eq(sessions.employeeId, id)).run();
    return employee;
  });
}

/** Restores access. Sessions that ended stay ended. */
export function activateEmployee(db: Db, id: number) {
  const employee = db
    .update(employees)
    .set({ deactivatedAt: null })
    .where(eq(employees.id, id))
    .returning()
    .get();
  if (!employee) {
    throw employeeNotFound();
  }
  return employee;
}

/** The employee as responses show them, without the password hash. */
export function toEmployeeBody({ id, username, role }: Employee) {
  return { id, username, role };
}

/** The employee as employee management shows them, with their status. */
export function toManagedEmployeeBody(employee: Employee) {
  return {
    ...toEmployeeBody(employee),
    active: employee.deactivatedAt === null,
  };
}
