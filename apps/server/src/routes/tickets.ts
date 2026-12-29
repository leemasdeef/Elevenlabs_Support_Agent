import { CreateTicketInputSchema, redactTicketInput } from "@triage/shared";
import { type RequestHandler, Router } from "express";
import type { TicketStore } from "../tickets-store.js";

export function createTicketsRouter(
  store: TicketStore,
  createTicketLimiter?: RequestHandler,
): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ tickets: store.list() });
  });

  const postHandlers: RequestHandler[] = [];
  if (createTicketLimiter) {
    postHandlers.push(createTicketLimiter);
  }

  router.post("/", ...postHandlers, (req, res) => {
    const parsed = CreateTicketInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid ticket payload",
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const redacted = redactTicketInput(parsed.data);
    const ticket = store.create({
      ...redacted.data,
      secretsRedacted: redacted.redactionCount > 0,
    });

    res.status(201).json({
      ticket,
      redactionApplied: {
        count: redacted.redactionCount,
        patterns: redacted.matchedPatterns,
      },
    });
  });

  return router;
}
