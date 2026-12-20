import { and, desc, eq, getTableColumns, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { ApiError, validationError } from "../errors.ts";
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

/** Like `parseComment`, but refuses an absent or empty comment. */
export function parseRequiredComment(value: unknown) {
  const comment = parseComment(value);
  if (comment === null) {
    throw validationError("comment is required");
  }
  return comment;
}

export function parseReason(value: unknown) {
  const reason = movements.reason.enumValues.find((name) => name === value);
  if (!reason) {
    throw validationError(
      `reason must be one of: ${movements.reason.enumValues.join(", ")}`,
    );
  }
  return reason;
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

/** What recording any movement takes. `quantity` is in thousandths. */
type MovementInput = {
  productId: number;
  quantity: number;
  comment: string | null;
  employee: Employee;
};

/**
 * Takes input that has already been parsed. Returns the movement and the new
 * stock in thousandths.
 */
export function recordReceipt(db: Db, input: MovementInput) {
  return recordMovement(db, { ...input, type: "receipt", reason: null });
}

/**
 * Takes input that has already been parsed, with a positive quantity. Returns
 * the movement and the new stock in thousandths.
 */
export function recordWithdrawal(
  db: Db,
  input: MovementInput & { reason: NonNullable<Movement["reason"]> },
) {
  return recordMovement(db, {
    ...input,
    type: "withdrawal",
    quantity: -input.quantity,
  });
}

/** A movement to store. `quantity` is the signed change of the stock. */
type NewMovement = MovementInput & Pick<Movement, "type" | "reason">;

function recordMovement(
  db: Db,
  values: NewMovement,
): { movement: Movement; stock: number } {
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, values.productId);
      checkQuantitySuitsUnit(values.quantity, product.unit);
      const stock = product.stock + values.quantity;
      if (stock < 0) {
        throw new ApiError(
          409,
          "INSUFFICIENT_STOCK",
          "There is not enough of this product in stock",
        );
      }
      return { movement: insertMovement(tx, values), stock };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

/**
 * Brings the stock to `actualStock`, which is in thousandths and has already
 * been parsed. Returns the movement and the new stock in thousandths.
 */
export function recordAdjustment(
  db: Db,
  input: Omit<MovementInput, "quantity" | "comment"> & {
    actualStock: number;
    comment: string;
  },
): { movement: Movement; stock: number } {
  const { actualStock, ...values } = input;
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, values.productId);
      checkQuantitySuitsUnit(actualStock, product.unit, "actualStock");
      if (actualStock === product.stock) {
        throw new ApiError(
          409,
          "STOCK_UNCHANGED",
          "The product already has this stock",
        );
      }
      const movement = insertMovement(tx, {
        ...values,
        type: "adjustment",
        quantity: actualStock - product.stock,
        reason: null,
      });
      return { movement, stock: actualStock };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

function insertMovement(db: Pick<Db, "insert">, input: NewMovement): Movement {
  const { employee, ...values } = input;
  const movement = db
    .insert(movements)
    .values({ ...values, employeeId: employee.id, createdAt: new Date() })
    .returning()
    .get();
  return { ...movement, employee };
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
    // Stored as a negative change of the stock, but shown as what was taken.
    quantity: fromThousandths(type === "withdrawal" ? -quantity : quantity),
    reason,
    comment,
    employee: { id: employee.id, username: employee.username },
    createdAt,
  };
}
