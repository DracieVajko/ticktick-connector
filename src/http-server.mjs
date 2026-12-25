#!/usr/bin/env node
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { hostname as osHostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  SERVER_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  dispatchMessage,
} from './mcp-server.mjs';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8787;
const DEFAULT_PATH = '/mcp';
const DEFAULT_BODY_LIMIT = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_CONCURRENT = 8;
const SESSION_TTL_MS = 60 * 60 * 1000;
const MIN_TOKEN_LENGTH = 24;

function log(...args) {
  console.error('[ticktick-http]', ...args);
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(String(value ?? ''));
}

function splitList(value) {
  if (!value) return [];
  return String(value)
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normalisePath(value) {
  const path = String(value || DEFAULT_PATH).trim();
  if (!path.startsWith('/') || path.includes('?') || path.includes('#')) {
    throw new Error("HTTP path must start with / and contain no query or fragment");
  }
  return path.length > 1 ? path.replace(/[/]+$/, '') : path;
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const take = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      index += 1;
      return value;
    };
    switch (arg) {
      case '--host':
        args.host = take();
        break;
      case '--port':
        args.port = take();
        break;
      case '--path':
        args.path = take();
        break;
      case '--token-file':
        args.tokenFile = take();
        break;
      case '--allow-origin':
        args.allowedOrigins = [...(args.allowedOrigins ?? []), take()];
        break;
      case '--public-host':
        args.publicHosts = [...(args.publicHosts ?? []), take()];
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--version':
        args.version = true;
        break;
      case '--check':
        args.check = true;
        break;
      case '--generate-token':
        args.generateToken = true;
        break;
      default:
        throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function readToken(tokenFile, tokenValue) {
  const token = tokenFile ? readFileSync(tokenFile, 'utf8').trim() : String(tokenValue ?? '').trim();
  if (!token) return null;
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`the HTTP bearer token must be at least ${MIN_TOKEN_LENGTH} characters`);
  }
  return token;
}

function isLoopback(host) {
  return ['127.0.0.1', '::1', 'localhost'].includes(host.toLowerCase());
}

export function resolveHttpConfig({ env = process.env, argv = [] } = {}) {
  const args = parseArgs(argv);
  if (args.help || args.version || args.generateToken) {
    return { args };
  }

  const host = args.host ?? env.TICKTICK_HTTP_HOST ?? DEFAULT_HOST;
  const port = Number(args.port ?? env.TICKTICK_HTTP_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('HTTP port must be an integer from 0 to 65535');
  }

  const path = normalisePath(args.path ?? env.TICKTICK_HTTP_PATH ?? DEFAULT_PATH);
  const token = readToken(
    args.tokenFile ?? env.TICKTICK_HTTP_TOKEN_FILE,
    env.TICKTICK_HTTP_TOKEN,
  );
  const requireAuth = truthy(env.TICKTICK_HTTP_REQUIRE_AUTH) || Boolean(token);
  if (!isLoopback(host) && !token) {
    throw new Error(
      'Refusing to bind the HTTP MCP server to a non-loopback address without a bearer token. ' +
        'Set TICKTICK_HTTP_TOKEN_FILE (preferred) or TICKTICK_HTTP_TOKEN, or bind 127.0.0.1 and use a tunnel.',
    );
  }
  if (requireAuth && !token) {
    throw new Error(
      'TICKTICK_HTTP_REQUIRE_AUTH is set but no token was provided. Set TICKTICK_HTTP_TOKEN_FILE or TICKTICK_HTTP_TOKEN.',
    );
  }

  const allowedOrigins = [
    ...splitList(env.TICKTICK_HTTP_ALLOWED_ORIGINS),
    ...(args.allowedOrigins ?? []),
  ];
  const publicHosts = [
    ...splitList(env.TICKTICK_HTTP_PUBLIC_HOST),
    ...(args.publicHosts ?? []),
  ];

  return {
    args,
    host,
    port,
    path,
    token,
    requireAuth,
    allowedOrigins,
    publicHosts,
    bodyLimit: DEFAULT_BODY_LIMIT,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    maxConcurrent: DEFAULT_MAX_CONCURRENT,
  };
}

function hostnameOf(hostHeader) {
  if (!hostHeader) return '';
  const value = String(hostHeader).trim();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? '' : value.slice(1, end).toLowerCase();
  }
  return value.split(':')[0].toLowerCase();
}

function buildAllowedHosts(httpConfig) {
  const allowed = new Set(['127.0.0.1', 'localhost', '::1', osHostname().toLowerCase()]);
  if (httpConfig.host && httpConfig.host !== '0.0.0.0' && httpConfig.host !== '::') {
    allowed.add(httpConfig.host.toLowerCase());
  }
  for (const host of httpConfig.publicHosts) allowed.add(host.toLowerCase());
  return allowed;
}

