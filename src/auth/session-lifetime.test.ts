import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ADMIN, createTestApp, logIn, meStatus } from "../test-support.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const LOGIN_TIME = new Date("2026-03-01T08:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: LOGIN_TIME });
});

afterEach(() => {
  vi.useRealTimers();
});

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

test("an employee can have several sessions at once", async () => {
  const { app } = await createTestApp();
  const computer = await logIn(app, ADMIN);

  vi.setSystemTime(LOGIN_TIME + 6 * DAY_MS);
  const tablet = await logIn(app, ADMIN);

  expect(tablet).not.toBe(computer);
  expect(await meStatus(app, computer)).toBe(200);
  expect(await meStatus(app, tablet)).toBe(200);
});

test("a successful login deletes expired sessions", async () => {
  const { app } = await createTestApp();
  const expired = await logIn(app, ADMIN);
  vi.setSystemTime(LOGIN_TIME + 1);
  const unexpired = await logIn(app, ADMIN);

  vi.setSystemTime(LOGIN_TIME + 7 * DAY_MS);
  await logIn(app, ADMIN);

  // With the clock turned back, an expired session that was only refused, and
  // not deleted, would work again.
  vi.setSystemTime(LOGIN_TIME + 1);
  expect(await meStatus(app, expired)).toBe(401);
  expect(await meStatus(app, unexpired)).toBe(200);
});
