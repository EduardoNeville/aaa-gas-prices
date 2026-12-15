// Offline check of fetchText's single-flight, 1 s pacing queue and 24-entry LRU
// cache: no network and no real waiting (fetch stub, timer shim).
// Run with: node test/cache.mjs
import assert from 'node:assert/strict';

const realSetTimeout = globalThis.setTimeout;
const waits = [];
globalThis.setTimeout = (fn, ms) => {
  waits.push(ms);
  return realSetTimeout(fn, 0);
};

let calls = 0;
globalThis.fetch = async (url) => {
  calls++;
  await new Promise((r) => realSetTimeout(r, 5));
  return new Response(`<html>${url}</html>`, { status: 200, headers: { 'content-type': 'text/html' } });
};

const { fetchText } = await import('../lib.mjs');
const u = (path) => `https://gasprices.aaa.com${path}`;

// concurrent callers for one URL share a single fetch
const [a, b] = await Promise.all([fetchText(u('/a')), fetchText(u('/a'))]);
assert.equal(calls, 1, 'concurrent calls share one fetch');
assert.equal(a.text, b.text);

// distinct URLs queue behind the 1 s gap instead of racing it
const beforePaced = calls;
const waitAt = waits.length;
await Promise.all([fetchText(u('/b')), fetchText(u('/c'))]);
assert.equal(calls, beforePaced + 2);
const gapWaits = waits.slice(waitAt);
assert.equal(gapWaits.length, 2, 'each queued live fetch waits its turn');
assert.ok(gapWaits.every((ms) => ms >= 900 && ms <= 1100), `queued waits honour the 1 s gap: ${gapWaits.join(',')}`);

// 25 more URLs: the cache holds 24, so the oldest is evicted and refetched
for (let i = 0; i < 25; i++) await fetchText(u(`/u${i}`));
const afterFill = calls;
await fetchText(u('/u24'));
assert.equal(calls, afterFill, 'most recent URL is cached');
await fetchText(u('/a'));
assert.equal(calls, afterFill + 1, 'oldest URL was evicted');

console.log('cache ok');
