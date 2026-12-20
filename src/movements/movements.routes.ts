import express, { Router } from "express";
import { requireAdmin } from "../auth/access.ts";
import type { Db } from "../db/client.ts";
import { parseProductId } from "../products/products.ts";
import {
  fromThousandths,
  parseActualStock,
  parseQuantity,
} from "../quantity.ts";
import { readBodyField } from "../request-body.ts";
import {
  listMovements,
  parseBefore,
  parseComment,
  parseReason,
  parseRequiredComment,
  recordAdjustment,
  recordReceipt,
  recordWithdrawal,
  toMovementBody,
} from "./movements.ts";

export function movementRoutes(db: Db) {
  const router = Router();

  router.get("/products/:id/movements", (req, res) => {
    // Parsed first, so that bad input gets 400 whatever the product id is.
    const before = parseBefore(req.query.before);
    const productId = parseProductId(req.params.id);
    const movements = listMovements(db, productId, before);
    res.json({ movements: movements.map(toMovementBody) });
  });

  router.post("/products/:id/receipts", express.json(), (req, res) => {
    // Before the id, so that bad input gets 400 whatever the id is.
    const quantity = parseQuantity(readBodyField(req.body, "quantity"));
    const comment = parseComment(readBodyField(req.body, "comment"));
    const { movement, stock } = recordReceipt(db, {
      quantity,
      comment,
      productId: parseProductId(req.params.id),
      employee: res.locals.employee,
    });
    res.status(201).json({
      movement: toMovementBody(movement),
      stock: fromThousandths(stock),
    });
  });

  router.post("/products/:id/withdrawals", express.json(), (req, res) => {
    // Before the id, so that bad input gets 400 whatever the id is.
    const quantity = parseQuantity(readBodyField(req.body, "quantity"));
    const reason = parseReason(readBodyField(req.body, "reason"));
    const comment = parseComment(readBodyField(req.body, "comment"));
    const { movement, stock } = recordWithdrawal(db, {
      quantity,
      reason,
      comment,
      productId: parseProductId(req.params.id),
      employee: res.locals.employee,
    });
    res.status(201).json({
      movement: toMovementBody(movement),
      stock: fromThousandths(stock),
    });
  });

  router.post(
    "/products/:id/adjustments",
    requireAdmin,
    express.json(),
    (req, res) => {
      // Before the id, so that bad input gets 400 whatever the id is.
      const actualStock = parseActualStock(
        readBodyField(req.body, "actualStock"),
      );
      const comment = parseRequiredComment(readBodyField(req.body, "comment"));
      const { movement, stock } = recordAdjustment(db, {
        actualStock,
        comment,
        productId: parseProductId(req.params.id),
        employee: res.locals.employee,
      });
      res.status(201).json({
        movement: toMovementBody(movement),
        stock: fromThousandths(stock),
      });
    },
  );

  return router;
}
