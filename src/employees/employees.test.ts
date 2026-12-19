import request from "supertest";
import { expect, test } from "vitest";
import { ADMIN, createTestApp, logIn, meStatus } from "../test-support.ts";

const STOREKEEPER = {
  username: "ivan",
  password: "storekeeper-pass",
  role: "storekeeper",
};

test.each(["admin", "storekeeper"])(
  "an admin creates a new %s, who can sign in",
  async (role) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const created = await request(app)
      .post("/employees")
      .set("Cookie", admin)
      .send({ ...STOREKEEPER, username: "Ivan", role });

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

  const response = await request(app)
    .post("/employees")
    .set("Cookie", admin)
    .send(body);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a taken username responds 409 in any letter case", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);

  for (const username of ["olena", "OLENA"]) {
    const response = await request(app)
      .post("/employees")
      .set("Cookie", admin)
      .send({ ...STOREKEEPER, username });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: "USERNAME_TAKEN", message: "This username is taken" },
    });
  }
});

test("an admin lists all employees with their roles", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await request(app).post("/employees").set("Cookie", admin).send(STOREKEEPER);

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
  await request(app).post("/employees").set("Cookie", admin).send(STOREKEEPER);
  const storekeeper = await logIn(app, STOREKEEPER);

  const list = await request(app).get("/employees").set("Cookie", storekeeper);
  const valid = await request(app)
    .post("/employees")
    .set("Cookie", storekeeper)
    .send({ ...STOREKEEPER, username: "petro" });
  const invalid = await request(app)
    .post("/employees")
    .set("Cookie", storekeeper)
    .send({});
  const malformed = await request(app)
    .post("/employees")
    .set("Cookie", storekeeper)
    .type("json")
    .send("{");

  for (const response of [list, valid, invalid, malformed]) {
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
  await request(app).post("/employees").set("Cookie", admin).send(STOREKEEPER);

  const cookie = await logIn(app, STOREKEEPER);

  expect(await meStatus(app, cookie)).toBe(200);
});

test("employee management without a session responds 401", async () => {
  const { app } = await createTestApp();

  const list = await request(app).get("/employees");
  const create = await request(app).post("/employees").send(STOREKEEPER);

  for (const response of [list, create]) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  }
});
