import type { Db } from "../db/client.ts";
import { movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { validationError } from "../errors.ts";
import { getProduct, type Product } from "../products/products.ts";
import { fromThousandths } from "../quantity.ts";

/** A movement with its author. */
export type Movement = typeof movements.$inferSelect & {
  employee: Pick<Employee, "id" | "username">;
};

/** Returns the comment without outer spaces, or null when it is empty. */
export function parseComment(value: unknown) {
  if (value === undefined || value === null) {
    return null;
  }
  const comment = typeof value === "string" ? value.trim() : undefined;
  // Counts characters, not UTF-16 units.
  if (comment === undefined || [...comment].length > 500) {
    throw validationError("comment must be text of at most 500 characters");
  }
  return comment || null;
}

/** Takes a quantity in thousandths. */
function checkQuantitySuitsUnit(quantity: number, unit: Product["unit"]) {
  if (unit === "pcs" && quantity % 1000 !== 0) {
    throw validationError("quantity must be a whole number for pcs");
  }
}

/**
 * Takes a quantity in thousandths and a comment that have already been parsed.
 * Returns the movement and the new stock, also in thousandths.
 */
export function recordReceipt(
  db: Db,
  input: {
    productId: number;
    quantity: number;
    comment: string | null;
    employee: Employee;
  },
): { movement: Movement; stock: number } {
  const { productId, quantity, comment, employee } = input;
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, productId);
      checkQuantitySuitsUnit(quantity, product.unit);
      const movement = tx
        .insert(movements)
        .values({
          productId,
          type: "receipt",
          quantity,
          comment,
          employeeId: employee.id,
          createdAt: new Date(),
        })
        .returning()
        .get();
      return {
        movement: { ...movement, employee },
        stock: product.stock + quantity,
      };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

/** The movement as responses show it. */
export function toMovementBody(movement: Movement) {
  const { id, type, quantity, reason, comment, employee, createdAt } = movement;
  return {
    id,
    type,
    quantity: fromThousandths(quantity),
    reason,
    comment,
    employee: { id: employee.id, username: employee.username },
    createdAt,
  };
}
