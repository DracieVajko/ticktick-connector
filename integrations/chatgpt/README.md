# ChatGPT Web via the official OpenAI Secure MCP Tunnel

The TickTick stdio server is the tunnel target. No custom tunnel protocol is
implemented; the steps use the published `openai/tunnel-client`.

## Prerequisites

- ChatGPT plan with custom MCP connectors.
- `tunnel-client` installed.
- `CONTROL_PLANE_API_KEY` and `CONTROL_PLANE_TUNNEL_ID` (`tunnel_` + 32 chars).
- TickTick authorization working locally: `ticktick-mcp login` (or
  `TICKTICK_API_TOKEN`).

## Setup

```bash
tunnel-client init \
  --sample sample_mcp_stdio_local \
  --profile ticktick \
  --tunnel-id tunnel_<32 characters> \
  --mcp-command "ticktick-mcp"

export CONTROL_PLANE_API_KEY=sk-...
export CONTROL_PLANE_TUNNEL_ID=tunnel_<32 characters>

tunnel-client doctor --profile ticktick --explain
tunnel-client run --profile ticktick
```

The stdio process needs the TickTick OAuth file (or `TICKTICK_API_TOKEN`) in
its environment. Run `ticktick-mcp login` once on the same machine before
starting the tunnel.

## Verification / removal

- Doctor reports a healthy target; ChatGPT Web lists TickTick tools and a
  read-only call (`list_projects`) succeeds.
- Stop the tunnel, delete the profile, remove the connector from ChatGPT Web.

## Notes

- One active client per tunnel id.
- Live verification against ChatGPT Web has not been performed here.
