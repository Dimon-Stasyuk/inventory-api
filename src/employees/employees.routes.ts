import express, { Router } from "express";
import { requireAdmin } from "../auth/access.ts";
import type { Db } from "../db/client.ts";
import { ApiError } from "../errors.ts";
import { readBodyField } from "../request-body.ts";
import {
  activateEmployee,
  createEmployee,
  deactivateEmployee,
  listEmployees,
  parseEmployeeId,
  parsePassword,
  parseRole,
  parseUsername,
  setEmployeePassword,
  toManagedEmployeeBody,
} from "./employees.ts";

export function employeeRoutes(db: Db) {
  const router = Router();

  router.get("/employees", requireAdmin, (_req, res) => {
    res.json({ employees: listEmployees(db).map(toManagedEmployeeBody) });
  });

  router.post("/employees", requireAdmin, express.json(), async (req, res) => {
    const employee = await createEmployee(db, {
      username: parseUsername(readBodyField(req.body, "username")),
      password: parsePassword(readBodyField(req.body, "password")),
      role: parseRole(readBodyField(req.body, "role")),
    });
    res.status(201).json({ employee: toManagedEmployeeBody(employee) });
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

  router.post("/employees/:id/deactivate", requireAdmin, (req, res) => {
    const id = parseEmployeeId(req.params.id);
    // Keeps at least one admin active: whoever deactivates others stays.
    if (id === res.locals.employee.id) {
      throw new ApiError(
        409,
        "CANNOT_DEACTIVATE_SELF",
        "You cannot deactivate yourself",
      );
    }
    res.json({ employee: toManagedEmployeeBody(deactivateEmployee(db, id)) });
  });

  router.post("/employees/:id/activate", requireAdmin, (req, res) => {
    const employee = activateEmployee(db, parseEmployeeId(req.params.id));
    res.json({ employee: toManagedEmployeeBody(employee) });
  });

  return router;
}
