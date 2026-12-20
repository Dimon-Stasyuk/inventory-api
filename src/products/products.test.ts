import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import {
  ADMIN,
  createAppWithBothRoles,
  createTestApp,
  logIn,
} from "../test-support.ts";

const APPLES = { name: "Apples", unit: "kg" };

function postProduct(app: Express, cookie: string, body?: object) {
  return request(app).post("/products").set("Cookie", cookie).send(body);
}

function patchProduct(
  app: Express,
  cookie: string,
  id: number | string,
  body?: object,
) {
  return request(app).patch(`/products/${id}`).set("Cookie", cookie).send(body);
}

function postMovement(
  app: Express,
  cookie: string,
  id: number,
  type: "receipts" | "withdrawals",
  body: object,
) {
  return request(app)
    .post(`/products/${id}/${type}`)
    .set("Cookie", cookie)
    .send(body);
}

function setProductStatus(
  app: Express,
  cookie: string,
  id: number | string,
  action: "deactivate" | "activate",
) {
  return request(app).post(`/products/${id}/${action}`).set("Cookie", cookie);
}

function getProducts(app: Express, cookie: string) {
  return request(app).get("/products").set("Cookie", cookie);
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
      stock: 0,
      active: true,
    },
  });
  expect(second.status).toBe(201);
  expect(second.body).toEqual({
    product: {
      id: expect.any(Number),
      sku: "P-000002",
      name: "Nails",
      unit: "pcs",
      stock: 0,
      active: true,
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
          stock: 0,
          active: true,
        },
        {
          id: expect.any(Number),
          sku: "P-000002",
          name: "Apples",
          unit: "kg",
          stock: 0,
          active: true,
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

test.each([
  ["the name", { name: "  Green  apples " }, { name: "Green apples" }],
  ["the unit", { unit: "pcs" }, { unit: "pcs" }],
  ["both", { name: "Nails", unit: "pcs" }, { name: "Nails", unit: "pcs" }],
])("an admin changes %s and nothing else", async (_case, body, changed) => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  const other = await postProduct(app, admin, { name: "Milk", unit: "l" });

  const response = await patchProduct(app, admin, product.id, body);

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ product: { ...product, ...changed } });
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([
    response.body.product,
    other.body.product,
  ]);
});

test("a SKU that is sent is ignored", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;

  const response = await patchProduct(app, admin, product.id, {
    name: "Pears",
    sku: "P-000099",
  });

  expect(response.status).toBe(200);
  expect(response.body.product).toEqual({ ...product, name: "Pears" });
});

test.each([
  ["no body", undefined],
  ["neither field", { sku: "P-000099" }],
  ["an empty name", { name: " ", unit: "pcs" }],
  ["a null name", { name: null, unit: "pcs" }],
  ["a name of 201 characters", { name: "x".repeat(201) }],
  ["an unknown unit", { name: "Pears", unit: "g" }],
  ["a null unit", { name: "Pears", unit: null }],
])(
  "editing a product with %s responds 400 and changes nothing",
  async (_case, body) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);
    const { product } = (await postProduct(app, admin, APPLES)).body;

    const response = await patchProduct(app, admin, product.id, body);
    const unknown = await patchProduct(app, admin, 999, body);

    for (const { status, body } of [response, unknown]) {
      expect(status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
    const list = await getProducts(app, admin);
    expect(list.body.products).toEqual([product]);
  },
);

test.each([
  ["valid input", { name: "Pears" }],
  ["invalid input", { name: "" }],
])(
  "a storekeeper who edits a product with %s gets 403",
  async (_case, body) => {
    const { app, admin, storekeeper } = await createAppWithBothRoles();
    const { product } = (await postProduct(app, admin, APPLES)).body;

    const response = await patchProduct(app, storekeeper, product.id, body);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    const list = await getProducts(app, admin);
    expect(list.body.products).toEqual([product]);
  },
);

test.each(["999", "abc", "0"])(
  "editing the unknown product %s responds 404",
  async (id) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    const response = await patchProduct(app, admin, id, { name: "Pears" });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
  },
);

test.each([
  ["the same name", "Зелені яблука"],
  ["another letter case and extra spaces", " ЗЕЛЕНІ  яблука "],
])(
  "renaming to a name that another product has responds 409 for %s",
  async (_case, name) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);
    await postProduct(app, admin, { name: "Зелені яблука", unit: "kg" });
    const { product } = (await postProduct(app, admin, APPLES)).body;
    const before = await getProducts(app, admin);

    // With a valid new unit, which must not be saved either.
    const response = await patchProduct(app, admin, product.id, {
      name,
      unit: "pcs",
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: "PRODUCT_NAME_TAKEN",
        message: "This product name is taken",
      },
    });
    const after = await getProducts(app, admin);
    expect(after.body).toEqual(before.body);
  },
);

test.each(["Зелені яблука", "ЗЕЛЕНІ Яблука"])(
  "a product's own name can be sent as %s",
  async (name) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);
    const created = await postProduct(app, admin, {
      name: "Зелені яблука",
      unit: "kg",
    });
    const { product } = created.body;

    const response = await patchProduct(app, admin, product.id, { name });

    expect(response.status).toBe(200);
    expect(response.body.product).toEqual({ ...product, name });
  },
);

test("renaming a product frees its old name and takes the new one", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;

  await patchProduct(app, admin, product.id, { name: "Pears" });

  const taken = await postProduct(app, admin, { ...APPLES, name: "PEARS" });
  expect(taken.status).toBe(409);
  const freed = await postProduct(app, admin, APPLES);
  expect(freed.status).toBe(201);
});

