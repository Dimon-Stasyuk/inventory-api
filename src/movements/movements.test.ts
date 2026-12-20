import type { Express } from "express";
import request from "supertest";
import { expect, test } from "vitest";
import {
  ADMIN,
  createAppWithBothRoles,
  createTestApp,
  logIn,
  STOREKEEPER,
} from "../test-support.ts";

function postReceipt(
  app: Express,
  cookie: string,
  productId: number | string,
  body?: object,
) {
  return request(app)
    .post(`/products/${productId}/receipts`)
    .set("Cookie", cookie)
    .send(body);
}

function postWithdrawal(
  app: Express,
  cookie: string,
  productId: number | string,
  body?: object,
) {
  return request(app)
    .post(`/products/${productId}/withdrawals`)
    .set("Cookie", cookie)
    .send(body);
}

function postAdjustment(
  app: Express,
  cookie: string,
  productId: number | string,
  body?: object,
) {
  return request(app)
    .post(`/products/${productId}/adjustments`)
    .set("Cookie", cookie)
    .send(body);
}

function putQuantity(
  app: Express,
  cookie: string,
  productId: number | string,
  movementId: number | string,
  body?: object,
) {
  return request(app)
    .put(`/products/${productId}/movements/${movementId}/quantity`)
    .set("Cookie", cookie)
    .send(body);
}

function setProductStatus(
  app: Express,
  cookie: string,
  productId: number,
  action: "deactivate" | "activate",
) {
  return request(app)
    .post(`/products/${productId}/${action}`)
    .set("Cookie", cookie);
}

/** `query` is the part of the URL after the question mark. */
function getMovements(
  app: Express,
  cookie: string,
  productId: number | string,
  query = "",
) {
  return request(app)
    .get(`/products/${productId}/movements?${query}`)
    .set("Cookie", cookie);
}

/** Creates a product and returns its id. */
async function createProduct(
  app: Express,
  cookie: string,
  input: { name: string; unit: string },
): Promise<number> {
  const response = await request(app)
    .post("/products")
    .set("Cookie", cookie)
    .send(input);
  return response.body.product.id;
}

/** The stock of every product in the list, by product name. */
async function getStocks(app: Express, cookie: string) {
  const response = await request(app).get("/products").set("Cookie", cookie);
  return Object.fromEntries(
    response.body.products.map((product: { name: string; stock: number }) => [
      product.name,
      product.stock,
    ]),
  );
}

/** An app with a signed-in admin and one product without movements. */
async function createAppWithProduct(unit: string) {
  const { app } = await createTestApp();
  const admin = await logIn(app, ADMIN);
  const productId = await createProduct(app, admin, { name: "Apples", unit });
  return { app, admin, productId };
}

/**
 * An app with a deactivated product that has a receipt and a withdrawal of 5.
 * `movements` is its history.
 */
async function createAppWithDeactivatedProduct() {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const receipt = await postReceipt(app, admin, productId, { quantity: 5 });
  const withdrawal = await postWithdrawal(app, admin, productId, {
    quantity: 5,
    reason: "sale",
  });
  const response = await setProductStatus(app, admin, productId, "deactivate");
  if (response.status !== 200) {
    throw new Error(`Deactivation failed with status ${response.status}`);
  }
  const movements = [withdrawal.body.movement, receipt.body.movement];
  return { app, admin, productId, movements };
}

test("both roles record receipts, which add up to the stock", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });

  const before = Date.now();
  const first = await postReceipt(app, admin, productId, { quantity: 10 });
  const second = await postReceipt(app, storekeeper, productId, {
    quantity: 2.5,
    comment: "Delivered on Friday",
  });
  const after = Date.now();

  expect(first.status).toBe(201);
  expect(first.body).toEqual({
    movement: {
      id: expect.any(Number),
      type: "receipt",
      quantity: 10,
      reason: null,
      comment: null,
      employee: { id: expect.any(Number), username: ADMIN.username },
      createdAt: expect.any(String),
      changes: [],
    },
    stock: 10,
  });
  expect(second.status).toBe(201);
  expect(second.body).toEqual({
    movement: {
      id: expect.any(Number),
      type: "receipt",
      quantity: 2.5,
      reason: null,
      comment: "Delivered on Friday",
      employee: { id: expect.any(Number), username: STOREKEEPER.username },
      createdAt: expect.any(String),
      changes: [],
    },
    stock: 12.5,
  });
  const { createdAt } = second.body.movement;
  expect(new Date(createdAt).toISOString()).toBe(createdAt);
  expect(Date.parse(createdAt)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(createdAt)).toBeLessThanOrEqual(after);
  expect(await getStocks(app, admin)).toEqual({ Apples: 12.5 });
});

