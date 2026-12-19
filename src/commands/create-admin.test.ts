import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { openDatabase } from "../db/client.ts";
import { ADMIN, createTestApp, prepared } from "../test-support.ts";
import { createAdmin } from "./create-admin.ts";

const PASSWORD = "another-password";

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
  expect(login.body.employee).toMatchObject({
    username: "olena",
    role: "admin",
  });
});

test("another admin can be created when one exists", async () => {
  const { db, app } = await createTestApp();

  await createAdmin(db, prepared("ivan", PASSWORD, PASSWORD));

  expect(await loginStatus(app, "ivan", PASSWORD)).toBe(200);
  expect(await loginStatus(app, ADMIN.username, ADMIN.password)).toBe(200);
});

test.each([
  ["the shortest", "a.1", "x".repeat(12)],
  ["the longest", `${"a".repeat(30)}_-`, "x".repeat(128)],
  // Each emoji is one character and two UTF-16 units.
  ["non-Latin", "ivan", "🔑".repeat(128)],
])(
  "an admin can have %s allowed credentials",
  async (_case, username, password) => {
    const { db, app } = await createTestApp();

    await createAdmin(db, prepared(username, password, password));

    expect(await loginStatus(app, username, password)).toBe(200);
  },
);

test.each([
  ["a short username", "iv", PASSWORD, PASSWORD, /username must/],
  ["a long username", "i".repeat(33), PASSWORD, PASSWORD, /username must/],
  ["a non-Latin username", "іван", PASSWORD, PASSWORD, /username must/],
  ["a short password", "ivan", "x".repeat(11), "x".repeat(11), /password must/],
  [
    "a long password",
    "ivan",
    "x".repeat(129),
    "x".repeat(129),
    /password must/,
  ],
  ["passwords that differ", "ivan", PASSWORD, "typo", /do not match/],
  ["a taken username", "OLENA", PASSWORD, PASSWORD, /taken/],
])(
  "creating an admin with %s fails and changes nothing",
  async (_case, username, password, repeated, reason) => {
    const { db, app } = await createTestApp();

    await expect(
      createAdmin(db, prepared(username, password, repeated)),
    ).rejects.toThrow(reason);

    expect(await loginStatus(app, username, password)).toBe(401);
    expect(await loginStatus(app, ADMIN.username, ADMIN.password)).toBe(200);
  },
);
