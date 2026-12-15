const ROOT = '/home/eduardoneville/projects/openoid-servers/aaa-gas-prices';

const common = [
  'Repo: ' + ROOT + ' (use it as cwd; Node 22+ ESM, built-ins only, no npm installs, no dependencies).',
  '',
  'Read AGENTS.md and your endpoint entries in BRIEF.md first. Read lib.mjs: it is shared, already measured against the live origin and tested. Import from it and never edit it.',
  '',
  'You own ONLY the files listed under Files to write below. Do not touch handler.mjs, server.mjs, test/, README.md, lib.mjs, or another group file: a reconciler owns those after you and imports your files.',
  '',
  'Every file you write lives in endpoints/ and is named after its handler id, for example endpoints/aaa-gas-prices--~get_national_average.mjs. It exports exactly two bindings:',
  "  export const endpoint = { id, provider: 'aaa-gas-prices', name, description, price_micros: 0, category: 'automotive', tags: ['free', 'no-markup', 'data'], handler: id, input: SCHEMA };",
  '  export const handler = async (input) => RESULT;',
  "id and handler are the exact catalog ids from BRIEF, for example aaa-gas-prices--~get_national_average. name and description are BRIEF entries. input is a JSON Schema object built by flattening BRIEF queryParams: same property names, types and descriptions, same required list, and additionalProperties copied from the ODP spec (keep it true and properties empty where the ODP spec has no parameters). Only add a default where BRIEF documents one.",
  '',
  'Rules that decide correctness:',
  '- Anonymous only, no credentials. robots.txt allows everything except /wp-admin/, so never request /wp-admin/. The site asks for a 10s crawl delay: rely on the shared 5-minute cache and never loop requests. At most one origin request per handler call.',
  '- Typed data only, never raw HTML. Null or omit a value you cannot verify; never guess. An empty list is a valid answer.',
  "- Validate at the trust boundary and throw lib's ToolError with code invalid_input for bad arguments (use lib.assertState for state_code) or the code BRIEF names for that endpoint. The message must say what is wrong and what is valid.",
  '- Keep handlers small and obvious: use the lib parsers, map to the documented response shape, and compute only what the endpoint promises.',
  '',
  'lib.mjs exports:',
  '  fetchText(url, accept) -> { text, url, headers }  cached, live fetches spaced 1s, throws ToolError on status >= 400',
  '  nationalPage() -> { as_of, grades, records }',
  '  statePage(state_code) -> { state_code, state_name, as_of, grades, records, metros }',
  '  stateAverages() -> { as_of, states: [{ state_code, state_name, prices }] }',
  '  evChargingPage() -> { national_cost_per_kwh, states: [{ state_code, state_name, chargers, cost_per_kwh }] }',
  "  assertState(code) -> returns the upper-case code like CA and throws invalid_input; STATES (code to full state name); ORIGIN; ToolError",
  '  delta(current, past) -> 4-decimal difference or null; money(), isoDate(), tables()',
  '  grades is { regular | mid_grade | premium | diesel | e85: { current, yesterday, week_ago, month_ago, year_ago } } with numbers or null.',
  '  records is [{ grade, price, date }] with date as YYYY-MM-DD. metros is [{ name, grades, records }] in page order.',
  '',
  'Verified origin facts, measured live 2026-12-14. Trust these; do not re-scrape to rediscover structure:',
].join('\n');

const tail = [
  '',
  'Finish with a live self-check: run your handler(s) once with node (for example node -e with a dynamic import of your endpoint file and a JSON.stringify of the result) and confirm the assertions above. A wrong field is worse than a missing one. Then report the ids you wrote and the observed sample values.',
].join('\n');

