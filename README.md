# aaa-gas-prices

A free stand-in for the paid `aaa-gas-prices` listing in the Openoid catalog,
built as native handlers. It reads the anonymous public site
`https://gasprices.aaa.com` and returns typed JSON; no key, no payment, no
browser, no proxy.

## What it replaces

The paid listing sells **13 endpoints at $0.01–0.02 per call**. All 13 are
reproduced here at **$0.00**, as rows with `price_micros: 0`:

| endpoint | path | source |
|---|---|---|
| `get_national_average` | `/get_national_average` | national table on `/` |
| `get_highest_recorded_prices` | `/get_highest_recorded_prices` | record table on `/` or `/?state=XX` |
| `get_state_gas_prices` | `/get_state_gas_prices` | `/state-gas-price-averages/` |
| `get_lowest_state_prices` | `/get_lowest_state_prices` | `/state-gas-price-averages/`, sorted |
| `get_state_price_details` | `/get_state_price_details` | `/?state=XX` |
| `get_price_change_by_state` | `/get_price_change_by_state` | `/?state=XX`, deltas |
| `get_metro_prices_by_state` | `/get_metro_prices_by_state` | metro tables on `/?state=XX` |
| `get_lowest_metro_prices` | `/get_lowest_metro_prices` | metro tables on `/?state=XX`, sorted |
| `get_price_change_by_metro` | `/get_price_change_by_metro` | metro tables on `/?state=XX`, deltas |
| `get_ev_charging_prices` | `/get_ev_charging_prices` | `/ev-charging-prices/` |
| `get_news_articles` | `/get_news_articles` | `wp-json/wp/v2/posts` |
| `search_news_articles` | `/search_news_articles` | `wp-json/wp/v2/posts?search=…` |
| `get_news_article_detail` | `/get_news_article_detail` | `wp-json/wp/v2/posts?slug=…` |

Input parameter names are exactly the ones in `BRIEF.md`, so Openoid catalog
rows and the published schema keep matching.

## Run it

Node 22+, no dependencies.

```sh
node server.mjs                 # listens on $HOST:$PORT (defaults 0.0.0.0:8080)
node test/smoke.mjs             # live smoke test, prints "<N> ok"
```

```sh
curl localhost:8080/health
# {"ok":true,"provider":"aaa-gas-prices","endpoints":13}

curl localhost:8080/openapi.json

curl -s localhost:8080/v1/run -H 'content-type: application/json' \
  -d '{"endpoint":"aaa-gas-prices--~get_metro_prices_by_state","input":{"state_code":"CA"}}'
# {"ok":true,"endpoint":"aaa-gas-prices--~get_metro_prices_by_state","data":{…31 metros…}}
```

Errors come back as `{"ok":false,"error":{"code","message"}}` with status 400 for
`invalid_input` / `stale_input`, 404 for an unknown endpoint or `not_found`, 429
for `rate_limited`, 502 otherwise. Stack traces are never returned.

`handler.mjs` exports `PROVIDER`, `ENDPOINTS` and `HANDLERS` in the shape of
`openoid/src/free-data.mjs`, so the rows can be served natively without this
server at all.

## What is missing versus the paid version

- **Freshness is AAA's.** Everything is parsed from AAA's published HTML, so it is
  only as current as the page, and the site asks crawlers for a 10s delay
  (`robots.txt`). Responses are cached for five minutes (LRU cap 24 pages),
  concurrent calls for the same URL share one fetch, and live fetches are queued
  behind a one-second start gap instead of crawling.
- **No E85 at state or metro level** and **no E85 record highs**. E85 appears only
  in the national average table.
- **Record highs are partial:** regular and diesel only, and only the current
  all-time record per fuel — AAA publishes no history of records over time.
- **EV data has no date and no history.** AAA states historical EV price data is
  not available, so the response deliberately has no `as_of`.
- **No arbitrary date-range price time series.** The yesterday/week/month/year
  comparisons plus the news archive (`search_news_articles`, the only record of
  past prices) are all the site offers.
- **No metro-level E85**, no counties or cities below metro level, no price
  alerts, no mileage-cost calculator, no routing or trip-cost endpoints.
- **Fragile by nature:** any field can vanish when AAA redesigns a page. Missing
  values are returned as `null` or omitted rather than guessed; an empty list is
  a valid answer.
