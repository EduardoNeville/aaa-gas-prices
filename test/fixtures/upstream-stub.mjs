// Offline gasprices.aaa.com stub, loaded into the server with `node --import`.
// Patches global fetch, node:http/https request and dns lookup so the server
// sees synthetic pages whether lib.mjs uses fetch or the node:http rewrite.
import { EventEmitter } from 'node:events';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { Readable } from 'node:stream';

const HOST = 'gasprices.aaa.com';
const AS_OF = '12/15/2026';
const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8' };
const JSON_HEADERS = { 'content-type': 'application/json' };

const PERIODS = [
  ['Current Avg.', 0],
  ['Yesterday Avg.', 1],
  ['Week Ago Avg.', 2],
  ['Month Ago Avg.', 3],
  ['Year Ago Avg.', 4],
];

const AVG = {
  national: {
    regular: [3.417, 3.425, 3.381, 3.512, 3.211],
    mid: [3.789, 3.798, 3.75, 3.89, 3.588],
    premium: [4.123, 4.132, 4.08, 4.222, 3.912],
    diesel: [3.912, 3.921, 3.88, 4.012, 3.712],
    e85: [2.789, 2.798, 2.75, 2.89, 2.588],
  },
  ca: {
    regular: [4.512, 4.525, 4.48, 4.61, 4.312],
    mid: [4.801, 4.812, 4.77, 4.9, 4.6],
    premium: [5.102, 5.115, 5.07, 5.21, 4.9],
    diesel: [4.95, 4.96, 4.92, 5.05, 4.8],
  },
  la: {
    regular: [4.612, 4.625, 4.58, 4.71, 4.412],
    mid: [4.901, 4.912, 4.87, 5.0, 4.7],
    premium: [5.202, 5.215, 5.17, 5.31, 5.0],
    diesel: [5.05, 5.06, 5.02, 5.15, 4.9],
  },
  sf: {
    regular: [4.7, 4.715, 4.66, 4.78, 4.5],
    mid: [4.989, 5.0, 4.95, 5.07, 4.79],
    premium: [5.29, 5.3, 5.25, 5.37, 5.09],
    diesel: [5.14, 5.15, 5.1, 5.22, 4.97],
  },
};

const avgTableHtml = (data) => {
  const cols = [['regular', 'Regular'], ['mid', 'Mid-Grade'], ['premium', 'Premium'], ['diesel', 'Diesel']];
  if (data.e85) cols.push(['e85', 'E85']);
  const head = `<tr><th>Fuel</th>${cols.map(([, label]) => `<th>${label}</th>`).join('')}</tr>`;
  const rows = PERIODS.map(([label, i]) =>
    `<tr><td>${label}</td>${cols.map(([key]) => `<td>$${data[key][i].toFixed(3)}</td>`).join('')}</tr>`,
  ).join('');
  return `<table class="table-mob">${head}${rows}</table>`;
};

const recordTableHtml = (regular, diesel) => `<table class="record-table">
<tr><th>Fuel</th><th>Price</th><th>Date</th></tr>
<tr><td>Regular Unleaded</td><td>$${regular.price}</td><td>${regular.date}</td></tr>
<tr><td>Diesel</td><td>$${diesel.price}</td><td>${diesel.date}</td></tr>
</table>`;

const NATIONAL_HTML = `<!doctype html><html><body>
<h1>National average gas prices</h1>
<p>Price as of ${AS_OF}</p>
${avgTableHtml(AVG.national)}
${recordTableHtml({ price: '5.016', date: '6/14/22' }, { price: '5.816', date: '6/14/22' })}
</body></html>`;

const STATE_CA_HTML = `<!doctype html><html><body>
<h1>California average gas prices</h1>
<p>Price as of ${AS_OF}</p>
${avgTableHtml(AVG.ca)}
${recordTableHtml({ price: '6.462', date: '6/14/22' }, { price: '7.005', date: '6/14/22' })}
<h3>Los Angeles</h3>
${avgTableHtml(AVG.la)}
${recordTableHtml({ price: '6.494', date: '6/14/22' }, { price: '7.012', date: '6/14/22' })}
<h3>San Francisco</h3>
${avgTableHtml(AVG.sf)}
${recordTableHtml({ price: '6.512', date: '6/14/22' }, { price: '7.02', date: '6/14/22' })}
</body></html>`;

