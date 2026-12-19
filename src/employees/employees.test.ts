import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import {
  ADMIN,
  createTestApp,
  logIn,
  meStatus,
  sessionCookie,
} from "../test-support.ts";

const STOREKEEPER = {
  username: "ivan",
  password: "storekeeper-pass",
  role: "storekeeper",
};
const NEW_PASSWORD = "a-new-password";

function postEmployee(app: Express, cookie: string, body?: object) {
  return request(app).post("/employees").set("Cookie", cookie).send(body);
}

function putPassword(
  app: Express,
  cookie: string,
  id: number | string,
  body?: object,
) {
  return request(app)
    .put(`/employees/${id}/password`)
    .set("Cookie", cookie)
    .send(body);
}

/** An app with a signed-in admin and one storekeeper, `STOREKEEPER`. */
async function createAppWithStorekeeper() {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const created = await postEmployee(app, admin, STOREKEEPER);
  return { app, admin, storekeeperId: created.body.employee.id as number };
}

test.each(["admin", "storekeeper"])(
  "an admin creates a new %s, who can sign in",
  async (role) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const created = await postEmployee(app, admin, {
      ...STOREKEEPER,
      username: "Ivan",
      role,
    });

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      employee: { id: expect.any(Number), username: "ivan", role },
    });

    const login = await request(app).post("/auth/login").send(STOREKEEPER);
    expect(login.status).toBe(200);
    expect(login.body).toEqual(created.body);
  },
);

test.each([
  ["no body", undefined],
  ["a missing username", { ...STOREKEEPER, username: undefined }],
  ["a short username", { ...STOREKEEPER, username: "iv" }],
  ["a non-Latin username", { ...STOREKEEPER, username: "іван" }],
  ["a missing password", { ...STOREKEEPER, password: undefined }],
  ["a short password", { ...STOREKEEPER, password: "x".repeat(11) }],
  ["a long password", { ...STOREKEEPER, password: "x".repeat(129) }],
  ["a missing role", { ...STOREKEEPER, role: undefined }],
  ["an unknown role", { ...STOREKEEPER, role: "manager" }],
  ["a role in another letter case", { ...STOREKEEPER, role: "Admin" }],
  ["a role that is not a string", { ...STOREKEEPER, role: ["admin"] }],
])("creating an employee with %s responds 400", async (_case, body) => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);

  const response = await postEmployee(app, admin, body);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a taken username responds 409 in any letter case", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);

  for (const username of ["olena", "OLENA"]) {
    const response = await postEmployee(app, admin, {
      ...STOREKEEPER,
      username,
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: "USERNAME_TAKEN", message: "This username is taken" },
    });
  }
});

test("an admin lists all employees with their roles", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await postEmployee(app, admin, STOREKEEPER);

  const response = await request(app).get("/employees").set("Cookie", admin);

  expect(response.status).toBe(200);
  // Exact objects: nothing else, such as a password hash, is exposed.
  expect(response.body).toEqual({
    employees: [
      { id: expect.any(Number), username: "olena", role: "admin" },
      { id: expect.any(Number), username: "ivan", role: "storekeeper" },
    ],
  });
});

test("a storekeeper is refused employee management before the input is validated", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await postEmployee(app, admin, STOREKEEPER);
  const storekeeper = await logIn(app, STOREKEEPER);

  const list = await request(app).get("/employees").set("Cookie", storekeeper);
  const valid = await postEmployee(app, storekeeper, {
    ...STOREKEEPER,
    username: "petro",
  });
  const invalid = await postEmployee(app, storekeeper, {});
  const malformed = await request(app)
    .post("/employees")
    .set("Cookie", storekeeper)
    .type("json")
    .send("{");

  const password = await putPassword(app, storekeeper, "abc", {});

  for (const response of [list, valid, invalid, malformed, password]) {
    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: "FORBIDDEN", message: "Only an admin can do this" },
    });
  }
});

