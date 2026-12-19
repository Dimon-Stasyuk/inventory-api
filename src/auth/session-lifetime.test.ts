import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  ADMIN,
  createTestApp,
  logIn,
  sessionCookie,
  setCookie,
} from "../test-support.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const LOGIN_TIME = new Date("2026-03-01T08:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: LOGIN_TIME });
});

afterEach(() => {
  vi.useRealTimers();
});

async function meStatus(app: Express, cookie: string) {
  return (await request(app).get("/auth/me").set("Cookie", cookie)).status;
}

test("a session ends seven days after login, even when it is used", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  vi.setSystemTime(LOGIN_TIME + 6 * DAY_MS);
  expect(await meStatus(app, cookie)).toBe(200);

  vi.setSystemTime(LOGIN_TIME + 7 * DAY_MS - 1);
  expect(await meStatus(app, cookie)).toBe(200);

  vi.setSystemTime(LOGIN_TIME + 7 * DAY_MS);
  expect(await meStatus(app, cookie)).toBe(401);
});

test("a later login does not end sessions that are still valid", async () => {
  const { app } = await createTestApp();
  const computer = await logIn(app, ADMIN);

  vi.setSystemTime(LOGIN_TIME + 6 * DAY_MS);
  const tablet = await logIn(app, ADMIN);

  expect(await meStatus(app, computer)).toBe(200);
  expect(await meStatus(app, tablet)).toBe(200);
});

test("logging in again in the same browser replaces its session", async () => {
  const { app } = await createTestApp();
  const otherDevice = await logIn(app, ADMIN);
  const before = await logIn(app, ADMIN);

  const login = await request(app)
    .post("/auth/login")
    .set("Cookie", before)
    .send(ADMIN);

  expect(await meStatus(app, sessionCookie(login))).toBe(200);
  expect(await meStatus(app, before)).toBe(401);
  expect(await meStatus(app, otherDevice)).toBe(200);
});

test("a failed login keeps the current session", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  await request(app)
    .post("/auth/login")
    .set("Cookie", cookie)
    .send({ ...ADMIN, password: "wrong" });

  expect(await meStatus(app, cookie)).toBe(200);
});

test("logging out ends only the current session and clears the cookie", async () => {
  const { app } = await createTestApp();
  const computer = await logIn(app, ADMIN);
  const tablet = await logIn(app, ADMIN);

  const logout = await request(app)
    .post("/auth/logout")
    .set("Cookie", computer);

  expect(logout.status).toBe(204);
  expect(setCookie(logout)).toMatch(/^session=;.*Expires=Thu, 01 Jan 1970/);
  expect(await meStatus(app, computer)).toBe(401);
  expect(await meStatus(app, tablet)).toBe(200);
});

test("logging out without a session responds 401", async () => {
  const { app } = await createTestApp();

  const response = await request(app).post("/auth/logout");

  expect(response.status).toBe(401);
});
