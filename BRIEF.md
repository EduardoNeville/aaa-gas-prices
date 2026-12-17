# aaa-gas-prices — hosted server brief

Brief v1.1, 2026-12-16. Hosted service `aaa-gas-prices` on phalanx, registered at `https://gateway.openoid.dev` as provider `aaa-gas-prices` (domain migration 2026-12-16; old `gateway.openoid.eduardoneville.com` is retired).

## Identity
- provider id: `aaa-gas-prices`
- directory: `~/projects/openoid-servers/aaa-gas-prices`
- display name: AAA Gas Prices
- replaces: the paid `aaa-gas-prices` catalog listing (13 endpoints, $0.01–$0.02/call, x402)
- category: automotive

## Agent metadata
- keywords: gas prices, gas price, fuel prices, diesel price, ev charging prices, national average gas price, state gas prices, metro gas prices, gas price news, regular unleaded price, premium gas price, cost per kwh, aaa gas prices
- aliases: aaa, fuel price, petrol price, gasoline price, ev charging cost
- not_for: no station-level or live fuel prices; no arbitrary date-range price time series (only yesterday/week/month/year comparisons and the news archive); no E85 at state or metro level; no record-high history over time; no routing or trip-cost data

## Endpoints
13 endpoints, canonical ids `<provider>--<operation>` (`aaa_gas_prices--<operation>`; operation is the repo handler id with `~` removed, lowercased and `-` mapped to `_`). Example: `aaa_gas_prices--get_national_average`. Raw repo ids such as `aaa-gas-prices--~get_national_average` differ and are accepted by the gateway as aliases.

Table generated from `handler.mjs`:

| canonical id | name | one-line |
|---|---|---|
| `aaa_gas_prices--get_ev_charging_prices` | Get EV charging prices | Returns national and per-state EV charging price data including cost per kWh and total charger counts for each state. |
| `aaa_gas_prices--get_highest_recorded_prices` | Get record high prices | Returns all-time highest recorded average gas prices for a specific state or nationally. |
| `aaa_gas_prices--get_lowest_metro_prices` | Get lowest metro prices | Returns metro areas within a state sorted by lowest regular gas price ascending. |
| `aaa_gas_prices--get_lowest_state_prices` | Get lowest state prices | Returns all states sorted by lowest average regular gas price ascending. |
| `aaa_gas_prices--get_metro_prices_by_state` | Get metro prices by state | Returns gas price data for all metro/city areas within a given state, including current and historical prices (yesterday, week ago, month ago, year… |
| `aaa_gas_prices--get_national_average` | Get national average | Returns today's AAA national average gas price for all fuel grades (Regular, Mid-Grade, Premium, Diesel) with historical comparisons to yesterday… |
| `aaa_gas_prices--get_news_article_detail` | Get fuel news article | Returns the full content of a specific news article identified by its URL slug. |
| `aaa_gas_prices--get_news_articles` | List fuel news | Returns recent AAA gas price news articles with pagination support. |
| `aaa_gas_prices--get_price_change_by_metro` | Get price change by metro | Returns price changes for all metro areas within a given state, showing the difference between current and historical prices for each fuel grade. |
| `aaa_gas_prices--get_price_change_by_state` | Get price change by state | Returns the price change (delta) for a state between the current price and historical averages (day, week, month, year) for all fuel grades. |
| `aaa_gas_prices--get_state_gas_prices` | Get state gas prices | Returns current average gas prices for all 50 US states plus DC across all four fuel grades (Regular, Mid-Grade, Premium, Diesel). |
| `aaa_gas_prices--get_state_price_details` | Get state price detail | Returns detailed gas price data for a specific state including current prices for all fuel grades, historical averages (yesterday, week ago, month… |
| `aaa_gas_prices--search_news_articles` | search_news_articles | Searches the AAA gas price news archive (weekly national reports and state-specific releases going back years) by keyword, optionally restricted to… |

## Runtime contract
- `PORT` env (server defaults 8080; container sets it explicitly); bind `0.0.0.0` via `HOST` (default `0.0.0.0`)
- `GET /health` → `{"ok":true,"provider":"aaa-gas-prices","endpoints":13}`
- `GET /openapi.json` → OpenAPI 3.1.0, one GET path per operation (`/<operation>`), operationId is the repo endpoint id, 200 schema `{ok,endpoint,data}`
- `POST /v1/run` `{"endpoint":"<raw repo id>","input":{…}}` → `{"ok":true,"endpoint","data"}` or `{"ok":false,"error":{"code","message"}}`; status 400 `invalid_input`/`stale_input`, 404 `not_found`/unknown endpoint, 429 `rate_limited`, else 502; body limit 64 KiB; upstream fetch timeout 15 s (worst-case ~16 s with the 1 s pacing wait, under the gateway 25 s request timeout)
- 5-minute in-process cache for identical pages, LRU cap 24 pages, single-flight per URL; live origin fetches paced at least 1 s apart

## Upstream
- `https://gasprices.aaa.com`: public HTML pages (`/`, `/?state=XX`, `/state-gas-price-averages/`, `/ev-charging-prices/`) plus the WordPress REST route `/wp-json/wp/v2/posts`
- sends `User-Agent: OpenoidGasPrices/0.1 (+https://openoid.dev)`
- fetches are IP-pinned: each hop resolves DNS once (`all: true`), rejects private/loopback/link-local/CGNAT/metadata/multicast/reserved addresses (IPv4, IPv6 and IPv4-mapped), connects to the validated IP while preserving the original Host header and TLS servername, follows at most 5 redirects with every Location hop re-resolved and re-validated, caps responses at 2 MB and decodes gzip/deflate/br
- `robots.txt` disallows only `/wp-admin/` and asks for a 10 s crawl delay; live fetches are paced (1 s gap), cached and single-flighted; AAA terms apply to the data, no resale
- quirks: values are parsed from published HTML, missing values are `null`/omitted rather than guessed; the EV page publishes no date so EV responses carry no `as_of`; record tables cover regular and diesel only; E85 appears only in the national average table

## Secrets
None. Keyless.

## Hosting
- compose service `aaa-gas-prices` in `openoid-gateway/deploy/docker-compose.yml` (project `openoid-gateway`), internal port 8080, `HOST=0.0.0.0`, `PORT=8080`, image healthcheck `/health`
- image `ghcr.io/eduardoneville/openoid-servers:${OPENOID_GW_TAG:-latest}` (local tag built on phalanx by the openoid-gateway deploy, not pushed to or pulled from GHCR); `restart: unless-stopped`, `no-new-privileges`, `cap_drop: ALL`, 192 MiB RAM / 0.5 CPU cap, json-file logs 10 MB × 3
- backend URL `http://aaa-gas-prices:8080` on `openoid-gw-net`; gateway route `https://gateway.openoid.dev` (`/v1/run`, `/mcp`), keyless
- deploy: bump the `servers/aaa-gas-prices` submodule in `openoid-gateway` and push/deploy openoid-gateway; `.github/workflows/deploy.yml` on phalanx builds both images locally with `docker build` (no GHCR push/pull) and runs `docker compose -f deploy/docker-compose.yml up -d --wait`, recreating the service

## Verification
- `node test/smoke.mjs` → live origin, prints `120 ok` and exits 0
- `node test/contract.mjs` → offline (stubbed upstream), prints `contract ok` and exits 0
- contract check: `/health` reports 13 endpoints; `/openapi.json` lists 13 operations; `POST /v1/run` with `{"endpoint":"aaa-gas-prices--~get_national_average","input":{}}` returns numeric `data.grades.regular.current` (through the gateway use canonical `aaa_gas_prices--get_national_average`)
- the gateway registers the provider from `/health` + `/openapi.json`; both pass before deploy

## Pointers
`UPSTREAM.md` (reverse-engineering brief, input specs), `README.md` (run it, measured gaps vs paid), `AGENTS.md` (rules for editing this repo).