test("a receipt changes the stock of its own product only", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  await createProduct(app, admin, { name: "Rope", unit: "m" });
  await postReceipt(app, admin, productId, { quantity: 5 });

  const response = await postReceipt(app, admin, nailsId, { quantity: 300 });

  expect(response.body.stock).toBe(300);
  expect(await getStocks(app, admin)).toEqual({
    Apples: 5,
    Nails: 300,
    Rope: 0,
  });
});

test("receipts of 0.1 and 0.2 give a stock of exactly 0.3", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 0.1 });

  const response = await postReceipt(app, admin, productId, { quantity: 0.2 });

  expect(response.body.stock).toBe(0.3);
  expect(await getStocks(app, admin)).toEqual({ Apples: 0.3 });
});

test.each([
  ["pcs", 1],
  ["pcs", 1_000_000],
  ["kg", 0.001],
  ["kg", 1.005],
  ["l", 4.35],
  ["m", 999_999.999],
  ["kg", 1_000_000],
])("a receipt in %s accepts the quantity %d", async (unit, quantity) => {
  const { app, admin, productId } = await createAppWithProduct(unit);

  const response = await postReceipt(app, admin, productId, { quantity });

  expect(response.status).toBe(201);
  expect(response.body.movement.quantity).toBe(quantity);
  expect(response.body.stock).toBe(quantity);
});

test.each([
  ["no body", "kg", undefined],
  ["a missing quantity", "kg", { comment: "Late" }],
  ["a quantity that is a string", "kg", { quantity: "5" }],
  ["a quantity that is null", "kg", { quantity: null }],
  ["a quantity of 0", "kg", { quantity: 0 }],
  ["a negative quantity", "kg", { quantity: -1 }],
  ["a quantity over 1,000,000", "kg", { quantity: 1_000_000.001 }],
  ["4 decimal places in kg", "kg", { quantity: 1.0005 }],
  ["4 decimal places in l", "l", { quantity: 0.0001 }],
  ["4 decimal places in m", "m", { quantity: 999_999.9999 }],
  ["a fraction of a piece", "pcs", { quantity: 1.5 }],
  ["a comment that is not a string", "kg", { quantity: 1, comment: 5 }],
  [
    "a comment of 501 characters",
    "kg",
    { quantity: 1, comment: "x".repeat(501) },
  ],
])(
  "a receipt with %s responds 400 and leaves the stock unchanged",
  async (_case, unit, body) => {
    const { app, admin, productId } = await createAppWithProduct(unit);
    await postReceipt(app, admin, productId, { quantity: 7 });

    const response = await postReceipt(app, admin, productId, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(await getStocks(app, admin)).toEqual({ Apples: 7 });
  },
);

test.each([
  ["an empty one", "", null],
  ["one of spaces only", " \n ", null],
  ["null", null, null],
  ["outer spaces", "  Two boxes ", "Two boxes"],
  ["500 characters", "я".repeat(500), "я".repeat(500)],
  ["500 characters outside the BMP", "🍏".repeat(500), "🍏".repeat(500)],
])("a comment can be %s", async (_case, comment, returned) => {
  const { app, admin, productId } = await createAppWithProduct("kg");

  const response = await postReceipt(app, admin, productId, {
    quantity: 1,
    comment,
  });

  expect(response.status).toBe(201);
  expect(response.body.movement.comment).toBe(returned);
});

test.each(["999", "0", "abc", "1.5"])(
  "a receipt for the unknown product %s responds 404",
  async (id) => {
    const { app, admin } = await createAppWithProduct("kg");

    const response = await postReceipt(app, admin, id, { quantity: 1 });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
    expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
  },
);

test("invalid input is reported before an unknown product", async () => {
  const { app, admin } = await createAppWithProduct("kg");

  const response = await postReceipt(app, admin, "abc", { quantity: 0 });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a fraction for an unknown product responds 404, as its unit is unknown", async () => {
  const { app, admin } = await createAppWithProduct("pcs");

  const response = await postReceipt(app, admin, 999, { quantity: 1.5 });

  expect(response.status).toBe(404);
  expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
});

test("a receipt without a session responds 401", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");

  const response = await postReceipt(app, "", productId, { quantity: 1 });

  expect(response.status).toBe(401);
  expect(response.body.error.code).toBe("UNAUTHENTICATED");
  expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
});

test("both roles see the movements of one product, newest first", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const applesId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  const first = await postReceipt(app, admin, applesId, { quantity: 10 });
  await postReceipt(app, admin, nailsId, { quantity: 300 });
  const second = await postReceipt(app, storekeeper, applesId, {
    quantity: 2.5,
    comment: "Delivered on Friday",
  });

  for (const cookie of [admin, storekeeper]) {
    const response = await getMovements(app, cookie, applesId);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      movements: [second.body.movement, first.body.movement],
    });
  }

  const olderPage = await getMovements(
    app,
    admin,
    applesId,
    `before=${second.body.movement.id}`,
  );
  expect(olderPage.body).toEqual({ movements: [first.body.movement] });
});

