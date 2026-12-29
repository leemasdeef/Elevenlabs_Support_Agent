import {
  CreateTicketInputSchema,
  UpdateTicketInputSchema,
  computeTicketInsights,
  formatProductGapDigest,
  redactSecrets,
  redactTicketInput,
} from "@triage/shared";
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

  // Mount /insights BEFORE /:id so Express does not treat "insights" as a ticket ID.
  router.get("/insights", (_req, res) => {
    const insights = computeTicketInsights(store.list());
    const markdownDigest = formatProductGapDigest(insights);
    res.json({ insights, markdownDigest });
  });

  router.get("/:id", (req, res) => {
    const ticket = store.getById(req.params.id);
    if (!ticket) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    res.json({ ticket });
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

  router.patch("/:id", (req, res) => {
    const parsed = UpdateTicketInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid ticket update payload",
        details: parsed.error.flatten(),
      });
      return;
    }

    let resolutionNotes = parsed.data.resolutionNotes;
    let redactionCount = 0;
    let matchedPatterns: string[] = [];

    if (resolutionNotes !== undefined && resolutionNotes.length > 0) {
      const redacted = redactSecrets(resolutionNotes);
      resolutionNotes = redacted.value;
      redactionCount = redacted.redactionCount;
      matchedPatterns = redacted.matchedPatterns;
    }

    const ticket = store.update(req.params.id, {
      status: parsed.data.status,
      resolutionNotes,
      secretsRedacted: redactionCount > 0,
    });

    if (!ticket) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }

    res.json({
      ticket,
      redactionApplied: {
        count: redactionCount,
        patterns: matchedPatterns,
      },
    });
  });

  router.delete("/:id", (req, res) => {
    const deleted = store.delete(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  });

  return router;
}
