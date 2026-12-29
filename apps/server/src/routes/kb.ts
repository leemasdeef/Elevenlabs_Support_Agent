import { Router } from "express";
import type { KbSearchIndex } from "../kb-search.js";

export function createKbRouter(kb: KbSearchIndex): Router {
  const router = Router();

  router.get("/search", (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q : "";
    const results = kb.search(query);
    res.json({ query, results });
  });

  router.get("/:id", (req, res) => {
    const doc = kb.getById(req.params.id);
    if (!doc) {
      res.status(404).json({ error: "Runbook not found" });
      return;
    }
    res.json({ doc });
  });

  return router;
}