const groups = [
  {
    key: 'national',
    spec: [
      'Group: national average.',
      'Catalog ids: aaa-gas-prices--~get_national_average.',
      'File to write: endpoints/aaa-gas-prices--~get_national_average.mjs',
      'Facts: https://gasprices.aaa.com/ is about 97 KB of HTML. Its header shows the AAA National Average and Price as of 12/14/26 (MM/DD/YY, so as_of is 2026-12-14). nationalPage() already returns as_of, grades (the national page does include E85) and records (Regular Unleaded and Diesel only).',
      'Input: BRIEF has no properties and additionalProperties true; keep exactly that.',
      "Return { as_of, currency: 'USD', unit: 'USD per gallon', grades } where grades is exactly what nationalPage returns: five grades by five periods, including e85.",
      'Self-check assertions: grades.regular.current is a number between 1 and 10; as_of is a YYYY-MM-DD string; regular, mid_grade, premium and diesel all carry all five periods as numbers or null; the E85 series is present.',
    ].join('\n'),
  },
  {
    key: 'state-list',
    spec: [
      'Group: statewide price list.',
      'Catalog ids: aaa-gas-prices--~get_state_gas_prices and aaa-gas-prices--~get_lowest_state_prices (two separate files, one per id).',
      'Files to write: endpoints/aaa-gas-prices--~get_state_gas_prices.mjs and endpoints/aaa-gas-prices--~get_lowest_state_prices.mjs',
      'Facts: https://gasprices.aaa.com/state-gas-price-averages/ holds one sortable table of 51 rows (50 states plus DC): a state link carrying ?state=XX, then Regular, Mid-Grade, Premium, Diesel. stateAverages() returns those rows as { state_code, state_name, prices: { regular, mid_grade, premium, diesel } } plus as_of. This page has no E85 and no history.',
      'Inputs: BRIEF gives both endpoints no properties and additionalProperties true; keep exactly that.',
      "get_state_gas_prices returns { as_of, currency: 'USD', unit: 'USD per gallon', count, states: [{ state_code, state_name, regular, mid_grade, premium, diesel }] } sorted alphabetically by full state name, because BRIEF promises that order.",
      'get_lowest_state_prices returns the same rows sorted ascending by regular with a rank starting at 1 on each row, and a count. Rows whose regular is null sort last.',
      'Self-check assertions: 51 rows; the first two state names are alphabetical neighbours; every row has four numeric prices; the lowest list is ascending by regular and ranks are 1 to n.',
    ].join('\n'),
  },
  {
    key: 'state-detail',
    spec: [
      'Group: one state in detail, its deltas, and record highs.',
      'Catalog ids: aaa-gas-prices--~get_state_price_details, aaa-gas-prices--~get_price_change_by_state, aaa-gas-prices--~get_highest_recorded_prices (three files).',
      'Files to write: endpoints/aaa-gas-prices--~get_state_price_details.mjs, endpoints/aaa-gas-prices--~get_price_change_by_state.mjs, endpoints/aaa-gas-prices--~get_highest_recorded_prices.mjs',
      "Facts: https://gasprices.aaa.com/?state=CA is about 220 KB. It opens with the state average table (columns Regular, Mid-Grade, Premium, Diesel; rows Current Avg., Yesterday Avg., Week Ago Avg., Month Ago Avg., Year Ago Avg.) and then a record table whose useful columns are fuel label (Regular Unleaded, Diesel), Price and Date. State pages have no E85. statePage('CA') returns state_code, state_name (California), as_of, grades, records, metros.",
      'get_state_price_details requires state_code and returns { state_code, state_name, as_of, currency: USD, unit: USD per gallon, grades, highest_recorded: [{ grade, price, date }] }. highest_recorded comes from the lib records: regular and diesel only, never invented mid_grade or premium records.',
      'get_price_change_by_state requires state_code and returns { state_code, state_name, as_of, changes: { regular: { yesterday_change, week_ago_change, month_ago_change, year_ago_change }, mid_grade, premium, diesel } }, each delta being lib.delta(current, past) so positive means the price rose. Those four change key names are the ones BRIEF documents for the metro variant; use the same names here.',
      'get_highest_recorded_prices takes an optional state_code: with a code it uses statePage, without one it uses the national page from nationalPage(). It returns { scope: state or national, state_code: the code or null, state_name: the full name or null, records: [{ grade, price, date }] } and requires no parameters.',
      "Inputs: state_code is a string with BRIEF description plus an example such as CA; required for the first two endpoints, optional for the record-highs one; additionalProperties false as in BRIEF.",
      'Self-check assertions with CA: grades.regular.current > 0; changes.regular.yesterday_change equals grades.regular.current minus grades.regular.yesterday within 1e-9; national records has at least one row with a price and a YYYY-MM-DD date; a lowercase input code still works.',
    ].join('\n'),
  },
  {
    key: 'metro',
    spec: [
      'Group: metro areas within a state.',
      'Catalog ids: aaa-gas-prices--~get_metro_prices_by_state, aaa-gas-prices--~get_lowest_metro_prices, aaa-gas-prices--~get_price_change_by_metro (three files).',
      'Files to write: endpoints/aaa-gas-prices--~get_metro_prices_by_state.mjs, endpoints/aaa-gas-prices--~get_lowest_metro_prices.mjs, endpoints/aaa-gas-prices--~get_price_change_by_metro.mjs',
      'Facts: below the state average, the state page repeats an h3 metro name followed by the same two tables (average, then record). California has 31: Bakersfield, Chico-Paradise, ... San Rafael. Some states have fewer; a few have none. statePage(code).metros is [{ name, grades, records }] in page order, each with regular, mid_grade, premium and diesel across the five periods. There is no E85 at metro level.',
      'get_metro_prices_by_state requires state_code and returns { state_code, state_name, as_of, metro_count, metros: [{ metro, regular, mid_grade, premium, diesel, grades, highest_recorded: [{ grade, price, date }] }] } in page order, where the four top-level numbers are that grade current price and grades plus highest_recorded are passed through from lib. BRIEF promises those top-level current prices for convenience.',
      'get_lowest_metro_prices requires state_code and returns the same rows sorted ascending by current regular, each with a rank starting at 1, plus state_code, state_name, as_of and metro_count. Metros with a null regular sort last. A state with no metro areas returns an empty metros list and metro_count 0: that is a valid answer, not an error.',
      'get_price_change_by_metro requires state_code and returns { state_code, state_name, as_of, metro_count, metros: [{ metro, regular: { yesterday_change, week_ago_change, month_ago_change, year_ago_change }, mid_grade, premium, diesel }] } in page order, computed with lib.delta.',
      'Self-check assertions with CA: metros.length is 31 and the first is Bakersfield; the lowest list is ascending by regular with rank 1 first; changes.regular.week_ago_change equals current minus week_ago within 1e-9.',
    ].join('\n'),
  },
  {
    key: 'ev',
    spec: [
      'Group: EV charging prices.',
      'Catalog ids: aaa-gas-prices--~get_ev_charging_prices.',
      'File to write: endpoints/aaa-gas-prices--~get_ev_charging_prices.mjs',
      'Facts: https://gasprices.aaa.com/ev-charging-prices/ is about 123 KB, prints US Average: $0.421 once above a 51-row table with columns State, Chargers, Cost/kWh, and states that historical EV price data is not available. evChargingPage() returns national_cost_per_kwh plus states: [{ state_code, state_name, chargers, cost_per_kwh }] with cost in dollars per kWh.',
      'Input: BRIEF gives this endpoint no properties and additionalProperties true; keep exactly that. Do not invent a date: the page dates nothing.',
      "Return { national_cost_per_kwh, currency: 'USD', unit: 'USD per kWh', count, states } sorted alphabetically by full state name. Ignore the Google Sheets dataset BRIEF mentions: the site itself publishes this table, so no external sheet is needed; note that in your final report, not in code comments.",
      'Self-check assertions: 51 rows; national_cost_per_kwh is a positive number near 0.42; every row has an integer chargers >= 0 and cost_per_kwh between 0.05 and 2; California chargers > 1000; Alaska is present with a state_code.',
    ].join('\n'),
  },
  {
    key: 'news',
    spec: [
      'Group: fuel news from the WordPress REST API.',
      'Catalog ids: aaa-gas-prices--~get_news_articles, aaa-gas-prices--~get_news_article_detail, aaa-gas-prices--~search_news_articles (three files).',
      'Files to write: endpoints/aaa-gas-prices--~get_news_articles.mjs, endpoints/aaa-gas-prices--~get_news_article_detail.mjs, endpoints/aaa-gas-prices--~search_news_articles.mjs',
      'Facts: https://gasprices.aaa.com/wp-json/wp/v2/posts is public JSON (no key, robots.txt allows it). Posts carry id, date, slug, link, title.rendered, excerpt.rendered, content.rendered; use the _fields parameter (id,date,slug,link,title,excerpt,content) to keep bodies small. Totals arrive as the response headers x-wp-total and x-wp-totalpages, which fetchText returns lower-cased in headers. Newest first by default; a real post is slug pump-prices-continue-falling-but-remain-higher-than-last-year dated 2026-12-10.',
      'get_news_articles takes optional limit and page: per_page=limit with default 20, page default 1. It returns { page, limit, total_posts, total_pages, has_more, articles: [{ id, slug, title, date, excerpt, link }] } where title and excerpt are plain text.',
      'get_news_article_detail requires slug and requests posts with the slug parameter and _fields. WordPress returns an array; an empty array means there is no such article, so throw ToolError with code not_found and a message naming the slug. It returns { id, slug, title, date, link, excerpt, content_text } with the body as plain text, paragraph breaks kept as blank lines, never HTML.',
      'search_news_articles requires query and takes optional start_date, end_date, page, limit, order. It requests the posts endpoint with search, per_page, page, order asc or desc, orderby=date, plus after=<start_date>T00:00:00 and before=<end_date>T23:59:59 when given, and returns { query, order, start_date, end_date, page, limit, total_posts, total_pages, has_more, articles } with absent dates as null and order defaulting to desc, page to 1 and limit to 10 as BRIEF documents.',
      "Validate before any request and throw ToolError with code stale_input for: a date that is not a real YYYY-MM-DD calendar date, order other than asc or desc, limit outside 1..100, page below 1. query must be a non-empty string, otherwise invalid_input. Never send a request for invalid input.",
      'The published BRIEF description is your acceptance test: page and limit control pagination, total_posts and total_pages describe the whole match set, has_more says whether a later page exists, and a page past the last one returns an empty articles list with has_more false. WordPress answers that case with HTTP 400 and code rest_post_invalid_page_number, so catch exactly that one case and return the empty page; never turn a real outage, a 429 or a 5xx into an empty list.',
      'Write one small local helper (in each of the three files; do not edit lib.mjs) that strips tags, decodes entities such as &amp; &#8217; &hellip; &nbsp; and collapses whitespace. Sort order comes from the API; do not re-sort.',
      'Self-check assertions live: the list endpoint returns total_posts > 0 and articles in newest-first date order; a slug taken from that list returns content_text longer than 200 characters; a search for the query gas with limit 2 returns at most 2 articles and total_posts > 0; a malformed start_date throws stale_input before any request.',
    ].join('\n'),
  },
];

