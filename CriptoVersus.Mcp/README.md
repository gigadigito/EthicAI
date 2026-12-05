# CriptoVersus MCP

CriptoVersus MCP is a remote Streamable HTTP MCP server that allows AI agents to consume live public crypto battle, ranking and match data from CriptoVersus.

Public developer portal:

https://mcp.criptoversus.com

---

## Endpoint

```text
https://mcp.criptoversus.com/mcp
```

---

## Transport

```text
Streamable HTTP (stateless, JSON responses)
```

---

## Access plans

| Tool | Public when enabled | Developer | Premium policy (future) |
|---|---|---|---|
| `get_live_matches` | Yes | Yes | Yes |
| `get_hot_matches` | Yes | Yes | Yes |
| `get_match_stats` | — | Yes | Yes |
| `get_rankings` | — | Yes | Yes |
| `get_multiverse_forecast` (optional) | Yes | Yes | Yes |
| `get_universe_distribution` (optional) | — | Yes | Yes |
| `get_whale_activity` (optional) | Yes | Yes | Yes |
| `get_money_flow` (optional) | — | Yes | Yes |
| `get_arena_pressure` (optional) | Yes | Yes | Yes |
| `get_market_dominance` (optional) | — | Yes | Yes |

Public uses the same Streamable HTTP endpoint without a wallet, account or bearer token. It is disabled by default. Developer requires an individual token issued via Solana at the portal or by an operator using the CLI. The default Developer quota is 1,000 calls per UTC day. Premium has a permission tier reserved in code for future use. The admin fallback is reserved for operations and has its own quota.

