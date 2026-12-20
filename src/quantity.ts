import { validationError } from "./errors.ts";
import type { Product } from "./products/products.ts";

// Quantities are stored and added up as whole thousandths of a unit, so that
// sums are exact. The API shows them as plain numbers.

const THOUSANDTHS_PER_UNIT = 1000;
const MAX_QUANTITY = 1_000_000;

/** Returns the quantity in thousandths. Refuses what it would have to round. */
export function parseQuantity(value: unknown) {
  if (typeof value !== "number" || value <= 0 || value > MAX_QUANTITY) {
    throw validationError(
      "quantity must be a number greater than 0 and at most 1,000,000",
    );
  }
  return toThousandths(value, "quantity");
}

/** Like `parseQuantity`, but for a counted stock, which can be 0. */
export function parseActualStock(value: unknown) {
  if (typeof value !== "number" || value < 0 || value > MAX_QUANTITY) {
    throw validationError("actualStock must be a number from 0 to 1,000,000");
  }
  return toThousandths(value, "actualStock");
}

/** `field` is the request field that an error message names. */
function toThousandths(value: number, field: string) {
  const thousandths = Math.round(value * THOUSANDTHS_PER_UNIT);
  // Compares in this direction because 1.005 * 1000 is not exactly 1005, while
  // 1005 / 1000 is exactly the number that 1.005 is read as.
  if (fromThousandths(thousandths) !== value) {
    throw validationError(`${field} must have at most 3 decimal places`);
  }
  return thousandths;
}

/**
 * Takes a quantity in thousandths. `field` is the request field that an error
 * message names.
 */
export function checkQuantitySuitsUnit(
  quantity: number,
  unit: Product["unit"],
  field = "quantity",
) {
  if (unit === "pcs" && quantity % THOUSANDTHS_PER_UNIT !== 0) {
    throw validationError(`${field} must be a whole number for pcs`);
  }
}

export function fromThousandths(thousandths: number) {
  return thousandths / THOUSANDTHS_PER_UNIT;
}