// GET /auth/me declares no access rule: both roles can use it by default.
test("a storekeeper can use an endpoint with no access rule of its own", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await postEmployee(app, admin, STOREKEEPER);

  const cookie = await logIn(app, STOREKEEPER);

  expect(await meStatus(app, cookie)).toBe(200);
});

test("employee management without a session responds 401", async () => {
  const { app } = await createTestApp();

  const list = await request(app).get("/employees");
  const create = await request(app).post("/employees").send(STOREKEEPER);
  const password = await request(app)
    .put("/employees/1/password")
    .send({ password: NEW_PASSWORD });

  for (const response of [list, create, password]) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  }
});

test("an admin sets a new password, which replaces the old one", async () => {
  const { app, admin, storekeeperId } = await createAppWithStorekeeper();

  const response = await putPassword(app, admin, storekeeperId, {
    password: NEW_PASSWORD,
  });

  expect(response.status).toBe(204);
  const oldLogin = await request(app).post("/auth/login").send(STOREKEEPER);
  expect(oldLogin.status).toBe(401);
  const newLogin = await request(app)
    .post("/auth/login")
    .send({ ...STOREKEEPER, password: NEW_PASSWORD });
  expect(newLogin.status).toBe(200);
});

test("a new password ends all sessions of that employee and no others", async () => {
  const { app, admin, storekeeperId } = await createAppWithStorekeeper();
  const computer = await logIn(app, STOREKEEPER);
  const tablet = await logIn(app, STOREKEEPER);

  await putPassword(app, admin, storekeeperId, { password: NEW_PASSWORD });

  expect(await meStatus(app, computer)).toBe(401);
  expect(await meStatus(app, tablet)).toBe(401);
  expect(await meStatus(app, admin)).toBe(200);
});

test("an admin who changes their own password is signed out", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const me = await request(app).get("/auth/me").set("Cookie", admin);

  const response = await putPassword(app, admin, me.body.employee.id, {
    password: NEW_PASSWORD,
  });

  expect(response.status).toBe(204);
  expect(await meStatus(app, admin)).toBe(401);
});

test.each([
  ["no body", undefined],
  ["a missing password", {}],
  ["a short password", { password: "x".repeat(11) }],
  ["a long password", { password: "x".repeat(129) }],
  ["a password that is not a string", { password: 123456789012 }],
])(
  "setting a password with %s responds 400 and changes nothing",
  async (_case, body) => {
    const { app, admin, storekeeperId } = await createAppWithStorekeeper();
    const storekeeper = await logIn(app, STOREKEEPER);

    const response = await putPassword(app, admin, storekeeperId, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(await meStatus(app, storekeeper)).toBe(200);
    await logIn(app, STOREKEEPER);
  },
);

test.each(["999", "0", "-1", "1.5", "abc", "1e0", "9".repeat(30)])(
  "setting a password for the unknown id %s responds 404",
  async (id) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const response = await putPassword(app, admin, id, {
      password: NEW_PASSWORD,
    });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: "EMPLOYEE_NOT_FOUND",
        message: "There is no such employee",
      },
    });
    expect(await meStatus(app, admin)).toBe(200);
  },
);

test.each(["999", "abc"])(
  "an invalid password responds 400 even for the unknown id %s",
  async (id) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const response = await putPassword(app, admin, id, { password: "short" });

    expect(response.status).toBe(400);
  },
);

test("a login in progress with the old password does not outlive the change", async () => {
  const { app, admin, storekeeperId } = await createAppWithStorekeeper();

  const [change, ...logins] = await Promise.all([
    putPassword(app, admin, storekeeperId, { password: NEW_PASSWORD }),
    ...Array.from({ length: 4 }, () =>
      request(app).post("/auth/login").send(STOREKEEPER),
    ),
  ]);

  expect(change.status).toBe(204);
  for (const login of logins) {
    expect(await meStatus(app, sessionCookie(login))).toBe(401);
  }
});
