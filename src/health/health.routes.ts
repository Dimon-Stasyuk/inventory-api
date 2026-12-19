import { sql } from "drizzle-orm";
import { Router } from "express";
import type { Db } from "../db/client.ts";

export function healthRoutes(db: Db) {
  const router = Router();

  router.get("/health", (_req, res) => {
    try {
      // SELECT 1 would not touch the database file; reading the schema does.
      db.get(sql`select count(*) from sqlite_schema`);
      res.json({ status: "ok" });
    } catch (error) {
      console.error("Health check failed:", error);
      res.status(503).json({ status: "error" });
    }
  });

  return router;
}