test("a product without movements has an empty history", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");

  const response = await getMovements(app, admin, productId);

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ movements: [] });
});

test.each(["999", "0", "abc", "1.5"])(
  "the history of the unknown product %s responds 404",
  async (id) => {
    const { app, admin } = await createAppWithProduct("kg");

    const response = await getMovements(app, admin, id);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
  },
);

test.each([
  [50, 0],
  [51, 1],
])(
  "a history of %d movements has %d on the second page",
  async (count, onSecondPage) => {
    const { app, admin, productId } = await createAppWithProduct("pcs");
    for (let quantity = 1; quantity <= count; quantity++) {
      await postReceipt(app, admin, productId, { quantity });
    }

    const firstPage = await getMovements(app, admin, productId);
    const oldest = firstPage.body.movements.at(-1);
    const secondPage = await getMovements(
      app,
      admin,
      productId,
      `before=${oldest.id}`,
    );

    expect(firstPage.body.movements).toHaveLength(50);
    expect(firstPage.body.movements[0].quantity).toBe(count);
    expect(oldest.quantity).toBe(onSecondPage + 1);
    expect(secondPage.status).toBe(200);
    expect(
      secondPage.body.movements.map(
        (movement: { quantity: number }) => movement.quantity,
      ),
    ).toEqual(onSecondPage === 0 ? [] : [1]);
  },
);

test.each([
  ["an empty value", "before="],
  ["0", "before=0"],
  ["a negative number", "before=-1"],
  ["a fraction", "before=1.5"],
  ["text", "before=abc"],
  ["two values", "before=1&before=2"],
])("a history before %s responds 400", async (_case, query) => {
  const { app, admin, productId } = await createAppWithProduct("kg");

  const response = await getMovements(app, admin, productId, query);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("an invalid before is reported before an unknown product", async () => {
  const { app, admin } = await createAppWithProduct("kg");

  const response = await getMovements(app, admin, "abc", "before=abc");

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a movement keeps its author after that employee is deactivated", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });
  const receipt = await postReceipt(app, storekeeper, productId, {
    quantity: 1,
  });
  const author = receipt.body.movement.employee;
  const deactivation = await request(app)
    .post(`/employees/${author.id}/deactivate`)
    .set("Cookie", admin);

  const response = await getMovements(app, admin, productId);

  expect(deactivation.body.employee.active).toBe(false);
  expect(response.body.movements[0].employee).toEqual({
    id: author.id,
    username: STOREKEEPER.username,
  });
});

test("both roles record withdrawals, which reduce the stock", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });
  await postReceipt(app, admin, productId, { quantity: 10 });

  const first = await postWithdrawal(app, admin, productId, {
    quantity: 2.5,
    reason: "sale",
  });
  const second = await postWithdrawal(app, storekeeper, productId, {
    quantity: 1,
    reason: "damage",
    comment: " Fell off the shelf ",
  });

  expect(first.status).toBe(201);
  expect(first.body).toEqual({
    movement: {
      id: expect.any(Number),
      type: "withdrawal",
      quantity: 2.5,
      reason: "sale",
      comment: null,
      employee: { id: expect.any(Number), username: ADMIN.username },
      createdAt: expect.any(String),
      changes: [],
    },
    stock: 7.5,
  });
  expect(second.status).toBe(201);
  expect(second.body).toEqual({
    movement: {
      id: expect.any(Number),
      type: "withdrawal",
      quantity: 1,
      reason: "damage",
      comment: "Fell off the shelf",
      employee: { id: expect.any(Number), username: STOREKEEPER.username },
      createdAt: expect.any(String),
      changes: [],
    },
    stock: 6.5,
  });
  expect(await getStocks(app, admin)).toEqual({ Apples: 6.5 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements.slice(0, 2)).toEqual([
    second.body.movement,
    first.body.movement,
  ]);
});

test.each(["sale", "damage", "loss", "other"])(
  "a withdrawal accepts the reason %s",
  async (reason) => {
    const { app, admin, productId } = await createAppWithProduct("kg");
    await postReceipt(app, admin, productId, { quantity: 1 });

    const response = await postWithdrawal(app, admin, productId, {
      quantity: 1,
      reason,
    });

    expect(response.status).toBe(201);
    expect(response.body.movement.reason).toBe(reason);
  },
);

