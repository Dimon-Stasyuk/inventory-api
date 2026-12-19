import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ADMIN, createTestApp, logIn, meStatus } from "../test-support.ts";

const SECOND_MS = 1000;
const START = new Date("2026-03-01T08:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

function attempt(app: Express, username: string, password: string) {
  return request(app).post("/auth/login").send({ username, password });
}

async function failLogins(app: Express, username: string, times: number) {
  for (let i = 0; i < times; i++) {
    const response = await attempt(app, username, "wrong");
    expect(response.status).toBe(401);
  }
}

test("after 5 failed logins even the correct password is refused", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 5);

  const response = await attempt(app, ADMIN.username, ADMIN.password);

  expect(response.status).toBe(429);
  expect(response.get("Retry-After")).toBe("60");
  expect(response.get("Set-Cookie")).toBeUndefined();
  expect(response.body).toEqual({
    error: {
      code: "TOO_MANY_ATTEMPTS",
      message: "Too many failed logins, try again later",
    },
  });
});

test("a minute after the last failure login works and the count starts again", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 5);

  vi.setSystemTime(START + 60 * SECOND_MS - 1);
  const refused = await attempt(app, ADMIN.username, ADMIN.password);
  expect(refused.status).toBe(429);
  expect(refused.get("Retry-After")).toBe("1");

  vi.setSystemTime(START + 60 * SECOND_MS);
  await failLogins(app, ADMIN.username, 4);
  const login = await attempt(app, ADMIN.username, ADMIN.password);
  expect(login.status).toBe(200);
});

test("a successful login resets the count", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 4);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);

  await failLogins(app, ADMIN.username, 4);

  const login = await attempt(app, ADMIN.username, ADMIN.password);
  expect(login.status).toBe(200);
});

test("attempts in any letter case count toward the same username", async () => {
  const { app } = await createTestApp();
  await failLogins(app, "olena", 2);
  await failLogins(app, "OLENA", 2);
  await failLogins(app, "Olena", 1);

  expect((await attempt(app, "oLENA", ADMIN.password)).status).toBe(429);
});

test("an unknown username is limited in the same way as an existing one", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 5);
  await failLogins(app, "no one", 5);

  const existing = await attempt(app, ADMIN.username, "wrong");
  const unknown = await attempt(app, "no one", "wrong");

  expect(unknown.status).toBe(429);
  expect(unknown.body).toEqual(existing.body);
  expect(unknown.get("Retry-After")).toBe(existing.get("Retry-After"));
});

test("the limit affects neither other usernames nor existing sessions", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);
  await failLogins(app, "someone", 5);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);

  await failLogins(app, ADMIN.username, 5);

  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(429);
  expect(await meStatus(app, cookie)).toBe(200);
});

test("parallel attempts cannot pass the limit", async () => {
  const { app } = await createTestApp();

  const responses = await Promise.all(
    Array.from({ length: 8 }, () => attempt(app, ADMIN.username, "wrong")),
  );

  const statuses = responses.map((response) => response.status).sort();
  expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
});

test("fewer than 5 failures are forgotten after 15 minutes", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 4);

  vi.setSystemTime(START + 15 * 60 * SECOND_MS);
  await failLogins(app, ADMIN.username, 1);

  const login = await attempt(app, ADMIN.username, ADMIN.password);
  expect(login.status).toBe(200);
});

test("old entries are removed by logins for other usernames", async () => {
  const { app } = await createTestApp();
  await failLogins(app, ADMIN.username, 5);

  vi.setSystemTime(START + 60 * SECOND_MS);
  await failLogins(app, "someone", 1);

  // With the clock turned back, an entry that only expired, and was not
  // removed, would refuse the login again.
  vi.setSystemTime(START + 1);
  const login = await attempt(app, ADMIN.username, ADMIN.password);
  expect(login.status).toBe(200);
});
