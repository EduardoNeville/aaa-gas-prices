// Shared origin access and page parsers for gasprices.aaa.com.
// Everything here was measured against the live site on 2026-12-14; no npm deps.
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const UA = 'OpenoidGasPrices/0.1 (+https://openoid.dev)';
export const ORIGIN = 'https://gasprices.aaa.com';

// robots.txt allows everything except /wp-admin/ and asks for a 10s crawl delay,
// so responses are cached and live fetches are spaced out instead of hammering.
const TTL_MS = 5 * 60_000;
// Cache entries are full HTML pages; 24 is enough for the repeated state/metro
// reads in one request burst and bounds memory (LRU by insertion order).
const MAX_ENTRIES = 24;
const MIN_GAP_MS = 1000;
// 15 s fetch + worst-case 1 s pacing wait leaves headroom under the gateway's 25 s request timeout.
export const FETCH_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 2_000_000;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const cache = new Map();
const inflight = new Map();
let lastAt = 0;
let queue = Promise.resolve();

// Queue live fetches so concurrent callers wait for their own 1 s start gap
// instead of racing the same wait and firing together.
function paced(fn) {
  const run = queue.then(async () => {
    const wait = lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    return fn();
  });
  queue = run.catch(() => {});
  return run;
}

function cacheSet(url, entry) {
  cache.delete(url);
  cache.set(url, entry);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

const asFetchFailure = (e) => new ToolError('fetch_failure', `${e?.name || 'Error'}: ${e?.message || String(e)}`);
const timeoutError = () => Object.assign(new Error(`upstream fetch timed out after ${FETCH_TIMEOUT_MS} ms`), { name: 'TimeoutError' });

function parseIPv4(address) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return null;
  const bytes = m.slice(1).map(Number);
  return bytes.every((n, i) => n <= 255 && String(n) === m[i + 1]) ? bytes : null;
}

function parseIPv6(address) {
  let s = address;
  if (!s || s.includes('%')) return null;
  const lastColon = s.lastIndexOf(':');
  if (lastColon >= 0 && s.slice(lastColon + 1).includes('.')) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parts = (part) => (part === '' ? [] : part.split(':'));
  const left = parts(halves[0]);
  const right = halves.length === 2 ? parts(halves[1]) : [];
  if (![...left, ...right].every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null;
  let groups;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }
  const bytes = [];
  for (const group of groups) {
    const n = parseInt(group, 16);
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  return bytes;
}

function blockedIPv4([a, b, c]) {
  return (
    a === 0 || // 0.0.0.0/8 "this network"
    a === 10 || // private
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64.0.0/10
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local + cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 192 && b === 88 && c === 99) || // 6to4 relay
    (a === 198 && (b === 18 || b === 19)) || // benchmarking 198.18.0.0/15
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast 224.0.0.0/4, reserved 240.0.0.0/4 and broadcast
  );
}

function blockedIPv6(bytes) {
  const zero = (from, to) => bytes.slice(from, to).every((b) => b === 0);
  // IPv4-mapped ::ffff:0:0/96 (dotted or hex forms parse to the same bytes).
  if (zero(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return blockedIPv4(bytes.slice(12));
  // Unspecified, loopback and IPv4-compatible ::/96 -- never routable targets.
  if (zero(0, 12)) return true;
  // NAT64 64:ff9b::/96 embeds an IPv4 address.
  if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && zero(4, 12)) {
    return blockedIPv4(bytes.slice(12));
  }
  // 6to4 2002::/16 embeds an IPv4 address in bytes 2..5.
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return blockedIPv4(bytes.slice(2, 6));
  if ((bytes[0] & 0xfe) === 0xfc) return true; // unique local fc00::/7
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // link-local fe80::/10
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true; // site-local fec0::/10
  if (bytes[0] === 0xff) return true; // multicast ff00::/8
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) return true; // documentation
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return true; // Teredo
  // Only global unicast 2000::/3 remains allowed.
  return (bytes[0] & 0xe0) !== 0x20;
}

function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const bytes = parseIPv4(address);
    return !bytes || blockedIPv4(bytes);
  }
  if (family === 6) {
    const bytes = parseIPv6(address);
    return !bytes || blockedIPv6(bytes);
  }
  return true;
}

