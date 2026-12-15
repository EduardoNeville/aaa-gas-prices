# AAA Gas Prices (`aaa-gas-prices`) — UPSTREAM — reverse-engineering brief (historical)

Generated 2026-12-14 from `~/projects/openoid/data/catalog.json` and
`data/harvest/details.jsonl`. Everything below was measured from this host; re-verify before trusting it.

## What the paid listing sells

National, state and metro fuel prices, price trends and EV charging costs from AAA.

- catalog: **13 endpoints**, `access: x402`, billed x402 on eip155:8453, eip155:143
- price range: 0.01 – 0.02 USD per call
- the marketplace documents it at `https://parse.bot/marketplace/gasprices-aaa-com-api` — a generated scraper page, not an API

## The origin

- base URLs: `https://gasprices.aaa.com`
- wall: none — public HTML

| url | measured 2026-12-14 | note |
|---|---|---|
| `https://gasprices.aaa.com/` | 200 text/html 96895B | national averages table |
| `https://gasprices.aaa.com/?state=CA` | 200 text/html 221924B | per-state table |
| `https://gasprices.aaa.com/robots.txt` | 200 text/plain | one disallow: /wp-admin/ |

## What the workspace already verified

- verdict: **keyed_free** — National/state/metro gas prices (all grades), EV charging prices, historical trends, news

- `keyless` AAA Gas Prices WordPress API — https://gasprices.aaa.com/wp-json/wp/v2/posts (200, 7436B) Public WP REST API. Gas prices embedded in HTML content of news posts. Requires parsing. Structured state averages page also scrapeable at /state-gas-price-averages/.
- `derived` AAA State Gas Price Averages Page — https://gasprices.aaa.com/state-gas-price-averages/ (200, 96614B) HTML table with all 50 states + DC current averages. Scrapeable but fragile. No CORS/API.

## The specification you must reproduce

