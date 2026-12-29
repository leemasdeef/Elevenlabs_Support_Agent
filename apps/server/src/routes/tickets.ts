import { CreateTicketInputSchema } from "@triage/shared";
import { Router } from "express";
import type { TicketStore } from "../tickets-store.js";

export function createTicketsRouter(store: TicketStore): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ tickets: store.list() });
  });

  router.post("/", (req, res) => {
    const parsed = CreateTicketInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid ticket payload",
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const ticket = store.create(parsed.data);
    res.status(201).json({ ticket });
  });

  return router;
}