function pinnedLookup(address, family) {
  return (_hostname, options, callback) => {
    let opts = options;
    let cb = callback;
    if (typeof opts === 'function') {
      cb = opts;
      opts = {};
    }
    if (opts?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
}

async function resolveTarget(rawUrl, deadline) {
  if (Date.now() >= deadline) throw asFetchFailure(timeoutError());
  let url;
  try {
    url = rawUrl instanceof URL ? new URL(rawUrl.href) : new URL(rawUrl);
  } catch {
    throw new ToolError('upstream_error', 'invalid upstream URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ToolError('upstream_error', `blocked upstream protocol ${url.protocol.replace(':', '')}`);
  }
  if (url.username || url.password) {
    throw new ToolError('upstream_error', 'blocked upstream URL with credentials');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) throw new ToolError('upstream_error', 'upstream URL is missing a hostname');

  const literal = net.isIP(hostname);
  let address;
  let family;
  if (literal) {
    if (isBlockedAddress(hostname)) {
      throw new ToolError('upstream_error', `blocked non-public upstream address ${hostname}`);
    }
    address = hostname;
    family = literal;
  } else {
    let results;
    try {
      results = await dns.lookup(hostname, { all: true });
    } catch (e) {
      throw asFetchFailure(e);
    }
    if (Date.now() >= deadline) throw asFetchFailure(timeoutError());
    if (!Array.isArray(results) || results.length === 0) {
      throw asFetchFailure(new Error(`no addresses resolved for ${hostname}`));
    }
    for (const result of results) {
      if (!result || typeof result.address !== 'string' || isBlockedAddress(result.address)) {
        throw new ToolError('upstream_error', `blocked non-public upstream address for ${hostname}`);
      }
    }
    address = results[0].address;
    family = results[0].family ?? net.isIP(address);
  }
  return { url, hostname, address, family };
}

function normalizeHeaders(raw) {
  const out = {};
  for (const [key, value] of Object.entries(raw || {})) {
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
}

function decodeBody(buffer, encodingHeader) {
  const encoding = String(encodingHeader || '').trim().toLowerCase();
  if (!encoding || encoding === 'identity') return buffer.toString('utf8');
  const opts = { maxOutputLength: MAX_RESPONSE_BYTES };
  let out;
  try {
    if (encoding === 'gzip' || encoding === 'x-gzip') out = gunzipSync(buffer, opts);
    else if (encoding === 'deflate') out = inflateSync(buffer, opts);
    else if (encoding === 'br') out = brotliDecompressSync(buffer, opts);
    else throw new ToolError('upstream_error', `unsupported upstream content-encoding ${JSON.stringify(encoding.slice(0, 40))}`);
  } catch (e) {
    if (e instanceof ToolError) throw e;
    if (e?.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new ToolError('upstream_error', `upstream response exceeded ${MAX_RESPONSE_BYTES} bytes after ${encoding} decode`);
    }
    throw new ToolError('upstream_error', `upstream response could not be decoded (${encoding})`);
  }
  if (out.length > MAX_RESPONSE_BYTES) {
    throw new ToolError('upstream_error', `upstream response exceeded ${MAX_RESPONSE_BYTES} bytes after ${encoding} decode`);
  }
  return out.toString('utf8');
}

function readBody(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let finished = false;
    const fail = (err) => {
      if (finished) return;
      finished = true;
      res.destroy?.();
      reject(err instanceof ToolError ? err : asFetchFailure(err));
    };
    res.on('data', (chunk) => {
      if (finished) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > MAX_RESPONSE_BYTES) {
        fail(new ToolError('upstream_error', `upstream response exceeded ${MAX_RESPONSE_BYTES} bytes`));
        return;
      }
      chunks.push(buf);
    });
    res.on('end', () => {
      if (finished) return;
      finished = true;
      try {
        resolve(decodeBody(Buffer.concat(chunks), res.headers?.['content-encoding']));
      } catch (e) {
        reject(e instanceof ToolError ? e : new ToolError('upstream_error', 'upstream response could not be decoded'));
      }
    });
    res.on('error', (e) => fail(e));
    res.on('aborted', () => fail(new Error('upstream response aborted')));
  });
}

function requestHop({ url, hostname, address, family }, headers, deadline) {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(asFetchFailure(timeoutError()));
      return;
    }
    const transport = url.protocol === 'https:' ? https : http;
    const options = {
      host: hostname,
      port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: { host: url.host, ...headers },
      lookup: pinnedLookup(address, family),
      agent: false,
    };
    if (url.protocol === 'https:' && !net.isIP(hostname)) options.servername = hostname;

    let settled = false;
    let req;
    let res;
    let timer;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      res?.destroy?.();
      req?.destroy?.();
      reject(err instanceof ToolError ? err : asFetchFailure(err));
    };
    timer = setTimeout(() => fail(timeoutError()), remaining);
    try {
      req = transport.request(options, (response) => {
        if (settled) {
          response.on?.('error', () => {});
          response.destroy?.();
          return;
        }
        res = response;
        const status = response.statusCode || 0;
        const responseHeaders = normalizeHeaders(response.headers);
        if (REDIRECT_STATUS.has(status) && responseHeaders.location) {
          response.on?.('error', () => {});
          response.destroy?.();
          settled = true;
          clearTimeout(timer);
          resolve({ status, headers: responseHeaders, body: '', location: responseHeaders.location });
          return;
        }
        readBody(response).then(
          (body) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ status, headers: responseHeaders, body, location: null });
          },
          (err) => fail(err),
        );
      });
    } catch (e) {
      fail(e);
      return;
    }
    req.on('error', (e) => fail(e));
    req.end();
  });
}

