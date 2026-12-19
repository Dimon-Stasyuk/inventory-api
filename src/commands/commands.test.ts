import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { openDatabase } from "../db/client.ts";
import { ADMIN, createTestApp, logIn, prepared } from "../test-support.ts";
import { createAdmin } from "./create-admin.ts";
import { setEmployeePassword } from "./set-employee-password.ts";

const NEW_PASSWORD = "another-password";

async function loginStatus(app: Express, username: string, password: string) {
  const response = await request(app)
    .post("/auth/login")
    .send({ username, password });
  return response.status;
}

test("the first admin is created on an empty database and can log in", async () => {
  const { db } = openDatabase(":memory:");

  const message = await createAdmin(
    db,
    prepared("Olena", "admin-password-1", "admin-password-1"),
  );

  expect(message).toBe('Admin "olena" created');
  const login = await request(createApp(db))
    .post("/auth/login")
    .send({ username: "olena", password: "admin-password-1" });
  expect(login.body.employee.role).toBe("admin");
});

test("another admin can be created when one exists", async () => {
  const { db, app } = await createTestApp();

  await createAdmin(db, prepared("ivan", NEW_PASSWORD, NEW_PASSWORD));

  expect(await loginStatus(app, "ivan", NEW_PASSWORD)).toBe(200);
});

test.each([
  ["an invalid username", ["x", NEW_PASSWORD, NEW_PASSWORD], /username must/],
  ["a short password", ["ivan", "short", "short"], /password must/],
  ["passwords that differ", ["ivan", NEW_PASSWORD, "typo"], /do not match/],
  ["a taken username", ["OLENA", NEW_PASSWORD, NEW_PASSWORD], /taken/],
])(
  "creating an admin with %s fails and changes nothing",
  async (_case, answers, reason) => {
    const { db, app } = await createTestApp();

    await expect(createAdmin(db, prepared(...answers))).rejects.toThrow(reason);

    expect(await loginStatus(app, "ivan", NEW_PASSWORD)).toBe(401);
    expect(await loginStatus(app, ADMIN.username, ADMIN.password)).toBe(200);
  },
);

test("setting a password replaces the old one and ends all sessions", async () => {
  const { db, app } = await createTestApp();
  const cookies = [await logIn(app, ADMIN), await logIn(app, ADMIN)];

  const message = await setEmployeePassword(
    db,
    prepared("Olena", NEW_PASSWORD, NEW_PASSWORD),
  );

  expect(message).toBe('Password of "olena" changed');
  for (const cookie of cookies) {
    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(401);
  }
  expect(await loginStatus(app, "olena", ADMIN.password)).toBe(401);
  expect(await loginStatus(app, "olena", NEW_PASSWORD)).toBe(200);
});

test("setting a password does not activate a deactivated employee", async () => {
  const { db, app } = await createTestApp();
  await createAdmin(db, prepared("ivan", ADMIN.password, ADMIN.password));
  const cookie = await logIn(app, ADMIN);
  const list = await request(app).get("/employees").set("Cookie", cookie);
  const ivan = list.body.employees.find(
    (employee: { username: string }) => employee.username === "ivan",
  );
  await request(app)
    .post(`/employees/${ivan.id}/deactivate`)
    .set("Cookie", cookie);

  await setEmployeePassword(db, prepared("ivan", NEW_PASSWORD, NEW_PASSWORD));

  expect(await loginStatus(app, "ivan", NEW_PASSWORD)).toBe(401);
});

test.each([
  ["an unknown username", ["ivan"], /No employee has this username/],
  ["a short password", ["olena", "short", "short"], /password must/],
  ["passwords that differ", ["olena", NEW_PASSWORD, "typo"], /do not match/],
])(
  "setting a password with %s fails and changes nothing",
  async (_case, answers, reason) => {
    const { db, app } = await createTestApp();
    const cookie = await logIn(app, ADMIN);

    await expect(setEmployeePassword(db, prepared(...answers))).rejects.toThrow(
      reason,
    );

    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(200);
    expect(await loginStatus(app, ADMIN.username, ADMIN.password)).toBe(200);
  },
);
