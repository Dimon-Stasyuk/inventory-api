import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { openDatabase } from "./db/client.ts";

test("an unknown route responds 404 in the API error format", async () => {
  const { db } = openDatabase(":memory:");

  const response = await request(createApp(db)).get("/no-such-route");

  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});
