import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { ADMIN, createTestApp, logIn } from "../test-support.ts";

const STOREKEEPER = {
  username: "ivan",
  password: "storekeeper-pass",
  role: "storekeeper",
};
const APPLES = { name: "Apples", unit: "kg" };

function postProduct(app: Express, cookie: string, body?: object) {
  return request(app).post("/products").set("Cookie", cookie).send(body);
}

function getProducts(app: Express, cookie: string) {
  return request(app).get("/products").set("Cookie", cookie);
}

/** An app with a signed-in admin and a signed-in storekeeper. */
async function createAppWithBothRoles() {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await request(app).post("/employees").set("Cookie", admin).send(STOREKEEPER);
  return { app, admin, storekeeper: await logIn(app, STOREKEEPER) };
}

test("both roles create products, which get consecutive SKUs", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();

  const first = await postProduct(app, admin, APPLES);
  const second = await postProduct(app, storekeeper, {
    name: "Nails",
    unit: "pcs",
  });

  expect(first.status).toBe(201);
  expect(first.body).toEqual({
    product: {
      id: expect.any(Number),
      sku: "P-000001",
      name: "Apples",
      unit: "kg",
    },
  });
  expect(second.status).toBe(201);
  expect(second.body).toEqual({
    product: {
      id: expect.any(Number),
      sku: "P-000002",
      name: "Nails",
      unit: "pcs",
    },
  });
});

test("both roles list all products in the order they were created", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const empty = await getProducts(app, admin);
  await postProduct(app, admin, { name: "Nails", unit: "pcs" });
  await postProduct(app, admin, APPLES);

  expect(empty.status).toBe(200);
  expect(empty.body).toEqual({ products: [] });
  for (const cookie of [admin, storekeeper]) {
    const response = await getProducts(app, cookie);

    expect(response.status).toBe(200);
    // Exact objects: nothing else, such as the normalized name, is exposed.
    expect(response.body).toEqual({
      products: [
        {
          id: expect.any(Number),
          sku: "P-000001",
          name: "Nails",
          unit: "pcs",
        },
        {
          id: expect.any(Number),
          sku: "P-000002",
          name: "Apples",
          unit: "kg",
        },
      ],
    });
  }
});

test.each([
  ["outer and repeated spaces", "  Green \t  apples ", "Green apples"],
  ["200 characters", "я".repeat(200), "я".repeat(200)],
  ["200 characters and extra spaces", ` ${"x".repeat(200)} `, "x".repeat(200)],
  ["200 characters outside the BMP", "🍏".repeat(200), "🍏".repeat(200)],
])("a name with %s is accepted and cleaned", async (_case, name, cleaned) => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);

  const created = await postProduct(app, admin, { ...APPLES, name });

  expect(created.status).toBe(201);
  expect(created.body.product.name).toBe(cleaned);
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([created.body.product]);
});

test.each(["pcs", "kg", "l", "m"])("the unit %s is accepted", async (unit) => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);

  const response = await postProduct(app, admin, { ...APPLES, unit });

  expect(response.status).toBe(201);
  expect(response.body.product.unit).toBe(unit);
});

test.each([
  ["no body", undefined],
  ["a missing name", { ...APPLES, name: undefined }],
  ["a name that is not a string", { ...APPLES, name: 5 }],
  ["an empty name", { ...APPLES, name: "" }],
  ["a name of spaces only", { ...APPLES, name: " \t " }],
  ["a name of 201 characters", { ...APPLES, name: "x".repeat(201) }],
  ["a missing unit", { ...APPLES, unit: undefined }],
  ["an unknown unit", { ...APPLES, unit: "g" }],
  ["a unit in another letter case", { ...APPLES, unit: "KG" }],
  ["a unit that is not a string", { ...APPLES, unit: ["kg"] }],
])(
  "creating a product with %s responds 400 and creates nothing",
  async (_case, body) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const response = await postProduct(app, admin, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const list = await getProducts(app, admin);
    expect(list.body.products).toEqual([]);
  },
);

test.each([
  ["the same name", "Green apples", "Green apples"],
  ["another letter case", "Green apples", "GREEN Apples"],
  ["extra spaces", "Green apples", "  Green   apples "],
  [
    "another letter case in Cyrillic",
    "Зелені яблука Їжак",
    "ЗЕЛЕНІ яблука їЖАК",
  ],
])("a taken name responds 409 for %s", async (_case, taken, name) => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const created = await postProduct(app, admin, { ...APPLES, name: taken });

  const response = await postProduct(app, admin, { name, unit: "pcs" });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "PRODUCT_NAME_TAKEN",
      message: "This product name is taken",
    },
  });
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([created.body.product]);
});

test("a refused name does not use up a SKU", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  await postProduct(app, admin, APPLES);
  await postProduct(app, admin, APPLES);

  const response = await postProduct(app, admin, { ...APPLES, name: "Nails" });

  expect(response.body.product.sku).toBe("P-000002");
});

test("products without a session respond 401", async () => {
  const { app } = await createTestApp();

  const list = await request(app).get("/products");
  const create = await request(app).post("/products").send(APPLES);

  for (const response of [list, create]) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  }
});
