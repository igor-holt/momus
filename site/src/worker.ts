/**
 * momus-site worker — serves the MOMUS critic UI at momus.genesisconductor.com
 * and proxies /v1/critique/* to the critic isolate.
 *
 * Invariants (Epoch 2026-09-13-E2):
 *  - This worker holds no keys of any kind.
 *  - The critic isolate holds no treasury keys.
 *  - Treasury (Stripe / x402) stays on momus-deployer.
 */

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  CRITIC_ORIGIN: string; // e.g. "momus-e2.genesisconductor.io"
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json",
      "x-content-type-options": "nosniff",
      ...CORS,
    },
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") return json(null);

    // Proxy the critic isolate, same-origin. Keeps the browser off CORS
    // and keeps the critic the only thing that ever sees a /v1/critique request.
    if (url.pathname.startsWith("/v1/critique")) {
      if (!env.CRITIC_ORIGIN) return json({ error: "critic_origin_unbound" }, 503);
      const upstream = new URL(req.url);
      upstream.protocol = "https:";
      upstream.host = env.CRITIC_ORIGIN;
      upstream.port = "";

      const init: RequestInit = {
        method: req.method,
        headers: { "content-type": "application/json" },
      };
      if (req.method !== "GET" && req.method !== "HEAD") {
        init.body = await req.text();
      }

      try {
        const res = await fetch(upstream.toString(), init);
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
        out.headers.set("x-momus-plane", "critic");
        return out;
      } catch {
        return json({ error: "critic_unreachable", hint: "local isolate fallback active in UI" }, 502);
      }
    }

    // Everything else: static assets (the UI).
    const asset = await env.ASSETS.fetch(req);
    const out = new Response(asset.body, asset);
    out.headers.set("x-content-type-options", "nosniff");
    out.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    out.headers.set("x-frame-options", "DENY");
    return out;
  },
};
