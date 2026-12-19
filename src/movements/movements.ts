import { and, desc, eq, getTableColumns, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { validationError } from "../errors.ts";
import { getProduct } from "../products/products.ts";
import { checkQuantitySuitsUnit, fromThousandths } from "../quantity.ts";

const MOVEMENTS_PER_PAGE = 50;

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

/** Parses the optional movement id that a page of the history ends before. */
export function parseBefore(value: unknown) {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) {
    throw validationError("before must be the id of a movement");
  }
  return Number(value);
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

/**
 * One page of the movements of a product, newest first. With `before`, only
 * those older than the movement with this id.
 */
export function listMovements(
  db: Db,
  productId: number,
  before?: number,
): Movement[] {
  // Throws when there is no such product.
  getProduct(db, productId);
  return db
    .select({
      ...getTableColumns(movements),
      employee: { id: employees.id, username: employees.username },
    })
    .from(movements)
    .innerJoin(employees, eq(employees.id, movements.employeeId))
    .where(
      and(
        eq(movements.productId, productId),
        before === undefined ? undefined : lt(movements.id, before),
      ),
    )
    .orderBy(desc(movements.id))
    .limit(MOVEMENTS_PER_PAGE)
    .all();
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