async function requestText(url, headers, deadline) {
  let current = url;
  let redirects = 0;
  while (true) {
    const target = await resolveTarget(current, deadline);
    const res = await requestHop(target, headers, deadline);
    if (REDIRECT_STATUS.has(res.status) && res.location) {
      if (redirects >= MAX_REDIRECTS) {
        throw new ToolError('upstream_error', `too many upstream redirects (max ${MAX_REDIRECTS})`);
      }
      redirects += 1;
      try {
        current = new URL(res.location, target.url);
      } catch {
        throw new ToolError('upstream_error', 'upstream redirect has an invalid Location header');
      }
      continue;
    }
    return { status: res.status, headers: res.headers, url: target.url.href, text: res.body };
  }
}

export async function fetchText(url, accept = 'text/html,*/*') {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) {
    cacheSet(url, hit); // refresh LRU position on a hit
    return hit;
  }
  // Single-flight: concurrent callers for the same URL share one fetch.
  if (inflight.has(url)) return inflight.get(url);

  const run = paced(async () => {
    const deadline = Date.now() + FETCH_TIMEOUT_MS;
    const res = await requestText(url, { 'user-agent': UA, accept, 'accept-encoding': 'gzip, deflate, br' }, deadline);
    if (res.status >= 400) {
      const code = res.status === 404 ? 'not_found' : res.status === 429 ? 'rate_limited' : 'upstream_error';
      const snippet = String(res.text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      throw new ToolError(code, `upstream responded ${res.status}: ${snippet}`);
    }
    const entry = { at: Date.now(), url: res.url, text: res.text, headers: res.headers };
    cacheSet(url, entry);
    return entry;
  });
  const shared = run.finally(() => { if (inflight.get(url) === shared) inflight.delete(url); });
  inflight.set(url, shared);
  return shared;
}

