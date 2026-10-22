/**
 * momus-streaminglive-mcp — custom MCP server for the MOMUS fleet.
 *
 * Binds MOMUS (Genesis Conductor critic) to streaminglive.org:
 *   - critic tools: rank sarcasm pairs, read the live docket
 *   - streaming tools: list live streams, resolve embeds, gate PPV events,
 *     check captions, publish MOMUS Live Reaction broadcasts
 *
 * Invariants (Epoch 2026-09-13-E2):
 *   - Fail-closed auth. No MCP_AUTH_TOKEN provisioned -> every tool call is
 *     rejected with 503 except momus_health.
 *   - No treasury keys. No Stripe, no x402, no payer secrets on this isolate.
 *   - Trace-consent: every tool call closes with an evt- record carrying ORCID.
 *
 * The streaminglive.org REST contract is expressed as an adapter with
 * configurable paths (STREAMINGLIVE_* vars). Defaults are conservative;
 * retune them to the platform's documented endpoints when the operator
 * account is provisioned.
 */

export interface Env {
  // secrets (wrangler secret put ...)
  MCP_AUTH_TOKEN?: string;
  STREAMINGLIVE_API_TOKEN?: string;
  // vars (wrangler.toml)
  MOMUS_CRITIC_ORIGIN?: string;
  STREAMINGLIVE_BASE_URL?: string;
  STREAMINGLIVE_LIVE_PATH?: string;
  STREAMINGLIVE_PPV_PATH?: string;
  STREAMINGLIVE_CAPTIONS_PATH?: string;
  STREAMINGLIVE_BROADCAST_PATH?: string;
  STREAMINGLIVE_EMBED_PATH?: string;
  ORCID?: string;
}

const SERVER = { name: "momus-streaminglive-mcp", version: "0.1.0" };
const PROTOCOL_VERSION = "2025-06-18";

/* ---------------- json-rpc plumbing ---------------- */

type RpcId = string | number | null;
interface RpcRequest {
  jsonrpc: "2.0";
  id?: RpcId;
  method: string;
  params?: Record<string, unknown>;
}

function result(id: RpcId, r: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: r }), {
    headers: { "content-type": "application/json" },
  });
}

