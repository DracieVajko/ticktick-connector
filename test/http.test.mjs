import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHttpServer, resolveHttpConfig } from '../src/http-server.mjs';

const TOKEN = 'unit-test-token-0123456789abcdef';
const ORIGIN = 'https://client.example.net';

async function start(t, env = {}) {
  const httpConfig = resolveHttpConfig({
    env: { TICKTICK_HTTP_PORT: '0', TICKTICK_HTTP_TOKEN: TOKEN, ...env },
  });
  const app = createHttpServer({ httpConfig, logger: () => {} });
  const { port } = await app.listen();
  t.after(() => {
    app.server.closeAllConnections();
    return app.close();
  });
  return `http://127.0.0.1:${port}`;
}

function post(base, message, headers = {}) {
  return fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', ...message }),
  });
}

function runServerScript(...args) {
  return spawnSync(process.execPath, [fileURLToPath(new URL('../src/http-server.mjs', import.meta.url)), ...args], {
    encoding: 'utf8',
  });
}

test('list settings split on commas and line breaks only', () => {
  const config = resolveHttpConfig({
    env: {
      TICKTICK_HTTP_ALLOWED_ORIGINS: `${ORIGIN}, https://claude.ai`,
      TICKTICK_HTTP_PUBLIC_HOST: 'tunnel.example.net\nsecond.example.net',
    },
  });
  assert.deepEqual(config.allowedOrigins, [ORIGIN, 'https://claude.ai']);
  assert.deepEqual(config.publicHosts, ['tunnel.example.net', 'second.example.net']);
});

test('a generated token is printed as one clean line', () => {
  const { stdout, status } = runServerScript('--generate-token');
  assert.equal(status, 0);
  assert.match(stdout, /^[A-Za-z0-9_-]{43}\n$/);
});

test('a public bind without a token is refused', () => {
  assert.throws(() => resolveHttpConfig({ env: { TICKTICK_HTTP_HOST: '0.0.0.0' } }), /bearer token/);
});

test('the endpoint needs the bearer token and a session', async (t) => {
  const base = await start(t);
  assert.equal((await post(base, { id: 1, method: 'ping' }, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await post(base, { id: 1, method: 'ping' })).status, 400);

  const opened = await post(base, { id: 1, method: 'initialize', params: {} });
  const session = opened.headers.get('mcp-session-id');
  assert.equal(opened.status, 200);
  assert.ok(session);
  const listed = await post(base, { id: 2, method: 'tools/list' }, { 'Mcp-Session-Id': session });
  assert.ok((await listed.json()).result.tools.length > 0);
});

test('an allowed browser origin gets CORS headers, any other origin is refused', async (t) => {
  const base = await start(t, { TICKTICK_HTTP_ALLOWED_ORIGINS: ORIGIN });
  const preflight = await fetch(`${base}/mcp`, { method: 'OPTIONS', headers: { Origin: ORIGIN } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);

  const opened = await post(base, { id: 1, method: 'initialize', params: {} }, { Origin: ORIGIN });
  assert.equal(opened.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(opened.headers.get('access-control-expose-headers'), 'Mcp-Session-Id');

  const refused = await post(base, { id: 1, method: 'initialize', params: {} }, { Origin: 'https://evil.example' });
  assert.equal(refused.status, 403);
  assert.equal(refused.headers.get('access-control-allow-origin'), null);
});