### `aaa-gas-prices--~get_ev_charging_prices`
- **Get EV charging prices** — `GET /get_ev_charging_prices`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns national and per-state EV charging price data including cost per kWh and total charger counts for each state. Data sourced from a public Google Sheets dataset maintained by AAA.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": true,
  "type": "object",
  "properties": {}
 }
}
```
### `aaa-gas-prices--~get_highest_recorded_prices`
- **Get record high prices** — `GET /get_highest_recorded_prices`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns all-time highest recorded average gas prices for a specific state or nationally. If no state_code is provided, returns national records. Results include fuel type, record price, and the date it was recorded.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA). Omitting returns national highest recorded prices.",
    "type": "string"
   }
  }
 }
}
```
### `aaa-gas-prices--~get_lowest_metro_prices`
- **Get lowest metro prices** — `GET /get_lowest_metro_prices`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns metro areas within a state sorted by lowest regular gas price ascending. Useful for finding the cheapest metros within a state.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.",
    "type": "string"
   }
  },
  "required": [
   "state_code"
  ]
 }
}
```
### `aaa-gas-prices--~get_lowest_state_prices`
- **Get lowest state prices** — `GET /get_lowest_state_prices`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns all states sorted by lowest average regular gas price ascending. Useful for identifying the cheapest states for gasoline.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": true,
  "type": "object",
  "properties": {}
 }
}
```
### `aaa-gas-prices--~get_metro_prices_by_state`
- **Get metro prices by state** — `GET /get_metro_prices_by_state`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns gas price data for all metro/city areas within a given state, including current and historical prices (yesterday, week ago, month ago, year ago) for all fuel grades. Each metro includes top-level regular/mid_grade/premium/diesel current prices for convenience.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.",
    "type": "string"
   }
  },
  "required": [
   "state_code"
  ]
 }
}
```
### `aaa-gas-prices--~get_national_average`
- **Get national average** — `GET /get_national_average`
- price: $0.0200 (fixed), category `automotive`, tags `data`
- Returns today's AAA national average gas price for all fuel grades (Regular, Mid-Grade, Premium, Diesel) with historical comparisons to yesterday, one week ago, one month ago, and one year ago. Includes the date the prices were recorded.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": true,
  "type": "object",
  "properties": {}
 }
}
```
### `aaa-gas-prices--~get_news_article_detail`
- **Get fuel news article** — `GET /get_news_article_detail`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns the full content of a specific news article identified by its URL slug. The slug is obtainable from get_news_articles results.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "slug": {
    "description": "Article URL slug (e.g. national-gas-average-drops-nearly-20-cents-in-one-week). Obtainable from get_news_articles results.",
    "type": "string"
   }
  },
  "required": [
   "slug"
  ]
 }
}
```
### `aaa-gas-prices--~get_news_articles`
- **List fuel news** — `GET /get_news_articles`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns recent AAA gas price news articles with pagination support. Results include article title, publication date, excerpt, slug, and link. Uses WordPress REST API.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "limit": {
    "description": "Maximum number of articles per page.",
    "type": "integer"
   },
   "page": {
    "description": "Page number for pagination.",
    "type": "integer"
   }
  }
 }
}
```
### `aaa-gas-prices--~get_price_change_by_metro`
- **Get price change by metro** — `GET /get_price_change_by_metro`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns price changes for all metro areas within a given state, showing the difference between current and historical prices for each fuel grade. Includes yesterday_change, week_ago_change, month_ago_change, and year_ago_change.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.",
    "type": "string"
   }
  },
  "required": [
   "state_code"
  ]
 }
}
```
### `aaa-gas-prices--~get_price_change_by_state`
- **Get price change by state** — `GET /get_price_change_by_state`
- price: $0.0200 (fixed), category `automotive`, tags `data`
- Returns the price change (delta) for a state between the current price and historical averages (day, week, month, year) for all fuel grades. Positive values indicate prices have risen; negative values indicate prices have fallen.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.",
    "type": "string"
   }
  },
  "required": [
   "state_code"
  ]
 }
}
```
### `aaa-gas-prices--~get_state_gas_prices`
- **Get state gas prices** — `GET /get_state_gas_prices`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns current average gas prices for all 50 US states plus DC across all four fuel grades (Regular, Mid-Grade, Premium, Diesel). States are listed in alphabetical order by full state name.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": true,
  "type": "object",
  "properties": {}
 }
}
```
### `aaa-gas-prices--~get_state_price_details`
- **Get state price detail** — `GET /get_state_price_details`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Returns detailed gas price data for a specific state including current prices for all fuel grades, historical averages (yesterday, week ago, month ago, year ago), and all-time highest recorded prices with their dates.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "state_code": {
    "description": "Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.",
    "type": "string"
   }
  },
  "required": [
   "state_code"
  ]
 }
}
```
### `aaa-gas-prices--~search_news_articles`
- **search_news_articles** — `GET /search_news_articles`
- price: $0.0100 (fixed), category `automotive`, tags `data`
- Searches the AAA gas price news archive (weekly national reports and state-specific releases going back years) by keyword, optionally restricted to a publication date range, and returns one page of matching articles newest-first by default. This is the site's only record of past prices beyond the yesterday/week/month/year comparisons: searching a state name (for example 'Indiana') with a start_date of 2021-01-01 returns every report since 2021 that mentions that state; read the full text with get_news_article_detail using each result's slug. One request per call; page and limit control pagination (limit 1-100, defaults page 1 / limit 10), total_posts and total_pages give the size of the whole match set and has_more tells whether a later page exists. A page beyond the last returns an empty articles list with has_more=false. Malformed dates (not YYYY-MM-DD), a non-asc/desc order, or an out-of-range page/limit return a stale_input error before any request is made.
- input spec (ODP, verbatim):
```json
{
 "queryParams": {
  "additionalProperties": false,
  "type": "object",
  "properties": {
   "end_date": {
    "description": "Latest publication date to include, ISO date YYYY-MM-DD (inclusive). Omitting places no upper bound, i.e. results run until now.",
    "type": "string"
   },
   "query": {
    "description": "Keyword or phrase to search article titles and bodies for, e.g. a state name such as Indiana.",
    "type": "string"
   },
   "limit": {
    "description": "Articles per page, 1 to 100.",
    "type": "integer"
   },
   "page": {
    "description": "1-based page number of the match set.",
    "type": "integer"
   },
   "order": {
    "description": "Sort direction by publication date.",
    "type": "string"
   },
   "start_date": {
    "description": "Earliest publication date to include, ISO date YYYY-MM-DD (inclusive). Omitting places no lower bound.",
    "type": "string"
   }
  },
  "required": [
   "query"
  ]
 }
}
```
