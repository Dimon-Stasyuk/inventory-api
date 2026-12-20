import { and, eq, getTableColumns, ne, sql } from "drizzle-orm";
import type { Db, Queryable } from "../db/client.ts";
import { movements, products } from "../db/schema.ts";
import { ApiError, validationError } from "../errors.ts";
import { fromThousandths } from "../quantity.ts";

/** `stock` is in whole thousandths of the unit. */
export type Product = typeof products.$inferSelect & { stock: number };

/** Returns the name without outer and repeated spaces. */
export function parseProductName(value: unknown) {
  const name =
    typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  // Counts characters, not UTF-16 units.
  const { length } = [...name];
  if (length < 1 || length > 200) {
    throw validationError("name must be 1-200 characters");
  }
  return name;
}

export function parseUnit(value: unknown) {
  const unit = products.unit.enumValues.find((name) => name === value);
  if (!unit) {
    throw validationError(
      `unit must be one of: ${products.unit.enumValues.join(", ")}`,
    );
  }
  return unit;
}

/** Parses an id from a URL. A value that cannot be an id is an unknown one. */
export function parseProductId(value: unknown) {
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) {
    throw productNotFound();
  }
  return Number(value);
}

function productNotFound() {
  return new ApiError(404, "PRODUCT_NOT_FOUND", "There is no such product");
}

function productNameTaken() {
  return new ApiError(409, "PRODUCT_NAME_TAKEN", "This product name is taken");
}

/** Not done in SQL: SQLite changes the case of Latin letters only. */
function normalizeProductName(name: string) {
  return name.toLowerCase();
}

/** Takes a name and unit that have already been parsed. */
export function createProduct(
  db: Db,
  input: { name: string; unit: Product["unit"] },
): Product {
  const product = db
    .insert(products)
    .values({
      name: input.name,
      normalizedName: normalizeProductName(input.name),
      unit: input.unit,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: products.normalizedName })
    .returning()
    .get();
  if (!product) {
    throw productNameTaken();
  }
  return { ...product, stock: 0 };
}

/** Products with their stock, computed from their movements. */
function selectProducts(db: Queryable) {
  return db
    .select({
      ...getTableColumns(products),
      stock: sql<number>`coalesce(sum(${movements.quantity}), 0)`,
    })
    .from(products)
    .leftJoin(movements, eq(movements.productId, products.id))
    .groupBy(products.id);
}

/** All products, in the order they were created. */
export function listProducts(db: Db): Product[] {
  return selectProducts(db).orderBy(products.id).all();
}

export function getProduct(db: Queryable, id: number): Product {
  const product = selectProducts(db).where(eq(products.id, id)).get();
  if (!product) {
    throw productNotFound();
  }
  return product;
}

/**
 * Takes a name and unit that have already been parsed, at least one of them.
 * One that is undefined stays unchanged.
 */
export function updateProduct(
  db: Db,
  id: number,
  input: { name?: string; unit?: Product["unit"] },
): Product {
  const { name, unit } = input;
  const normalizedName =
    name === undefined ? undefined : normalizeProductName(name);
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, id);
      if (
        normalizedName !== undefined &&
        isNameOfAnotherProduct(tx, id, normalizedName)
      ) {
        throw productNameTaken();
      }
      if (unit !== undefined && unit !== product.unit && hasMovements(tx, id)) {
        throw new ApiError(
          409,
          "UNIT_LOCKED",
          "The unit of a product with movements cannot change",
        );
      }
      const updated = tx
        .update(products)
        // Drizzle leaves out the columns that are undefined.
        .set({ name, normalizedName, unit })
        .where(eq(products.id, id))
        .returning()
        .get();
      return { ...updated, stock: product.stock };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

/** Only a product with no stock. Its name stays taken. */
export function deactivateProduct(db: Db, id: number): Product {
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, id);
      if (product.deactivatedAt !== null) {
        // Keeps the original time.
        return product;
      }
      if (product.stock !== 0) {
        throw new ApiError(
          409,
          "PRODUCT_HAS_STOCK",
          "A product with stock cannot be deactivated",
        );
      }
      const updated = tx
        .update(products)
        .set({ deactivatedAt: new Date() })
        .where(eq(products.id, id))
        .returning()
        .get();
      return { ...updated, stock: product.stock };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

/** The product takes movements again. Its history is as it was. */
export function activateProduct(db: Db, id: number): Product {
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, id);
      const updated = tx
        .update(products)
        .set({ deactivatedAt: null })
        .where(eq(products.id, id))
        .returning()
        .get();
      return { ...updated, stock: product.stock };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

function isNameOfAnotherProduct(
  db: Queryable,
  id: number,
  normalizedName: string,
) {
  const other = db
    .select({ id: products.id })
    .from(products)
    .where(
      and(eq(products.normalizedName, normalizedName), ne(products.id, id)),
    )
    .get();
  return other !== undefined;
}

/** Not the same as having stock: movements can add up to zero. */
function hasMovements(db: Queryable, productId: number) {
  const movement = db
    .select({ id: movements.id })
    .from(movements)
    .where(eq(movements.productId, productId))
    .limit(1)
    .get();
  return movement !== undefined;
}

/** The product as responses show it. */
export function toProductBody(product: Product) {
  const { id, name, unit, stock, deactivatedAt } = product;
  return {
    id,
    sku: `P-${String(id).padStart(6, "0")}`,
    name,
    unit,
    stock: fromThousandths(stock),
    active: deactivatedAt === null,
  };
}