function originAllowed(origin, allowedOrigins) {
  if (origin === undefined) return true;
  if (typeof origin !== 'string' || origin === '') return false;
  const normalized = origin.replace(/[/]+$/, '').toLowerCase();
  return allowedOrigins.some((candidate) => candidate.replace(/[/]+$/, '').toLowerCase() === normalized);
}

// The configured token is hashed once; only the untrusted presented value is
// hashed per request. Comparing digests keeps the comparison constant-time
// without leaking the token length.
let expectedDigest = { token: null, digest: null };

function bearerMatches(header, token) {
  if (!token) return true;
  if (typeof header !== 'string') return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const presented = match[1].trim();
  const expected = token.trim();
  if (expectedDigest.token !== expected) {
    expectedDigest = { token: expected, digest: createHash('sha256').update(expected).digest() };
  }
  const left = createHash('sha256').update(presented).digest();
  return timingSafeEqual(left, expectedDigest.digest);
}

function sendJson(response, status, body, extraHeaders = {}) {
  const data = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end(data);
}

function sendEmpty(response, status, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Length': '0',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  response.end();
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        request.removeAllListeners('data');
        request.resume();
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

export function createHttpServer({ httpConfig, logger = log }) {
  const allowedHosts = buildAllowedHosts(httpConfig);
  const sessions = new Map();
  let active = 0;

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now - session.lastSeen > SESSION_TTL_MS) sessions.delete(id);
    }
  }, 5 * 60 * 1000);
  cleanup.unref?.();

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');

    const host = hostnameOf(request.headers.host);
    if (!host || !allowedHosts.has(host)) {
      sendJson(response, 403, { error: 'invalid host' });
      return;
    }
    if (!originAllowed(request.headers.origin, httpConfig.allowedOrigins)) {
      sendJson(response, 403, { error: 'origin not allowed' });
      return;
    }
    if (request.headers.origin !== undefined) {
      // The origin passed the allowlist above. A browser client also needs to be
      // told so, and to be allowed to read the session id it must send back.
      response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
      response.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
      response.setHeader('Vary', 'Origin');
    }

    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/healthz' && request.method === 'GET') {
      sendJson(response, 200, {
        ok: true,
        name: 'ticktick-http',
        version: SERVER_VERSION,
        auth: Boolean(httpConfig.token),
        sessions: sessions.size,
      });
      return;
    }

    if (url.pathname !== httpConfig.path) {
      sendJson(response, 404, { error: 'not found' });
      return;
    }

    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version',
        'Access-Control-Max-Age': '600',
        'Content-Length': '0',
      });
      response.end();
      return;
    }

    if (!bearerMatches(request.headers.authorization, httpConfig.token)) {
      sendJson(response, 401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer realm="ticktick-mcp"' });
      return;
    }

    if (request.method === 'GET') {
      sendJson(response, 405, { error: 'method not allowed' }, { Allow: 'POST, DELETE, OPTIONS' });
      return;
    }

    if (request.method === 'DELETE') {
      const id = request.headers['mcp-session-id'];
      if (typeof id !== 'string' || !sessions.has(id)) {
        sendJson(response, 404, { error: 'unknown session' });
        return;
      }
      sessions.delete(id);
      sendEmpty(response, 204);
      return;
    }

    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'method not allowed' }, { Allow: 'POST, DELETE, OPTIONS' });
      return;
    }

    if (active >= httpConfig.maxConcurrent) {
      request.resume();
      sendJson(response, 429, { error: 'too many concurrent requests' }, { 'Retry-After': '1' });
      return;
    }
    active += 1;

    try {
      const declaredLength = Number(request.headers['content-length'] ?? 0);
      if (Number.isFinite(declaredLength) && declaredLength > httpConfig.bodyLimit) {
        request.resume();
        sendJson(response, 413, { error: 'request body too large' });
        return;
      }

      const protocolHeader = request.headers['mcp-protocol-version'];
      if (typeof protocolHeader === 'string' && protocolHeader !== '' && !SUPPORTED_PROTOCOL_VERSIONS.includes(protocolHeader)) {
        sendJson(response, 400, { error: `unsupported MCP protocol version: ${protocolHeader}` });
        return;
      }

      let raw;
      try {
        raw = await readBody(request, httpConfig.bodyLimit);
      } catch (error) {
        if (!response.headersSent) sendJson(response, error.status ?? 400, { error: error.message });
        return;
      }

      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        sendJson(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        return;
      }

      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        sendJson(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: expected one JSON-RPC object' } });
        return;
      }
      if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        sendJson(response, 400, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32600, message: 'Invalid Request: jsonrpc 2.0 and method are required' } });
        return;
      }

      const isNotification = message.id === undefined || message.id === null;
      if (isNotification) {
        // Process asynchronously, no response body.
        dispatchMessage(message).catch(() => {});
        sendEmpty(response, 202);
        return;
      }

      const isInitialize = message.method === 'initialize';
      let sessionId = request.headers['mcp-session-id'];

      if (isInitialize) {
        sessionId = randomBytes(32).toString('hex');
        sessions.set(sessionId, { lastSeen: Date.now() });
      } else {
        if (typeof sessionId !== 'string' || !sessionId) {
          sendJson(response, 400, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32000, message: 'Mcp-Session-Id header is required' } });
          return;
        }
        const session = sessions.get(sessionId);
        if (!session) {
          sendJson(response, 404, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32001, message: 'Unknown or expired session' } });
          return;
        }
        if (Date.now() - session.lastSeen > SESSION_TTL_MS) {
          sessions.delete(sessionId);
          sendJson(response, 404, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32001, message: 'Session expired' } });
          return;
        }
        session.lastSeen = Date.now();
      }

      const responseMessage = await dispatchMessage(message);
      const headers = isInitialize ? { 'Mcp-Session-Id': sessionId } : {};
      sendJson(response, 200, responseMessage, headers);
    } catch (error) {
      logger(`request failed: ${error.message}`);
      if (!response.headersSent) {
        sendJson(response, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } });
      }
    } finally {
      active -= 1;
    }
  });

  server.requestTimeout = httpConfig.timeoutMs;
  server.headersTimeout = Math.min(30_000, httpConfig.timeoutMs);
  server.keepAliveTimeout = 65_000;

  return {
    server,
    sessions,
    listen() {
      return new Promise((resolve, reject) => {
        const onError = (error) => { server.off('listening', onListening); reject(error); };
        const onListening = () => { server.off('error', onError); const address = server.address(); resolve({ host: typeof address === 'object' && address ? address.address : httpConfig.host, port: typeof address === 'object' && address ? address.port : httpConfig.port }); };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(httpConfig.port, httpConfig.host);
      });
    },
    async close() {
      clearInterval(cleanup);
      sessions.clear();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function usage() {
  return `TickTick — Streamable HTTP MCP server

Usage: node src/http-server.mjs [options]

Options:
  --host <address>        Bind address (default 127.0.0.1)
  --port <number>         Port, 0 picks a free one (default 8787)
  --path <path>           MCP endpoint path (default /mcp)
  --token-file <path>     File containing the HTTP bearer token (preferred)
  --allow-origin <url>    Allow this Origin (repeatable)
  --public-host <name>    Allow this Host when behind an HTTPS tunnel (repeatable)
  --check                 Validate configuration and exit
  --generate-token        Print a new random bearer token and exit
  --version               Print the version
  --help                  Show this help

Environment:
  TICKTICK_HTTP_HOST, TICKTICK_HTTP_PORT, TICKTICK_HTTP_PATH
  TICKTICK_HTTP_TOKEN_FILE (preferred), TICKTICK_HTTP_TOKEN
  TICKTICK_HTTP_REQUIRE_AUTH=1
  TICKTICK_HTTP_ALLOWED_ORIGINS=https://claude.ai,https://claude.com
  TICKTICK_HTTP_PUBLIC_HOST=ticktick.example.com

TickTick authorization is resolved exactly like the stdio server: OAuth file or
TICKTICK_API_TOKEN / TICKTICK_TOKEN_FILE. A non-loopback bind requires a bearer
token. TLS terminates at a user-operated tunnel or reverse proxy.
`;
}

function isEntryPoint(script) {
  if (!script) return false;
  try {
    // argv keeps a symlinked path (npm link), import.meta.url is always real.
    return realpathSync(script) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

const invokedDirectly = isEntryPoint(process.argv[1]);

if (invokedDirectly) {
  let httpConfig;
  try {
    httpConfig = resolveHttpConfig({ argv: process.argv.slice(2) });
  } catch (error) {
    log(`configuration error: ${error.message}`);
    process.exit(2);
  }

  if (httpConfig.args?.help) { process.stdout.write(usage()); process.exit(0); }
  if (httpConfig.args?.version) { process.stdout.write(`${SERVER_VERSION}\n`); process.exit(0); }
  if (httpConfig.args?.generateToken) { process.stdout.write(`${randomBytes(32).toString('base64url')}\n`); process.exit(0); }

  if (httpConfig.args?.check) {
    process.stdout.write(`${JSON.stringify({ ok: true, bind: `${httpConfig.host}:${httpConfig.port}`, path: httpConfig.path, authentication: httpConfig.token ? 'bearer' : 'none (loopback only)', allowedOrigins: httpConfig.allowedOrigins, publicHosts: httpConfig.publicHosts }, null, 2)}\n`);
    process.exit(0);
  }

  const app = createHttpServer({ httpConfig, logger: log });
  app.listen().then(({ host, port }) => {
    log(`listening on http://${host}:${port}${httpConfig.path}`);
    log(`authentication: ${httpConfig.token ? 'bearer token required' : 'none (loopback only)'}`);
    log('TLS is provided by the tunnel or reverse proxy in front of this process.');
  }).catch((error) => { log(`could not start: ${error.message}`); process.exit(1); });

  const shutdown = () => { app.close().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
