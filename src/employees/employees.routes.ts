import express, { Router } from "express";
import { requireAdmin } from "../auth/access.ts";
import type { Db } from "../db/client.ts";
import { readBodyField } from "../request-body.ts";
import {
  createEmployee,
  listEmployees,
  parseEmployeeId,
  parsePassword,
  parseRole,
  parseUsername,
  setEmployeePassword,
  toEmployeeBody,
} from "./employees.ts";

export function employeeRoutes(db: Db) {
  const router = Router();

  router.get("/employees", requireAdmin, (_req, res) => {
    res.json({ employees: listEmployees(db).map(toEmployeeBody) });
  });

  router.post("/employees", requireAdmin, express.json(), async (req, res) => {
    const employee = await createEmployee(db, {
      username: parseUsername(readBodyField(req.body, "username")),
      password: parsePassword(readBodyField(req.body, "password")),
      role: parseRole(readBodyField(req.body, "role")),
    });
    res.status(201).json({ employee: toEmployeeBody(employee) });
  });

  router.put(
    "/employees/:id/password",
    requireAdmin,
    express.json(),
    async (req, res) => {
      // Before the id, so that a bad password gets 400 whatever the id is.
      const password = parsePassword(readBodyField(req.body, "password"));
      await setEmployeePassword(db, parseEmployeeId(req.params.id), password);
      res.status(204).end();
    },
  );

  return router;
}
