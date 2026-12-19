import type { Express } from "express";
import request from "supertest";
import { createApp } from "./app.ts";
import { createAdmin } from "./commands/create-admin.ts";
import type { Prompt } from "./commands/prompt.ts";
import { openDatabase } from "./db/client.ts";

export const ADMIN = { username: "olena", password: "admin-password-1" };

/** The input for creating a storekeeper, who does not exist by default. */
export const STOREKEEPER = {
  username: "ivan",
  password: "storekeeper-pass",
  role: "storekeeper",
};

/** Answers a command's questions in order instead of the keyboard. */
export function prepared(...answers: string[]): Prompt {
  const next = async () => {
    const answer = answers.shift();
    if (answer === undefined) {
      throw new Error("The command asked more questions than expected");
    }
    return answer;
  };
  return { ask: next, askHidden: next };
}

/** An app on an empty in-memory database with one admin, `ADMIN`. */
export async function createTestApp() {
  const { db } = openDatabase(":memory:");
  await createAdmin(
    db,
    prepared(ADMIN.username, ADMIN.password, ADMIN.password),
  );
  return { db, app: createApp(db) };
}

/** Logs in and returns the Cookie header for later requests. */
export async function logIn(
  app: Express,
  credentials: { username: string; password: string },
) {
  const response = await request(app).post("/auth/login").send(credentials);
  if (response.status !== 200) {
    throw new Error(`Login failed with status ${response.status}`);
  }
  return sessionCookie(response);
}

/** An app with a signed-in admin and a signed-in storekeeper. */
export async function createAppWithBothRoles() {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await request(app).post("/employees").set("Cookie", admin).send(STOREKEEPER);
  return { app, admin, storekeeper: await logIn(app, STOREKEEPER) };
}

/** The status of GET /auth/me: 200 while the session works, 401 after it ends. */
export async function meStatus(app: Express, cookie: string) {
  return (await request(app).get("/auth/me").set("Cookie", cookie)).status;
}

// The cookie is Secure and the tests use plain HTTP, so a supertest agent
// would not send it back: the tests pass it explicitly.
export function sessionCookie(response: request.Response) {
  return setCookieHeader(response).split(";")[0] ?? "";
}

export function setCookieHeader(response: request.Response) {
  return response.get("Set-Cookie")?.[0] ?? "";
}
