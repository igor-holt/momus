/**
 * MOMUS critic isolate — Epoch E2.1
 * Routes only /v1/critique*. Holds no Stripe, x402, or payer keys.
 */
import { rankSarcasm, type RankInput, type RankResult } from "./sarcasm";

type DocketRow = {
  rank_id: string;
  band: string;
  delimitation: string;
  sarcasm: number;
  holding: string;
  created_at: number;
};

const docket: DocketRow[] = [];
const MAX_DOCKET = 100;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "x-content-type-options": "nosniff",
    },
  });
}

function remember(result: RankResult) {
  docket.unshift({
    rank_id: result.rank_id,
    band: result.band ?? (result.status === "unscored" ? "unscored" : "aligned"),
    delimitation: result.delimitation,
    sarcasm: result.sarcasm ?? 0,
    holding: result.holding,
    created_at: Date.now(),
  });
  if (docket.length > MAX_DOCKET) docket.length = MAX_DOCKET;
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return json(null);

    if (url.pathname === "/v1/critique/sarcasm" && req.method === "GET") {
      return json({ ranks: docket });
    }

    if (url.pathname === "/v1/critique/sarcasm" && req.method === "POST") {
      let body: RankInput;
      try {
        body = (await req.json()) as RankInput;
      } catch {
        return json({ error: "invalid_json" }, 400);
      }
      if (!body?.statement || typeof body.statement !== "string") {
        return json({ error: "statement_required" }, 400);
      }
      const result = rankSarcasm(body);
      remember(result);
      return json(result);
    }

    if (url.pathname.startsWith("/v1/critique")) {
      return json({ error: "not_found" }, 404);
    }

    return json({ error: "critic_only", hint: "/v1/critique/sarcasm" }, 404);
  },
};
