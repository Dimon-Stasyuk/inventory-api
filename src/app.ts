import express from "express";
import { requireSession } from "./auth/access.ts";
import { authRoutes, loginRoutes } from "./auth/auth.routes.ts";
import type { Db } from "./db/client.ts";
import { employeeRoutes } from "./employees/employees.routes.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";
import { healthRoutes } from "./health/health.routes.ts";
import { movementRoutes } from "./movements/movements.routes.ts";
import { productRoutes } from "./products/products.routes.ts";

export function createApp(db: Db) {
  const app = express();

  app.use(healthRoutes(db));
  app.use(loginRoutes(db));

  // Everything below requires a session.
  app.use(requireSession(db));
  app.use(authRoutes(db));
  app.use(employeeRoutes(db));
  app.use(productRoutes(db));
  app.use(movementRoutes(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
