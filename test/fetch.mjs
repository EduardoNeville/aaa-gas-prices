// Offline hardening checks for lib.mjs fetchText: IP-pinned DNS/SSRF validation,
// redirect revalidation, response cap, compression decode, status mapping and
// timeout budget. No network and no real waiting.
// Run with: node test/fetch.mjs
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

const realSetTimeout = globalThis.setTimeout;
const delays = [];
let fastTimeout = false;
globalThis.setTimeout = (fn, ms) => {
  delays.push(ms);
  if (ms > 0 && ms < 2000) return realSetTimeout(fn, 0); // pacing waits
  if (fastTimeout && ms >= 2000) return realSetTimeout(fn, 0); // timeout test
  return realSetTimeout(fn, ms);
};

const publicAddress = '93.184.216.34';
const dnsCalls = [];
let dnsResponder = async () => [{ address: publicAddress, family: 4 }];
dns.lookup = (hostname, options) => {
  dnsCalls.push({ hostname, options });
  return dnsResponder(hostname, options);
};

const requests = [];
let lastRequest = null;
let lastResponse = null;

function respond(callback, { status = 200, headers = {}, body = '', chunks } = {}) {
  const req = new EventEmitter();
  req.destroyed = false;
  req.destroy = () => { req.destroyed = true; };
  req.end = () => {
    realSetTimeout(() => {
      const buffers = (chunks ?? [body]).map((chunk) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      const res = Readable.from(buffers, { objectMode: false });
      res.statusCode = status;
      res.headers = headers;
      res.destroyCalled = false;
      const originalDestroy = res.destroy.bind(res);
      res.destroy = (...args) => {
        res.destroyCalled = true;
        res.on('error', () => {});
        return originalDestroy(...args);
      };
      lastResponse = res;
      callback(res);
    }, 0);
  };
  return req;
}

function hangingRequest() {
  const req = new EventEmitter();
  req.destroyed = false;
  req.destroy = () => { req.destroyed = true; };
  req.end = () => {};
  return req;
}

const defaultHandler = ({ options, callback }) =>
  respond(callback, {
    status: 200,
    headers: { 'content-type': 'text/html', 'x-wp-total': '42', 'x-wp-totalpages': '3' },
    body: `<html>${options.headers.host}${options.path}</html>`,
  });
let requestHandler = defaultHandler;

const makeTransport = (protocol) => (options, callback) => {
  requests.push({ protocol, options });
  const req = requestHandler({ protocol, options, callback });
  lastRequest = req;
  return req;
};
https.request = makeTransport('https');
http.request = makeTransport('http');

const { fetchText, ToolError, FETCH_TIMEOUT_MS } = await import('../lib.mjs');

// public host allowed, original headers sent, lowercase string headers returned
dnsResponder = async () => [{ address: publicAddress, family: 4 }];
const allowed = await fetchText('https://gasprices.aaa.com/public-allowed');
assert.equal(allowed.text, '<html>gasprices.aaa.com/public-allowed</html>');
assert.equal(allowed.url, 'https://gasprices.aaa.com/public-allowed');
assert.equal(typeof allowed.at, 'number');
assert.equal(allowed.headers['x-wp-total'], '42');
assert.equal(allowed.headers['x-wp-totalpages'], '3');
assert.equal(typeof allowed.headers['content-type'], 'string');
const firstRequest = requests.at(-1).options;
assert.equal(firstRequest.headers['user-agent'], 'OpenoidGasPrices/0.1 (+https://openoid.dev)');
assert.ok(firstRequest.headers['accept-encoding'].includes('gzip'));
assert.ok(firstRequest.headers['accept-encoding'].includes('deflate'));
assert.ok(firstRequest.headers['accept-encoding'].includes('br'));

// blocked resolutions never reach the socket layer
const blocked = [
  '10.0.0.1',
  '172.16.0.1',
  '192.168.1.1',
  '127.0.0.1',
  '169.254.169.254',
  '100.64.0.1',
  '198.18.0.1',
  '224.0.0.1',
  '::1',
  'fe80::1',
  'fc00::1',
  '::ffff:10.0.0.1',
  '::ffff:0a00:0001',
];
for (const [i, address] of blocked.entries()) {
  dnsResponder = async () => [{ address, family: address.includes(':') ? 6 : 4 }];
  const reqBefore = requests.length;
  await assert.rejects(
    fetchText(`https://blocked-${i}.example.test/page`),
    (e) => e instanceof ToolError && e.code === 'upstream_error',
    `blocked address ${address}`,
  );
  assert.equal(requests.length, reqBefore, `blocked address ${address} must not open a connection`);
}

// literal private IPs are rejected without DNS or a socket
dnsResponder = async () => [{ address: publicAddress, family: 4 }];
const dnsBeforeLiteral = dnsCalls.length;
const reqBeforeLiteral = requests.length;
for (const url of [
  'https://127.0.0.1/literal-private',
  'http://169.254.169.254/latest',
  'https://[::1]/literal-private',
  'http://[::ffff:10.0.0.1]/literal-private',
  'https://[::ffff:0a00:0001]/literal-private',
]) {
  await assert.rejects(fetchText(url), (e) => e instanceof ToolError && e.code === 'upstream_error');
}
assert.equal(dnsCalls.length, dnsBeforeLiteral, 'literal private IPs are rejected without DNS');
assert.equal(requests.length, reqBeforeLiteral, 'literal private IPs never reach the socket layer');

// rebinding: one lookup, pinned lookup returns the validated address, Host/servername preserved
requestHandler = defaultHandler;
dnsResponder = async () => [{ address: publicAddress, family: 4 }];
const dnsBeforeRebind = dnsCalls.length;
const reqBeforeRebind = requests.length;
await fetchText('https://gasprices.aaa.com/rebind-check');
assert.equal(dnsCalls.length - dnsBeforeRebind, 1, 'hostname is resolved once per hop');
assert.equal(requests.length - reqBeforeRebind, 1);
const rebindOptions = requests.at(-1).options;
assert.equal(rebindOptions.host, 'gasprices.aaa.com');
assert.equal(rebindOptions.headers.host, 'gasprices.aaa.com');
assert.equal(rebindOptions.servername, 'gasprices.aaa.com');
assert.equal(typeof rebindOptions.lookup, 'function');
const pinnedAll = await new Promise((resolve, reject) =>
  rebindOptions.lookup('gasprices.aaa.com', { all: true }, (err, addresses) => (err ? reject(err) : resolve(addresses))),
);
assert.deepEqual(pinnedAll, [{ address: publicAddress, family: 4 }]);
const pinnedOne = await new Promise((resolve, reject) =>
  rebindOptions.lookup('gasprices.aaa.com', {}, (err, address, family) => (err ? reject(err) : resolve({ address, family }))),
);
assert.deepEqual(pinnedOne, { address: publicAddress, family: 4 });
assert.equal(dnsCalls.length - dnsBeforeRebind, 1, 'pinned lookup does not resolve DNS again');

// redirect to a hostname resolving private is blocked before the next request
requestHandler = ({ callback }) =>
  respond(callback, { status: 302, headers: { location: 'http://internal.example.test/secret' } });
dnsResponder = async (hostname) =>
  hostname === 'internal.example.test'
    ? [{ address: '10.0.0.5', family: 4 }]
    : [{ address: publicAddress, family: 4 }];
const reqBeforePrivateRedirect = requests.length;
const dnsBeforePrivateRedirect = dnsCalls.length;
await assert.rejects(
  fetchText('https://gasprices.aaa.com/redirect-private-host'),
  (e) => e instanceof ToolError && e.code === 'upstream_error',
);
assert.equal(requests.length - reqBeforePrivateRedirect, 1, 'private redirect target is never requested');
assert.equal(dnsCalls.length - dnsBeforePrivateRedirect, 2, 'redirect hostname is re-resolved and re-validated');

// redirect to a literal private IP is blocked before the next request (no DNS needed)
requestHandler = ({ callback }) =>
  respond(callback, { status: 302, headers: { location: 'http://127.0.0.1/secret' } });
dnsResponder = async () => [{ address: publicAddress, family: 4 }];
const reqBeforeLiteralRedirect = requests.length;
const dnsBeforeLiteralRedirect = dnsCalls.length;
await assert.rejects(
  fetchText('https://gasprices.aaa.com/redirect-private-literal'),
  (e) => e instanceof ToolError && e.code === 'upstream_error',
);
assert.equal(requests.length - reqBeforeLiteralRedirect, 1, 'literal private redirect target is never requested');
assert.equal(dnsCalls.length - dnsBeforeLiteralRedirect, 1, 'literal redirect target needs no DNS');

// public redirect is followed (relative Location) and both hops are resolved
const hopPaths = [];
requestHandler = ({ options, callback }) => {
  hopPaths.push(options.path);
  if (options.path === '/redirect-public-start') {
    return respond(callback, { status: 302, headers: { location: '/redirect-public-end' } });
  }
  return respond(callback, { status: 200, headers: { 'content-type': 'text/html' }, body: 'redirected ok' });
};
dnsResponder = async () => [{ address: publicAddress, family: 4 }];
const reqBeforePublicRedirect = requests.length;
const dnsBeforePublicRedirect = dnsCalls.length;
const redirected = await fetchText('https://gasprices.aaa.com/redirect-public-start');
assert.equal(redirected.text, 'redirected ok');
assert.equal(redirected.url, 'https://gasprices.aaa.com/redirect-public-end');
assert.deepEqual(hopPaths, ['/redirect-public-start', '/redirect-public-end']);
assert.equal(requests.length - reqBeforePublicRedirect, 2);
assert.equal(dnsCalls.length - dnsBeforePublicRedirect, 2, 'each redirect hop is resolved exactly once');

// more than 5 redirects is rejected (absolute first hop, then relative hops)
const chainPaths = [];
requestHandler = ({ options, callback }) => {
  chainPaths.push(options.path);
  const match = /^\/redirect-chain-(\d+)$/.exec(options.path);
  const n = match ? Number(match[1]) : 0;
  const location = n === 0 ? `https://gasprices.aaa.com/redirect-chain-${n + 1}` : `/redirect-chain-${n + 1}`;
  return respond(callback, { status: 302, headers: { location } });
};
const reqBeforeChain = requests.length;
await assert.rejects(
  fetchText('https://gasprices.aaa.com/redirect-chain-0'),
  (e) => e instanceof ToolError && e.code === 'upstream_error' && /redirect/i.test(e.message),
);
assert.equal(requests.length - reqBeforeChain, 6, 'five redirects are followed and the sixth is rejected');
assert.deepEqual(chainPaths.at(-1), '/redirect-chain-5');

// gzip, deflate and br response bodies are decoded
requestHandler = ({ options, callback }) => {
  if (options.path === '/encoding-gzip') {
    return respond(callback, {
      status: 200,
      headers: { 'content-encoding': 'gzip', 'content-type': 'text/html' },
      body: gzipSync(Buffer.from('<html>gzip ok</html>')),
    });
  }
  if (options.path === '/encoding-deflate') {
    return respond(callback, {
      status: 200,
      headers: { 'content-encoding': 'deflate', 'content-type': 'text/html' },
      body: deflateSync(Buffer.from('<html>deflate ok</html>')),
    });
  }
  if (options.path === '/encoding-br') {
    return respond(callback, {
      status: 200,
      headers: { 'content-encoding': 'br', 'content-type': 'text/html' },
      body: brotliCompressSync(Buffer.from('<html>br ok</html>')),
    });
  }
  return respond(callback, { status: 404, body: 'missing' });
};
assert.equal((await fetchText('https://gasprices.aaa.com/encoding-gzip')).text, '<html>gzip ok</html>');
assert.equal((await fetchText('https://gasprices.aaa.com/encoding-deflate')).text, '<html>deflate ok</html>');
assert.equal((await fetchText('https://gasprices.aaa.com/encoding-br')).text, '<html>br ok</html>');

// raw response over 2,000,000 bytes is rejected and the stream destroyed
requestHandler = ({ callback }) =>
  respond(callback, {
    status: 200,
    headers: { 'content-type': 'text/html' },
    chunks: [Buffer.alloc(2_000_001, 0x61)],
  });
await assert.rejects(
  fetchText('https://gasprices.aaa.com/oversize-raw'),
  (e) => e instanceof ToolError && e.code === 'upstream_error' && /2000000|exceeded/i.test(e.message),
);
assert.equal(lastResponse.destroyCalled, true, 'oversize response stream is destroyed');

// compressed response whose decoded output exceeds the cap is rejected too
requestHandler = ({ callback }) =>
  respond(callback, {
    status: 200,
    headers: { 'content-encoding': 'gzip', 'content-type': 'text/html' },
    body: gzipSync(Buffer.alloc(2_000_001, 0x61)),
  });
await assert.rejects(
  fetchText('https://gasprices.aaa.com/oversize-gzip'),
  (e) => e instanceof ToolError && e.code === 'upstream_error' && /exceeded|decode/i.test(e.message),
);

// status mapping: 404 not_found, 429 rate_limited, other >= 400 upstream_error
const statusCases = [
  { status: 404, expected: 'not_found', body: 'missing page' },
  { status: 429, expected: 'rate_limited', body: 'slow down' },
  { status: 500, expected: 'upstream_error', body: `<p>boom\n   now</p>${'x'.repeat(300)}` },
];
for (const [i, { status, expected, body }] of statusCases.entries()) {
  requestHandler = ({ callback }) => respond(callback, { status, headers: { 'content-type': 'text/html' }, body });
  await assert.rejects(fetchText(`https://gasprices.aaa.com/status-${status}-${i}`), (e) => {
    assert.ok(e instanceof ToolError, 'status failure is a ToolError');
    assert.equal(e.code, expected);
    const prefix = `upstream responded ${status}: `;
    assert.ok(e.message.startsWith(prefix), e.message);
    assert.ok(!/<[^>]+>/.test(e.message), `error message must not contain HTML: ${e.message}`);
    assert.ok(e.message.slice(prefix.length).length <= 200, 'status body snippet is trimmed to 200 chars');
    return true;
  });
}

// non-http(s) schemes and credentials in URLs are rejected before DNS/socket
const reqBeforeInvalid = requests.length;
await assert.rejects(
  fetchText('ftp://gasprices.aaa.com/file'),
  (e) => e instanceof ToolError && e.code === 'upstream_error',
);
await assert.rejects(
  fetchText('https://user:pass@gasprices.aaa.com/creds-page'),
  (e) => e instanceof ToolError && e.code === 'upstream_error',
);
assert.equal(requests.length, reqBeforeInvalid, 'invalid URLs never reach the socket layer');

// timeout aborts as fetch_failure; deadline argument is under 25000 ms
requestHandler = () => hangingRequest();
const delayMark = delays.length;
fastTimeout = true;
try {
  await assert.rejects(fetchText('https://gasprices.aaa.com/timeout-page'), (e) => {
    assert.ok(e instanceof ToolError, 'timeout is a ToolError');
    assert.equal(e.code, 'fetch_failure');
    assert.ok(e.message.startsWith('TimeoutError: '), e.message);
    return true;
  });
} finally {
  fastTimeout = false;
}
assert.equal(lastRequest?.destroyed, true, 'timed out request is destroyed');
const timeoutDelays = delays.slice(delayMark).filter((ms) => ms >= 2000 && ms < 25_000);
assert.ok(timeoutDelays.length > 0, 'fetch scheduled a deadline timer');
assert.ok(timeoutDelays.every((ms) => ms < 25_000), `deadline stays under 25000 ms: ${timeoutDelays.join(',')}`);
assert.ok(FETCH_TIMEOUT_MS < 25_000, `FETCH_TIMEOUT_MS (${FETCH_TIMEOUT_MS}) must be under 25000`);
assert.equal(FETCH_TIMEOUT_MS, 15_000);

console.log('fetch ok');
