import express from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { errorHandler } from "./errors.ts";

// No real route fails unexpectedly, so this test mounts one that does.
test("an unexpected failure responds 500 without exposing its cause", async () => {
  const app = express();
  app.get("/boom", () => {
    throw new Error("secret detail");
  });
  app.use(errorHandler);

  const response = await request(app).get("/boom");

  expect(response.status).toBe(500);
  expect(response.body).toEqual({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
});
