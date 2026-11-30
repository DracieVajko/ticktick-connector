# Claude Web via a remote Streamable HTTP MCP server

This repository ships `src/http-server.mjs`, a Streamable HTTP adapter that
reuses the same tool catalog and safety rules as the stdio server.

## Security boundary

- Default bind `127.0.0.1`; non-loopback without a bearer token refuses to
  start.
- Token: `ticktick-mcp-http --generate-token` (or set `TICKTICK_HTTP_TOKEN`).
- Store it in a file (mode 0600) and pass `--token-file` /
  `TICKTICK_HTTP_TOKEN_FILE`.
- `Origin` allowlist via `TICKTICK_HTTP_ALLOWED_ORIGINS`.
- `Host` check via `TICKTICK_HTTP_PUBLIC_HOST` for the public hostname.
- 1 MiB body cap, 120 s timeout, 8 concurrent requests, 1 h session TTL.
- TickTick credentials (OAuth file or API token) are never logged.

## Start locally

```bash
export TICKTICK_HTTP_TOKEN_FILE=/secure/path/ticktick.http.token
node src/http-server.mjs --check
node src/http-server.mjs
```

## Expose over HTTPS

Use a tunnel or reverse proxy (Cloudflare Tunnel example):

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

Set `TICKTICK_HTTP_PUBLIC_HOST` to the tunnel hostname.

## Connect in Claude Web

1. Settings -> Connectors -> Add custom connector.
2. URL: `https://<host>/mcp`
3. Request headers: `Authorization: Bearer <token>`.
4. Test with `list_projects`.

## Removal

Remove the connector, stop the tunnel and HTTP process, delete the token file.

## Notes

- Live verification against Claude Web has not been performed here.
- The HTTP process resolves TickTick authorization exactly like the stdio
  server (OAuth file or `TICKTICK_API_TOKEN`).
