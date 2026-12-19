import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { openDatabase } from "./db/client.ts";
import { ADMIN, createTestApp, logIn } from "./test-support.ts";

test("an unknown route responds 401 without a session", async () => {
  const { db } = openDatabase(":memory:");

  const response = await request(createApp(db)).get("/no-such-route");

  expect(response.status).toBe(401);
  expect(response.body).toEqual({
    error: { code: "UNAUTHENTICATED", message: "Sign in to continue" },
  });
});

test("an unknown route responds 404 with a session", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  const response = await request(app)
    .get("/no-such-route")
    .set("Cookie", cookie);

  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});
