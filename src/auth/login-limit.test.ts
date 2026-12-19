import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ADMIN, createTestApp } from "../test-support.ts";

const START = new Date("2026-03-01T08:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

function attempt(app: Express, username: string, password = "wrong") {
  return request(app).post("/auth/login").send({ username, password });
}

async function failTimes(app: Express, username: string, times: number) {
  for (let i = 0; i < times; i++) {
    expect((await attempt(app, username)).status).toBe(401);
  }
}

test.each([
  ["an existing", ADMIN.username],
  ["an unknown", "nobody"],
])(
  "after 5 failed logins %s username is refused for a minute",
  async (_case, username) => {
    const { app } = await createTestApp();
    await failTimes(app, username, 5);

    vi.setSystemTime(START + 15_000);
    const refused = await attempt(app, username, ADMIN.password);

    expect(refused.status).toBe(429);
    expect(refused.get("Retry-After")).toBe("45");
    expect(refused.body).toEqual({
      error: {
        code: "TOO_MANY_ATTEMPTS",
        message: "Too many failed logins. Try again in 45 seconds",
      },
    });
  },
);

test("the limit covers every letter case and no other username", async () => {
  const { app } = await createTestApp();
  await failTimes(app, "OLENA", 3);
  await failTimes(app, "olena", 2);

  expect((await attempt(app, "Olena")).status).toBe(429);
  expect((await attempt(app, "petro")).status).toBe(401);
});

test("after the minute login works and the count starts again", async () => {
  const { app } = await createTestApp();
  await failTimes(app, ADMIN.username, 5);

  vi.setSystemTime(START + 59_999);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(429);

  vi.setSystemTime(START + 60_000);
  await failTimes(app, ADMIN.username, 4);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);
});

test("a successful login resets the count", async () => {
  const { app } = await createTestApp();

  await failTimes(app, ADMIN.username, 4);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);
  await failTimes(app, ADMIN.username, 4);
  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);
});

test("parallel attempts cannot pass the limit", async () => {
  const { app } = await createTestApp();

  const responses = await Promise.all(
    Array.from({ length: 12 }, () => attempt(app, ADMIN.username)),
  );

  const statuses = responses.map((response) => response.status).sort();
  expect(statuses).toEqual([...Array(5).fill(401), ...Array(7).fill(429)]);
});

test("a malformed login is not counted", async () => {
  const { app } = await createTestApp();

  for (let i = 0; i < 6; i++) {
    expect((await attempt(app, ADMIN.username, "")).status).toBe(400);
  }

  expect((await attempt(app, ADMIN.username, ADMIN.password)).status).toBe(200);
});
