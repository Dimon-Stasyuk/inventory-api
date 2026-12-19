import type { Db } from "../db/client.ts";
import { products } from "../db/schema.ts";
import { ApiError, validationError } from "../errors.ts";

export type Product = typeof products.$inferSelect;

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

/** Not done in SQL: SQLite changes the case of Latin letters only. */
function normalizeProductName(name: string) {
  return name.toLowerCase();
}

/** Takes a name and unit that have already been parsed. */
export function createProduct(
  db: Db,
  input: { name: string; unit: Product["unit"] },
) {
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
  return product;
}

/** All products, in the order they were created. */
export function listProducts(db: Db) {
  return db.select().from(products).orderBy(products.id).all();
}

/** The product as responses show it. */
export function toProductBody({ id, name, unit }: Product) {
  return { id, sku: `P-${String(id).padStart(6, "0")}`, name, unit };
}
