import { Router } from "express";
import type { KbSearchIndex } from "../kb-search.js";

export function createKbRouter(kb: KbSearchIndex): Router {
  const router = Router();

  router.get("/search", (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q : "";
    const results = kb.search(query);
    res.json({ query, results });
  });

  return router;
}