// ------------------------------------------------------------------ HTML bits
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#8217': "'", '#8211': '-' };
const unent = (s) => s.replace(/&(#?\w+);/g, (m, n) => ENT[n] ?? (n.startsWith('#') ? String.fromCodePoint(Number(n.slice(1))) : m));
const text = (s) => unent(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export const tables = (html) => String(html).match(/<table[\s\S]*?<\/table>/gi) || [];

const rawCells = (tr) => [...String(tr).matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => m[1]);
const cells = (tr) => rawCells(tr).map(text);

// "$3.4171" -> 3.4171; anything unparseable -> null (never guessed).
export function money(s) {
  const m = String(s ?? '').match(/-?\$?\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return s.includes('-') ? -n : n;
}

// "6/14/22" or "12/14/2026" -> "2022-06-14"
export function isoDate(s) {
  const m = String(s ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

const asOf = (html) => isoDate((String(html).match(/Price as of\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i) || [])[1]);

const GRADES = { regular: 'regular', 'mid-grade': 'mid_grade', mid: 'mid_grade', 'mid_grade': 'mid_grade', premium: 'premium', diesel: 'diesel', e85: 'e85' };
const PERIODS = { 'current avg.': 'current', 'yesterday avg.': 'yesterday', 'week ago avg.': 'week_ago', 'month ago avg.': 'month_ago', 'year ago avg.': 'year_ago' };

// First column labels the period, header row labels the grade. State pages lack E85.
export function parseAvgTable(tableHtml) {
  const rows = (String(tableHtml).match(/<tr[\s\S]*?<\/tr>/gi) || []).map(cells);
  const head = rows.shift() || [];
  const colGrade = head.map((h) => GRADES[h.toLowerCase()] || null);
  const out = {};
  for (const row of rows) {
    const period = PERIODS[(row[0] || '').toLowerCase()];
    if (!period) continue;
    for (let i = 1; i < row.length; i++) {
      const grade = colGrade[i];
      if (!grade) continue;
      out[grade] ??= {};
      out[grade][period] = money(row[i]);
    }
  }
  return out;
}

const FUEL = { 'regular unleaded': 'regular', regular: 'regular', diesel: 'diesel', 'mid-grade': 'mid_grade', mid: 'mid_grade', premium: 'premium', e85: 'e85' };

// Columns: fuel label, two unused, "Price", "Date".
export function parseRecordTable(tableHtml) {
  const out = [];
  for (const row of (String(tableHtml).match(/<tr[\s\S]*?<\/tr>/gi) || []).map(cells)) {
    const grade = FUEL[(row[0] || '').toLowerCase()];
    if (!grade) continue;
    const priceCell = row.find((c) => /^\$?-?\d/.test(c.replace('$', '')));
    const dateCell = row.find((c) => /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(c));
    const price = money(priceCell);
    if (price == null || !dateCell) continue;
    out.push({ grade, price, date: isoDate(dateCell) });
  }
  return out;
}

// "California average gas prices" -> "California"
const stateName = (html) => {
  const h1 = text((String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
  return h1.replace(/\s+average gas prices$/i, '') || null;
};

function parseStateDocument(html) {
  const firstH3 = String(html).search(/<h3[\s>]/i);
  const head = firstH3 < 0 ? html : html.slice(0, firstH3);
  const tabs = tables(head);
  const metros = [];
  for (const chunk of String(html).slice(Math.max(firstH3, 0)).split(/(?=<h3[\s>])/i).filter(Boolean)) {
    const name = text((chunk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) || [])[1] || '');
    const mtabs = tables(chunk);
    const avg = mtabs.find((t) => /table-mob/i.test(t));
    if (!name || !avg) continue;
    metros.push({
      name,
      grades: parseAvgTable(avg),
      records: parseRecordTable(mtabs.find((t) => /record-table/i.test(t)) || ''),
    });
  }
  return {
    state_name: stateName(html),
    as_of: asOf(html),
    grades: parseAvgTable(tabs.find((t) => /table-mob/i.test(t)) || tabs[0] || ''),
    records: parseRecordTable(tabs.find((t) => /record-table/i.test(t)) || ''),
    metros,
  };
}

// --------------------------------------------------------------- page fetches
export async function nationalPage() {
  const { text: html } = await fetchText(`${ORIGIN}/`);
  const tabs = tables(html);
  return {
    as_of: asOf(html),
    grades: parseAvgTable(tabs.find((t) => /table-mob/i.test(t)) || tabs[0] || ''),
    records: parseRecordTable(tabs.find((t) => /record-table/i.test(t)) || ''),
  };
}

// 50 states + DC, transcribed from /state-gas-price-averages/ (links carry the codes).
export const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

export function assertState(state_code) {
  const code = String(state_code ?? '').trim().toUpperCase();
  if (!STATES[code]) {
    throw new ToolError('invalid_input', `state_code must be a two-letter US state or DC code (e.g. CA), got ${JSON.stringify(state_code)}`);
  }
  return code;
}

export async function statePage(state_code) {
  const code = assertState(state_code);
  const { text: html } = await fetchText(`${ORIGIN}/?state=${code}`);
  const doc = parseStateDocument(html);
  return { state_code: code, ...doc, state_name: doc.state_name || STATES[code] };
}

// Whole-state averages from /state-gas-price-averages/, keyed by grade.
export async function stateAverages() {
  const { text: html } = await fetchText(`${ORIGIN}/state-gas-price-averages/`);
  const table = tables(html)[0] || '';
  const rows = (table.match(/<tr[\s\S]*?<\/tr>/gi) || []).map(rawCells);
  const head = (rows.shift() || []).map(text);
  const colGrade = head.map((h) => GRADES[h.toLowerCase()] || null);
  const out = [];
  for (const row of rows) {
    const code = ((row[0] || '').match(/state=([A-Z]{2})/) || [])[1];
    const name = text(row[0] || '');
    if (!code || !STATES[code]) continue;
    const prices = {};
    for (let i = 1; i < row.length; i++) if (colGrade[i]) prices[colGrade[i]] = money(row[i]);
    out.push({ state_code: code, state_name: name, prices });
  }
  return { as_of: asOf(html), states: out };
}

export async function evChargingPage() {
  const { text: html } = await fetchText(`${ORIGIN}/ev-charging-prices/`);
  const table = tables(html)[0] || '';
  const rows = (table.match(/<tr[\s\S]*?<\/tr>/gi) || []).map(cells);
  const out = [];
  for (const row of rows.slice(1)) {
    const name = row[0] || '';
    const code = Object.keys(STATES).find((k) => STATES[k] === name) || null;
    const chargers = Number(String(row[1] ?? '').replace(/[^\d]/g, ''));
    const cost = money(row[2]);
    if (!code || cost == null) continue;
    out.push({ state_code: code, state_name: name, chargers: Number.isFinite(chargers) ? chargers : null, cost_per_kwh: cost });
  }
  // "US Average: $0.421", printed once above the table; the page dates nothing,
  // so EV results carry no as_of.
  const us = text(html).match(/US Average:\s*\$?(\d+(?:\.\d+)?)/i);
  return {
    national_cost_per_kwh: us ? Number(us[1]) : null,
    states: out,
  };
}

// current - past, 4dp, null when either side is missing.
export function delta(current, past) {
  if (current == null || past == null) return null;
  return Number((current - past).toFixed(4));
}
