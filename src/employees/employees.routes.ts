import express, { Router } from "express";
import { recheckSession, requireAdmin } from "../auth/access.ts";
import type { Db } from "../db/client.ts";
import { ApiError } from "../errors.ts";
import { bodyField } from "../request-body.ts";
import {
  activateEmployee,
  createEmployee,
  deactivateEmployee,
  type Employee,
  employeeNotFound,
  listEmployees,
  parsePassword,
  parseRole,
  parseUsername,
  setPassword,
  toEmployeeBody,
} from "./employees.ts";

export function employeeRoutes(db: Db) {
  const router = Router();

  router.get("/employees", requireAdmin, (_req, res) => {
    res.json({ employees: listEmployees(db).map(toManagedEmployeeBody) });
  });

  router.post("/employees", requireAdmin, express.json(), async (req, res) => {
    const input = {
      username: parseUsername(bodyField(req.body, "username")),
      password: parsePassword(bodyField(req.body, "password")),
      role: parseRole(bodyField(req.body, "role")),
    };
    const employee = await createEmployee(db, input, () =>
      recheckSession(db, res),
    );
    res.status(201).json({ employee: toManagedEmployeeBody(employee) });
  });

  router.put(
    "/employees/:id/password",
    requireAdmin,
    express.json(),
    async (req, res) => {
      const password = parsePassword(bodyField(req.body, "password"));
      await setPassword(db, parseId(req.params.id), password, () =>
        recheckSession(db, res),
      );
      res.status(204).end();
    },
  );

  router.post("/employees/:id/deactivate", requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (id === res.locals.employee.id) {
      throw new ApiError(
        409,
        "CANNOT_DEACTIVATE_SELF",
        "You cannot deactivate yourself",
      );
    }
    const employee = deactivateEmployee(db, id);
    res.json({ employee: toManagedEmployeeBody(employee) });
  });

  router.post("/employees/:id/activate", requireAdmin, (req, res) => {
    const employee = activateEmployee(db, parseId(req.params.id));
    res.json({ employee: toManagedEmployeeBody(employee) });
  });

  return router;
}

function parseId(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw employeeNotFound();
  }
  return Number(value);
}

function toManagedEmployeeBody(employee: Employee) {
  return {
    ...toEmployeeBody(employee),
    active: employee.deactivatedAt === null,
  };
}
