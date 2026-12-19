import { validationError } from "./errors.ts";

// Quantities are stored and added up as whole thousandths of a unit, so that
// sums are exact. The API shows them as plain numbers.

const MAX_QUANTITY = 1_000_000;

/** Returns the quantity in thousandths. Refuses what it would have to round. */
export function parseQuantity(value: unknown) {
  if (typeof value !== "number" || value <= 0 || value > MAX_QUANTITY) {
    throw validationError(
      "quantity must be a number greater than 0 and at most 1,000,000",
    );
  }
  const thousandths = Math.round(value * 1000);
  // Compares in this direction because 1.005 * 1000 is not exactly 1005, while
  // 1005 / 1000 is exactly the number that 1.005 is read as.
  if (fromThousandths(thousandths) !== value) {
    throw validationError("quantity must have at most 3 decimal places");
  }
  return thousandths;
}

export function fromThousandths(thousandths: number) {
  return thousandths / 1000;
}