test.each([
  ["no body", "kg", undefined],
  ["a missing reason", "kg", { quantity: 1 }],
  ["a reason that is null", "kg", { quantity: 1, reason: null }],
  ["an empty reason", "kg", { quantity: 1, reason: "" }],
  ["an unknown reason", "kg", { quantity: 1, reason: "gift" }],
  ["a reason in upper case", "kg", { quantity: 1, reason: "SALE" }],
  ["a reason in a list", "kg", { quantity: 1, reason: ["sale"] }],
  ["a missing quantity", "kg", { reason: "sale" }],
  ["a quantity that is a string", "kg", { quantity: "5", reason: "sale" }],
  ["a quantity of 0", "kg", { quantity: 0, reason: "sale" }],
  [
    "a comment that is not a string",
    "kg",
    { quantity: 1, reason: "sale", comment: 5 },
  ],
  ["a negative quantity", "kg", { quantity: -1, reason: "sale" }],
  [
    "a quantity over 1,000,000",
    "kg",
    { quantity: 1_000_000.001, reason: "sale" },
  ],
  ["4 decimal places", "kg", { quantity: 1.0005, reason: "sale" }],
  ["a fraction of a piece", "pcs", { quantity: 1.5, reason: "sale" }],
  [
    "a comment of 501 characters",
    "kg",
    { quantity: 1, reason: "sale", comment: "x".repeat(501) },
  ],
])(
  "a withdrawal with %s responds 400 and records nothing",
  async (_case, unit, body) => {
    const { app, admin, productId } = await createAppWithProduct(unit);
    const receipt = await postReceipt(app, admin, productId, { quantity: 7 });

    const response = await postWithdrawal(app, admin, productId, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(await getStocks(app, admin)).toEqual({ Apples: 7 });
    const history = await getMovements(app, admin, productId);
    expect(history.body.movements).toEqual([receipt.body.movement]);
  },
);

test.each([
  ["an empty", ""],
  ["a blank", " \n "],
  ["a null", null],
])("%s comment on a withdrawal counts as absent", async (_case, comment) => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 1 });

  const response = await postWithdrawal(app, admin, productId, {
    quantity: 1,
    reason: "sale",
    comment,
  });

  expect(response.status).toBe(201);
  expect(response.body.movement.comment).toBeNull();
});

test("withdrawing the whole stock leaves exactly 0", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 0.1 });
  await postReceipt(app, admin, productId, { quantity: 0.2 });

  const response = await postWithdrawal(app, admin, productId, {
    quantity: 0.3,
    reason: "sale",
  });

  expect(response.status).toBe(201);
  expect(response.body.stock).toBe(0);
  expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
});

test("a withdrawal larger than the stock responds 409 and records nothing", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  const receipt = await postReceipt(app, admin, productId, { quantity: 5 });
  // The stock of another product does not count.
  await postReceipt(app, admin, nailsId, { quantity: 300 });

  const response = await postWithdrawal(app, admin, productId, {
    quantity: 5.001,
    reason: "sale",
  });

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("INSUFFICIENT_STOCK");
  expect(await getStocks(app, admin)).toEqual({ Apples: 5, Nails: 300 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements).toEqual([receipt.body.movement]);
});

test("of two withdrawals sent together for the last goods, one succeeds", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });
  await postReceipt(app, admin, productId, { quantity: 1 });

  const responses = await Promise.all(
    [admin, storekeeper].map((cookie) =>
      postWithdrawal(app, cookie, productId, { quantity: 1, reason: "sale" }),
    ),
  );

  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements).toHaveLength(2);
});

test("a fraction of a piece is reported before insufficient stock", async () => {
  const { app, admin, productId } = await createAppWithProduct("pcs");

  const response = await postWithdrawal(app, admin, productId, {
    quantity: 1.5,
    reason: "sale",
  });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test.each(["999", "0", "abc", "1.5"])(
  "a withdrawal for the unknown product %s responds 404",
  async (id) => {
    const { app, admin } = await createAppWithProduct("kg");

    const response = await postWithdrawal(app, admin, id, {
      quantity: 1,
      reason: "sale",
    });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
  },
);

test("an invalid reason is reported before an unknown product", async () => {
  const { app, admin } = await createAppWithProduct("kg");

  const response = await postWithdrawal(app, admin, "abc", {
    quantity: 1,
    reason: "gift",
  });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("a withdrawal without a session responds 401", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 1 });

  const response = await postWithdrawal(app, "", productId, {
    quantity: 1,
    reason: "sale",
  });

  expect(response.status).toBe(401);
  expect(response.body.error.code).toBe("UNAUTHENTICATED");
  expect(await getStocks(app, admin)).toEqual({ Apples: 1 });
});

test("an adjustment sets the stock and records the signed difference", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  await postReceipt(app, admin, nailsId, { quantity: 300 });
  await postReceipt(app, admin, productId, { quantity: 10 });

  const lowered = await postAdjustment(app, admin, productId, {
    actualStock: 7.5,
    comment: " Counted on Friday ",
  });
  const raised = await postAdjustment(app, admin, productId, {
    actualStock: 8.755,
    comment: "Found a box",
  });

  expect(lowered.status).toBe(201);
  expect(lowered.body).toEqual({
    movement: {
      id: expect.any(Number),
      type: "adjustment",
      quantity: -2.5,
      reason: null,
      comment: "Counted on Friday",
      employee: { id: expect.any(Number), username: ADMIN.username },
      createdAt: expect.any(String),
      changes: [],
    },
    stock: 7.5,
  });
  expect(raised.status).toBe(201);
  expect(raised.body.movement.quantity).toBe(1.255);
  expect(raised.body.stock).toBe(8.755);
  expect(await getStocks(app, admin)).toEqual({ Apples: 8.755, Nails: 300 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements.slice(0, 2)).toEqual([
    raised.body.movement,
    lowered.body.movement,
  ]);
});

test.each([
  ["pcs", 0],
  ["pcs", 1_000_000],
  ["kg", 0],
  ["kg", 1.005],
  ["l", 4.35],
  ["m", 999_999.999],
])("an adjustment in %s accepts the stock %d", async (unit, actualStock) => {
  const { app, admin, productId } = await createAppWithProduct(unit);
  await postReceipt(app, admin, productId, { quantity: 7 });

  const response = await postAdjustment(app, admin, productId, {
    actualStock,
    comment: "Counted",
  });

  expect(response.status).toBe(201);
  expect(response.body.stock).toBe(actualStock);
  expect(await getStocks(app, admin)).toEqual({ Apples: actualStock });
});

test("an adjustment accepts a comment of 500 characters", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const comment = "🍏".repeat(500);

  const response = await postAdjustment(app, admin, productId, {
    actualStock: 1,
    comment,
  });

  expect(response.status).toBe(201);
  expect(response.body.movement.comment).toBe(comment);
});