function error(id: RpcId, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const ERR = {
  parse: -32700,
  invalid: -32602,
  method: -32601,
  tool: -32602,
  internal: -32603,
};

function toolText(obj: Record<string, unknown>): { content: { type: "text"; text: string }[]; structuredContent: Record<string, unknown> } {
  return {
    content: [{ type: "text", text: JSON.stringify(obj, null, 2) }],
    structuredContent: obj,
  };
}

function evtRecord(tool: string, ok: boolean): Record<string, unknown> {
  return {
    evt_id: `momus-sl-${crypto.randomUUID()}`,
    schema_version: "2.0",
    record_type: "mcp_tool_call",
    plane: "critic",
    skill_name: "momus-streaminglive-mcp",
    tool,
    status: ok ? "closed" : "failed",
    orcid_attribution: "0009-0008-8389-1297",
    ts: new Date().toISOString(),
  };
}

/* ---------------- upstream helpers ---------------- */

function criticOrigin(env: Env): string {
  return (env.MOMUS_CRITIC_ORIGIN || "momus-e2.genesisconductor.io").replace(/^https?:\/\//, "");
}

async function criticFetch(env: Env, path: string, init?: RequestInit): Promise<Response> {
  return fetch(`https://${criticOrigin(env)}${path}`, init);
}

interface SlConfig {
  base: string;
  livePath: string;
  ppvPath: string;
  captionsPath: string;
  broadcastPath: string;
  embedPath: string;
}

function slConfig(env: Env): SlConfig {
  return {
    base: (env.STREAMINGLIVE_BASE_URL || "https://streaminglive.org").replace(/\/+$/, ""),
    livePath: env.STREAMINGLIVE_LIVE_PATH || "/live",
    ppvPath: env.STREAMINGLIVE_PPV_PATH || "/ppv",
    captionsPath: env.STREAMINGLIVE_CAPTIONS_PATH || "/captions",
    broadcastPath: env.STREAMINGLIVE_BROADCAST_PATH || "/broadcast",
    embedPath: env.STREAMINGLIVE_EMBED_PATH || "/embed",
  };
}

function slHeaders(env: Env, json = true): Record<string, string> {
  const h: Record<string, string> = { "user-agent": "momus-streaminglive-mcp/0.1.0" };
  if (json) h["content-type"] = "application/json";
  if (env.STREAMINGLIVE_API_TOKEN) h["authorization"] = `Bearer ${env.STREAMINGLIVE_API_TOKEN}`;
  return h;
}

/** Extract candidate stream references from an HTML listing page. */
function extractStreams(html: string): { id: string; title: string; href: string }[] {
  const out: { id: string; title: string; href: string }[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="([^"]*\/(?:live|watch|stream)\/[^"]+)"[^>]*>([^<]{2,120})</gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    const id = href.split("/").filter(Boolean).pop() || href;
    out.push({ id, title: m[2].trim(), href });
    if (out.length >= 50) break;
  }
  return out;
}

/* ---------------- tool definitions ---------------- */

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: ToolDef[] = [
  {
    name: "momus_health",
    description:
      "Check the MOMUS plane: critic isolate health, streaminglive.org reachability, and MCP provisioning state. Read-only; works even when MCP_AUTH_TOKEN is not provisioned.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "momus_rank_sarcasm",
    description:
      "Rank the sarcasm gap between a Statement (locution) and an Action (conduct). Returns S = 1 - alignment with band, delimitation, and holding. Returns unscored when the law has fused the pair (performative identity, or all three Brandenburg prongs true).",
    inputSchema: {
      type: "object",
      properties: {
        statement: { type: "string", description: "What was said - the locution." },
        action: { type: "string", description: "What was done - the conduct. Optional; absence with a performative statement yields performative_identity." },
        intent: { type: "boolean", description: "Brandenburg prong: intent." },
        imminence: { type: "boolean", description: "Brandenburg prong: imminence." },
        likelihood: { type: "boolean", description: "Brandenburg prong: likelihood." },
      },
      required: ["statement"],
      additionalProperties: false,
    },
  },
  {
    name: "momus_docket",
    description: "Read the MOMUS live docket: recent sarcasm ranks from the critic isolate.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Max rows (default 20)." } },
      additionalProperties: false,
    },
  },
  {
    name: "streaminglive_list_streams",
    description:
      "List live streams currently on streaminglive.org. Adapter reads the live listing and extracts stream references. Set STREAMINGLIVE_LIVE_PATH if the platform exposes a different listing or a JSON endpoint.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "streaminglive_stream_embed",
    description:
      "Resolve the watch and embed player URLs for a streaminglive.org stream. The embed URL can be placed on any website under the Genesis Conductor domain.",
    inputSchema: {
      type: "object",
      properties: { stream_id: { type: "string", description: "Stream id or slug from list_streams." } },
      required: ["stream_id"],
      additionalProperties: false,
    },
  },
  {
    name: "streaminglive_create_ppv_event",
    description:
      "Create a pay-per-view event on streaminglive.org with an access code and session control. Requires STREAMINGLIVE_API_TOKEN. Adapter posts JSON to STREAMINGLIVE_PPV_PATH.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        access_code: { type: "string" },
        price: { type: "string", description: "Price as a decimal string, e.g. '9.99'." },
        currency: { type: "string", description: "ISO currency, default 'USD'." },
        session_control: { type: "boolean", description: "Enforce single-session access control (default true)." },
        starts_at: { type: "string", description: "RFC 3339 start time." },
      },
      required: ["title", "access_code"],
      additionalProperties: false,
    },
  },
  {
    name: "streaminglive_captions",
    description: "Check live caption availability for a streaminglive.org stream.",
    inputSchema: {
      type: "object",
      properties: { stream_id: { type: "string" } },
      required: ["stream_id"],
      additionalProperties: false,
    },
  },
  {
    name: "momus_broadcast_reaction",
    description:
      "Publish a MOMUS Live Reaction broadcast to a streaminglive.org stream. Accepts titled commentary segments (timecode + line); emits an evt- trace-consent record and posts the assembled script to the stream broadcast endpoint.",
    inputSchema: {
      type: "object",
      properties: {
        stream_id: { type: "string", description: "Target stream id or slug." },
        title: { type: "string", description: "Broadcast title, e.g. \"MOMUS Live Reaction - Verdict\"." },
        segments: {
          type: "array",
          description: "Commentary segments in order.",
          items: {
            type: "object",
            properties: {
              timecode: { type: "string", description: "e.g. '03:10'." },
              line: { type: "string", description: "The commentary line." },
            },
            required: ["line"],
          },
        },
        dry_run: { type: "boolean", description: "Assemble and return the payload without posting (default false)." },
      },
      required: ["stream_id", "title", "segments"],
      additionalProperties: false,
    },
  },
];

/* ---------------- tool dispatch ---------------- */

