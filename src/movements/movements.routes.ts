import express, { Router } from "express";
import type { Db } from "../db/client.ts";
import { parseProductId } from "../products/products.ts";
import { fromThousandths, parseQuantity } from "../quantity.ts";
import { readBodyField } from "../request-body.ts";
import { parseComment, recordReceipt, toMovementBody } from "./movements.ts";

export function movementRoutes(db: Db) {
  const router = Router();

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

  return router;
}
