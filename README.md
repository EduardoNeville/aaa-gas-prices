# aaa-gas-prices

Free stand-in for the paid `aaa-gas-prices` listing (13 endpoints at $0.01–$0.02 per call, x402), served through the Openoid gateway. It reads the anonymous public site `https://gasprices.aaa.com` and returns typed JSON; no key, no payment, no browser, no proxy.

The hosted contract, canonical endpoint ids and agent metadata are in [`BRIEF.md`](BRIEF.md); the endpoint list is generated there from `handler.mjs`. Input specs and origin measurements are in [`UPSTREAM.md`](UPSTREAM.md).

## Run it

Node 22+, no dependencies.

```sh
node server.mjs                 # listens on $HOST:$PORT (defaults 0.0.0.0:8080)
node test/smoke.mjs             # live smoke test, prints "120 ok"
node test/cache.mjs             # offline cache/pacing check, prints "cache ok"
node test/contract.mjs          # offline contract/error check, prints "contract ok"
```

```sh
curl -s localhost:8080/v1/run -H 'content-type: application/json' \
  -d '{"endpoint":"aaa-gas-prices--~get_metro_prices_by_state","input":{"state_code":"CA"}}'
# {"ok":true,"endpoint":"aaa-gas-prices--~get_metro_prices_by_state","data":{…}}
```

`GET /health` → `{"ok":true,"provider":"aaa-gas-prices","endpoints":13}`; `GET /openapi.json` describes every operation. Errors come back as `{"ok":false,"error":{"code","message"}}` with status 400 for `invalid_input`/`stale_input`, 404 for an unknown endpoint or `not_found`, 429 for `rate_limited`, 502 otherwise. Stack traces are never returned.

## What is missing versus the paid version

- **Freshness is AAA's.** Everything is parsed from AAA's published HTML, so it is only as current as the page, and the site asks crawlers for a 10s delay (`robots.txt`). Responses are cached for five minutes (LRU cap 24 pages), concurrent calls for the same URL share one fetch, and live fetches are queued behind a one-second start gap instead of crawling. Fetches are IP-pinned with SSRF validation on every hop (at most 5 re-validated redirects), responses are capped at 2 MB, and the upstream deadline is 15 s under the gateway's 25 s request budget.
- **No E85 at state or metro level** and **no E85 record highs**. E85 appears only in the national average table.
- **Record highs are partial:** regular and diesel only, and only the current all-time record per fuel — AAA publishes no history of records over time.
- **EV data has no date and no history.** AAA states historical EV price data is not available, so the response deliberately has no `as_of`.
- **No arbitrary date-range price time series.** The yesterday/week/month/year comparisons plus the news archive (`search_news_articles`, the only record of past prices) are all the site offers.
- **No metro-level E85**, no counties or cities below metro level, no price alerts, no mileage-cost calculator, no routing or trip-cost endpoints.
- **Fragile by nature:** any field can vanish when AAA redesigns a page. Missing values are returned as `null` or omitted rather than guessed; an empty list is a valid answer.
