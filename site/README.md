# MOMUS — Critic UI & streaminglive.org MCP

The MOMUS critic, transposed and rebuilt for **momus.genesisconductor.com**,
with a custom MCP server binding the fleet to **streaminglive.org**.

MOMUS is the Genesis Conductor critic: sarcasm is the ranked gap between
Statement (locution) and Action (conduct). A score exists only while the two
actors can be held apart; when the law has fused them, the ranker returns
unscored. That is the point of the integration, not a failure.

## Layout

```
site/                 momus.genesisconductor.com
  public/index.html   self-contained critic UI (exact port of worker/src/sarcasm.ts)
  src/worker.ts       assets + /v1/critique proxy to the critic isolate
  wrangler.toml       custom domain route
mcp/                  momus-streaminglive-mcp
  src/index.ts        streamable-HTTP MCP server (zero deps)
  wrangler.toml       worker config + adapter vars
docs/DEPLOY.md        operator sequence
```

## What the UI does

- Interactive delimitation ranker: Statement / Action, Brandenburg prongs,
  one-click live-proof presets.
- Exact legal gate ported from `igor-holt/momus` `worker/src/sarcasm.ts`:
  performative identity → brigaded collapse → Watts hyperbole → O'Brien remainder.
- `S = 1 − Jaccard`, token stub length ≥ 3, five bands from `aligned` to
  `collapse_watch`.
- Doctrine cards: O'Brien, Giboney, Brandenburg, Watts with CourtListener links.
- Live docket from the critic isolate; session-local ledger when offline.
- Calls same-origin `/v1/critique/sarcasm` (proxied by the site worker to
  `momus-e2.genesisconductor.io`) and falls back to the local isolate on failure.

## What the MCP does

Eight tools: critic plane (`momus_health`, `momus_rank_sarcasm`, `momus_docket`)
and streaming plane (`streaminglive_list_streams`, `streaminglive_stream_embed`,
`streaminglive_create_ppv_event`, `streaminglive_captions`,
`momus_broadcast_reaction`). Fail-closed auth, configurable adapter paths,
evt- trace-consent on every call.

## Deploy

See `docs/DEPLOY.md`. Two `wrangler deploy` commands, three secrets, one
custom domain.

## Invariants

- The site worker holds no keys. The critic isolate holds no treasury keys.
- Treasury (Stripe / x402) stays on `momus-deployer`.
- Critic routes only `/v1/critique*`.

Prior surfaces: [momus.grok.me](https://momus.grok.me) ·
Source project: [igor-holt/momus](https://github.com/igor-holt/momus)

Epoch 2026-09-13-E2 · Owner: Igor Holt / Kovach Enterprises · ORCID 0009-0008-8389-1297 ·
Research grammar, not legal advice.
