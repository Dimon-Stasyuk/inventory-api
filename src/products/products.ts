import { eq, getTableColumns, sql } from "drizzle-orm";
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
    throw new ApiError(409, "PRODUCT_NAME_TAKEN", "This product name is taken");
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
export function listProducts(db: Queryable): Product[] {
  return selectProducts(db).orderBy(products.id).all();
}

export function getProduct(db: Queryable, id: number): Product {
  const product = selectProducts(db).where(eq(products.id, id)).get();
  if (!product) {
    throw productNotFound();
  }
  return product;
}

/** The product as responses show it. */
export function toProductBody({ id, name, unit, stock }: Product) {
  return {
    id,
    sku: `P-${String(id).padStart(6, "0")}`,
    name,
    unit,
    stock: fromThousandths(stock),
  };
}