test.each([
  ["no body", "kg", undefined],
  ["a missing actual stock", "kg", { comment: "Counted" }],
  ["an actual stock of null", "kg", { actualStock: null, comment: "Counted" }],
  ["a string", "kg", { actualStock: "5", comment: "Counted" }],
  ["a negative stock", "kg", { actualStock: -0.001, comment: "Counted" }],
  [
    "a stock over 1,000,000",
    "kg",
    { actualStock: 1_000_000.001, comment: "Counted" },
  ],
  ["4 decimal places", "kg", { actualStock: 1.0005, comment: "Counted" }],
  ["a fraction of a piece", "pcs", { actualStock: 1.5, comment: "Counted" }],
  ["a missing comment", "kg", { actualStock: 5 }],
  ["a comment that is null", "kg", { actualStock: 5, comment: null }],
  ["an empty comment", "kg", { actualStock: 5, comment: "" }],
  ["a blank comment", "kg", { actualStock: 5, comment: " \n " }],
  ["a comment that is not a string", "kg", { actualStock: 5, comment: 5 }],
  [
    "a comment of 501 characters",
    "kg",
    { actualStock: 5, comment: "x".repeat(501) },
  ],
])(
  "an adjustment with %s responds 400 and records nothing",
  async (_case, unit, body) => {
    const { app, admin, productId } = await createAppWithProduct(unit);
    const receipt = await postReceipt(app, admin, productId, { quantity: 7 });

    const response = await postAdjustment(app, admin, productId, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(await getStocks(app, admin)).toEqual({ Apples: 7 });
    const history = await getMovements(app, admin, productId);
    expect(history.body.movements).toEqual([receipt.body.movement]);
  },
);

test("an adjustment to the current stock responds 409 and records nothing", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 0.1 });
  await postReceipt(app, admin, productId, { quantity: 0.2 });
  const before = await getMovements(app, admin, productId);

  const response = await postAdjustment(app, admin, productId, {
    actualStock: 0.3,
    comment: "Counted",
  });

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("STOCK_UNCHANGED");
  const after = await getMovements(app, admin, productId);
  expect(after.body).toEqual(before.body);
});

test("an adjustment of a product without movements to 0 responds 409", async () => {
  const { app, admin, productId } = await createAppWithProduct("pcs");

  const response = await postAdjustment(app, admin, productId, {
    actualStock: 0,
    comment: "Counted",
  });

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("STOCK_UNCHANGED");
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements).toEqual([]);
});

test.each([
  ["valid input", { actualStock: 5, comment: "Counted" }],
  ["invalid input", { actualStock: -1 }],
])(
  "a storekeeper's adjustment with %s responds 403 and records nothing",
  async (_case, body) => {
    const { app, admin, storekeeper } = await createAppWithBothRoles();
    const productId = await createProduct(app, admin, {
      name: "Apples",
      unit: "kg",
    });

    const response = await postAdjustment(app, storekeeper, productId, body);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
  },
);

test("a storekeeper's adjustment with malformed JSON responds 403", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });

  const response = await request(app)
    .post(`/products/${productId}/adjustments`)
    .set("Cookie", storekeeper)
    .set("Content-Type", "application/json")
    .send("{");

  expect(response.status).toBe(403);
  expect(response.body.error.code).toBe("FORBIDDEN");
});

