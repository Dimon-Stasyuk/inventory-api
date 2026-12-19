import { and, eq, isNull } from "drizzle-orm";
import { hashPassword } from "../auth/password.ts";
import type { Db } from "../db/client.ts";
import { employees, sessions } from "../db/schema.ts";
import { ApiError, validationError } from "../errors.ts";

export type Employee = typeof employees.$inferSelect;
export type Role = Employee["role"];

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

export function parseRole(value: unknown): Role {
  if (value !== "admin" && value !== "storekeeper") {
    throw validationError("role must be 'admin' or 'storekeeper'");
  }
  return value;
}

export function normalizeUsername(username: string) {
  return username.toLowerCase();
}

export function employeeNotFound(message = "No employee has this id") {
  return new ApiError(404, "EMPLOYEE_NOT_FOUND", message);
}

export function findEmployeeByUsername(db: Db, username: string) {
  return db
    .select()
    .from(employees)
    .where(eq(employees.username, normalizeUsername(username)))
    .get();
}

export function listEmployees(db: Db) {
  return db.select().from(employees).orderBy(employees.id).all();
}

/** Takes a username and password that have already been parsed. */
export async function createEmployee(
  db: Db,
  input: { username: string; password: string; role: Role },
): Promise<Employee> {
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

/** Takes a parsed password. Ends all sessions of the employee. */
export async function setPassword(db: Db, id: number, password: string) {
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

/** Ends all sessions of the employee. */
export function deactivateEmployee(db: Db, id: number) {
  return db.transaction((tx) => {
    tx.update(employees)
      .set({ deactivatedAt: new Date() })
      .where(and(eq(employees.id, id), isNull(employees.deactivatedAt)))
      .run();
    tx.delete(sessions).where(eq(sessions.employeeId, id)).run();
    const employee = tx
      .select()
      .from(employees)
      .where(eq(employees.id, id))
      .get();
    if (!employee) {
      throw employeeNotFound();
    }
    return employee;
  });
}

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