const STATE_AVERAGES_HTML = `<!doctype html><html><body>
<p>Price as of ${AS_OF}</p>
<table class="state-averages">
<tr><th>State</th><th>Regular</th><th>Mid-Grade</th><th>Premium</th><th>Diesel</th></tr>
<tr><td><a href="https://gasprices.aaa.com/?state=CA">California</a></td><td>4.512</td><td>4.801</td><td>5.102</td><td>4.950</td></tr>
<tr><td><a href="https://gasprices.aaa.com/?state=TX">Texas</a></td><td>2.912</td><td>3.301</td><td>3.702</td><td>3.550</td></tr>
</table>
</body></html>`;

const EV_HTML = `<!doctype html><html><body>
<p>US Average: $0.42</p>
<table class="ev">
<tr><th>State</th><th>Chargers</th><th>Cost per kWh</th></tr>
<tr><td>California</td><td>12,345</td><td>$0.42</td></tr>
<tr><td>Texas</td><td>9,876</td><td>$0.39</td></tr>
</table>
</body></html>`;

const POSTS = [
  {
    id: 101,
    date: '2026-12-15T09:00:00',
    slug: 'test-article',
    link: 'https://gasprices.aaa.com/test-article/',
    title: { rendered: 'National gas average &amp; state prices' },
    excerpt: { rendered: '<p>Gas prices fell this week across most states.</p>' },
    content: {
      rendered: '<p>Gas prices fell this week across most states.</p><p>Regular unleaded averages $3.41 nationally.</p>',
    },
  },
  {
    id: 102,
    date: '2026-12-08T09:00:00',
    slug: 'gas-prices-weekly-update',
    link: 'https://gasprices.aaa.com/gas-prices-weekly-update/',
    title: { rendered: 'Gas prices weekly update' },
    excerpt: { rendered: '<p>Weekly update on national gas prices and demand.</p>' },
    content: {
      rendered: '<p>Weekly update on national gas prices and demand.</p><p>Diesel averages $3.91 nationally.</p>',
    },
  },
];

const wpPosts = (url) => {
  const params = url.searchParams;
  const slug = params.get('slug');
  if (slug !== null) {
    const matches = POSTS.filter((post) => post.slug === slug);
    return {
      status: 200,
      headers: { ...JSON_HEADERS, 'x-wp-total': String(matches.length), 'x-wp-totalpages': matches.length ? '1' : '0' },
      body: JSON.stringify(matches),
    };
  }
  let matches = POSTS;
  const search = params.get('search');
  if (search) {
    const needle = search.toLowerCase();
    matches = matches.filter((post) =>
      `${post.title.rendered} ${post.excerpt.rendered} ${post.content.rendered}`.toLowerCase().includes(needle));
  }
  const perPage = Math.max(1, Number(params.get('per_page')) || 20);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const total = matches.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const articles = matches.slice((page - 1) * perPage, page * perPage);
  return {
    status: 200,
    headers: { ...JSON_HEADERS, 'x-wp-total': String(total), 'x-wp-totalpages': String(totalPages) },
    body: JSON.stringify(articles),
  };
};

const upstream = (url) => {
  if (url.pathname === '/wp-json/wp/v2/posts') return wpPosts(url);
  if (url.pathname === '/') {
    const state = url.searchParams.get('state');
    if (!state) return { status: 200, headers: HTML_HEADERS, body: NATIONAL_HTML };
    if (state.toUpperCase() === 'CA') return { status: 200, headers: HTML_HEADERS, body: STATE_CA_HTML };
  }
  if (url.pathname === '/state-gas-price-averages/') {
    return { status: 200, headers: HTML_HEADERS, body: STATE_AVERAGES_HTML };
  }
  if (url.pathname === '/ev-charging-prices/') return { status: 200, headers: HTML_HEADERS, body: EV_HTML };
  return { status: 404, headers: HTML_HEADERS, body: '<html><body>not found</body></html>' };
};

const isOrigin = (hostname) => String(hostname ?? '').toLowerCase().replace(/\.$/, '') === HOST;

// ---------------------------------------------------------------- fetch stub
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
  const url = new URL(href);
  if (!isOrigin(url.hostname)) return realFetch(input, init);
  const stub = upstream(url);
  return new Response(stub.body, { status: stub.status, headers: stub.headers });
};

