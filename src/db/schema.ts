import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
