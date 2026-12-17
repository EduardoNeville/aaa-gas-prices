// Offline contract and error coverage for the aaa-gas-prices HTTP surface.
// Spawns server.mjs with a stub preload that answers gasprices.aaa.com, so no
// live network is used. Run with: node test/contract.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { ENDPOINTS, PROVIDER } from '../handler.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const STUB = new URL('./fixtures/upstream-stub.mjs', import.meta.url).href;

let assertions = 0;
const check = (cond, message) => {
  assertions += 1;
  if (!cond) throw new Error(message);
};

const strings = (value, out = []) => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, out);
  return out;
};
const HTML_TAG = /<\/?(?:p|a|div|span|br|img|strong|em|b|i|li|ul|ol|h[1-6]|table|thead|tbody|tr|td|figure|figcaption|blockquote|iframe|script)\b[^>]*>/i;
const HTML_ENTITY = /&(?:#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|hellip|mdash|ndash|lsquo|rsquo);/i;
const typed = (data, label) => {
  const bad = strings(data).filter((s) => HTML_TAG.test(s) || HTML_ENTITY.test(s));
  check(bad.length === 0, `${label}: values must be typed data, not HTML (first: ${JSON.stringify(bad[0]?.slice(0, 80))})`);
};

const inputFor = (row) => {
  const op = row.id.split('--~')[1];
  if (op === 'get_news_article_detail') return { slug: 'test-article' };
  if (op === 'search_news_articles') return { query: 'gas' };
  if ((row.input?.required ?? []).includes('state_code')) return { state_code: 'CA' };
  return {};
};

// Each endpoint must actually reach its parser, not just return an object.
const verifyData = {
  get_ev_charging_prices: (d) => d.national_cost_per_kwh === 0.42 && d.states.some((s) => s.state_code === 'CA'),
  get_highest_recorded_prices: (d) => d.records.length >= 2,
  get_lowest_metro_prices: (d) => d.state_code === 'CA' && d.metros.length >= 1,
  get_lowest_state_prices: (d) => d.states.length >= 2,
  get_metro_prices_by_state: (d) => d.state_name === 'California' && d.metros.length >= 1,
  get_national_average: (d) => typeof d.grades?.regular?.current === 'number' && typeof d.grades?.e85?.current === 'number',
  get_news_article_detail: (d) => d.slug === 'test-article' && typeof d.content_text === 'string' && d.content_text.length > 0,
  get_news_articles: (d) => d.articles.length > 0,
  get_price_change_by_metro: (d) => d.state_code === 'CA' && d.metros.length >= 1,
  get_price_change_by_state: (d) => d.state_name === 'California' && typeof d.changes?.regular?.yesterday_change === 'number',
  get_state_gas_prices: (d) => d.states.length >= 2 && d.states.some((s) => s.state_code === 'CA'),
  get_state_price_details: (d) => d.state_name === 'California' && d.highest_recorded.length >= 2,
  search_news_articles: (d) => d.query === 'gas' && d.articles.length > 0,
};

let child;
try {
  child = spawn(process.execPath, ['--import', STUB, 'server.mjs'], {
    cwd: REPO,
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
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
  check(health.status === 200, `health: 200 (got ${health.status})`);
  check(
    JSON.stringify(health.body) === JSON.stringify({ ok: true, provider: 'aaa-gas-prices', endpoints: 13 }),
    `health: exact shape (got ${JSON.stringify(health.body)})`,
  );

  const doc = await call('GET', '/openapi.json');
  check(doc.status === 200 && doc.body.openapi === '3.1.0', `openapi: 200 and 3.1.0 (got ${doc.status} ${doc.body.openapi})`);
  check(doc.body.info?.title === PROVIDER.name, `openapi: info.title is ${PROVIDER.name} (got ${JSON.stringify(doc.body.info?.title)})`);
  const paths = Object.keys(doc.body.paths ?? {});
  check(paths.length === 13, `openapi: exactly 13 paths (got ${paths.length})`);
  for (const row of ENDPOINTS) {
    const path = `/${row.id.split('--~')[1]}`;
    const op = doc.body.paths?.[path]?.get;
    check(op, `openapi: GET ${path} exists`);
    check(op.operationId === row.id, `openapi: ${path} operationId is the repo endpoint id`);
    check(typeof op.summary === 'string' && op.summary.length > 0, `openapi: ${path} has a summary`);
    check(typeof op.description === 'string' && op.description.length > 0, `openapi: ${path} has a description`);
    const params = op.parameters ?? [];
    const props = Object.keys(row.input?.properties ?? {});
    check(
      params.map((p) => p.name).sort().join() === [...props].sort().join(),
      `openapi: ${path} query parameters match input properties`,
    );
    check(
      params.filter((p) => p.required).map((p) => p.name).sort().join() === [...(row.input?.required ?? [])].sort().join(),
      `openapi: ${path} required query parameters match input.required`,
    );
    check(
      params.every((p) => p.in === 'query' && p.schema?.type === row.input.properties[p.name]?.type),
      `openapi: ${path} parameter schemas match input types`,
    );
    const schema = op.responses?.['200']?.content?.['application/json']?.schema;
    check(schema?.required?.join() === 'ok,endpoint,data', `openapi: ${path} 200 schema requires ok,endpoint,data`);
  }

  for (const row of ENDPOINTS) {
    const op = row.id.split('--~')[1];
    const res = await call('POST', '/v1/run', { endpoint: row.id, input: inputFor(row) });
    check(res.status === 200 && res.body.ok === true, `${op}: 200 with ok true (got ${res.status})`);
    check(res.body.endpoint === row.id, `${op}: echoes endpoint id`);
    check(res.body.data && typeof res.body.data === 'object' && !Array.isArray(res.body.data), `${op}: data is an object`);
    typed(res.body.data, op);
    const verify = verifyData[op];
    check(typeof verify === 'function' && verify(res.body.data), `${op}: stub data satisfies the handler parser`);
  }

  const expectError = async (label, method, path, body, status, code) => {
    const res = await call(method, path, body);
    check(res.status === status, `${label}: expected status ${status}, got ${res.status}`);
    check(res.body?.ok === false, `${label}: ok must be false`);
    const err = res.body?.error;
    check(err && typeof err.code === 'string' && typeof err.message === 'string' && err.message.length > 0, `${label}: error envelope has code/message`);
    check(err.code === code, `${label}: expected code ${code}, got ${err.code}`);
    check(!('stack' in err) && !('stack' in res.body), `${label}: no stack field`);
    check(!/\bat\s+[^\s]+.*:\d+:\d+\)?/.test(err.message) && !/\n\s+at\s/.test(err.message), `${label}: no stack trace in message`);
  };

  await expectError('malformed JSON', 'POST', '/v1/run', '{"endpoint":', 400, 'invalid_input');
  await expectError('input array', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~get_national_average', input: [] }, 400, 'invalid_input');
  await expectError('unknown endpoint', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~nope', input: {} }, 404, 'not_found');
  await expectError('unknown route', 'GET', '/nope', undefined, 404, 'not_found');
  await expectError('invalid state_code', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~get_state_price_details', input: { state_code: 'ZZ' } }, 400, 'invalid_input');
  await expectError('missing state_code', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~get_state_price_details', input: {} }, 400, 'invalid_input');
  await expectError('search invalid date', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~search_news_articles', input: { query: 'gas', start_date: '2021-02-30' } }, 400, 'stale_input');
  await expectError('search order up', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~search_news_articles', input: { query: 'gas', order: 'up' } }, 400, 'stale_input');
  await expectError('search limit 101', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~search_news_articles', input: { query: 'gas', limit: 101 } }, 400, 'stale_input');
  await expectError('search page 0', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~search_news_articles', input: { query: 'gas', page: 0 } }, 400, 'stale_input');
  await expectError('search missing query', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~search_news_articles', input: {} }, 400, 'invalid_input');
  await expectError('news detail unknown slug', 'POST', '/v1/run', { endpoint: 'aaa-gas-prices--~get_news_article_detail', input: { slug: 'not-a-real-article' } }, 404, 'not_found');
  const bigBody = JSON.stringify({ endpoint: 'aaa-gas-prices--~get_national_average', input: { padding: 'x'.repeat(70 * 1024) } });
  await expectError('oversized body', 'POST', '/v1/run', bigBody, 400, 'invalid_input');

  if (child.exitCode === null) {
    child.kill('SIGTERM');
    await once(child, 'exit');
  }
  check(child.exitCode === 0, `server: exits 0 on SIGTERM (got ${child.exitCode})`);

  console.log('contract ok');
} catch (e) {
  console.log(`FAIL ${e.message}`);
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGKILL');
    await once(child, 'exit').catch(() => {});
  }
}
