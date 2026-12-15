// HTTP surface for the AAA gas price handlers: health, a generated OpenAPI
// document and one POST /v1/run per request. Node built-ins only.
import { createServer } from 'node:http';
import { ENDPOINTS, HANDLERS, PROVIDER } from './handler.mjs';
import { ToolError } from './lib.mjs';

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT ?? 8080);
const MAX_BODY = 64 * 1024;
const VERSION = '0.1.0';

// Codes the handlers already raise, mapped to the HTTP status Openoid expects.
const STATUS = { invalid_input: 400, stale_input: 400, not_found: 404, rate_limited: 429 };

const resultSchema = {
  type: 'object',
  required: ['ok', 'endpoint', 'data'],
  properties: {
    ok: { type: 'boolean' },
    endpoint: { type: 'string' },
    data: { type: 'object', additionalProperties: true },
  },
};

// One loop over the catalog rows, so the document cannot drift from ENDPOINTS.
const openapi = {
  openapi: '3.1.0',
  info: { title: PROVIDER.name, version: VERSION, description: PROVIDER.description },
  paths: Object.fromEntries(ENDPOINTS.map((row) => [
    `/${row.id.split('--~')[1]}`,
    {
      get: {
        operationId: row.id,
        summary: row.name,
        description: row.description,
        parameters: Object.entries(row.input?.properties ?? {}).map(([name, prop]) => ({
          name,
          in: 'query',
          required: (row.input?.required ?? []).includes(name),
          description: prop.description,
          schema: { type: prop.type },
        })),
        responses: {
          200: {
            description: 'Typed prices or articles; execute with POST /v1/run using this operationId as endpoint.',
            content: { 'application/json': { schema: resultSchema } },
          },
        },
      },
    },
  ])),
};

const send = (res, status, body) => {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) });
  res.end(json);
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ToolError('invalid_input', `request body exceeds ${MAX_BODY} bytes`);
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  let body;
  try {
    body = JSON.parse(raw || '{}');
  } catch {
    throw new ToolError('invalid_input', 'body must be JSON: {"endpoint":"aaa-gas-prices--~get_national_average","input":{}}');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ToolError('invalid_input', 'body must be a JSON object with endpoint and input');
  }
  return body;
}

async function run(body) {
  const { endpoint, input = {} } = body;
  if (typeof endpoint !== 'string' || !HANDLERS[endpoint]) {
    throw new ToolError('not_found', `unknown endpoint ${JSON.stringify(endpoint)}; GET /openapi.json lists the available ids`);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ToolError('invalid_input', 'input must be a JSON object of the documented parameters');
  }
  return { ok: true, endpoint, data: await HANDLERS[endpoint](input) };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true, provider: PROVIDER.id, endpoints: ENDPOINTS.length });
    }
    if (req.method === 'GET' && url.pathname === '/openapi.json') return send(res, 200, openapi);
    if (req.method === 'POST' && url.pathname === '/v1/run') return send(res, 200, await run(await readBody(req)));
    return send(res, 404, { ok: false, error: { code: 'not_found', message: `no route ${req.method} ${url.pathname}` } });
  } catch (e) {
    // Handler messages are written for callers; anything else must not leak internals or a stack.
    const known = e instanceof ToolError;
    const code = known ? e.code : 'upstream_error';
    send(res, STATUS[code] ?? 502, { ok: false, error: { code, message: known ? e.message : 'upstream request failed' } });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`aaa-gas-prices listening on http://${HOST}:${server.address().port}`);
});

// A keep-alive socket from a client must not delay shutdown.
const shutdown = () => {
  server.close(() => process.exit(0));
  server.closeAllConnections();
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
