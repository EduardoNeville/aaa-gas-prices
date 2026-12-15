# AGENTS.md — editing this hosted repo

This repo is a hosted Openoid stand-in server, not a from-scratch build. Facts live in `BRIEF.md` (hosting contract + discovery metadata), `UPSTREAM.md` (historical reverse-engineering brief and input specs) and `README.md` (quickstart, measured gaps).

## Commands
- `node --check handler.mjs server.mjs lib.mjs` and `node --check endpoints/*.mjs`
- `node test/smoke.mjs` — live origin smoke test; must exit 0 and print `120 ok`
- contract check on a running server: `GET /health`, `GET /openapi.json`, one `POST /v1/run` fixture (see `BRIEF.md`)

## Never change
- Endpoint ids (`aaa-gas-prices--~<operation>`): they are the `ENDPOINTS`/`HANDLERS` keys and the gateway maps canonical ids to them. Do not rename or reorder without coordinating the gateway registry rebuild.
- `PROVIDER.id` (`aaa-gas-prices`) and the provider row fields; `input` schemas and input field names (the gateway registry copies them verbatim).
- Response envelope `{ok:true,endpoint,data}` / `{ok:false,error:{code,message}}` and the `/health`, `/openapi.json` shapes.
- Upstream provenance: no keys, no payment, no bypassing robots/ToS, no new upstream origins without updating `BRIEF.md`.

## Rules
- Node 22 built-ins only; zero npm dependencies; no `package-lock.json` or install step.
- Keep all fetches paced (1 s gap), cached (5-min TTL, LRU 24 pages) and single-flight; never return raw HTML or invent missing values (`null`/omitted instead).
- Keep the input parameter names from `UPSTREAM.md`; update `BRIEF.md`'s generated endpoint table and metadata when an endpoint is added or described differently.
- Do not edit gateway or sibling-repo files from here.

## Done means
- `node --check` clean, `node test/smoke.mjs` exits 0 with `120 ok`, `BRIEF.md` still accurate, and a clean commit (no stray artifacts).