// ----------------------------------------------------------- http/https stub
const parseArgs = (args, defaultProtocol) => {
  const [first, second, third] = args;
  if (typeof first === 'string' || first instanceof URL) {
    const url = first instanceof URL ? new URL(first.href) : new URL(first);
    if (typeof second === 'function') return { url, options: {}, cb: second };
    return { url, options: second || {}, cb: typeof third === 'function' ? third : null };
  }
  const options = first || {};
  const cb = typeof second === 'function' ? second : null;
  const protocol = options.protocol || defaultProtocol;
  const host = options.hostname || options.host || 'localhost';
  const port = options.port ? `:${options.port}` : '';
  const path = options.path || '/';
  return { url: new URL(`${protocol}//${host}${port}${path}`), options, cb };
};

const stubRequest = (url, options, cb) => {
  const req = new EventEmitter();
  req.method = options.method || 'GET';
  req.path = `${url.pathname}${url.search}`;
  req.host = url.host;
  req.protocol = url.protocol;
  req.headers = {};
  req.writableEnded = false;
  req.destroyed = false;
  req.aborted = false;
  req.setHeader = (name, value) => { req.headers[String(name).toLowerCase()] = value; };
  req.getHeader = (name) => req.headers[String(name).toLowerCase()];
  req.hasHeader = (name) => String(name).toLowerCase() in req.headers;
  req.removeHeader = (name) => { delete req.headers[String(name).toLowerCase()]; };
  req.setTimeout = () => req;
  req.setNoDelay = () => req;
  req.setSocketKeepAlive = () => req;
  req.flushHeaders = () => {};
  req.write = (_chunk, encoding, callback) => {
    if (typeof encoding === 'function') encoding();
    else if (typeof callback === 'function') callback();
    return true;
  };
  req.destroy = (err) => {
    if (req.destroyed) return req;
    req.destroyed = true;
    req.aborted = true;
    if (err) queueMicrotask(() => req.emit('error', err));
    return req;
  };
  req.abort = () => { req.destroy(); };
  let sent = false;
  req.end = (chunk, encoding, callback) => {
    if (typeof chunk === 'function') callback = chunk;
    else if (typeof encoding === 'function') callback = encoding;
    req.writableEnded = true;
    if (typeof callback === 'function') queueMicrotask(callback);
    if (sent) return req;
    sent = true;
    queueMicrotask(() => {
      if (req.destroyed) return;
      const stub = upstream(url);
      const res = Readable.from([Buffer.from(stub.body)]);
      res.statusCode = stub.status;
      res.statusMessage = stub.status === 200 ? 'OK' : 'Not Found';
      res.headers = { ...stub.headers };
      res.rawHeaders = Object.entries(stub.headers).flat();
      res.httpVersion = '1.1';
      res.httpVersionMajor = 1;
      res.httpVersionMinor = 1;
      res.complete = true;
      res.aborted = false;
      res.req = req;
      req.res = res;
      req.emit('finish');
      req.emit('response', res);
    });
    return req;
  };
  if (typeof cb === 'function') req.once('response', cb);
  return req;
};

const require = createRequire(import.meta.url);
const http = require('node:http');
const https = require('node:https');
const origHttpRequest = http.request;
const origHttpsRequest = https.request;
const patchRequest = (original, defaultProtocol) => function request(...args) {
  const { url, options, cb } = parseArgs(args, defaultProtocol);
  if (!isOrigin(url.hostname)) return original.apply(this, args);
  return stubRequest(url, options, cb);
};
http.request = patchRequest(origHttpRequest, 'http:');
https.request = patchRequest(origHttpsRequest, 'https:');
http.get = (...args) => {
  const req = http.request(...args);
  req.end();
  return req;
};
https.get = (...args) => {
  const req = https.request(...args);
  req.end();
  return req;
};

// ---------------------------------------------------------------- dns stub
// Public address so the SSRF guard accepts the stub; 192.0.2.0/24 is TEST-NET-1.
const STUB_IP = '93.184.216.34';
const dns = require('node:dns');
const dnsPromises = require('node:dns/promises');
const origLookup = dns.lookup;
dns.lookup = function lookup(hostname, options, callback) {
  if (!isOrigin(hostname)) return origLookup.call(this, hostname, options, callback);
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const opts = typeof options === 'number' ? { family: options } : options || {};
  queueMicrotask(() => {
    if (opts.all) callback(null, [{ address: STUB_IP, family: 4 }]);
    else callback(null, STUB_IP, 4);
  });
};
const origLookupPromise = dnsPromises.lookup;
dnsPromises.lookup = async function lookup(hostname, options) {
  if (!isOrigin(hostname)) return origLookupPromise.call(this, hostname, options);
  if (options?.all) return [{ address: STUB_IP, family: 4 }];
  return { address: STUB_IP, family: 4 };
};

syncBuiltinESMExports();
