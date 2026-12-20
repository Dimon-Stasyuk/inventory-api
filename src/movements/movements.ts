import { and, desc, eq, getTableColumns, gt, inArray, lt } from "drizzle-orm";
import type { Db, Queryable } from "../db/client.ts";
import { employees, movementChanges, movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { ApiError, validationError } from "../errors.ts";
import { getProduct, type Product } from "../products/products.ts";
import { checkQuantitySuitsUnit, fromThousandths } from "../quantity.ts";

const MOVEMENTS_PER_PAGE = 50;

/** Who recorded or corrected a movement. */
type Author = Pick<Employee, "id" | "username">;

const authorColumns = { id: employees.id, username: employees.username };

/** A correction of a movement with the employee who made it. */
type MovementChange = typeof movementChanges.$inferSelect & {
  employee: Author;
};

/** A movement with its author and its corrections, oldest first. */
export type Movement = typeof movements.$inferSelect & {
  employee: Author;
  changes: MovementChange[];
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
  const before = parseMovementId(value);
  if (before === undefined) {
    throw validationError("before must be the id of a movement");
  }
  return before;
}

/**
 * Parses the id of a movement from a URL. Returns undefined for a value that
 * cannot be an id, and the caller decides which error that is.
 */
export function parseMovementId(value: unknown) {
  return typeof value === "string" && /^[1-9][0-9]*$/.test(value)
    ? Number(value)
    : undefined;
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
      checkProductIsActive(product);
      const stock = product.stock + values.quantity;
      if (stock < 0) {
        throw insufficientStock();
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
      checkProductIsActive(product);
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

function checkProductIsActive(product: Product) {
  if (product.deactivatedAt !== null) {
    throw new ApiError(
      409,
      "PRODUCT_DEACTIVATED",
      "A deactivated product takes no movements or corrections",
    );
  }
}

function insufficientStock() {
  return new ApiError(
    409,
    "INSUFFICIENT_STOCK",
    "There is not enough of this product in stock",
  );
}

function insertMovement(db: Pick<Db, "insert">, input: NewMovement): Movement {
  const { employee, ...values } = input;
  const movement = db
    .insert(movements)
    .values({ ...values, employeeId: employee.id, createdAt: new Date() })
    .returning()
    .get();
  return { ...movement, employee, changes: [] };
}

/**
 * Changes only the quantity of a movement and keeps a record of the change.
 * `quantity` is positive, in thousandths, and has already been parsed.
 * `employee` is who makes the correction. Returns the movement and the new
 * stock in thousandths.
 */
export function correctQuantity(
  db: Db,
  input: {
    productId: number;
    movementId: number | undefined;
    quantity: number;
    employee: Employee;
  },
): { movement: Movement; stock: number } {
  const { productId, movementId, quantity, employee } = input;
  return db.transaction(
    (tx) => {
      const product = getProduct(tx, productId);
      checkQuantitySuitsUnit(quantity, product.unit);
      const movement = getMovement(tx, productId, movementId);
      checkProductIsActive(product);
      // Before the latest check: a later movement is not why it is refused.
      if (movement.type === "adjustment") {
        throw new ApiError(
          409,
          "ADJUSTMENT_NOT_EDITABLE",
          "An adjustment cannot be corrected",
        );
      }
      if (!isLatestMovement(tx, movement)) {
        throw new ApiError(
          409,
          "MOVEMENT_NOT_LATEST",
          "Only the latest movement of a product can be corrected",
        );
      }
      const newQuantity = movement.type === "withdrawal" ? -quantity : quantity;
      if (newQuantity === movement.quantity) {
        return { movement, stock: product.stock };
      }
      const stock = product.stock - movement.quantity + newQuantity;
      if (stock < 0) {
        throw insufficientStock();
      }
      const change = tx
        .insert(movementChanges)
        .values({
          movementId: movement.id,
          oldQuantity: movement.quantity,
          newQuantity,
          employeeId: employee.id,
          changedAt: new Date(),
        })
        .returning()
        .get();
      tx.update(movements)
        .set({ quantity: newQuantity })
        .where(eq(movements.id, movement.id))
        .run();
      return {
        movement: {
          ...movement,
          quantity: newQuantity,
          changes: [...movement.changes, { ...change, employee }],
        },
        stock,
      };
    },
    // Takes the write lock before the product is read.
    { behavior: "immediate" },
  );
}

/** Movements with their authors, without their corrections. */
function selectMovements(db: Queryable) {
  return db
    .select({
      ...getTableColumns(movements),
      employee: authorColumns,
    })
    .from(movements)
    .innerJoin(employees, eq(employees.id, movements.employeeId));
}

/** Finds a movement of this product. An undefined id is an unknown one. */
function getMovement(
  db: Queryable,
  productId: number,
  id: number | undefined,
): Movement {
  const movement =
    id === undefined
      ? undefined
      : selectMovements(db)
          .where(and(eq(movements.id, id), eq(movements.productId, productId)))
          .get();
  if (!movement) {
    throw new ApiError(
      404,
      "MOVEMENT_NOT_FOUND",
      "This product has no such movement",
    );
  }
  return { ...movement, changes: listChanges(db, [movement.id]) };
}

/** Decided by id, not by the clock. */
function isLatestMovement(db: Queryable, { id, productId }: Movement) {
  const later = db
    .select({ id: movements.id })
    .from(movements)
    .where(and(eq(movements.productId, productId), gt(movements.id, id)))
    .limit(1)
    .get();
  return later === undefined;
}

/** The corrections of these movements, oldest first. */
function listChanges(db: Queryable, movementIds: number[]): MovementChange[] {
  return db
    .select({
      ...getTableColumns(movementChanges),
      employee: authorColumns,
    })
    .from(movementChanges)
    .innerJoin(employees, eq(employees.id, movementChanges.employeeId))
    .where(inArray(movementChanges.movementId, movementIds))
    .orderBy(movementChanges.id)
    .all();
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
  const page = selectMovements(db)
    .where(
      and(
        eq(movements.productId, productId),
        before === undefined ? undefined : lt(movements.id, before),
      ),
    )
    .orderBy(desc(movements.id))
    .limit(MOVEMENTS_PER_PAGE)
    .all();
  const changes = listChanges(
    db,
    page.map(({ id }) => id),
  );
  return page.map((movement) => ({
    ...movement,
    changes: changes.filter(({ movementId }) => movementId === movement.id),
  }));
}

/** The movement as responses show it. */
export function toMovementBody(movement: Movement) {
  const { id, type, quantity, reason, comment, employee, createdAt, changes } =
    movement;
  // Stored as a negative change of the stock, but shown as what was taken.
  const toShown = (stored: number) =>
    fromThousandths(type === "withdrawal" ? -stored : stored);
  return {
    id,
    type,
    quantity: toShown(quantity),
    reason,
    comment,
    employee: { id: employee.id, username: employee.username },
    createdAt,
    changes: changes.map((change) => ({
      oldQuantity: toShown(change.oldQuantity),
      newQuantity: toShown(change.newQuantity),
      employee: {
        id: change.employee.id,
        username: change.employee.username,
      },
      changedAt: change.changedAt,
    })),
  };
}
