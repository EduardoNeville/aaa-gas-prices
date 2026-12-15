// Live smoke test: one call per endpoint against the real origin, then one run
// through the HTTP server. Prints an assertion count per group and "<N> ok".
// lib.mjs caches for five minutes and spaces live fetches by one second, so a
// full pass costs eight origin requests (the server one is a separate process).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ENDPOINTS, HANDLERS, PROVIDER } from '../handler.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const GRADES = ['regular', 'mid_grade', 'premium', 'diesel'];
const PERIODS = ['current', 'yesterday', 'week_ago', 'month_ago', 'year_ago'];

let assertions = 0;
const check = (cond, message) => {
  assertions += 1;
  if (!cond) throw new Error(message);
};
const group = (name, from) => console.log(`${name}: ${assertions - from} assertions`);

const h = (name) => {
  const fn = HANDLERS[`aaa-gas-prices--~${name}`];
  if (!fn) throw new Error(`HANDLERS is missing aaa-gas-prices--~${name}`);
  return fn;
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// US retail fuel is between about 1 and 12 dollars a gallon or a kWh.
const isPrice = (v) => isNum(v) && v >= 1 && v < 12;
const isUnitPrice = (v) => isNum(v) && v > 0 && v < 12;
const isIsoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isIsoDateTime = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v);
const ascending = (values) => values.every((v, i) => i === 0 || values[i - 1] <= v);
const descending = (values) => values.every((v, i) => i === 0 || values[i - 1] >= v);
const sortedByName = (rows) => [...rows].sort((a, b) => a.state_name.localeCompare(b.state_name, 'en'));

