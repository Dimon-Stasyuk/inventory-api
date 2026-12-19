import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { readBodyField } from "../request-body.ts";
import {
  createProduct,
  listProducts,
  parseProductName,
  parseUnit,
  toProductBody,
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

  return router;
}
