// Shared origin access and page parsers for gasprices.aaa.com.
// Everything here was measured against the live site on 2026-12-14; no npm deps.
export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const UA = 'OpenoidGasPrices/0.1 (+https://openoid.eduardoneville.com)';
export const ORIGIN = 'https://gasprices.aaa.com';

// robots.txt allows everything except /wp-admin/ and asks for a 10s crawl delay,
// so responses are cached and live fetches are spaced out instead of hammering.
const TTL_MS = 5 * 60_000;
// Cache entries are full HTML pages; 24 is enough for the repeated state/metro
// reads in one request burst and bounds memory (LRU by insertion order).
const MAX_ENTRIES = 24;
const MIN_GAP_MS = 1000;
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

export async function fetchText(url, accept = 'text/html,*/*') {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) {
    cacheSet(url, hit); // refresh LRU position on a hit
    return hit;
  }
  // Single-flight: concurrent callers for the same URL share one fetch.
  if (inflight.has(url)) return inflight.get(url);

  const run = paced(async () => {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA, accept },
      signal: AbortSignal.timeout(25_000),
    }).catch((e) => { throw new ToolError('fetch_failure', `${e.name}: ${e.message}`); });
    const text = await res.text();
    if (res.status >= 400) {
      const code = res.status === 404 ? 'not_found' : res.status === 429 ? 'rate_limited' : 'upstream_error';
      throw new ToolError(code, `upstream responded ${res.status}: ${text.replace(/\s+/g, ' ').trim().slice(0, 200)}`);
    }
    const entry = { at: Date.now(), url: res.url || url, text, headers: Object.fromEntries(res.headers) };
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