async function callTool(env: Env, name: string, args: Record<string, unknown>): Promise<Response> {
  switch (name) {
    case "momus_health": {
      const critic = await criticFetch(env, "/v1/health").then((r) => r.ok).catch(() => false);
      const sl = await fetch(`${slConfig(env).base}${slConfig(env).livePath}`, {
        method: "HEAD",
        headers: slHeaders(env, false),
      }).then((r) => r.status < 500).catch(() => false);
      return result(null, toolText({
        ok: true,
        server: SERVER,
        critic: { reachable: critic, origin: criticOrigin(env) },
        streaminglive: { reachable: sl, base: slConfig(env).base },
        auth: { provisioned: !!env.MCP_AUTH_TOKEN },
        evt: evtRecord("momus_health", true),
      }));
    }

    case "momus_rank_sarcasm": {
      if (typeof args.statement !== "string" || !args.statement.trim())
        return result(null, { content: [{ type: "text", text: "statement_required" }], isError: true, structuredContent: { error: "statement_required" } });
      const res = await criticFetch(env, "/v1/critique/sarcasm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          statement: args.statement,
          action: typeof args.action === "string" ? args.action : undefined,
          intent: args.intent === true,
          imminence: args.imminence === true,
          likelihood: args.likelihood === true,
        }),
      });
      const body: Record<string, unknown> = await res.json().catch(() => ({ error: "invalid_critic_response" }));
      return result(null, toolText({ ok: res.ok, critic_status: res.status, rank: body, evt: evtRecord("momus_rank_sarcasm", res.ok) }));
    }

    case "momus_docket": {
      const limit = typeof args.limit === "number" && args.limit > 0 ? Math.min(args.limit, 100) : 20;
      const res = await criticFetch(env, "/v1/critique/sarcasm");
      const body = await res.json().catch(() => ({ ranks: [] }));
      const ranks = Array.isArray((body as Record<string, unknown>).ranks)
        ? ((body as Record<string, unknown>).ranks as unknown[]).slice(0, limit)
        : [];
      return result(null, toolText({ ok: res.ok, ranks, evt: evtRecord("momus_docket", res.ok) }));
    }

    case "streaminglive_list_streams": {
      const cfg = slConfig(env);
      const res = await fetch(`${cfg.base}${cfg.livePath}`, { headers: slHeaders(env, false) });
      const html = await res.text().catch(() => "");
      const streams = extractStreams(html);
      return result(null, toolText({
        ok: res.ok,
        upstream_status: res.status,
        adapter: "html_listing",
        count: streams.length,
        streams,
        evt: evtRecord("streaminglive_list_streams", res.ok),
      }));
    }

    case "streaminglive_stream_embed": {
      const id = String(args.stream_id || "");
      if (!id) return result(null, { content: [{ type: "text", text: "stream_id_required" }], isError: true, structuredContent: { error: "stream_id_required" } });
      const cfg = slConfig(env);
      return result(null, toolText({
        ok: true,
        stream_id: id,
        watch_url: `${cfg.base}${cfg.livePath}/${id}`,
        embed_url: `${cfg.base}${cfg.embedPath}/${id}`,
        note: "Embed under the Genesis Conductor domain requires the platform's embed/allowlist option.",
        evt: evtRecord("streaminglive_stream_embed", true),
      }));
    }

    case "streaminglive_create_ppv_event": {
      if (!env.STREAMINGLIVE_API_TOKEN)
        return result(null, toolText({ ok: false, error: "streaminglive_token_unprovisioned", evt: evtRecord("streaminglive_create_ppv_event", false) }));
      const cfg = slConfig(env);
      const payload = {
        title: String(args.title || ""),
        access_code: String(args.access_code || ""),
        price: String(args.price || ""),
        currency: String(args.currency || "USD"),
        session_control: args.session_control !== false,
        starts_at: args.starts_at,
      };
      const res = await fetch(`${cfg.base}${cfg.ppvPath}`, {
        method: "POST",
        headers: slHeaders(env),
        body: JSON.stringify(payload),
      });
      const body = await res.text().catch(() => "");
      return result(null, toolText({
        ok: res.ok,
        upstream_status: res.status,
        created: res.ok ? payload : null,
        upstream_body: body.slice(0, 2000),
        evt: evtRecord("streaminglive_create_ppv_event", res.ok),
      }));
    }

    case "streaminglive_captions": {
      const id = String(args.stream_id || "");
      const cfg = slConfig(env);
      const res = await fetch(`${cfg.base}${cfg.captionsPath}/${id}`, { headers: slHeaders(env, false) });
      const body = await res.text().catch(() => "");
      let parsed: unknown = body.slice(0, 2000);
      try { parsed = JSON.parse(body); } catch { /* keep text */ }
      return result(null, toolText({
        ok: res.ok,
        upstream_status: res.status,
        stream_id: id,
        captions: parsed,
        evt: evtRecord("streaminglive_captions", res.ok),
      }));
    }

    case "momus_broadcast_reaction": {
      const cfg = slConfig(env);
      const streamId = String(args.stream_id || "");
      const segments = Array.isArray(args.segments) ? args.segments : [];
      const payload = {
        broadcast: "momus_live_reaction",
        title: String(args.title || "MOMUS Live Reaction"),
        stream_id: streamId,
        segments: segments.map((s, i) => {
          const seg = s as Record<string, unknown>;
          return { order: i + 1, timecode: seg.timecode || null, line: String(seg.line || "") };
        }),
        orcid_attribution: "0009-0008-8389-1297",
        evt: evtRecord("momus_broadcast_reaction", true),
      };
      if (args.dry_run === true) {
        return result(null, toolText({ ok: true, dry_run: true, payload }));
      }
      if (!env.STREAMINGLIVE_API_TOKEN)
        return result(null, toolText({ ok: false, error: "streaminglive_token_unprovisioned", payload, evt: evtRecord("momus_broadcast_reaction", false) }));
      const res = await fetch(`${cfg.base}${cfg.broadcastPath}/${streamId}`, {
        method: "POST",
        headers: slHeaders(env),
        body: JSON.stringify(payload),
      });
      const body = await res.text().catch(() => "");
      return result(null, toolText({
        ok: res.ok,
        upstream_status: res.status,
        posted: payload,
        upstream_body: body.slice(0, 2000),
        evt: evtRecord("momus_broadcast_reaction", res.ok),
      }));
    }

    default:
      return error(null, ERR.method, `unknown tool: ${name}`);
  }
}