const strings = (value, out = []) => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, out);
  return out;
};
const HTML_TAG = /<\/?(?:p|a|div|span|br|img|strong|em|b|i|li|ul|ol|h[1-6]|table|thead|tbody|tr|td|figure|figcaption|blockquote|iframe|script)\b[^>]*>/i;
const HTML_ENTITY = /&(?:#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|hellip|mdash|ndash|lsquo|rsquo);/i;
// A response is typed data only if no string carries markup or an undecoded entity.
const typed = (data, label) => {
  const bad = strings(data).filter((s) => HTML_TAG.test(s) || HTML_ENTITY.test(s));
  check(bad.length === 0, `${label}: values must be typed data, not HTML (${bad.length} suspect, first: ${JSON.stringify(bad[0]?.slice(0, 80))})`);
};

async function catalog() {
  const from = assertions;
  check(PROVIDER.id === 'aaa-gas-prices', `PROVIDER.id is ${PROVIDER.id}`);
  for (const key of ['name', 'description', 'url', 'docs_url']) {
    check(typeof PROVIDER[key] === 'string' && PROVIDER[key].length > 10, `PROVIDER.${key} must be a non-empty string`);
  }
  check(ENDPOINTS.length === 13, `13 endpoints expected, got ${ENDPOINTS.length}`);
  const ids = ENDPOINTS.map((row) => row.id);
  check(new Set(ids).size === 13, 'endpoint ids must be unique');
  check(ids.length === Object.keys(HANDLERS).length, 'every endpoint needs exactly one handler');
  check(ENDPOINTS.every((row) => row.provider === PROVIDER.id && row.id.startsWith(`${PROVIDER.id}--~`)), 'every row carries the provider id');
  check(ENDPOINTS.every((row) => row.price_micros === 0 && row.category === 'automotive' && row.handler === row.id), 'every row is free, automotive and self-handled');
  check(ENDPOINTS.every((row) => Array.isArray(row.tags) && row.tags.length > 0), 'every row has tags');
  check(ENDPOINTS.every((row) => row.input?.type === 'object' && typeof row.input.properties === 'object' && Array.isArray(row.input.required ?? [])), 'every row has an object input schema with required[]');
  check(ENDPOINTS.every((row) => typeof HANDLERS[row.handler] === 'function'), 'every handler id maps to a function');
  const withRequired = ENDPOINTS.filter((row) => (row.input.required ?? []).length > 0).map((row) => row.id.split('--~')[1]);
  check(
    withRequired.sort().join(',') === 'get_lowest_metro_prices,get_metro_prices_by_state,get_price_change_by_metro,get_price_change_by_state,get_state_price_details,get_news_article_detail,search_news_articles'.split(',').sort().join(','),
    `required params drifted from BRIEF: ${withRequired.join(',')}`,
  );
  group('catalog', from);
}

async function national() {
  const from = assertions;
  const data = await h('get_national_average')({});
  typed(data, 'national');
  check(isIsoDate(data.as_of), `national: as_of is a YYYY-MM-DD date (got ${JSON.stringify(data.as_of)})`);
  check(data.currency === 'USD' && data.unit === 'USD per gallon', 'national: currency USD, unit USD per gallon');
  for (const grade of [...GRADES, 'e85']) {
    check(PERIODS.every((period) => isPrice(data.grades?.[grade]?.[period])), `national: ${grade} needs five plausible period prices`);
  }
  group('national', from);
}

async function records() {
  const from = assertions;
  const data = await h('get_highest_recorded_prices')({});
  typed(data, 'record-highs');
  check(data.scope === 'national', `record-highs: no state_code means national scope (got ${JSON.stringify(data.scope)})`);
  check(Array.isArray(data.records) && data.records.length > 0, 'record-highs: records must be a non-empty array');
  check(data.records.every((r) => ['regular', 'diesel'].includes(r.grade)), 'record-highs: only regular and diesel have records');
  check(['regular', 'diesel'].every((g) => data.records.some((r) => r.grade === g)), 'record-highs: regular and diesel both present');
  check(data.records.every((r) => isPrice(r.price) && isIsoDate(r.date)), 'record-highs: price and ISO date on every record');
  group('record-highs', from);
}

async function states() {
  const from = assertions;

  const all = await h('get_state_gas_prices')({});
  typed(all, 'states');
  check(all.count === 51 && all.states.length === 51, `states: 50 states + DC, got ${all.states.length}`);
  check(isIsoDate(all.as_of), 'states: as_of is a YYYY-MM-DD date');
  check(new Set(all.states.map((s) => s.state_code)).size === 51, 'states: state codes are unique');
  check(all.states.some((s) => s.state_code === 'DC'), 'states: DC is included');
  check(all.states.every((s) => GRADES.every((g) => isPrice(s[g]))), 'states: four plausible prices per state');
  check(all.states.map((s) => s.state_name).join() === sortedByName(all.states).map((s) => s.state_name).join(), 'states: alphabetical by full state name');

  const low = await h('get_lowest_state_prices')({});
  typed(low, 'lowest-states');
  check(low.count === 51 && low.states.length === 51, `lowest-states: 51 rows, got ${low.states.length}`);
  check(low.states.every((s) => isPrice(s.regular)), 'lowest-states: every row has a regular price');
  check(ascending(low.states.map((s) => s.regular)), 'lowest-states: regular prices ascending');
  check(low.states.every((s, i) => s.rank === i + 1), 'lowest-states: rank follows the sort order');
  check(low.as_of === all.as_of, 'lowest-states: as_of comes from the same page as the alphabetical list');
  check(low.states.map((s) => s.state_code).sort().join() === all.states.map((s) => s.state_code).sort().join(), 'lowest-states: same 51 states as the alphabetical list');

  const detail = await h('get_state_price_details')({ state_code: 'CA' });
  typed(detail, 'state-detail');
  check(detail.state_code === 'CA' && detail.state_name === 'California', `state-detail: CA resolves to California (got ${detail.state_code}/${detail.state_name})`);
  check(PERIODS.every((p) => isPrice(detail.grades?.regular?.[p])), 'state-detail: regular carries five period prices');
  check(GRADES.every((g) => isPrice(detail.grades?.[g]?.current)), 'state-detail: four current grade prices');
  check(detail.highest_recorded.length > 0 && detail.highest_recorded.every((r) => ['regular', 'diesel'].includes(r.grade) && isPrice(r.price) && isIsoDate(r.date)), 'state-detail: highest_recorded is regular/diesel with price and date');

  // Lowercase input proves state codes are normalised before the origin URL is built.
  const change = await h('get_price_change_by_state')({ state_code: 'ca' });
  typed(change, 'state-change');
  check(change.state_code === 'CA' && change.state_name === 'California', `state-change: lowercase "ca" normalises to CA (got ${JSON.stringify(change.state_code)})`);
  for (const grade of GRADES) {
    const g = detail.grades[grade];
    const c = change.changes?.[grade];
    check(c && PERIODS.slice(1).every((p) => isNum(c[`${p}_change`]) || g[p] == null), `state-change: ${grade} has four change fields`);
    check(c.yesterday_change === Number((g.current - g.yesterday).toFixed(4)), `state-change: ${grade} yesterday_change equals current minus yesterday`);
    check(c.week_ago_change === Number((g.current - g.week_ago).toFixed(4)), `state-change: ${grade} week_ago_change equals current minus week ago`);
  }
  group('states', from);
}

async function metros() {
  const from = assertions;
  const all = await h('get_metro_prices_by_state')({ state_code: 'CA' });
  typed(all, 'metros');
  check(all.state_code === 'CA' && all.state_name === 'California', 'metros: CA resolves to California');
  check(all.metro_count === 31 && all.metros.length === 31, `metros: California has 31 metros (got ${all.metros.length})`);
  check(isIsoDate(all.as_of), 'metros: as_of is a YYYY-MM-DD date');
  check(all.metros.every((m) => typeof m.metro === 'string' && m.metro.length > 1), 'metros: every metro has a name');
  check(all.metros.every((m) => GRADES.every((g) => isPrice(m[g]))), 'metros: four current prices per metro');
  check(all.metros.every((m) => GRADES.every((g) => PERIODS.every((p) => isNum(m.grades?.[g]?.[p])))), 'metros: five period prices per grade per metro');

  const low = await h('get_lowest_metro_prices')({ state_code: 'CA' });
  typed(low, 'lowest-metros');
  check(low.metro_count === 31 && low.metros.length === 31, `lowest-metros: 31 rows, got ${low.metros.length}`);
  check(low.metros.every((m) => isPrice(m.regular)), 'lowest-metros: every row has a regular price');
  check(ascending(low.metros.map((m) => m.regular)), 'lowest-metros: regular prices ascending');
  check(low.metros.every((m, i) => m.rank === i + 1), 'lowest-metros: rank follows the sort order');
  check(low.metros.map((m) => m.metro).sort().join() === all.metros.map((m) => m.metro).sort().join(), 'lowest-metros: same metros as the unsorted list');

  const change = await h('get_price_change_by_metro')({ state_code: 'CA' });
  typed(change, 'metro-change');
  check(change.metro_count === 31 && change.metros.length === 31, `metro-change: 31 rows, got ${change.metros.length}`);
  check(change.metros.map((m) => m.metro).join() === all.metros.map((m) => m.metro).join(), 'metro-change: same metro order as the price list');
  const deltasMatch = change.metros.every((m, i) => {
    const grades = all.metros[i].grades;
    return GRADES.every((g) => {
      const c = m[g];
      return ['yesterday', 'week_ago', 'month_ago', 'year_ago'].every((p) => c?.[`${p}_change`] === Number((grades[g].current - grades[g][p]).toFixed(4)));
    });
  });
  check(deltasMatch, 'metro-change: every change equals current minus the same metro price');
  group('metros', from);
}

async function ev() {
  const from = assertions;
  const data = await h('get_ev_charging_prices')({});
  typed(data, 'ev');
  check(isUnitPrice(data.national_cost_per_kwh), `ev: national cost per kWh is a positive dollar figure (got ${JSON.stringify(data.national_cost_per_kwh)})`);
  check(data.count === 51 && data.states.length === 51, `ev: 50 states + DC, got ${data.states.length}`);
  check(new Set(data.states.map((s) => s.state_code)).size === 51, 'ev: state codes are unique');
  check(data.states.every((s) => isUnitPrice(s.cost_per_kwh)), 'ev: every state has a plausible cost per kWh');
  check(data.states.every((s) => Number.isInteger(s.chargers) && s.chargers > 0), 'ev: every state has an integer charger count');
  check(data.states.map((s) => s.state_name).join() === sortedByName(data.states).map((s) => s.state_name).join(), 'ev: alphabetical by state name');
  // AAA publishes no date for the EV table, so the response must not invent one.
  check(!('as_of' in data), 'ev: no as_of, because AAA dates no EV data');
  group('ev', from);
}

async function news() {
  const from = assertions;
  const list = await h('get_news_articles')({ limit: 3 });
  typed(list, 'news');
  check(list.articles.length === 3 && list.limit === 3 && list.page === 1, `news: limit 3 returns 3 articles (got ${list.articles.length})`);
  check(Number.isInteger(list.total_posts) && list.total_posts > 0, 'news: total_posts counts the archive');
  check(list.total_pages > 0 && list.has_more === true, 'news: total_pages and has_more describe the rest of the archive');
  check(descending(list.articles.map((a) => a.date)), 'news: newest first');
  check(list.articles.every((a) => Number.isInteger(a.id) && /^[a-z0-9][a-z0-9-]+$/.test(a.slug) && a.title.length > 10), 'news: id, slug and title on every article');
  check(list.articles.every((a) => isIsoDateTime(a.date) && a.link.startsWith('https://gasprices.aaa.com/') && a.excerpt.length > 40), 'news: date, link and excerpt on every article');

  const search = await h('search_news_articles')({ query: 'gas', limit: 2 });
  typed(search, 'news-search');
  check(search.query === 'gas' && search.limit === 2 && search.page === 1 && search.order === 'desc', 'news-search: echoes query, limit, page and order');
  check(search.articles.length === 2, `news-search: limit 2 returns 2 articles (got ${search.articles.length})`);
  check(search.total_posts >= 2 && search.total_pages >= 1 && search.has_more === true, 'news-search: totals and has_more cover the match set');
  check(descending(search.articles.map((a) => a.date)), 'news-search: newest first');
  check(search.articles.every((a) => isIsoDateTime(a.date) && /^[a-z0-9][a-z0-9-]+$/.test(a.slug)), 'news-search: date and slug on every match');

  const first = list.articles[0];
  const detail = await h('get_news_article_detail')({ slug: first.slug });
  typed(detail, 'article');
  check(detail.slug === first.slug && detail.id === first.id, `article: the slug from the list resolves to the same post (got ${JSON.stringify(detail.slug)})`);
  check(detail.title === first.title && detail.date === first.date, 'article: title and date agree with the list entry');
  check(detail.link === first.link && isIsoDateTime(detail.date), 'article: link and date are typed fields');
  check(typeof detail.content_text === 'string' && detail.content_text.length > 400, `article: full body text (got ${detail.content_text?.length} chars)`);
  check(!/\n{3,}/.test(detail.content_text), 'article: body text is normalised into paragraphs');
  group('news', from);
}

async function server() {
  const from = assertions;
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: REPO,
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const port = await new Promise((resolve, reject) => {
      let seen = '';
      const timer = setTimeout(() => reject(new Error('server did not report a port within 10s')), 10_000);
      child.stdout.on('data', (chunk) => {
        seen += chunk;
        const match = seen.match(/listening on http:\/\/[^:]+:(\d+)/);
        if (match) {
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`server exited before listening (${code})`));
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const call = async (method, path, body) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    };

    const health = await call('GET', '/health');
    check(health.status === 200 && health.body.ok === true, `health: 200 with ok true (got ${health.status})`);
    check(health.body.provider === PROVIDER.id, `health: provider is ${PROVIDER.id} (got ${JSON.stringify(health.body.provider)})`);
    check(health.body.endpoints === 13, `health: counts 13 endpoints (got ${JSON.stringify(health.body.endpoints)})`);

    const doc = await call('GET', '/openapi.json');
    check(doc.status === 200 && doc.body.openapi === '3.1.0', `openapi: 200 with OpenAPI 3.1.0 (got ${doc.body.openapi})`);
    check(doc.body.info?.title === PROVIDER.name, `openapi: info.title is the provider name (got ${JSON.stringify(doc.body.info?.title)})`);
    const paths = Object.keys(doc.body.paths ?? {});
    check(paths.length === 13, `openapi: one path per endpoint (got ${paths.length})`);
    const expected = ENDPOINTS.map((row) => `/${row.id.split('--~')[1]}`);
    check(expected.every((p) => paths.includes(p)), `openapi: every BRIEF path is present (missing ${expected.filter((p) => !paths.includes(p))})`);
    const params = doc.body.paths?.['/get_metro_prices_by_state']?.get?.parameters ?? [];
    check(params.some((p) => p.name === 'state_code' && p.in === 'query' && p.required === true && p.schema?.type === 'string' && p.description), 'openapi: required state_code is a documented query parameter');
    const okSchema = doc.body.paths?.['/get_national_average']?.get?.responses?.['200']?.content?.['application/json']?.schema;
    check(okSchema?.required?.join() === 'ok,endpoint,data', 'openapi: the 200 schema is { ok, endpoint, data }');

    const run = await call('POST', '/v1/run', { endpoint: 'aaa-gas-prices--~get_national_average', input: {} });
    check(run.status === 200 && run.body.ok === true, `run: 200 with ok true (got ${run.status})`);
    check(run.body.endpoint === 'aaa-gas-prices--~get_national_average', 'run: echoes the endpoint id');
    check(isPrice(run.body.data?.grades?.regular?.current), 'run: data carries the national regular average');

    const badJson = await call('POST', '/v1/run', '{"endpoint":');
    check(badJson.status === 400 && badJson.body.error?.code === 'invalid_input', `run: malformed JSON is 400 invalid_input (got ${badJson.status} ${badJson.body.error?.code})`);
    const unknown = await call('POST', '/v1/run', { endpoint: 'aaa-gas-prices--~nope', input: {} });
    check(unknown.status === 404 && unknown.body.error?.code === 'not_found', `run: unknown endpoint is 404 not_found (got ${unknown.status} ${unknown.body.error?.code})`);

    child.kill('SIGTERM');
    await once(child, 'exit');
    check(child.exitCode === 0, `server: exits 0 on SIGTERM (got ${child.exitCode})`);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  group('server', from);
}

try {
  await catalog();
  await national();
  await records();
  await states();
  await metros();
  await ev();
  await news();
  await server();
  console.log(`${assertions} ok`);
} catch (e) {
  console.log(`FAIL ${e.message}`);
  process.exit(1);
}
