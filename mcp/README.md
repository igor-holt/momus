# momus-streaminglive-mcp

Custom MCP server for the MOMUS fleet. Binds the Genesis Conductor critic to
streaminglive.org and the critic isolate.

## Protocol

Streamable HTTP MCP (JSON-RPC 2.0) at `POST /mcp`. Zero dependencies — a single
Cloudflare Worker file.

## Tools

| Tool | Duty |
|---|---|
| `momus_health` | Critic isolate + streaminglive.org reachability, provisioning state. Read-only, works unauthenticated. |
| `momus_rank_sarcasm` | Rank the gap between Statement and Action. Returns `S = 1 − alignment`, band, delimitation, holding. Unscored when the law has fused the pair. |
| `momus_docket` | Recent ranks from the critic isolate. |
| `streaminglive_list_streams` | Extract live stream references from the streaminglive.org listing. |
| `streaminglive_stream_embed` | Resolve watch + embed player URLs for a stream. |
| `streaminglive_create_ppv_event` | Create a PPV event with an access code and session control. Requires the platform token. |
| `streaminglive_captions` | Caption availability for a stream. |
| `momus_broadcast_reaction` | Assemble and publish a MOMUS Live Reaction broadcast; emits an evt- trace-consent record. `dry_run: true` assembles without posting. |

## Provisioning

```bash
cd mcp
wrangler deploy
wrangler secret put MCP_AUTH_TOKEN        # fail-closed gate for tool calls
wrangler secret put STREAMINGLIVE_API_TOKEN
```

Without `MCP_AUTH_TOKEN` every tool call except `momus_health` returns
`mcp_not_provisioned`. That is the MOMUS fail-closed invariant, not a bug.

## Client configuration

Claude Desktop / any MCP client over streamable HTTP:

```json
{
  "mcpServers": {
    "momus-streaminglive": {
      "url": "https://momus-streaminglive-mcp.<your-subdomain>.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <MCP_AUTH_TOKEN>" }
    }
  }
}
```

## streaminglive.org adapter

The platform REST contract is expressed as configurable paths
(`STREAMINGLIVE_*` vars in `wrangler.toml`). Defaults
(`/live`, `/ppv`, `/captions`, `/broadcast`, `/embed`) are conservative
assumptions; retune them to the documented endpoints for the operator account
when it is provisioned. `streaminglive_list_streams` reads the live listing and
extracts stream references, so it works against the HTML surface as-is.

## Invariants

- Fail-closed auth. No silent open endpoints.
- No Stripe, x402, or payer keys on this isolate.
- Every call closes with an evt- trace-consent record carrying ORCID 0009-0008-8389-1297.

Epoch 2026-09-13-E2 · Owner: Igor Holt / Kovach Enterprises.
