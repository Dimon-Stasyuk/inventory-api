import express, { Router } from "express";
import { requireAdmin } from "../auth/access.ts";
import type { Db } from "../db/client.ts";
import { validationError } from "../errors.ts";
import { readBodyField } from "../request-body.ts";
import {
  activateProduct,
  createProduct,
  deactivateProduct,
  listProducts,
  parseProductId,
  parseProductName,
  parseUnit,
  toProductBody,
  updateProduct,
} from "./products.ts";

export function productRoutes(db: Db) {
  const router = Router();

  router.get("/products", (_req, res) => {
    res.json({ products: listProducts(db).map(toProductBody) });
  });

  router.post("/products", express.json(), (req, res) => {
    const product = createProduct(db, {
      name: parseProductName(readBodyField(req.body, "name")),
      unit: parseUnit(readBodyField(req.body, "unit")),
    });
    res.status(201).json({ product: toProductBody(product) });
  });

  router.patch("/products/:id", requireAdmin, express.json(), (req, res) => {
    // Before the id, so that bad input gets 400 whatever the id is.
    const name = readBodyField(req.body, "name");
    const unit = readBodyField(req.body, "unit");
    if (name === undefined && unit === undefined) {
      throw validationError("name or unit is required");
    }
    const input = {
      name: name === undefined ? undefined : parseProductName(name),
      unit: unit === undefined ? undefined : parseUnit(unit),
    };
    const product = updateProduct(db, parseProductId(req.params.id), input);
    res.json({ product: toProductBody(product) });
  });

  router.post("/products/:id/deactivate", requireAdmin, (req, res) => {
    const product = deactivateProduct(db, parseProductId(req.params.id));
    res.json({ product: toProductBody(product) });
  });

  router.post("/products/:id/activate", requireAdmin, (req, res) => {
    const product = activateProduct(db, parseProductId(req.params.id));
    res.json({ product: toProductBody(product) });
  });

  return router;
}