const tasks = groups.map((g) => ({ key: g.key, agent: 'worker', cwd: ROOT, task: common + '\n' + g.spec + tail }));

const results = await runs.all(tasks);

const report = results.map((r, i) => ({ group: groups[i].key, ok: r.ok, runId: r.runId, output: String(r.output || '').slice(0, 500) }));

const ids = [
  'aaa-gas-prices--~get_ev_charging_prices',
  'aaa-gas-prices--~get_highest_recorded_prices',
  'aaa-gas-prices--~get_lowest_metro_prices',
  'aaa-gas-prices--~get_lowest_state_prices',
  'aaa-gas-prices--~get_metro_prices_by_state',
  'aaa-gas-prices--~get_national_average',
  'aaa-gas-prices--~get_news_article_detail',
  'aaa-gas-prices--~get_news_articles',
  'aaa-gas-prices--~get_price_change_by_metro',
  'aaa-gas-prices--~get_price_change_by_state',
  'aaa-gas-prices--~get_state_gas_prices',
  'aaa-gas-prices--~get_state_price_details',
  'aaa-gas-prices--~search_news_articles',
];

const reconcile = [
  'You are the reconciler for a free Openoid handler set for gasprices.aaa.com. Repo (your cwd): ' + ROOT + '. Node 22+ ESM, built-ins only, no npm deps.',
  'Read AGENTS.md and BRIEF.md in full first. Then read lib.mjs and every file in endpoints/. Six parallel group agents each wrote endpoints/<handler-id>.mjs exporting { endpoint, handler }. You now own handler.mjs, server.mjs, test/smoke.mjs and README.md, and you may fix bugs in endpoints/*.mjs and lib.mjs (nobody else is running).',
  '',
  '1. handler.mjs: import every endpoint module statically, then export PROVIDER, ENDPOINTS and HANDLERS in the shape used by ~/projects/openoid/src/free-data.mjs (read that file and copy its input-schema convention). PROVIDER = { id: "aaa-gas-prices", name: "AAA Gas Prices", description: "National, state and metro US fuel prices, current and historical, plus EV charging costs and AAA fuel news, read from the anonymous public site.", url: "https://gasprices.aaa.com", docs_url: "https://parse.bot/marketplace/gasprices-aaa-com-api" }. ENDPOINTS is the 13 endpoint rows in exactly this order: ' + ids.join(', ') + '. HANDLERS maps handler id to its async function. Fail loudly if an id is missing or duplicated (a plain throw at module load is enough).',
  '',
  '2. server.mjs: Node http and url only. GET /health returns { ok: true, provider, endpoints: count }. GET /openapi.json returns an OpenAPI 3.1.0 document generated from PROVIDER and ENDPOINTS: info from the provider, one path per endpoint at its BRIEF path (for example /get_national_average) as a GET with its input properties as query parameters (name, in, required, plus the property type and description) and a 200 response whose schema is { ok, endpoint, data }. Generated in one loop, never hand-written per endpoint. POST /v1/run takes { endpoint, input }, and answers 200 { ok: true, endpoint, data } or { ok: false, error: { code, message } } with status 400 for invalid_input or stale_input, 404 for an unknown endpoint or not_found, 429 for rate_limited, 502 otherwise; malformed JSON is 400. Never leak a stack trace. Listen on process.env.PORT or 8080, host 0.0.0.0, log one line on start, and close on SIGINT/SIGTERM.',
  '',
  '3. test/smoke.mjs: run by node test/smoke.mjs from the repo root. It imports { ENDPOINTS, HANDLERS, PROVIDER } from ../handler.mjs, and for every one of the 13 endpoints calls its handler exactly once with a representative input (CA for the state and metro ones, a lowercase ca once to prove normalisation, query gas with limit 2 for the news search, and a slug taken from the first get_news_articles result for the article detail). Assert the documented shape, not just that it returned something: key presence, types, numeric price ranges, record counts (51 states, 31 California metros, 51 EV rows), ordering promises (alphabetical state names, ascending lowest lists, newest-first news, change equals current minus past), and that every returned value is typed data rather than HTML. Then spawn server.mjs on an ephemeral port, wait for /health, POST one /v1/run, assert ok true and a provider name, and stop it. Print one line per group with its assertion count, then the final line N ok where N is the number of assertions, and exit 0; print the failing assertion and exit 1 on any failure. One run must make only about seven live origin requests (lib caches and spaces them) and finish in under a minute.',
  '',
  '4. README.md: what this replaces (the 13 paid aaa-gas-prices endpoints at 0.01 to 0.02 USD each, replaced by 0-cost native handlers), how to run it (node server.mjs, node test/smoke.mjs, the POST /v1/run shape, GET /openapi.json), and an honest what is missing versus the paid version list: data is AAA published HTML so it is only as fresh as the site and the site asks for a 10s crawl delay; no E85 at state or metro level and no E85 record highs; record highs exist only for regular and diesel and only for the current record, not a full history; EV data has no date and no history because AAA says historical EV price data is not available; news search is the only past-price record and there is no arbitrary date-range price time series; no metro-level E85, no counties or cities below metro level, no price alerts and no mileage-cost calculator; any field can vanish when AAA redesigns a page.',
  '',
  '5. Run node --check handler.mjs, node --check server.mjs, then node test/smoke.mjs and iterate until it prints N ok and exits 0. Fix the cause in the endpoint file, lib.mjs, or the test; do not weaken an assertion that reflects BRIEF, and do not fake data. Keep the lib cache and 1s spacing.',
  '',
  'Report: the final smoke output line, the number of ENDPOINTS, and any assertion you had to drop with the reason.',
].join('\n');

const fixed = await runs.run('reconcile', { agent: 'worker', cwd: ROOT, task: reconcile });

return { groups: report, reconcile: { ok: fixed.ok, runId: fixed.runId, output: String(fixed.output || '').slice(0, 4000) } };
