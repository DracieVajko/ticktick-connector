# TickTick connector for Cindy, Claude, Codex and other MCP clients

One TickTick implementation, two ways to use it. **Cindy is the primary target**; the same source also ships a portable MCP server for every other harness.

- **Cindy plugin** — native tools, access token kept in Cindy’s encrypted vault, `$ticktick` command.
- **MCP server** — a dependency-free stdio server for Claude Code, Codex, Claude Desktop, Cursor and any other MCP client, with its own browser OAuth login.

It manages tasks, projects, tags and comments in [TickTick](https://ticktick.com/). Habits, focus sessions and countdowns are intentionally out of scope for v1.

## Choose your AI platform

| Platform | Transport | Entry point | Auth |
| --- | --- | --- | --- |
| Cindy | native plugin | `cindy-plugin/` | Cindy vault |
| Claude Code / Codex / Cursor / Claude Desktop | stdio MCP | `ticktick-mcp` | OAuth file or token |
| ChatGPT Web | stdio via the official OpenAI tunnel | [integrations/chatgpt](integrations/chatgpt/README.md) | tunnel + local auth |
| Claude Web | Streamable HTTP | `ticktick-mcp-http` ([integrations/claude-web](integrations/claude-web/README.md)) | bearer token + HTTPS |

## What it can do

| Area | Actions |
| --- | --- |
| Projects | list (including Inbox), get, create, update, delete |
| Tasks | list, filter, search, get, create, update, complete, complete in bulk, delete, move |
| Tags | list, create, delete, delete all, rename (create + delete); see [Tag limits](#tag-limits) |
| Comments | list, add, delete |
| Account | read time zone preferences |

Dates accept `YYYY-MM-DD` or ISO 8601 and are normalized to TickTick’s `yyyy-MM-dd'T'HH:mm:ssZ` format. Priorities accept `none` / `low` / `medium` / `high` or `0` / `1` / `3` / `5`.

## Authentication

No manually copied API token is needed.

- **Cindy plugin:** open the plugin settings, use the sign-in link, approve access, then paste the address the browser lands on. The plugin exchanges the code itself and hands the access token to Cindy’s encrypted vault, which injects it per request.
- **MCP server:** run `ticktick-mcp login` once. It opens the browser, receives the localhost callback, and stores the token in `~/.config/ticktick-connector/oauth.json` with owner-only permissions.

Both use TickTick’s OAuth PKCE flow with the `tasks:read` and `tasks:write` scopes. The OAuth callback is `http://127.0.0.1:53682/callback`.

TickTick issues no refresh token. Cindy keeps OAuth access tokens in memory and persists only refresh tokens, so a host-managed TickTick account was marked expired after every restart of Cindy or the computer. The plugin therefore owns the token: it is a normal plugin credential, persisted by Cindy, and it stays valid until TickTick’s own expiry (about 180 days). The settings page shows that date and asks for a new sign-in when it passes.

## New-task defaults (Cindy plugin)

The plugin settings decide what a task without a date means, so a quick add behaves the same way every time:

| Setting | What is created |
| --- | --- |
| **Due today, all day** | every task created without a date is due today and all day |
| **No date, and it goes to the Inbox** | an undated task is treated as unclassified and lands in the Inbox with no date |
| **No date, and it stays in the chosen project** | nothing is added; this is the default when the setting was never touched |

A date the assistant states always wins, in every mode. The value is stored in the plugin's own host KV, read on each tool call, and shown in the plugin settings. The standalone MCP server has no host settings and therefore always runs in the last mode.

## Use it in Cindy

Install the plugin from the Cindy marketplace. To use a build from this repository instead, download `ticktick-connector-<version>.cindy` from the [Releases](https://github.com/DracieVajko/ticktick-connector/releases) page once a release exists there, or from the `cindy-plugin` artifact of the newest [CI run](https://github.com/DracieVajko/ticktick-connector/actions/workflows/ci.yml) (GitHub sign-in needed; the artifact is a ZIP that contains the `.cindy` file), and import it on Cindy's plugin page. Packages from this repository are unsigned, so Cindy shows them as unverified. Then connect in the plugin settings: open the sign-in link, approve access, and paste the address the browser lands on (it points at `127.0.0.1` and fails to load — that is expected).

```text
$ticktick show my open tasks
$ticktick add "Send the quarterly report" to Work, due Friday, high priority
$ticktick what is due this week?
```

## Use it with Claude Code

```bash
# One-time browser login
npx -y github:DracieVajko/ticktick-connector login

# Register the MCP server
claude mcp add ticktick -- npx -y github:DracieVajko/ticktick-connector
```

## Use it with Codex

Log in once:

```bash
npx -y github:DracieVajko/ticktick-connector login
```

Then add this to `~/.codex/config.toml`:

```toml
[mcp_servers.ticktick]
command = "npx"
args = ["-y", "github:DracieVajko/ticktick-connector"]
```

## Use it with Claude Desktop

Log in once, then edit `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ticktick": {
      "command": "npx",
      "args": ["-y", "github:DracieVajko/ticktick-connector"]
    }
  }
}
```

## Use it with Unsloth Desktop

Unsloth's built-in MCP client accepts local (stdio) commands and remote HTTP
servers. Log in once first (see above), then:

1. Open the **MCP** dialog from the chat toolbar and choose **Add custom MCP**.
2. In **URL or executable** enter `npx` and add the arguments
   `-y github:DracieVajko/ticktick-connector` (or `node` plus the absolute path
   to `src/mcp-server.mjs` from a checkout).
3. **Test connection**, then **Add server**. Enable the server toggle and the
   **Use MCP Servers** master toggle.

Local commands are disabled while **Remote access** or **LAN access** is on in
Unsloth. In that mode run the HTTP server (`src/http-server.mjs`) bound to
`127.0.0.1` and add its URL instead. See <https://unsloth.ai/docs/basics/mcp>.

## Use it with Cursor or another MCP client

Use stdio with:

- Command: `npx`
- Arguments: `-y github:DracieVajko/ticktick-connector`

Run the login command once before starting the client. The server has **no runtime dependencies** and requires Node.js 18 or newer.

## Commands

```bash
ticktick-mcp login     # browser OAuth login
ticktick-mcp logout    # remove the saved OAuth token
ticktick-mcp --check   # verify the connection
ticktick-mcp --version
ticktick-mcp --help
```

## Token fallback

If your environment cannot open a browser, you can still use a TickTick personal API token:

```bash
export TICKTICK_API_TOKEN=your_token
```

Or put the token in `TICKTICK_TOKEN_FILE`, `~/.config/ticktick-connector/token`, or `~/.ticktick-connector/token`. The environment variable takes precedence over the OAuth file.

## Tools

`list_projects`, `get_project`, `create_project`, `update_project`, `delete_project`,
`list_tasks`, `filter_tasks`, `search_tasks`, `get_task`, `create_task`, `update_task`,
`complete_task`, `delete_task`, `move_tasks`, `manage_tags`, `delete_tag`, `delete_all_tags`, `rename_tag`, `manage_comments`.

`list_projects` includes a synthetic `inbox` project. Use `projectId: "inbox"` to create an Inbox task.

### Tag limits

[TickTick's public API](https://developer.ticktick.com/docs/openapi.md) documents listing and creating tags, but not deleting or renaming them. `delete_tag`, `delete_all_tags` and `rename_tag` try an undocumented `DELETE /tag/{name}` call that has not been verified against the live service. If TickTick refuses it, the tool says so and you delete the tag in the TickTick app. `rename_tag` creates the new tag first, so a refusal never loses a tag. Tasks are not moved to the new tag.

### Safety

Destructive tools require `confirm: true`. Tool descriptions tell the model to ask first.

Every read tool returns a projection of the fields the user needs, so a raw TickTick payload (with `etag`, `focusSummaries` and vendor extras) never reaches the model.

Arguments that a tool does not declare are rejected instead of being dropped, so a typo such as `dueDAte` fails loudly.

## Error codes

Failures come back as a `TickTickError` with one of these codes:

| Code | Meaning |
| --- | --- |
| `CONFIRM_REQUIRED` | A destructive tool was called without `confirm: true`. |
| `TICKTICK_AUTH` | TickTick rejected the authorization (HTTP 401/403). |
| `TICKTICK_TOKEN_MISSING` | No OAuth token or personal token is configured. |
| `TICKTICK_AUTH_EXPIRED` | The saved authorization expired and there is no refresh token. |
| `TICKTICK_TOKEN_STORE` | The token file could not be read, written or removed, or is corrupt. |
| `TICKTICK_NOT_CONNECTED` | The Cindy plugin has no stored token yet: connect it in the plugin settings. |
| `TICKTICK_NO_CRYPTO` | This Cindy build cannot produce secure random bytes, so sign-in cannot start. |
| `TICKTICK_OAUTH` | The browser sign-in failed for a reason without a more specific code. |
| `TICKTICK_OAUTH_CONFIG` | The OAuth client configuration or PKCE input is invalid. |
| `TICKTICK_OAUTH_LISTEN` | The OAuth callback port is busy. |
| `TICKTICK_OAUTH_TIMEOUT` | The browser sign-in was not completed in time. |
| `TICKTICK_OAUTH_STATE` | No sign-in was open when a callback arrived, so it could not be checked. |
| `TICKTICK_OAUTH_CALLBACK` | The pasted address was not a usable TickTick callback. |
| `TICKTICK_OAUTH_DENIED` | TickTick refused the authorization. |
| `TICKTICK_OAUTH_EXCHANGE` | The OAuth code or refresh-token call failed. |
| `TICKTICK_INVALID_CONFIGURATION` | An environment or client setting is unusable (for example an API base or port). |
| `TICKTICK_INVALID_ARGUMENTS` | A tool argument failed the schema or a normalizer. |
| `TICKTICK_UNKNOWN_TOOL` | The requested tool does not exist. |
| `TICKTICK_HTTP` | Any other non-2xx answer from the API. |
| `TICKTICK_NOT_FOUND` | The requested task does not exist. |
| `TICKTICK_CONNECTOR_ERROR` | An unexpected failure inside the connector. |
| `TICKTICK_NETWORK` | The request never reached TickTick. |
| `TICKTICK_TIMEOUT` | The request exceeded `TICKTICK_TIMEOUT_MS`. |
| `TICKTICK_RESPONSE_TOO_LARGE` | Cindy truncated the response. |
| `TICKTICK_ERROR` | Fallback code when a `TickTickError` is raised without one. |

## Environment

| Variable | Purpose |
| --- | --- |
| `TICKTICK_API_TOKEN` | Personal API token, used instead of OAuth. |
| `TICKTICK_TOKEN_FILE` | File containing a personal API token. |
| `TICKTICK_OAUTH_FILE` | OAuth token storage (default `~/.config/ticktick-connector/oauth.json`). |
| `TICKTICK_API_BASE` | API base override. Must be `https`, except on localhost. |
| `TICKTICK_TIMEOUT_MS` | Request timeout, default `30000`. |
| `TICKTICK_REDIRECT_PORT` | OAuth callback port, default `53682`; `0` picks a free port. |
| `TICKTICK_OAUTH_CLIENT_ID` | OAuth client id override. |
| `TICKTICK_OAUTH_AUTHORIZE_URL` | OAuth authorize URL override. |
| `TICKTICK_OAUTH_TOKEN_URL` | OAuth token URL override. |
| `TICKTICK_NO_BROWSER` | Do not open a browser during `login`. |
| `TICKTICK_DEBUG` | Log stack traces to stderr. |

## Security notes

- OAuth tokens are stored in `~/.config/ticktick-connector/oauth.json` with mode `0600` (on Windows the file is protected by your user profile's permissions instead); refresh tokens never leave your machine except to TickTick’s token endpoint.
- In the Cindy plugin the token is handed to Cindy’s vault by the settings page in a single `PUT /secrets` call and is never written to plugin storage, and the vault never returns it (only a 4-character tail). Cindy injects it at request time.
- The MCP server only sends the token to `api.ticktick.com` unless you override `TICKTICK_API_BASE`, and plain http is refused outside localhost.
- This project is not affiliated with TickTick. TickTick and its logo are trademarks of their owner. The icon is the official app icon from TickTick’s website.

## Development

```bash
npm install
npm run build     # regenerate cindy-plugin/ from src/: ghost.json, main.js, settings.js, settings.html
npm test
python scripts/package_plugin.py cindy-plugin   # dist/ticktick-connector-<version>.cindy + SHA-256
```

CI runs the same steps on every push. Pushing a tag `v<version>` that matches the manifest attaches the `.cindy` file and its SHA-256 to that GitHub release.

The entire plugin source lives in `src/`. `cindy-plugin/` contains only what ships: files generated by the build, the shipped READMEs and the icon. The MCP server runs directly from `src/mcp-server.mjs`.

## License

MIT. See [LICENSE](LICENSE).
