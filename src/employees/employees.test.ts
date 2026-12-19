import { once } from "node:events";
import { request as httpRequest, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { ADMIN, createTestApp, logIn } from "../test-support.ts";

const STOREKEEPER = {
  username: "petro",
  password: "storekeeper-pass",
  role: "storekeeper",
};

type Method = "get" | "post" | "put";

function client(app: Express, cookie: string) {
  return (method: Method, path: string, body?: object) =>
    request(app)[method](path).set("Cookie", cookie).send(body);
}

/** An app with an admin and a storekeeper, both signed in. */
async function setUp() {
  const { app } = await createTestApp();
  const adminCookie = await logIn(app, ADMIN);
  const asAdmin = client(app, adminCookie);
  const adminId: number = (await asAdmin("get", "/auth/me")).body.employee.id;
  const created = await asAdmin("post", "/employees", STOREKEEPER);
  const storekeeperId: number = created.body.employee.id;
  const asStorekeeper = client(app, await logIn(app, STOREKEEPER));
  return { app, asAdmin, adminId, asStorekeeper, storekeeperId };
}

function tryLogin(app: Express, username: string, password: string) {
  return request(app).post("/auth/login").send({ username, password });
}

test.each(["storekeeper", "admin"])(
  "an admin creates an active %s who can log in",
  async (role) => {
    const { app } = await createTestApp();
    const asAdmin = client(app, await logIn(app, ADMIN));

    const created = await asAdmin("post", "/employees", {
      username: "Ivan.K",
      password: "ivan-password",
      role,
    });

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      employee: {
        id: expect.any(Number),
        username: "ivan.k",
        role,
        active: true,
      },
    });
    const login = await tryLogin(app, "ivan.k", "ivan-password");
    expect(login.body.employee.role).toBe(role);
  },
);

test.each([
  ["a short username", { username: "ab" }],
  ["a long username", { username: "a".repeat(33) }],
  ["a username with other characters", { username: "петро" }],
  ["a username that is not a string", { username: 12345 }],
  ["a short password", { password: "a".repeat(11) }],
  ["a long password", { password: "a".repeat(129) }],
  ["a missing password", { password: undefined }],
  ["an unknown role", { role: "owner" }],
  ["a missing role", { role: undefined }],
])("creating an employee with %s responds 400", async (_case, change) => {
  const { app } = await createTestApp();
  const asAdmin = client(app, await logIn(app, ADMIN));

  const response = await asAdmin("post", "/employees", {
    ...STOREKEEPER,
    ...change,
  });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test.each([
  ["shortest", "a.1", "a".repeat(12)],
  ["longest", `${"a".repeat(30)}_-`, "a".repeat(128)],
])(
  "the %s username and password are accepted",
  async (_case, username, password) => {
    const { app } = await createTestApp();
    const asAdmin = client(app, await logIn(app, ADMIN));

    const response = await asAdmin("post", "/employees", {
      username,
      password,
      role: "storekeeper",
    });

    expect(response.status).toBe(201);
  },
);

test("a username is taken in any letter case, even when deactivated", async () => {
  const { asAdmin, storekeeperId } = await setUp();
  await asAdmin("post", `/employees/${storekeeperId}/deactivate`);

  const response = await asAdmin("post", "/employees", {
    ...STOREKEEPER,
    username: "PETRO",
  });

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("USERNAME_TAKEN");
});

test("an admin lists all employees with their role and status", async () => {
  const { asAdmin, adminId, storekeeperId } = await setUp();
  await asAdmin("post", `/employees/${storekeeperId}/deactivate`);

  const response = await asAdmin("get", "/employees");

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    employees: [
      { id: adminId, username: "olena", role: "admin", active: true },
      {
        id: storekeeperId,
        username: "petro",
        role: "storekeeper",
        active: false,
      },
    ],
  });
});

test("a new password replaces the old one and ends the employee's sessions", async () => {
  const { app, asAdmin, asStorekeeper, storekeeperId } = await setUp();

  const response = await asAdmin(
    "put",
    `/employees/${storekeeperId}/password`,
    {
      password: "another-password",
    },
  );

  expect(response.status).toBe(204);
  expect((await asStorekeeper("get", "/auth/me")).status).toBe(401);
  expect((await asAdmin("get", "/auth/me")).status).toBe(200);
  expect((await tryLogin(app, "petro", STOREKEEPER.password)).status).toBe(401);
  expect((await tryLogin(app, "petro", "another-password")).status).toBe(200);
});

test("an admin who changes their own password is signed out", async () => {
  const { asAdmin, adminId } = await setUp();

  const response = await asAdmin("put", `/employees/${adminId}/password`, {
    password: "another-password",
  });

  expect(response.status).toBe(204);
  expect((await asAdmin("get", "/auth/me")).status).toBe(401);
});

