/**
 * Remote HTTP MCP transport (#60).
 *
 * Reuses `lib/server-factory.mjs`'s `createMcpServer()` — the exact same
 * tool/domain registrations the stdio transport uses — connected to the
 * MCP SDK's official `StreamableHTTPServerTransport` instead of
 * `StdioServerTransport`. No remote-only tool implementation exists.
 *
 * Design decision (see docs/BACKENDS.md and docs/CAPABILITIES.md for the
 * full writeup): every request must carry `Authorization: Bearer <token>`.
 * That token is used to build a *per-request* `GitHubApiBackend` — never a
 * shared server-side identity — so multiple callers can share one deployed
 * process without any request seeing another's GitHub identity or being
 * able to act with elevated access it wasn't handed. A missing/malformed
 * header is rejected with 401 before any MCP protocol or GitHub work
 * happens. `requireAuth: false` remains as an explicit, documented
 * single-tenant escape hatch (the env-configured backend, same as stdio,
 * services every request) for an operator who has already put this behind
 * their own authenticating reverse proxy — never the default.
 *
 * Stateless-per-request server/transport pairing follows the MCP SDK's own
 * documented pattern for stateless Streamable HTTP (see the SDK's bundled
 * `examples/server/simpleStatelessStreamableHttp`): a `StreamableHTTPServerTransport`
 * constructed with `sessionIdGenerator: undefined` accepts exactly one
 * request before refusing further ones, so a fresh server+transport pair is
 * built per HTTP request rather than reused. Combined with
 * `withRequestBackend` (lib/request-context.mjs) this also gives clean
 * per-request identity isolation: nothing about one request's server,
 * transport, or backend survives to influence the next.
 */
import { createServer as createNodeHttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './server-factory.mjs';
import { GitHubApiBackend } from './github-backend.mjs';
import { withRequestBackend } from './request-context.mjs';
import { logEvent } from './request-log.mjs';

export const DEFAULT_HTTP_PATH = '/mcp';
export const DEFAULT_HTTP_PORT = 3000;
export const DEFAULT_HTTP_HOST = '127.0.0.1';

const BEARER_RE = /^Bearer[ \t]+([A-Za-z0-9._~+/-]+=*)[ \t]*$/i;
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

function originAllowlist(value) {
  const entries = typeof value === 'string' ? value.split(',').map(x => x.trim()).filter(Boolean) : value;
  if (!Array.isArray(entries)) throw Error('Allowed origins must be an array or comma-separated string');
  return new Set(entries.map(entry => {
    const url = new URL(entry);
    if (!['http:','https:'].includes(url.protocol) || url.origin !== entry || url.username || url.password) throw Error('Allowed origin must be an exact HTTP(S) origin');
    return entry;
  }));
}

class BodyError extends Error {
  constructor(status, message, code = -32000) { super(message); this.status = status; this.code = code; }
}

// Bound actual bytes, not merely a caller-supplied Content-Length. Do not
// accumulate excess data or parse JSON before the size check. On oversize the
// listener pauses input and the caller sends a Connection: close response.
function readBoundedJson(req, maxBytes) {
  const length = req.headers['content-length'];
  if (length !== undefined && Number(length) > maxBytes) return Promise.reject(new BodyError(413, 'Request body too large.'));
  return new Promise((resolve, reject) => {
    const chunks = []; let bytes = 0;
    const cleanup = () => { req.off('data', onData); req.off('end', onEnd); req.off('error', onError); req.off('aborted', onError); };
    const fail = error => { cleanup(); req.once('error', () => {}); req.pause(); reject(error); };
    const onError = () => fail(new BodyError(400, 'Request body unavailable.'));
    const onData = chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) { fail(new BodyError(413, 'Request body too large.')); return; }
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      try { resolve(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(new BodyError(400, 'Parse error: Invalid JSON', -32700)); }
    };
    req.on('data', onData); req.once('end', onEnd); req.once('error', onError); req.once('aborted', onError);
  });
}