test.each(["999", "0", "abc", "1.5"])(
  "an adjustment for the unknown product %s responds 404",
  async (id) => {
    const { app, admin } = await createAppWithProduct("kg");

    const response = await postAdjustment(app, admin, id, {
      actualStock: 1,
      comment: "Counted",
    });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
  },
);

test("an invalid actual stock is reported before an unknown product", async () => {
  const { app, admin } = await createAppWithProduct("kg");

  const response = await postAdjustment(app, admin, "abc", {
    actualStock: -1,
    comment: "Counted",
  });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test("an adjustment without a session responds 401", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");

  const response = await postAdjustment(app, "", productId, {
    actualStock: 1,
    comment: "Counted",
  });

  expect(response.status).toBe(401);
  expect(response.body.error.code).toBe("UNAUTHENTICATED");
  expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
});

test("an admin corrects the latest receipt, and the history shows the change", async () => {
  const { app, admin, storekeeper } = await createAppWithBothRoles();
  const productId = await createProduct(app, admin, {
    name: "Apples",
    unit: "kg",
  });
  const first = await postReceipt(app, admin, productId, { quantity: 5 });
  const receipt = await postReceipt(app, storekeeper, productId, {
    quantity: 100,
    comment: "Two boxes",
  });
  const { movement } = receipt.body;

  const before = Date.now();
  const response = await putQuantity(app, admin, productId, movement.id, {
    quantity: 10,
  });
  const after = Date.now();

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    movement: {
      ...movement,
      quantity: 10,
      changes: [
        {
          oldQuantity: 100,
          newQuantity: 10,
          employee: { id: expect.any(Number), username: ADMIN.username },
          changedAt: expect.any(String),
        },
      ],
    },
    stock: 15,
  });
  const { changedAt } = response.body.movement.changes[0];
  expect(new Date(changedAt).toISOString()).toBe(changedAt);
  expect(Date.parse(changedAt)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(changedAt)).toBeLessThanOrEqual(after);
  expect(await getStocks(app, admin)).toEqual({ Apples: 15 });
  const history = await getMovements(app, storekeeper, productId);
  expect(history.body.movements).toEqual([
    response.body.movement,
    first.body.movement,
  ]);
});

test("an admin corrects the latest withdrawal up to the stock before it", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 10 });
  const withdrawal = await postWithdrawal(app, admin, productId, {
    quantity: 4,
    reason: "damage",
    comment: "Fell off the shelf",
  });
  const { movement } = withdrawal.body;

  const response = await putQuantity(app, admin, productId, movement.id, {
    quantity: 10,
  });

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    movement: {
      ...movement,
      quantity: 10,
      changes: [
        {
          oldQuantity: 4,
          newQuantity: 10,
          employee: { id: expect.any(Number), username: ADMIN.username },
          changedAt: expect.any(String),
        },
      ],
    },
    stock: 0,
  });
  expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements[0]).toEqual(response.body.movement);
});

test("a corrected withdrawal larger than the stock before it responds 409 and changes nothing", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  await postReceipt(app, admin, productId, { quantity: 10 });
  const withdrawal = await postWithdrawal(app, admin, productId, {
    quantity: 4,
    reason: "sale",
  });
  const before = await getMovements(app, admin, productId);

  const response = await putQuantity(
    app,
    admin,
    productId,
    withdrawal.body.movement.id,
    { quantity: 10.001 },
  );

  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe("INSUFFICIENT_STOCK");
  expect(await getStocks(app, admin)).toEqual({ Apples: 6 });
  const after = await getMovements(app, admin, productId);
  expect(after.body).toEqual(before.body);
});

test("repeated corrections are all kept, oldest first, but the current quantity adds none", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const receipt = await postReceipt(app, admin, productId, { quantity: 100 });
  const { id } = receipt.body.movement;

  await putQuantity(app, admin, productId, id, { quantity: 10 });
  const second = await putQuantity(app, admin, productId, id, {
    quantity: 12.5,
  });
  const same = await putQuantity(app, admin, productId, id, { quantity: 12.5 });

  expect(second.body.movement.changes).toEqual([
    expect.objectContaining({ oldQuantity: 100, newQuantity: 10 }),
    expect.objectContaining({ oldQuantity: 10, newQuantity: 12.5 }),
  ]);
  expect(same.status).toBe(200);
  expect(same.body).toEqual(second.body);
  expect(same.body.stock).toBe(12.5);
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements).toEqual([second.body.movement]);
});

test("a correction of a movement that is not the latest responds 409 and changes nothing", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const receipt = await postReceipt(app, admin, productId, { quantity: 10 });
  await postReceipt(app, admin, productId, { quantity: 1 });
  const before = await getMovements(app, admin, productId);

  // The second one sends the current quantity.
  for (const quantity of [5, 10]) {
    const response = await putQuantity(
      app,
      admin,
      productId,
      receipt.body.movement.id,
      { quantity },
    );

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("MOVEMENT_NOT_LATEST");
  }
  const after = await getMovements(app, admin, productId);
  expect(after.body).toEqual(before.body);
});

