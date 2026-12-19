import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import {
  ADMIN,
  createTestApp,
  logIn,
  meStatus,
  setCookieHeader,
} from "../test-support.ts";

function logOut(app: Express, cookie: string) {
  return request(app).post("/auth/logout").set("Cookie", cookie);
}

test("logout ends the session and clears the cookie", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  const response = await logOut(app, cookie);

  expect(response.status).toBe(204);
  const [pair, ...attributes] = setCookieHeader(response).split("; ");
  expect(pair).toBe("session=");
  // Browsers only replace a cookie that has the same path.
  expect(attributes).toEqual(
    expect.arrayContaining([
      "Path=/",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
    ]),
  );

  const me = await request(app).get("/auth/me").set("Cookie", cookie);
  expect(me.status).toBe(401);
  expect(me.body.error.code).toBe("UNAUTHENTICATED");
});

test("logout keeps the employee's other sessions", async () => {
  const { app } = await createTestApp();
  const computer = await logIn(app, ADMIN);
  const tablet = await logIn(app, ADMIN);

  await logOut(app, computer);

  expect(await meStatus(app, computer)).toBe(401);
  expect(await meStatus(app, tablet)).toBe(200);
});

test("logout without a valid session responds 401", async () => {
  const { app } = await createTestApp();
  const ended = await logIn(app, ADMIN);
  await logOut(app, ended);

  const missing = await request(app).post("/auth/logout");
  const unknown = await logOut(app, "session=unknown");
  const repeated = await logOut(app, ended);

  for (const response of [missing, unknown, repeated]) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  }
});
