import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer("id").primaryKey(),
  /** Always in lower case. */
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "storekeeper"] }).notNull(),
  /** Empty while the employee is active. */
  deactivatedAt: integer("deactivated_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const products = sqliteTable("products", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  /** The name as it is compared with other names. */
  normalizedName: text("normalized_name").notNull().unique(),
  unit: text("unit", { enum: ["pcs", "kg", "l", "m"] }).notNull(),
  /** Empty while the product is active. */
  deactivatedAt: integer("deactivated_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const movements = sqliteTable(
  "movements",
  {
    id: integer("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    type: text("type", {
      enum: ["receipt", "withdrawal", "adjustment"],
    }).notNull(),
    /**
     * The change of the stock in whole thousandths of the unit, so a withdrawal
     * is negative. The stock is the plain sum of these.
     */
    quantity: integer("quantity").notNull(),
    /** Only withdrawals have one. */
    reason: text("reason", { enum: ["sale", "damage", "loss", "other"] }),
    comment: text("comment"),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("movements_product_id_id_index").on(table.productId, table.id),
  ],
);

/** Corrections of the quantity of a movement. */
export const movementChanges = sqliteTable(
  "movement_changes",
  {
    id: integer("id").primaryKey(),
    movementId: integer("movement_id")
      .notNull()
      .references(() => movements.id),
    /** Both quantities are signed thousandths, like the movement's own. */
    oldQuantity: integer("old_quantity").notNull(),
    newQuantity: integer("new_quantity").notNull(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    changedAt: integer("changed_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("movement_changes_movement_id_index").on(table.movementId)],
);