test("later movements of another product do not prevent a correction", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  const receipt = await postReceipt(app, admin, productId, { quantity: 100 });
  const nails = await postReceipt(app, admin, nailsId, { quantity: 300 });

  const response = await putQuantity(
    app,
    admin,
    productId,
    receipt.body.movement.id,
    { quantity: 10 },
  );

  expect(response.status).toBe(200);
  expect(await getStocks(app, admin)).toEqual({ Apples: 10, Nails: 300 });
  const history = await getMovements(app, admin, nailsId);
  expect(history.body.movements).toEqual([nails.body.movement]);
});

test("a correction of an adjustment responds 409, whether or not it is the latest", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const adjustment = await postAdjustment(app, admin, productId, {
    actualStock: 7,
    comment: "Counted",
  });
  const { id } = adjustment.body.movement;

  const latest = await putQuantity(app, admin, productId, id, { quantity: 5 });
  await postReceipt(app, admin, productId, { quantity: 1 });
  const older = await putQuantity(app, admin, productId, id, { quantity: 5 });

  for (const response of [latest, older]) {
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("ADJUSTMENT_NOT_EDITABLE");
  }
  expect(await getStocks(app, admin)).toEqual({ Apples: 8 });
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements[1]).toEqual(adjustment.body.movement);
});

test.each([
  ["no body", "kg", undefined],
  ["a quantity that is a string", "kg", { quantity: "5" }],
  ["a quantity of 0", "kg", { quantity: 0 }],
  ["a negative quantity", "kg", { quantity: -1 }],
  ["a quantity over 1,000,000", "kg", { quantity: 1_000_000.001 }],
  ["4 decimal places", "kg", { quantity: 1.0005 }],
  ["a fraction of a piece", "pcs", { quantity: 1.5 }],
])(
  "a correction with %s responds 400 and changes nothing",
  async (_case, unit, body) => {
    const { app, admin, productId } = await createAppWithProduct(unit);
    const receipt = await postReceipt(app, admin, productId, { quantity: 7 });
    const { movement } = receipt.body;

    const response = await putQuantity(
      app,
      admin,
      productId,
      movement.id,
      body,
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const history = await getMovements(app, admin, productId);
    expect(history.body.movements).toEqual([movement]);
  },
);

test.each(["999", "0", "abc", "1.5"])(
  "a correction of the unknown movement %s responds 404",
  async (id) => {
    const { app, admin, productId } = await createAppWithProduct("kg");
    await postReceipt(app, admin, productId, { quantity: 1 });

    const response = await putQuantity(app, admin, productId, id, {
      quantity: 1,
    });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("MOVEMENT_NOT_FOUND");
  },
);

test("a correction of another product's movement responds 404 and changes nothing", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const nailsId = await createProduct(app, admin, {
    name: "Nails",
    unit: "pcs",
  });
  const nails = await postReceipt(app, admin, nailsId, { quantity: 300 });

  const response = await putQuantity(
    app,
    admin,
    productId,
    nails.body.movement.id,
    { quantity: 1 },
  );

  expect(response.status).toBe(404);
  expect(response.body.error.code).toBe("MOVEMENT_NOT_FOUND");
  expect(await getStocks(app, admin)).toEqual({ Apples: 0, Nails: 300 });
});

test.each(["999", "0", "abc", "1.5"])(
  "a correction for the unknown product %s responds 404, also with an invalid movement id",
  async (id) => {
    const { app, admin, productId } = await createAppWithProduct("kg");
    const receipt = await postReceipt(app, admin, productId, { quantity: 1 });

    for (const movementId of [receipt.body.movement.id, "abc"]) {
      const response = await putQuantity(app, admin, id, movementId, {
        quantity: 2,
      });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("PRODUCT_NOT_FOUND");
    }
  },
);

