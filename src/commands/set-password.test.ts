import request from "supertest";
import { expect, test } from "vitest";
import {
  ADMIN,
  createTestApp,
  logIn,
  meStatus,
  prepared,
} from "../test-support.ts";
import { createAdmin } from "./create-admin.ts";
import { setPassword } from "./set-password.ts";

const NEW_PASSWORD = "a-new-password";

test("the command replaces the password and ends that employee's sessions", async () => {
  const { db, app } = await createTestApp();
  const other = { username: "ivan", password: "another-password" };
  await createAdmin(
    db,
    prepared(other.username, other.password, other.password),
  );
  const session = await logIn(app, ADMIN);
  const otherSession = await logIn(app, other);

  const message = await setPassword(
    db,
    prepared("OLENA", NEW_PASSWORD, NEW_PASSWORD),
  );

  expect(message).toBe('Password of "olena" changed');
  expect(await meStatus(app, session)).toBe(401);
  expect(await meStatus(app, otherSession)).toBe(200);
  const oldLogin = await request(app).post("/auth/login").send(ADMIN);
  expect(oldLogin.status).toBe(401);
  await logIn(app, { ...ADMIN, password: NEW_PASSWORD });
});

test.each([
  ["an invalid username", ["іван"], /username must/],
  ["an unknown username", ["nobody"], /no such employee/],
  ["a short password", ["olena", "short", "short"], /password must/],
  ["passwords that differ", ["olena", NEW_PASSWORD, "typo"], /do not match/],
])(
  "the command with %s fails and changes nothing",
  async (_case, answers, reason) => {
    const { db, app } = await createTestApp();
    const session = await logIn(app, ADMIN);

    await expect(setPassword(db, prepared(...answers))).rejects.toThrow(reason);

    expect(await meStatus(app, session)).toBe(200);
    await logIn(app, ADMIN);
  },
);