test("the unit of a product with movements is locked, even with no stock", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await postMovement(app, admin, product.id, "receipts", { quantity: 5 });
  await postMovement(app, admin, product.id, "withdrawals", {
    quantity: 5,
    reason: "sale",
  });

  const response = await patchProduct(app, admin, product.id, {
    name: "Pears",
    unit: "pcs",
  });

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("UNIT_LOCKED");
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([product]);
});

test("a product with movements is renamed, also with its current unit", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await postMovement(app, admin, product.id, "receipts", { quantity: 2.5 });

  const renamed = await patchProduct(app, admin, product.id, { name: "Pears" });
  const withUnit = await patchProduct(app, admin, product.id, {
    name: "Plums",
    unit: "kg",
  });

  expect(renamed.status).toBe(200);
  expect(renamed.body.product).toEqual({
    ...product,
    name: "Pears",
    stock: 2.5,
  });
  expect(withUnit.status).toBe(200);
  expect(withUnit.body.product).toEqual({
    ...product,
    name: "Plums",
    stock: 2.5,
  });
});

test("movements of another product do not lock the unit", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  const other = await postProduct(app, admin, { name: "Milk", unit: "l" });
  await postMovement(app, admin, other.body.product.id, "receipts", {
    quantity: 5,
  });

  const response = await patchProduct(app, admin, product.id, { unit: "pcs" });

  expect(response.status).toBe(200);
  expect(response.body.product.unit).toBe("pcs");
});

test("products without a session respond 401", async () => {
  const { app } = await createTestApp();

  const list = await request(app).get("/products");
  const create = await request(app).post("/products").send(APPLES);
  const edit = await request(app).patch("/products/1").send(APPLES);
  const deactivate = await request(app).post("/products/1/deactivate");
  const activate = await request(app).post("/products/1/activate");

  for (const response of [list, create, edit, deactivate, activate]) {
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  }
});

test("an admin deactivates a product, which stays in the list", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const apples = await postProduct(app, admin, APPLES);
  const nails = await postProduct(app, admin, { name: "Nails", unit: "pcs" });
  const { product } = apples.body;

  const response = await setProductStatus(app, admin, product.id, "deactivate");

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ product: { ...product, active: false } });
  const list = await getProducts(app, storekeeper);
  expect(list.body.products).toEqual([
    { ...product, active: false },
    nails.body.product,
  ]);
});

test("deactivating a product with stock responds 409 and changes nothing", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await postMovement(app, admin, product.id, "receipts", { quantity: 0.001 });

  const response = await setProductStatus(app, admin, product.id, "deactivate");

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("PRODUCT_HAS_STOCK");
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([{ ...product, stock: 0.001 }]);
});

test("an admin activates a deactivated product", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await setProductStatus(app, admin, product.id, "deactivate");

  const response = await setProductStatus(app, admin, product.id, "activate");

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ product });
  const list = await getProducts(app, admin);
  expect(list.body.products).toEqual([product]);
});

test("deactivating a deactivated product or activating an active one changes nothing", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await postMovement(app, admin, product.id, "receipts", { quantity: 5 });

  const activated = await setProductStatus(app, admin, product.id, "activate");
  await postMovement(app, admin, product.id, "withdrawals", {
    quantity: 5,
    reason: "sale",
  });
  await setProductStatus(app, admin, product.id, "deactivate");
  const deactivated = await setProductStatus(
    app,
    admin,
    product.id,
    "deactivate",
  );

  expect(activated.status).toBe(200);
  expect(activated.body.product).toEqual({ ...product, stock: 5 });
  expect(deactivated.status).toBe(200);
  expect(deactivated.body.product).toEqual({ ...product, active: false });
});

test("a deactivated product can be renamed and stays deactivated", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  await setProductStatus(app, admin, product.id, "deactivate");

  const response = await patchProduct(app, admin, product.id, {
    name: "Pears",
  });

  expect(response.status).toBe(200);
  expect(response.body.product).toEqual({
    ...product,
    name: "Pears",
    active: false,
  });
});

test("the name of a deactivated product stays taken", async () => {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const { product } = (await postProduct(app, admin, APPLES)).body;
  const nails = await postProduct(app, admin, { name: "Nails", unit: "pcs" });
  await setProductStatus(app, admin, product.id, "deactivate");

  const created = await postProduct(app, admin, APPLES);
  const renamed = await patchProduct(app, admin, nails.body.product.id, {
    name: "Apples",
  });

  for (const response of [created, renamed]) {
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PRODUCT_NAME_TAKEN");
  }
});

test.each(["deactivate", "activate"] as const)(
  "a storekeeper's request to %s a product responds 403 and changes nothing",
  async (action) => {
    const { app, admin, storekeeper } = await createAppWithBothRoles();
    const { product } = (await postProduct(app, admin, APPLES)).body;
    if (action === "activate") {
      await setProductStatus(app, admin, product.id, "deactivate");
    }
    const before = await getProducts(app, admin);

    const known = await setProductStatus(app, storekeeper, product.id, action);
    const unknown = await setProductStatus(app, storekeeper, 999, action);

    for (const response of [known, unknown]) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("FORBIDDEN");
    }
    const after = await getProducts(app, admin);
    expect(after.body).toEqual(before.body);
  },
);

test.each(["999", "abc", "0"])(
  "deactivating or activating the unknown product %s responds 404",
  async (id) => {
    const { app } = await createTestApp();
    const admin = await logIn(app, ADMIN);

    for (const action of ["deactivate", "activate"] as const) {
      const response = await setProductStatus(app, admin, id, action);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
    }
  },
);