test("a new password that breaks the rules changes nothing", async () => {
  const { asAdmin, asStorekeeper, storekeeperId } = await setUp();

  const response = await asAdmin(
    "put",
    `/employees/${storekeeperId}/password`,
    {
      password: "short",
    },
  );

  expect(response.status).toBe(400);
  expect((await asStorekeeper("get", "/auth/me")).status).toBe(200);
});

test("a deactivated employee loses access until they are activated", async () => {
  const { app, asAdmin, asStorekeeper, storekeeperId } = await setUp();
  const employee = {
    id: storekeeperId,
    username: "petro",
    role: "storekeeper",
  };

  // The second call changes nothing and succeeds.
  for (let i = 0; i < 2; i++) {
    const response = await asAdmin(
      "post",
      `/employees/${storekeeperId}/deactivate`,
    );
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ employee: { ...employee, active: false } });
  }
  expect((await asStorekeeper("get", "/auth/me")).status).toBe(401);
  const refused = await tryLogin(app, "petro", STOREKEEPER.password);
  expect(refused.status).toBe(401);
  expect(refused.body.error).toEqual({
    code: "INVALID_CREDENTIALS",
    message: "Wrong username or password",
  });

  for (let i = 0; i < 2; i++) {
    const response = await asAdmin(
      "post",
      `/employees/${storekeeperId}/activate`,
    );
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ employee: { ...employee, active: true } });
  }
  // The old session does not come back.
  expect((await asStorekeeper("get", "/auth/me")).status).toBe(401);
  expect((await tryLogin(app, "petro", STOREKEEPER.password)).status).toBe(200);
});

test("an admin cannot deactivate themselves", async () => {
  const { asAdmin, adminId } = await setUp();

  const response = await asAdmin("post", `/employees/${adminId}/deactivate`);

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("CANNOT_DEACTIVATE_SELF");
  expect((await asAdmin("get", "/auth/me")).status).toBe(200);
});

test.each(["999", "abc", "1.5"])("employee id %s is not found", async (id) => {
  const { app } = await createTestApp();
  const asAdmin = client(app, await logIn(app, ADMIN));

  const responses = [
    await asAdmin("put", `/employees/${id}/password`, {
      password: "another-password",
    }),
    await asAdmin("post", `/employees/${id}/deactivate`),
    await asAdmin("post", `/employees/${id}/activate`),
  ];

  for (const response of responses) {
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("EMPLOYEE_NOT_FOUND");
  }
});

test.each<[Method, string]>([
  ["get", "/employees"],
  ["post", "/employees"],
  ["put", "/employees/1/password"],
  ["post", "/employees/1/deactivate"],
  ["post", "/employees/1/activate"],
])(
  "a storekeeper is refused %s %s and stays signed in",
  async (method, path) => {
    const { asStorekeeper } = await setUp();

    // The body is not valid: the role is checked before the input.
    const response = await asStorekeeper(method, path, {});

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect((await asStorekeeper("get", "/auth/me")).status).toBe(200);
  },
);

test("a storekeeper's malformed JSON is refused by role", async () => {
  const { asStorekeeper } = await setUp();

  const response = await asStorekeeper("post", "/employees")
    .type("json")
    .send("{oops");

  expect(response.status).toBe(403);
});

test.each([
  ["POST", "/employees", "ivan"],
  ["PUT", "/employees/1/password", ADMIN.username],
])(
  "an admin deactivated during %s %s cannot finish it",
  async (method, path, username) => {
    const { app } = await createTestApp();
    const asAdmin = client(app, await logIn(app, ADMIN));
    const leaving = { username: "maria", password: "maria-password" };
    const created = await asAdmin("post", "/employees", {
      ...leaving,
      role: "admin",
    });
    const cookie = await logIn(app, leaving);
    const body = JSON.stringify({
      username: "ivan",
      password: "another-password",
      role: "admin",
    });

    const server = app.listen(0);
    try {
      await once(server, "listening");
      const pending = httpRequest({
        port: (server.address() as AddressInfo).port,
        method,
        path,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          Expect: "100-continue",
        },
      });
      const responded = once(pending, "response");
      pending.flushHeaders();
      // The server has checked the session and waits for the body.
      await once(pending, "continue");
      await asAdmin(
        "post",
        `/employees/${created.body.employee.id}/deactivate`,
      );
      pending.end(body);

      const [response] = (await responded) as [IncomingMessage];
      response.resume();
      expect(response.statusCode).toBe(401);
    } finally {
      server.close();
    }
    expect((await tryLogin(app, username, "another-password")).status).toBe(
      401,
    );
  },
);