/**
 * Parse an `Authorization` header value into a bearer token, or `null` when
 * missing, not a Bearer scheme, or an empty token. Pure/no I/O — safe to
 * unit test directly.
 */
export function parseBearerToken(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const match = headerValue.match(BEARER_RE);
  if (!match) return null;
  return match[1];
}

function sendJsonRpcError(res, status, message, code = -32000, closeConnection = false) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(closeConnection ? { Connection: 'close' } : {}) });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }));
}

/**
 * Build the Node `http` request listener for the remote MCP transport.
 * Exported (rather than only `startHttpServer`) so tests can drive it
 * directly against an in-process `http.Server` bound to `127.0.0.1:0`.
 *
 * @param {object} [options]
 * @param {string} [options.path] MCP endpoint path. Default "/mcp".
 * @param {string} [options.apiUrl] Forwarded to `GitHubApiBackend`.
 * @param {string} [options.graphqlUrl] Forwarded to `GitHubApiBackend`.
 * @param {string} [options.subissueWriteRepos] Process-controlled exact repositories permitted for native links.
 * @param {boolean} [options.requireAuth] Default true — see the module
 *   doc comment for why false is an explicit, documented single-tenant
 *   escape hatch rather than the default.
 * @param {string|string[]} [options.allowedOrigins] Exact Origin allowlist; absent Origin permitted.
 * @param {number} [options.maxBodyBytes] Max actual request bytes, default 1 MiB.
 * @param {(fields: object) => void} [options.log] Injectable for tests;
 *   defaults to `logEvent` (one JSON line per event, no secrets/body text).
 * @param {(token: string, opts: { apiUrl?: string, graphqlUrl?: string }) => object} [options.makeBackend]
 *   Injectable for tests; defaults to constructing a real `GitHubApiBackend`.
 */
