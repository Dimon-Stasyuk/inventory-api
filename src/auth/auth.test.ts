import request from "supertest";
import { expect, test } from "vitest";
import { createAdmin } from "../commands/create-admin.ts";
import {
  ADMIN,
  createTestApp,
  logIn,
  meStatus,
  prepared,
  sessionCookie,
  setCookieHeader,
} from "../test-support.ts";

test("an employee logs in and the session cookie identifies them", async () => {
  const { app } = await createTestApp();

  const login = await request(app).post("/auth/login").send(ADMIN);

  expect(login.status).toBe(200);
  expect(login.body).toEqual({
    employee: { id: expect.any(Number), username: "olena", role: "admin" },
  });

  const me = await request(app)
    .get("/auth/me")
    .set("Cookie", sessionCookie(login));
  expect(me.status).toBe(200);
  expect(me.body).toEqual(login.body);
});

test.each([
  ["no body", undefined],
  ["a missing username", { password: "x" }],
  ["a missing password", { username: "olena" }],
  ["an empty username", { username: "", password: "x" }],
  ["a password that is not a string", { username: "olena", password: 1 }],
  ["an array", []],
])("login with %s responds 400", async (_case, body) => {
  const { app } = await createTestApp();

  const response = await request(app).post("/auth/login").send(body);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a malformed JSON body responds 400 without repeating its content", async () => {
  const { app } = await createTestApp();

  const response = await request(app)
    .post("/auth/login")
    .type("json")
    .send('{"password": "secret');

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "VALIDATION_ERROR", message: "The request is malformed" },
  });
});

test("the session cookie is limited to this origin, HTTPS and seven days", async () => {
  const { app } = await createTestApp();

  const login = await request(app).post("/auth/login").send(ADMIN);

  const attributes = setCookieHeader(login).split("; ").slice(1);
  expect(attributes).toEqual(
    expect.arrayContaining([
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Path=/",
      "Max-Age=604800",
    ]),
  );
});

test("a username is accepted in any letter case", async () => {
  const { app } = await createTestApp();

  const login = await request(app)
    .post("/auth/login")
    .send({ ...ADMIN, username: "OLENA" });

  expect(login.status).toBe(200);
  expect(login.body.employee.username).toBe("olena");
});

test("only Latin letters are matched in any case", async () => {
  const { db, app } = await createTestApp();
  const password = "karl-password";
  await createAdmin(db, prepared("karl", password, password));

  // U+212A, the Kelvin sign, becomes a Latin "k" in Unicode lower case.
  const login = await request(app)
    .post("/auth/login")
    .send({ username: "\u212Aarl", password });

  expect(login.status).toBe(401);
});

test("a wrong password and an unknown username get the same response", async () => {
  const { app } = await createTestApp();

  const wrongPassword = await request(app)
    .post("/auth/login")
    .send({ ...ADMIN, password: "wrong" });
  const unknownUsername = await request(app)
    .post("/auth/login")
    .send({ ...ADMIN, username: "no one" });

  for (const response of [wrongPassword, unknownUsername]) {
    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Wrong username or password",
      },
    });
    expect(response.get("Set-Cookie")).toBeUndefined();
  }
});

// GET /auth/me declares no access rule: the protection is the default.
test("an endpoint with no access rule of its own requires a session", async () => {
  const { app } = await createTestApp();

  const missing = await request(app).get("/auth/me");
  const unknown = await request(app)
    .get("/auth/me")
    .set("Cookie", "session=unknown");

  for (const response of [missing, unknown]) {
    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: "UNAUTHENTICATED", message: "Sign in to continue" },
    });
  }
});

test("the session is found among other cookies", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  const response = await request(app)
    .get("/auth/me")
    .set("Cookie", `theme=dark; ${cookie}; last_session=1`);

  expect(response.status).toBe(200);
});

test("a login with a valid session cookie replaces that session", async () => {
  const { app } = await createTestApp();
  const otherDevice = await logIn(app, ADMIN);
  const old = await logIn(app, ADMIN);

  const login = await request(app)
    .post("/auth/login")
    .set("Cookie", old)
    .send(ADMIN);

  expect(await meStatus(app, sessionCookie(login))).toBe(200);
  expect(await meStatus(app, old)).toBe(401);
  expect(await meStatus(app, otherDevice)).toBe(200);
});

test("a failed login keeps the current session", async () => {
  const { app } = await createTestApp();
  const cookie = await logIn(app, ADMIN);

  const login = await request(app)
    .post("/auth/login")
    .set("Cookie", cookie)
    .send({ ...ADMIN, password: "wrong" });

  expect(login.status).toBe(401);
  expect(await meStatus(app, cookie)).toBe(200);
});
