// Offline check of fetchText's single-flight, 1 s pacing queue, 5-minute TTL and
// 24-entry LRU cache: no network and no real waiting (node:http/node:https and
// node:dns/promises stubs, pacing timer shim).
// Run with: node test/cache.mjs
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import http from 'node:http';
import { Readable } from 'node:stream';

const realSetTimeout = globalThis.setTimeout;
const waits = [];
globalThis.setTimeout = (fn, ms) => {
  if (ms > 0 && ms < 2000) {
    waits.push(ms);
    return realSetTimeout(fn, 0);
  }
  return realSetTimeout(fn, ms);
};

dns.lookup = async (hostname, options) => {
  assert.equal(options?.all, true, 'DNS lookup must request all addresses');
  return [{ address: '93.184.216.34', family: 4 }];
};

let calls = 0;
const requestStub = (options, callback) => {
  calls++;
  const req = new EventEmitter();
  req.destroy = () => {};
  req.end = () => {
    realSetTimeout(() => {
      const res = Readable.from([Buffer.from(`<html>${options.path}</html>`)], { objectMode: false });
      res.statusCode = 200;
      res.headers = { 'content-type': 'text/html' };
      callback(res);
    }, 5);
  };
  return req;
};
https.request = requestStub;
http.request = requestStub;

const { fetchText } = await import('../lib.mjs');
const u = (path) => `https://gasprices.aaa.com${path}`;

// concurrent callers for one URL share a single fetch
const [a, b] = await Promise.all([fetchText(u('/a')), fetchText(u('/a'))]);
assert.equal(calls, 1, 'concurrent calls share one fetch');
assert.equal(a.text, b.text);
assert.equal(a.text, '<html>/a</html>');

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

// 5-minute TTL: an otherwise-cached entry is refetched once the clock passes it
const realNow = Date.now;
const afterTtlBase = calls;
try {
  const future = realNow() + 5 * 60_000 + 1_000;
  Date.now = () => future;
  await fetchText(u('/u24'));
} finally {
  Date.now = realNow;
}
assert.equal(calls, afterTtlBase + 1, 'entries expire after the 5-minute TTL');

console.log('cache ok');