export function createRequestListener({
  path = process.env.GH_PROJECTS_HTTP_PATH || DEFAULT_HTTP_PATH,
  apiUrl = process.env.GH_PROJECTS_API_URL,
  graphqlUrl = process.env.GH_PROJECTS_GRAPHQL_URL,
  requireAuth = !['false', '0'].includes(process.env.GH_PROJECTS_HTTP_REQUIRE_AUTH),
  subissueWriteRepos = process.env.GH_PROJECTS_SUBISSUE_WRITE_REPOS,
  allowedOrigins = process.env.GH_PROJECTS_HTTP_ALLOWED_ORIGINS ?? '',
  maxBodyBytes = Number(process.env.GH_PROJECTS_HTTP_MAX_BODY_BYTES ?? DEFAULT_MAX_BODY_BYTES),
  log = logEvent,
  makeBackend = (token, opts) => new GitHubApiBackend({
    token,
    ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
    ...(opts.graphqlUrl ? { graphqlUrl: opts.graphqlUrl } : {}),
  }),
} = {}) {
  const origins = originAllowlist(allowedOrigins);
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > 16 * 1024 * 1024) throw Error('Invalid HTTP body limit');
  return async function requestListener(req, res) {
    const requestId = randomUUID();
    const startedAt = Date.now();
    const method = req.method ?? 'GET';
    const url = req.url ?? '';
    // Never record untrusted URLs or query strings; they may contain secrets.
    const logPath = url === path ? 'mcp' : url === '/healthz' ? '/healthz' : 'unmatched';

    // Logged once per request, however it ends. Only shape/identifiers —
    // never headers (which would include the Authorization value) or body
    // (which could include project/issue content) reach `log`.
    res.once('finish', () => {
      log({
        event: 'http_request', requestId, transport: 'http',
        method, path: logPath, status: res.statusCode, durationMs: Date.now() - startedAt,
      });
    });

    if (method === 'GET' && url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', transport: 'http' }));
      return;
    }

    if (url !== path) {
      sendJsonRpcError(res, 404, 'Not found. This server only serves its configured MCP endpoint.', -32000, true);
      return;
    }

    if (method !== 'POST') {
      sendJsonRpcError(res, 405, 'Method not allowed. This stateless HTTP MCP endpoint only accepts POST.');
      return;
    }

    const origin = req.headers.origin;
    if (origin !== undefined && !origins.has(origin)) {
      sendJsonRpcError(res, 403, 'Origin not permitted.', -32000, true);
      return;
    }
    const countAuthorization = req.rawHeaders.filter((entry, i) => i % 2 === 0 && entry.toLowerCase() === 'authorization').length;
    const token = parseBearerToken(req.headers.authorization);
    if (countAuthorization > 1 || ((requireAuth || req.headers.authorization !== undefined) && !token)) {
      log({
        event: 'auth_rejected', requestId, transport: 'http', method, path: logPath,
        reason: 'missing_or_malformed_bearer_token',
      });
      sendJsonRpcError(res, 401, 'Unauthorized: missing or malformed "Authorization: Bearer <token>" header.', -32000, true);
      return;
    }

    // Reject unsupported content before consuming the stream. The SDK still
    // owns protocol negotiation and schema validation of the parsed JSON.
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
      sendJsonRpcError(res, 415, 'Content-Type must be application/json.', -32000, true);
      return;
    }
    let parsedBody;
    try { parsedBody = await readBoundedJson(req, maxBodyBytes); }
    catch (error) {
      const known = error instanceof BodyError;
      sendJsonRpcError(res, known ? error.status : 400, known ? error.message : 'Request body unavailable.', known ? error.code : -32000, true);
      return;
    }
    let backend;
    try {
      backend = token ? makeBackend(token, { apiUrl, graphqlUrl }) : undefined;
    } catch {
      log({ event: 'auth_rejected', requestId, transport: 'http', method, path: logPath, reason: 'backend_initialization_failed' });
      sendJsonRpcError(res, 401, 'Unauthorized: unable to initialize request identity.');
      return;
    }

    log({
      event: 'auth_context_selected', requestId, transport: 'http', method, path: logPath,
      bearerPresent: Boolean(token), identityVerified: false,
    });

    // Fresh server + fresh stateless transport per request — see the module
    // doc comment. `withRequestBackend` scopes every gh()/gql() call any
    // tool handler makes during this request to this request's backend
    // (lib/request-context.mjs), independent of every other in-flight
    // request on this process.
    let server, transport;

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      transport?.close().catch(() => {});
      server?.close().catch(() => {});
    };
    res.once('close', cleanup);

    try {
      server = createMcpServer({ transport: 'http', subissueWriteRepos });
      transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      const handle = () => transport.handleRequest(req, res, parsedBody);
      await (backend ? withRequestBackend(backend, handle) : handle());
    } catch {
      log({ event: 'handler_error', requestId, transport: 'http', method, path: logPath, reason: 'request_processing_failed' });
      sendJsonRpcError(res, 500, 'Internal server error.');
    }
  };
}

/**
 * Start the remote HTTP MCP transport as a real Node `http.Server`. Binds
 * to `127.0.0.1` by default — intentionally loopback-only; a real
 * deployment puts this behind a reverse proxy/load balancer that
 * terminates TLS and forwards to this port (see docs/DEPLOYMENT.md).
 *
 * Tests and local exploration should bind `host: '127.0.0.1'` and
 * `port: 0` (an ephemeral port) explicitly rather than relying on the
 * default port, and must never pass a non-loopback host.
 *
 * @returns {Promise<import('node:http').Server>}
 */
export function startHttpServer({
  port = Number(process.env.GH_PROJECTS_HTTP_PORT ?? process.env.PORT ?? DEFAULT_HTTP_PORT),
  host = process.env.GH_PROJECTS_HTTP_HOST ?? DEFAULT_HTTP_HOST,
  ...listenerOptions
} = {}) {
  const listener = createRequestListener(listenerOptions);
  const httpServer = createNodeHttpServer({ headersTimeout: 10_000, requestTimeout: 30_000, connectionsCheckingInterval: 1_000 }, listener);
  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      httpServer.removeListener('error', reject);
      resolve(httpServer);
    });
  });
}