test("an invalid corrected quantity is reported before an unknown product", async () => {
  const { app, admin } = await createAppWithProduct("kg");

  const response = await putQuantity(app, admin, "abc", "abc", { quantity: 0 });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test.each([
  ["valid input", '{"quantity":5}'],
  ["invalid input", '{"quantity":-1}'],
  ["malformed JSON", "{"],
])(
  "a storekeeper's correction with %s responds 403 and changes nothing",
  async (_case, body) => {
    const { app, admin, storekeeper } = await createAppWithBothRoles();
    const productId = await createProduct(app, admin, {
      name: "Apples",
      unit: "kg",
    });
    const receipt = await postReceipt(app, storekeeper, productId, {
      quantity: 7,
    });
    const { movement } = receipt.body;

    const response = await request(app)
      .put(`/products/${productId}/movements/${movement.id}/quantity`)
      .set("Cookie", storekeeper)
      .set("Content-Type", "application/json")
      .send(body);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    const history = await getMovements(app, admin, productId);
    expect(history.body.movements).toEqual([movement]);
  },
);

test("a correction without a session responds 401", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const receipt = await postReceipt(app, admin, productId, { quantity: 1 });

  const response = await putQuantity(
    app,
    "",
    productId,
    receipt.body.movement.id,
    { quantity: 2 },
  );

  expect(response.status).toBe(401);
  expect(response.body.error.code).toBe("UNAUTHENTICATED");
  expect(await getStocks(app, admin)).toEqual({ Apples: 1 });
});

test("corrected movements keep their own changes after later movements", async () => {
  const { app, admin, productId } = await createAppWithProduct("kg");
  const corrected = [];
  for (const [recorded, quantity] of [
    [100, 10],
    [200, 20],
  ]) {
    const receipt = await postReceipt(app, admin, productId, {
      quantity: recorded,
    });
    const { id } = receipt.body.movement;
    const response = await putQuantity(app, admin, productId, id, { quantity });
    corrected.push(response.body.movement);
  }
  const last = await postReceipt(app, admin, productId, { quantity: 1 });

  const history = await getMovements(app, admin, productId);

  const [first, second] = corrected;
  expect(first.changes).toEqual([
    expect.objectContaining({ oldQuantity: 100, newQuantity: 10 }),
  ]);
  expect(second.changes).toEqual([
    expect.objectContaining({ oldQuantity: 200, newQuantity: 20 }),
  ]);
  expect(history.body.movements).toEqual([last.body.movement, second, first]);
});

test("a corrected fraction of a piece is reported before an unknown movement", async () => {
  const { app, admin, productId } = await createAppWithProduct("pcs");

  const response = await putQuantity(app, admin, productId, 999, {
    quantity: 1.5,
  });

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("VALIDATION_ERROR");
});

test.each([
  [
    "receipt",
    (app: Express, cookie: string, productId: number) =>
      postReceipt(app, cookie, productId, { quantity: 1 }),
  ],
  [
    "withdrawal",
    (app: Express, cookie: string, productId: number) =>
      postWithdrawal(app, cookie, productId, { quantity: 1, reason: "sale" }),
  ],
  [
    "adjustment",
    (app: Express, cookie: string, productId: number) =>
      postAdjustment(app, cookie, productId, {
        actualStock: 1,
        comment: "Found a box",
      }),
  ],
  [
    "adjustment to the current stock",
    (app: Express, cookie: string, productId: number) =>
      postAdjustment(app, cookie, productId, {
        actualStock: 0,
        comment: "Counted",
      }),
  ],
  [
    "correction",
    (app: Express, cookie: string, productId: number, latestId: number) =>
      putQuantity(app, cookie, productId, latestId, { quantity: 4 }),
  ],
  [
    "correction to the current quantity",
    (app: Express, cookie: string, productId: number, latestId: number) =>
      putQuantity(app, cookie, productId, latestId, { quantity: 5 }),
  ],
])(
  "a deactivated product refuses a %s with 409 and nothing changes",
  async (_case, send) => {
    const { app, admin, productId, movements } =
      await createAppWithDeactivatedProduct();

    const response = await send(app, admin, productId, movements[0].id);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("PRODUCT_DEACTIVATED");
    expect(await getStocks(app, admin)).toEqual({ Apples: 0 });
    const history = await getMovements(app, admin, productId);
    expect(history.status).toBe(200);
    expect(history.body.movements).toEqual(movements);
  },
);

test("a product takes movements again after activation", async () => {
  const { app, admin, productId, movements } =
    await createAppWithDeactivatedProduct();
  await setProductStatus(app, admin, productId, "activate");

  const corrected = await putQuantity(app, admin, productId, movements[0].id, {
    quantity: 4,
  });
  const receipt = await postReceipt(app, admin, productId, { quantity: 3 });
  const withdrawal = await postWithdrawal(app, admin, productId, {
    quantity: 2,
    reason: "sale",
  });
  const adjustment = await postAdjustment(app, admin, productId, {
    actualStock: 7,
    comment: "Found a box",
  });

  expect(corrected.body.stock).toBe(1);
  expect(receipt.body.stock).toBe(4);
  expect(withdrawal.body.stock).toBe(2);
  expect(adjustment.body.stock).toBe(7);
  const history = await getMovements(app, admin, productId);
  expect(history.body.movements).toEqual([
    adjustment.body.movement,
    withdrawal.body.movement,
    receipt.body.movement,
    corrected.body.movement,
    movements[1],
  ]);
});

test("an unknown movement is reported before a deactivated product", async () => {
  const { app, admin, productId } = await createAppWithDeactivatedProduct();

  const response = await putQuantity(app, admin, productId, 999, {
    quantity: 4,
  });

  expect(response.status).toBe(404);
  expect(response.body.error.code).toBe("MOVEMENT_NOT_FOUND");
});