For an SDK client, connect to the remote URL and let the transport perform initialization:

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const client = new Client({ name: "example", version: "1.0.0" });
const endpoint = new URL("https://mcp.criptoversus.com/mcp");
await client.connect(new StreamableHTTPClientTransport(endpoint));
try {
  console.log(await client.listTools());
  console.log(await client.callTool({ name: "get_live_matches", arguments: { limit: 5 } }));
} finally {
  await client.close();
}
```

For Developer, use the same endpoint and load the individual token from the client credential store.

```ts
await client.connect(new StreamableHTTPClientTransport(endpoint, {
  requestInit: { headers: { Authorization: `Bearer ${token}` } }
}));
```

In clients with an HTTP configuration form, select **Streamable HTTP**, enter the same URL, and add the Authorization header only for Developer.

### Server-side provisioning

Run against the same SQLite volume and environment as the service. With Docker, use an interactive operator terminal with restricted access:

```sh
docker compose exec criptoversus-mcp node dist/tokenCli.js create --name "integration" --quota 1000 --expires-in-days 90
docker compose exec criptoversus-mcp node dist/tokenCli.js list
docker compose exec criptoversus-mcp node dist/tokenCli.js revoke <id>
```

Outside Docker, build first and use `npm run token:create -- --name "integration"`, `npm run token:list`, and `npm run token:revoke -- <id>` with the service environment. Creation prints the bearer once to stdout. Record it directly in a credential store and avoid captured terminals or redirected logs. Provisioned tokens expire after 90 days by default, store only a domain-separated SHA-256 credential hash, and are scoped to CLI management. The list displays metadata without hashes. Creation and revocation emit audit events.

### Public limits

| Variable | Default | Effect |
|---|---|---|
| `MCP_PUBLIC_ENABLED` | `false` | Allows anonymous MCP POST |
| `MCP_PUBLIC_DAILY_LIMIT` | `20` | Calls per origin or shared bucket per UTC day |
| `MCP_PUBLIC_TOOL_RATE_LIMIT_PER_MINUTE` | `6` | Tool requests per origin per fixed minute |
| `MCP_PUBLIC_REQUEST_RATE_LIMIT_PER_MINUTE` | `30` | MCP POST requests per origin per fixed minute |
| `MCP_PUBLIC_GLOBAL_DAILY_LIMIT` | `300` | Calls across all public origins per UTC day |
| `MCP_PUBLIC_MAX_CONCURRENT_API_REQUESTS` | `2` | Public upstream fetches in flight, within the existing overall API semaphore |
| `MCP_PUBLIC_MAX_RESULTS` | `10` | Maximum results per public call, configurable from 1 to 50 |
| `MCP_PUBLIC_ORIGIN_HMAC_SECRET` | empty | Set to a stable random secret of at least 32 characters when Public is enabled with verified trusted proxy hops |

Protocol discovery consumes the request budget only. Known permitted tool requests reserve daily quota before SDK argument validation and cache lookup. Cache hits count. Forbidden tools consume the minute budgets and never dispatch to the API. The portal reads the active flag and limits from the same-origin `/access` endpoint with `Cache-Control: no-store`.

With `MCP_TRUST_PROXY_HOPS=0`, Public uses one shared origin budget across all callers. With verified trusted hops, it uses an HMAC pseudonym of the resolved address. A stable HMAC secret preserves per-origin accounting across restarts. Rotating it resets origin identity while the global UTC counter continues. See the [rollout checklist](DEPLOY_CHECKLIST.md) and [compatibility and OAuth notes](PHASE_1.md).

---

## Features

- Remote MCP Server
- Streamable HTTP transport
- Wallet-based authentication
- MCP token generation
- Read-only crypto match tools
- HTTPS public endpoint
- Solana wallet login
- MCP token revocation
- Persistent token storage via SQLite
- Per-credential daily tool quotas (enforced)
- Rate limiting with `429` + `Retry-After`
- In-memory response cache with single-flight protection
- Structured JSON audit logging (`docker logs`)

### Futures Multiverse

See [VPS activation, rollback and performance checks](FUTURES_MULTIVERSE_OPERATIONS.md).

| Variable | Default | Effect |
|---|---|---|
| `MCP_FUTURES_MULTIVERSE_ENABLED` | `false` | Enables both Multiverse tools when the existing API feature is available |
| `MCP_FUTURES_MULTIVERSE_INTERNAL_KEY` | unset | Required when enabled. Supply the credential accepted by the internal Futures Multiverse API through protected runtime configuration |
| `MCP_FUTURES_MULTIVERSE_STALE_AFTER_SECONDS` | `180` | Age threshold for live forecasts, in addition to their target timestamp |

Both tools accept `{"matchId":42}` and read the latest persisted forecast through the existing authenticated API route. `get_multiverse_forecast` returns win and draw probabilities as fractions from 0 to 1 and is also available when anonymous access is enabled. `get_universe_distribution` requires a bearer token and adds counts, P05/P50/P95 and up to 24 bins each for returns and spreads. Returns are in percent and spreads are in percentage points. Historical forecasts can have null charts. An existing match without a forecast returns null forecast data and an availability reason. The tools share a 10-second cache and never run simulations. These are statistical scenarios for visualization, not guarantees or investment advice.

---

### Whale Ocean

Set `MCP_WHALE_OCEAN_ENABLED=true` and inject `MCP_WHALE_OCEAN_INTERNAL_KEY` through protected runtime configuration. The option defaults to disabled. Enable the API's independent internal read flag, dedicated key and peer allowlist first. Follow the [publication, public-proxy verification and rollback guide](WHALE_OCEAN_OPERATIONS.md).

Both tools accept `{"matchId":42}` and share a 10-second snapshot. `get_whale_activity` summarizes observed aggregate trade events, Large/Shark/Whale counts, financial dominance when supported and visual Ocean Control. `get_money_flow` requires a validated bearer token and adds aggressor quote volume, net flow as an exact decimal string, buy/sell shares from 0 to 1, and counts by size and aggressor side. Values remain separate by asset. Coverage can be complete, partial or unavailable. Missing data is represented as null. A completed match uses its final historical window. Shark and Whale describe aggregate trade size. Observed flow does not predict future prices.

When both optional features and public access are enabled, the portal and tool catalog report four public and eight authenticated tools.

### Arena Pressure

`get_arena_pressure` exposes visual pressure for a match. `get_market_dominance` is token-only and adds the calculation inputs and available per-asset ticker observations. Both accept `{"matchId":42}` and share a 10-second cache. Live results use the match-only fallback with ticker data and can differ from Web sessions with hot-match enrichment. Completed results are reconstructed using the last retained raw observation per asset at or before the end. A missing raw observation stays null.

Pressure is in percent and its gap is in percentage points. Optional quote volume is the observed rolling 24-hour ticker amount in USDT, serialized as a decimal string. The legacy store can replace malformed values with zero. Nonpositive volumes are withheld, and an observation with neither nonzero variation nor positive volume counts as missing. Volume measures neither directional flow nor volume during the match. The endpoint does not provide global market share, win probability or price predictions.

The flag `MCP_ARENA_PRESSURE_ENABLED` defaults to false. Enable the dedicated API reader and configure the matching `MCP_ARENA_PRESSURE_INTERNAL_KEY` first. See [Arena Pressure operations](ARENA_PRESSURE_OPERATIONS.md).

Both tools return `matchId`, `matchStatus`, `phase`, `coverage`, `generatedAtUtc`, `asOfUtc`, `marketObservedAtUtc`, `scoreUpdatedAtUtc`, `assetA`, `assetB`, `dominantSide`, `differencePercentagePoints`, `freshness`, `inputMode`, `interpretation`, localized `publicUrls`, `publicUrl`, `cachedAt` and `cacheHit`. Each public asset has `symbol`, `pressurePercent`, `observedAtUtc` and `marketSource`. The authenticated tool adds `variationPercent`, `quoteVolume24h` and `quoteCurrency` per asset, plus the root `components` object. `both_assets` means both assets have observed market inputs. It does not measure market-wide coverage. `marketObservedAtUtc` is the earlier market observation when both sides are available. Live observations older than 120 seconds are labeled stale. Completed results use the official end time as `asOfUtc`; the market observation can be earlier.

Illustrative live `get_arena_pressure` excerpt:

~~~json
{
  "matchId": 42,
  "phase": "live",
  "coverage": "both_assets",
  "freshness": "current",
  "inputMode": "match_only",
  "assetA": {"symbol": "BTCUSDT", "pressurePercent": 60, "marketSource": "currency_ticker"},
  "assetB": {"symbol": "ETHUSDT", "pressurePercent": 40, "marketSource": "currency_ticker"},
  "dominantSide": "asset_a",
  "differencePercentagePoints": 20
}
~~~

Illustrative authenticated `get_market_dominance` excerpt for a completed match:

~~~json
{
  "matchId": 42,
  "phase": "reconstructed_final",
  "coverage": "partial",
  "freshness": "historical",
  "asOfUtc": "2026-12-04T15:00:00Z",
  "assetA": {
    "symbol": "BTCUSDT", "pressurePercent": 65, "variationPercent": 2,
    "marketSource": "match_metric_snapshot", "observedAtUtc": "2026-12-04T14:59:59Z",
    "quoteVolume24h": "2000.0000000001", "quoteCurrency": "USDT"
  },
  "assetB": {
    "symbol": "ETHUSDT", "pressurePercent": 35, "variationPercent": null,
    "marketSource": null, "observedAtUtc": null, "quoteVolume24h": null, "quoteCurrency": null
  },
  "components": {
    "scoreA": 2, "scoreB": 0, "leaderSymbol": "BTCUSDT", "momentumOwnerSymbol": "BTCUSDT",
    "competitiveness": 48, "effectiveHotScore": 48
  },
  "differencePercentagePoints": 30
}
~~~

The historical result uses the latest raw observation within the match interval for each side. Its `observedAtUtc` is the Worker capture time; the original exchange ticker timestamp is unavailable. For live values, it is the currency row's update time. `generatedAtUtc` is the API computation time and `cachedAt` is the MCP cache fill time. The historical response supplies no time series. Hourly averages and current asset values are omitted from the reconstruction.

## Current Scope

Current version is intentionally read-only.

No financial actions are exposed.

No custody operations are available.

No blockchain transactions are executed by the MCP server.

---

## This version includes

- Public landing page in `GET /`
- Health check in `GET /health`
- MCP Streamable HTTP transport in `POST /mcp`
- Solana wallet login via signed message
- MCP token generation per wallet
- Token listing and revocation
- Compatibility with legacy `MCP_AUTH_TOKEN`
- Structured audit logging and usage accounting
- Rate limiting and daily quotas

---

## Available Tools

All tools are strictly read-only.


### Candle Battles (arcade)

| Tool | Access | Arguments |
| --- | --- | --- |
| `get_candle_battle` | Public with anonymous access enabled, or authenticated | `{"matchId":42}` |
| `get_candle_battle_rounds` | Personal bearer token from the portal or developer CLI | `{"matchId":42,"offset":0,"limit":5}` |

With public access and every optional feature enabled, discovery lists six anonymous tools and twelve tools for personal-token holders. Send the personal token as `Authorization: Bearer <personal-token>` to `POST /mcp`. Open development and the administrative fallback do not grant access to Candle Battle rounds. Follow `nextOffset` until it is null. Offsets are 0–18 and limits are 1–50 (default 20). API-confirmed history contains at most 18 rounds.

Each result contains the same JSON in text and structured form. Times ending in `Ms` are UTC Unix milliseconds. The clock is a snapshot at `generatedAtMs`; cached answers can be up to 10 seconds old. `observedAtMs` is the latest persisted state update or round confirmation. Round offsets index confirmed rows; `roundNumber` identifies the original five-minute slot. On live matches, refresh from offset zero to see newly confirmed rounds.

Each confirmed arcade round awards one point to its winner, with no points for a draw. The persisted arcade records support historical returns and replay, while pending/finale/resuming animation, goal events and Money Flow are outside this record. The summary exposes an arcade winner only after the Worker finishes and the eligible stored timeline is complete. See [Candle Battle operations](CANDLE_BATTLE_OPERATIONS.md) for flags, limitations and rollout.

### `get_live_matches`

Matches currently in progress.

| Parameter | Type | Default | Range |
|---|---|---|---|
| `limit` | integer | 10 | 1–50 |

Upstream: `GET /api/matches?status=Ongoing&take={limit}` (only `Ongoing` matches are returned).

Result payload: `matches[]` with `matchId`, `homeSymbol`, `awaySymbol`, `score`, `status`, `minute` (elapsed), `elapsedMinutes`, `remainingMinutes`, `startTimeUtc`, `scheduledEndTimeUtc`, `scoreUpdatedAtUtc`, `pctA`, `pctB`, `publicUrl` and `publicUrls` (`en`/`pt`/`zh`), plus `cachedAt` and `cacheHit`.

### `get_hot_matches`

Hot matches for narrative analysis.

| Parameter | Type | Default | Range |
|---|---|---|---|
| `limit` | integer | 5 | 1–50 |
| `minHotScore` | number | 50 | 0–100 |

Upstream: `GET /api/social/hot-matches`. Result payload: `matches[]` with `matchId`, `homeSymbol`, `awaySymbol`, `score`, `status`, `minute`, `hotScore`, `reason`, `publicUrl`, plus `cachedAt` and `cacheHit`. Unchanged contract.

### `get_match_stats`

Consolidated statistics for a match.

| Parameter | Type | Default | Range |
|---|---|---|---|
| `matchId` | integer | — | ≥ 1 |

Upstream: `GET /api/matches/{id}` and `GET /api/matches/{id}/score-events` (fetched in parallel and cached as one unit; the events list is summarized to keep the payload bounded — totals, counts per rule type and per team, and the 20 most recent events).

Result payload: `match` (identification, assets, score, status, timing, percentage performance, quote volumes, scoring rule, Candle Battle wins, winner, end reason, `publicUrl`/`publicUrls`), `pool` (aggregate pool figures), `scoreEvents` (summary), `cachedAt`, `cacheHit`. A missing match returns `Match {id} was not found.`

### `get_rankings`

Arena ranking by asset.

| Parameter | Type | Default | Range |
|---|---|---|---|
| `type` | string | `teams` | only `teams` |
| `limit` | integer | 20 | 1–100 |

Upstream: `GET /api/stats/teams?page=1&pageSize={max(10, limit)}` (default ranking order). Result payload: `type`, `rankings[]` (`rank`, `teamId`, `symbol`, `displaySymbol`, `displayName`, `matches`, `wins`, `losses`, `draws`, `winRate`, `averageScore`, `totalScore`, `currentStreak`, `momentum`, `lastMatchUtc`), `totalItems`, `cachedAt`, `cacheHit`.

**Contract change (Phase 0):** the `type` parameter previously accepted `teams`, `assets` and `agents` and defaulted to `assets`, but only the arena ranking (`teams`) has a real backing implementation. The other categories now return an explicit error instead of a generic "endpoint not available" failure, and the default is `teams`.

---

## Limits and Quotas

Two independent controls apply to `POST /mcp`:

1. **Rate limiting** (request frequency, fixed window in memory):

| Scope | Applies to | Env var | Default |
|---|---|---|---|
| Global volume | all `POST /mcp` | `MCP_RATE_LIMIT_GLOBAL` | 600 / min |
| Per client origin | credential-less requests and failed credential attempts on `/mcp` | `MCP_RATE_LIMIT_MCP_PER_IP` | 60 / min |
| Per credential | authenticated `POST /mcp` | `MCP_RATE_LIMIT_MCP_PER_TOKEN` | 120 / min |
| `/auth/*` per origin | pre-credential wallet auth | `MCP_RATE_LIMIT_AUTH_PER_IP` | 20 / min |
| `/tokens*` per origin | session management | `MCP_RATE_LIMIT_TOKENS_PER_IP` | 30 / min |

Exceeded limits answer `HTTP 429` with `Retry-After` and `X-RateLimit-*` headers. Rate limiting is always temporary; shared addresses are never permanently blocked.

**Coherent simultaneous behavior:** the origin budget exists to contain anonymous floods (scanners, crawlers, invalid-token spam — the latter counted when authentication fails, so it cannot bypass limiting). Authenticated callers consume only their own per-credential budget, so users behind a shared proxy are never throttled by their neighbours' anonymous traffic. JSON-RPC batch arrays are rejected with `HTTP 400` (batching is not part of the current MCP specification and would bypass per-call accounting).

2. **Daily tool quota** (consumption, UTC calendar day, renewed at 00:00 UTC):

- Each token carries its own `dailyLimit` (default `MCP_TOKEN_DEFAULT_DAILY_LIMIT=1000`, shown in the portal).
- A quota reservation applies to authorized `tools/call` requests for known tools, including those later rejected by SDK argument validation. Discovery and unknown tools use request rate limits.
- Consumption is atomic per credential/day (`tool_usage_daily`); success and failure are counted separately, so `tool_calls == tool_success + tool_fail`.
- When the quota is exhausted the server answers `HTTP 429` with `Retry-After` (seconds until the next UTC midnight) and a clear `Daily tool quota exceeded (...)` message.
- **Admin policy (explicit):** the legacy `MCP_AUTH_TOKEN` credential is not unlimited — it follows `MCP_ADMIN_DAILY_LIMIT` (default 10000/day), is rate limited like any other credential and is fully audited.

---

## Cache

Upstream API responses are cached in memory (bounded, per-category TTLs, single-flight against cache stampedes). Authorization and quota checks always run before the cache; a cache hit still consumes tool quota. Errors are never cached. Freshness is reported via `cachedAt`/`cacheHit` in each tool payload.

| Data | Env var | Default TTL |
|---|---|---|
| Live matches | `MCP_CACHE_TTL_LIVE_MATCHES_MS` | 15 s |
| Hot matches | `MCP_CACHE_TTL_HOT_MATCHES_MS` | 30 s |
| Match stats (active) | `MCP_CACHE_TTL_MATCH_STATS_MS` | 15 s |
| Match stats (finished) | `MCP_CACHE_TTL_MATCH_STATS_FINAL_MS` | 300 s |
| Rankings | `MCP_CACHE_TTL_RANKINGS_MS` | 60 s |
| Max entries | `MCP_CACHE_MAX_ENTRIES` | 200 |

---

## Observability and Audit

Every request produces structured single-line JSON logs on stdout (visible in `docker logs criptoversus-mcp`) and, for auditable events, a row in the local SQLite `audit_events` table.

### Audit events

| Event | Meaning |
|---|---|
| `server_started` | Process startup |
| `mcp_request_received` | `POST /mcp` accepted by auth, before dispatch |
| `mcp_request_completed` | `POST /mcp` finished (status + duration) |
| `mcp_initialize` | JSON-RPC `initialize` (declared client name/version captured) |
| `mcp_tools_list` | JSON-RPC `tools/list` |
| `tool_execution_requested` | `tools/call` dispatched to a known tool |
| `tool_execution_succeeded` / `tool_execution_failed` | Tool outcome (`isError` counts as failure even with HTTP 200) |
| `auth_accepted` / `auth_failure` | Credential accepted / rejected |
| `wallet_auth_succeeded` / `wallet_auth_failed` | Solana wallet challenge/verify flow (internal `wallet:<hash12>` reference only) |
| `token_created` / `token_revoked` | MCP token lifecycle (`credentialId: token:<id>`) |
| `rate_limited` | A rate limit answered 429 |
| `quota_exceeded` | Daily tool quota answered 429 |
| `request_rejected` | Malformed or unsupported requests (e.g. JSON-RPC batches) |
| `api_timeout` / `api_error` | Upstream CriptoVersus API timeout / failure |
| `cache_hit` / `cache_miss` | Upstream cache outcome (log stream) |
| `audit_purged` / `audit_purge_failed` | Audit retention maintenance |

### Fields

Timestamp (UTC ISO), request id (also returned as `X-Request-Id`), HTTP method, endpoint, JSON-RPC method, tool name, sanitized User-Agent, declared client name/version (when the request carries it — the transport is stateless, so `initialize` data is not assumed to persist), auth kind, internal credential identifier (`admin`, `token:<id>`, `session`, `anonymous`), HTTP status, MCP result, error code, duration (ms), traffic classification.

### Traffic classification (indicative only)

`moonglade`, `agent_evidence_scanner`, `mcp_ad_measurement`, `mcp_discovery_measurement`, `oai_searchbot`, `googlebot`, `vulnerability_scanner`, `generic_mcp_client`, `known_mcp_client`, `authenticated_client`, `unknown`. The User-Agent is never used for authorization, and an authenticated client is never automatically classified as an AI agent. Each record distinguishes the declared identity (User-Agent/clientInfo), the verified identity (valid credential) and the observed operation.

### What is never logged

Bearer tokens, API keys, passwords, session cookies, wallet signatures, full wallet addresses, request/response bodies, internal API keys, or unnecessary personal data. External strings are sanitized against log injection (control characters stripped, JSON-escaped).

### Log queries on the VPS (after an authorized deployment)

```bash
# All recent audit events
docker logs --since 1h criptoversus-mcp | grep '"event"'

# Failed authentications
docker logs --since 24h criptoversus-mcp | grep '"event":"auth_failure"'

# Tool executions per tool
docker logs --since 24h criptoversus-mcp | grep '"event":"tool_execution_succeeded"' | grep '"toolName":"get_live_matches"'

# Discovery crawler activity
docker logs --since 24h criptoversus-mcp | grep '"uaCategory":"moonglade"'

# Rate limit / quota rejections
docker logs --since 24h criptoversus-mcp | grep -E '"event":"(rate_limited|quota_exceeded)"'

# Pretty-print one event (requires jq)
docker logs --since 10m criptoversus-mcp | grep '"event"' | tail -1 | jq .
```

---

## Client IP Resolution

Rate limiting keys use the socket address by default and ignore `X-Forwarded-For`/`CF-Connecting-IP` (`MCP_TRUST_PROXY_HOPS=0`). Spoofed forwarding headers are therefore inert. Audit records carry an `ipHash` (truncated SHA-256 of the resolved IP — never the raw address) so proxy-chain behavior can be verified from `docker logs`.

**Caveat:** the absence of a published Docker port does not by itself guarantee that the origin Nginx Proxy Manager cannot be reached directly from the Internet — NPM listens on the VPS's public ports 80/443. Trust in forwarded headers must only be enabled after the chain is verified, and direct origin exposure should be restricted at the firewall (infrastructure change; requires approval).

### Verifying the chain Cloudflare → Nginx Proxy Manager → CriptoVersus.Mcp

Run only after deployment authorization. Goal: count exactly how many proxies append to `X-Forwarded-For` and confirm spoofed entries are ignored.

```bash
# 1. The container must publish no host port (expected output: "8787/tcp", no 0.0.0.0 mapping)
docker ps --filter name=criptoversus-mcp --format '{{.Names}} {{.Ports}}'

# 2. Is the origin reachable directly (bypassing Cloudflare)? Run from an external machine:
curl -sS -o /dev/null -w "%{http_code}\n" --resolve mcp.criptoversus.com:443:<VPS_PUBLIC_IP> https://mcp.criptoversus.com/health
# If this succeeds, the origin is directly reachable: keep MCP_TRUST_PROXY_HOPS=0 and
# plan a firewall restriction to Cloudflare IP ranges (infrastructure change).

# 3. Send a request from a known network with a forged header and inspect what was resolved:
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "X-Forwarded-For: 203.0.113.7" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
docker logs --since 5m criptoversus-mcp | grep '"event":"mcp_request_received"' | tail -1 | grep -o '"ipHash":"[^"]*"'
# With hops=0 the ipHash is the proxy socket; the forged 203.0.113.7 must never appear.

# 4. Only when preparing to enable trust: compare ipHash for two requests sent from the same
#    machine with different forged X-Forwarded-For values. With MCP_TRUST_PROXY_HOPS set to the
#    verified hop count, both must resolve to the SAME ipHash (your real client IP position in
#    the chain); any forged entry left of the trusted hops is ignored. If the ipHash changes with
#    the forged value, the hop count is wrong: return to 0 immediately.
```

Expected chain when Cloudflare and NPM both append: `X-Forwarded-For: <client>, <cloudflare-edge>` seen by the container → `MCP_TRUST_PROXY_HOPS=2`. Verify the exact count on the infrastructure before setting it; the value must match the number of proxies that append entries, counting from the right.

---

## Security Guarantees

- No direct access to the main CriptoVersus database
- No wallet custody
- No private key storage
- No seed phrase usage
- No ledger access
- No `create_position`
- No `close_position`
- No financial functions
- No anonymous access to `/mcp` in production
- No OAuth metadata announcing a non-existent authorization server

---

## Main Structure

```text
CriptoVersus.Mcp/
  src/
    audit/        # structured audit log, bot classification, retention
    auth/         # wallet challenge/verify, token middleware
    db/           # SQLite store + incremental migrations
    http/         # API client + TTL cache
    mcp/          # per-request server factory, instrumented tools
    public/       # developer portal
    routes/       # auth/token/web routes
    tools/        # MCP tools
    utils/        # logger, rate limiter, errors
  test/           # Node built-in test runner suites
```

---

## Environment Variables

```env
CRIPTO_VERSUS_API_BASE_URL=http://criptoversus-api:8080
CRIPTO_VERSUS_WEB_BASE_URL=https://www.criptoversus.com
MCP_SERVER_NAME=criptoversus-mcp
MCP_SERVER_VERSION=0.1.0
MCP_AUTH_TOKEN=
MCP_TOKEN_DB_PATH=/data/criptoversus-mcp.sqlite
MCP_PUBLIC_BASE_URL=https://mcp.criptoversus.com
MCP_TOKEN_PREFIX=cv_mcp_
MCP_TOKEN_DEFAULT_DAILY_LIMIT=1000
MCP_ADMIN_DAILY_LIMIT=10000
MCP_API_TIMEOUT_MS=10000
MCP_API_ACQUIRE_TIMEOUT_MS=5000
MCP_MAX_CONCURRENT_API_CALLS=8
MCP_TRUST_PROXY_HOPS=0
MCP_RATE_LIMIT_WINDOW_MS=60000
MCP_RATE_LIMIT_MCP_PER_IP=60
MCP_RATE_LIMIT_MCP_PER_TOKEN=120
MCP_RATE_LIMIT_AUTH_PER_IP=20
MCP_RATE_LIMIT_TOKENS_PER_IP=30
MCP_RATE_LIMIT_GLOBAL=600
MCP_CACHE_MAX_ENTRIES=200
MCP_CACHE_TTL_LIVE_MATCHES_MS=15000
MCP_CACHE_TTL_HOT_MATCHES_MS=30000
MCP_CACHE_TTL_MATCH_STATS_MS=15000
MCP_CACHE_TTL_MATCH_STATS_FINAL_MS=300000
MCP_CACHE_TTL_RANKINGS_MS=60000
MCP_AUDIT_RETENTION_DAYS=30
MCP_AUDIT_CLEANUP_INTERVAL_MS=3600000
MCP_AUDIT_MAX_ROWS=200000
PORT=8787
NODE_ENV=production
```

See `.env.example` for a commented template. All new variables have safe defaults; existing deployments keep working without changes.

### Notes

- `MCP_AUTH_TOKEN` continues to work as an admin/fallback token (finite quota, see above)
- Wallet-generated MCP tokens work in parallel on `/mcp`
- If `MCP_AUTH_TOKEN` is empty, open mode remains allowed only in development mode

---

## Install Locally

```bash
cd CriptoVersus.Mcp
cp .env.example .env
npm ci
```

---

## Run Locally

### Development mode

```bash
npm run dev
```

### Manual build

```bash
npm run build
npm run start
```

---

## Tests

Automated tests use the Node built-in test runner (`node --test`) with an in-process mock of the CriptoVersus API — no external services, no real credentials:

```bash
npm test
```

Covered: all four tool contracts (including invalid parameters, limits, empty responses, timeout, upstream failure and missing match), authentication (anonymous/invalid/revoked/admin/wallet flow), MCP protocol (`initialize`, `tools/list`, `tools/call`, JSON-RPC errors, stateless transport, concurrency), rate limiting (429 + Retry-After), daily quota (enforcement, protocol exemption, UTC renewal, concurrent accounting, admin policy), cache (hit/miss/expiry/stampede, quota preserved on hits) and audit hygiene (no credentials in logs, User-Agent sanitization, bot classification).

---

## Suggested Local Test

### 1. Configure `.env`

```env
NODE_ENV=development
CRIPTO_VERSUS_API_BASE_URL=http://127.0.0.1:8080
CRIPTO_VERSUS_WEB_BASE_URL=http://localhost:5287
MCP_PUBLIC_BASE_URL=http://127.0.0.1:8787
MCP_AUTH_TOKEN=admin-test-token
MCP_TOKEN_DB_PATH=./data/criptoversus-mcp.sqlite
```

### 2. Start CriptoVersus public API or a local mock

Required endpoints:

- `GET /api/matches?status=Ongoing&take=`
- `GET /api/social/hot-matches`
- `GET /api/matches/{id}` and `GET /api/matches/{id}/score-events`
- `GET /api/stats/teams`

### 3. Run development server

```bash
npm run dev
```

### 4. Verify landing page

```bash
curl http://127.0.0.1:8787/
```

### 5. Verify health endpoint

```bash
curl http://127.0.0.1:8787/health
```

### 6. Open browser, connect Phantom and generate a token

---

## MCP Configuration Example

```json
{
  "mcpServers": {
    "criptoversus": {
      "transport": {
        "type": "streamable-http",
        "url": "https://mcp.criptoversus.com/mcp",
        "headers": {
          "Authorization": "Bearer YOUR_TOKEN"
        }
      }
    }
  }
}
```

---

## Test Generated Token

Replace `YOUR_TOKEN` with a token generated from the landing page.

### List available tools

```bash
curl -X POST "https://mcp.criptoversus.com/mcp" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{}}"
```

### Tool execution example

```bash
curl -X POST "https://mcp.criptoversus.com/mcp" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"get_hot_matches\",\"arguments\":{\"minHotScore\":0,\"limit\":5}}}"
```

---

## Public URL Construction

Match public URLs follow the CriptoVersus Web route rules (`/{culture}/{match|partida}/{id}/{slug}`, quote suffixes stripped from symbols), mirrored in `src/publicUrls.ts` from `CriptoVersus/Services/RouteLocalizationService.cs` and `CriptoVersus/Services/MatchSlugHelper.cs`. Keep both in sync when route rules change. Relative upstream URLs are resolved against `CRIPTO_VERSUS_WEB_BASE_URL` (the public site), never against the internal API origin.

---

## Docker

### Build

```bash
docker compose up -d --build
```

### Logs

```bash
docker compose logs -f --tail 100 criptoversus-mcp
```

### Persistence

- SQLite database in `/data/criptoversus-mcp.sqlite`
- Local volume mounted as `./data:/data`
- The same database stores token hashes, daily usage counters and audit events; audit rows are pruned after `MCP_AUDIT_RETENTION_DAYS` **and** hard-capped at `MCP_AUDIT_MAX_ROWS` (newest kept), so disk growth stays bounded regardless of traffic spikes

### Log rotation

`docker-compose.yml` configures the `json-file` driver with `max-size: 10m` and `max-file: 3`, bounding container log growth to ~30 MB.

---

## Security Checklist

- MCP tokens are stored only as SHA-256 hashes
- Session tokens are stored only as SHA-256 hashes
- Full MCP token appears only once during creation
- No private key is stored
- No seed phrase is requested
- Challenges expire after 5 minutes
- Challenges are single-use
- Sessions expire after 24 hours
- Tokens can be revoked by the owning wallet
- Revoked tokens stop working immediately on `/mcp`
- Legacy `MCP_AUTH_TOKEN` remains supported (constant-time comparison, finite quota)
- Daily tool quotas and rate limits are enforced
- Errors return clean messages without stack traces to clients
- Logs never contain tokens, signatures, wallet addresses or request bodies

## Telemetria GA4

A Fase 2 oferece exportação opcional e assíncrona de eventos normalizados da auditoria
do MCP para o GA4. A integração começa desabilitada. O SQLite é a fonte oficial
da auditoria. Consulte [PHASE_2.md](PHASE_2.md) para configuração, validação e limites.

### Identidade visual do portal

O portal adapta os componentes de `LandingPage.razor`, `LandingPage.razor.css`,
`PublicHome.razor` e `MainLayout.razor`. Usa as superfícies internas da Landing
e a paleta pública de competição de `CriptoVersus/wwwroot/app.css`
(grafite `#171c26`, verde-limão `#c1f20f` e verde-petróleo `#185957`).
Os ícones Bootstrap Icons 1.11.3 são da mesma biblioteca usada pela Web.
O emblema da Landing, os SVGs, as fontes Bricolage Grotesque e Manrope e suas
licenças ficam em `src/public/brand/`. Os recursos são servidos pelo MCP.

### Analytics do portal

A configuração independente `MCP_GA4_PORTAL_ENABLED` começa em `false`.
Quando habilitada, o portal recebe somente o Measurement ID validado de
`MCP_GA4_MEASUREMENT_ID`. A tag carrega após autorização no navegador.
O banner aparece na primeira visita elegível, com ações equivalentes para
permitir ou recusar. Preferências salvas são reaplicadas automaticamente.
Fechar sem escolher mantém a coleta desligada nessa visita e conserva a
possibilidade de abrir as preferências no rodapé. As preferências de Analytics
permitem retirar a autorização a qualquer momento.
Global Privacy Control e Do Not Track mantêm a coleta desligada. O portal não
encaminha estado da carteira, nome de token, conteúdo de formulários,
credenciais, URLs de consulta ou fragmentos à tag.

Os eventos de navegador recebem `traffic_source_type=web_portal`. A dimensão
separa esses eventos de `mcp_protocol`, usado pelo Measurement Protocol.
O parâmetro `traffic_type` continua nos eventos do protocolo.

| Evento de interação | Elemento |
| --- | --- |
| `mcp_portal_copy_endpoint` | Cópia bem-sucedida do endpoint |
| `mcp_portal_website_click` | Link para o site principal |
| `mcp_portal_documentation_click` | Link de parâmetros e exemplos, guia de agentes ou manifesto |
| `mcp_portal_connect_click` | Link de instruções “Connect an MCP client” |

#### Homologação

1. No fluxo web MCP da propriedade GA4, desligue a medição otimizada, inclusive
   as visualizações por mudanças no histórico, e confirme que a Google Tag do
   fluxo tem somente a propriedade GA4 desejada como destino e não tem coleta
   automática de dados fornecidos pelo usuário. Assim, formulários, cliques
   automáticos e navegações por âncora ficam fora da coleta. Cadastre
   `traffic_source_type` como dimensão personalizada de escopo **Evento**.
   [Visualizações de página no GA4](https://developers.google.com/analytics/devguides/collection/ga4/views)
2. No ambiente autorizado de homologação, habilite `MCP_GA4_PORTAL_ENABLED=true`
   e confirme que `MCP_GA4_MEASUREMENT_ID` aponta para o fluxo MCP existente.
   Confira os cabeçalhos efetivos no proxy. A aplicação acrescenta CSP somente
   a `/` com fontes específicas para gtag.js e GA4, sem diretivas de execução
   inline ou eval. Políticas adicionais do proxy continuam aplicáveis. Um
   bloqueio de Cloudflare Insights deve ser diagnosticado no proxy/CDN,
   separadamente das requisições de Google Analytics.
3. Em um perfil limpo, abra a aba **Network** do navegador. Antes de aceitar,
   e após desativar, confirme que não há novas requisições para gtag.js ou coleta GA4.
   Repita com GPC ou DNT. Em outro perfil, aceite e confirme uma
   `page_view` por carregamento autorizado, inclusive ao alternar âncoras e
   preferências. Verifique os quatro eventos pelos controles reais e inspecione
   o payload para confirmar a dimensão, a URL sem query/fragmento e a ausência
   de dados sensíveis. Use apenas dados de teste.
4. Retire a autorização e confirme que não há novos eventos e que recarregar
   mantém a coleta desativada. Confirme a conexão da carteira e o
   gerenciamento de tokens no mesmo ambiente. Compare as contagens filtradas
   por `web_portal` e `mcp_protocol` no GA4. Os eventos MCP ainda podem ser
   conferidos no SQLite de auditoria.
5. Para desligar só a medição do navegador, volte
   `MCP_GA4_PORTAL_ENABLED=false` e reinicie a aplicação com a configuração
   atualizada. A opção `MCP_GA4_ENABLED` continua controlando o exportador MCP.

## Discovery

The MCP portal serves an indexable connection guide and the effective public
and personal-token limits. Client and directory integrations can use
[/llms.txt](https://mcp.criptoversus.com/llms.txt) and the
[Registry manifest](https://mcp.criptoversus.com/server.json) after deployment.
See [PHASE_3.md](PHASE_3.md) for release verification, DNS authentication,
directory submissions and analytics.