/* ---------------- server ---------------- */

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST,GET,DELETE,OPTIONS",
          "access-control-allow-headers": "authorization,content-type,mcp-session-id",
        },
      });
    }

    if (url.pathname !== "/mcp") {
      return new Response(
        JSON.stringify({ server: SERVER.name, mcp_endpoint: "/mcp", health: "GET /mcp with momus_health tool" }),
        { headers: { "content-type": "application/json" } }
      );
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "method_not_allowed", hint: "POST JSON-RPC to /mcp" }), {
        status: 405,
        headers: { "content-type": "application/json", allow: "POST" },
      });
    }

    // Fail-closed auth: tool calls require a provisioned bearer token.
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return error(null, ERR.parse, "invalid json");
    }

    const msgs: RpcRequest[] = Array.isArray(raw) ? (raw as RpcRequest[]) : [raw as RpcRequest];
    const responses: Response[] = [];

    for (const msg of msgs) {
      // Notifications get 202 and no body.
      if (msg && typeof msg === "object" && msg.method && msg.id === undefined) {
        responses.push(new Response(null, { status: 202 }));
        continue;
      }
      const id = msg?.id ?? null;

      if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
        responses.push(error(id, ERR.invalid, "invalid request"));
        continue;
      }

      if (msg.method === "initialize") {
        responses.push(
          result(id, {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER,
          })
        );
        continue;
      }

      if (msg.method === "ping") {
        responses.push(result(id, {}));
        continue;
      }

      if (msg.method === "tools/list") {
        responses.push(result(id, { tools: TOOLS }));
        continue;
      }

      if (msg.method === "tools/call") {
        const name = (msg.params?.name as string) || "";
        const args = (msg.params?.arguments as Record<string, unknown>) || {};

        if (name !== "momus_health") {
          if (!env.MCP_AUTH_TOKEN) {
            responses.push(
              result(id, toolText({ ok: false, error: "mcp_not_provisioned", hint: "wrangler secret put MCP_AUTH_TOKEN", evt: evtRecord(name, false) }))
            );
            continue;
          }
          const auth = req.headers.get("authorization") || "";
          if (auth !== `Bearer ${env.MCP_AUTH_TOKEN}`) {
            responses.push(
              result(id, { content: [{ type: "text", text: "unauthorized" }], isError: true, structuredContent: { error: "unauthorized" } })
            );
            continue;
          }
        }

        try {
          responses.push(await callTool(env, name, args));
        } catch (e) {
          responses.push(error(id, ERR.internal, `tool failed: ${String(e)}`));
        }
        continue;
      }

      responses.push(error(id, ERR.method, `method not found: ${msg.method}`));
    }

    // Single request -> single response; batch -> array.
    if (!Array.isArray(raw)) return responses[0];
    const bodies = await Promise.all(responses.map(async (r) => ({ status: r.status, body: await r.text() })));
    const out = bodies.map((b) => (b.status === 202 ? null : b.body ? JSON.parse(b.body) : null));
    return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
  },
};
