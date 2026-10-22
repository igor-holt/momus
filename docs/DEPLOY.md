# Deploy — momus.genesisconductor.com

Operator sequence to stand the rebuilt MOMUS critic UI and the streaminglive.org
MCP on Cloudflare.

## Prerequisites

1. The `genesisconductor.com` zone must be added to the same Cloudflare account
   that serves `genesisconductor.io` (account `04c59c95ce8d0a0be98099b7f7e39d18`).
   If the `.com` zone is not on the account yet: Cloudflare dashboard → Add a
   domain → `genesisconductor.com` → move or delegate DNS at the registrar.
2. Wrangler installed and authenticated against that account.
3. The critic isolate must be reachable at
   `https://momus-e2.genesisconductor.io/v1/health` (live as of Epoch E2.1).

## 1. The site — momus.genesisconductor.com

```bash
cd site
wrangler deploy
```

`wrangler.toml` carries the custom domain:

```toml
routes = [{ pattern = "momus.genesisconductor.com", custom_domain = true }]
```

`wrangler deploy` will:

- upload the `momus-site` worker (assets + `/v1/critique` proxy),
- create the `momus.genesisconductor.com` custom domain,
- attach the certificate automatically (no manual DNS record needed when the
  zone is on the account).

Smoke tests:

```bash
curl -I https://momus.genesisconductor.com/                       # 200, HTML
curl -X POST https://momus.genesisconductor.com/v1/critique/sarcasm \
  -H 'content-type: application/json' \
  -d '{"statement":"Listing deleted after seat revoked.","action":"Deleted the listing and revoked the seat."}'
```

If the critic isolate is unreachable, the UI falls back to the local isolate
(identical algorithm) and the docket badge shows `local isolate · offline`.

## 2. The MCP — momus-streaminglive-mcp

```bash
cd mcp
wrangler deploy
wrangler secret put MCP_AUTH_TOKEN
wrangler secret put STREAMINGLIVE_API_TOKEN
```

Smoke tests:

```bash
URL=https://momus-streaminglive-mcp.<your-subdomain>.workers.dev/mcp

curl -s $URL -H 'content-type: application/json' -d '{
  "jsonrpc":"2.0","id":1,"method":"tools/call",
  "params":{"name":"momus_health","arguments":{}}
}'

curl -s $URL -H 'content-type: application/json' \
  -H "Authorization: Bearer $MCP_AUTH_TOKEN" -d '{
  "jsonrpc":"2.0","id":2,"method":"tools/call",
  "params":{"name":"momus_rank_sarcasm","arguments":{
    "statement":"Listing deleted after seat revoked.",
    "action":"Deleted the listing and revoked the seat."
  }}
}'
```

Then register the server in the MCP client of choice (see `mcp/README.md`).

## 3. Post-deploy checklist

- [ ] `https://momus.genesisconductor.com` serves the UI (custom domain, TLS).
- [ ] `POST /v1/critique/sarcasm` via the site returns `ranked` with a live badge.
- [ ] `momus_health` shows `critic.reachable: true`.
- [ ] `MCP_AUTH_TOKEN` set — unauthenticated tool calls return `unauthorized`.
- [ ] `STREAMINGLIVE_API_TOKEN` set only on the MCP worker — never on the critic
      isolate, never on `momus-site`.
- [ ] `momus.genesisconductor.io` (diamond-vault-remote) untouched.
- [ ] `momus.grok.me` still serving the prior surface.

## Invariants (do not break)

- The site worker holds no keys. The critic isolate holds no treasury keys.
- Treasury (Stripe / x402) stays on `momus-deployer`.
- The critic routes only `/v1/critique*`.

Epoch 2026-09-13-E2 · Owner: Igor Holt / Kovach Enterprises · ORCID 0009-0008-8389-1297.
