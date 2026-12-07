# CriptoVersus MCP integration reference

[Português](INTEGRATION.pt-BR.md) · [Synthetic JSON-RPC examples for all 12 tools](TOOL_EXAMPLES.md)

## Connect and authenticate

Use Streamable HTTP at `https://mcp.criptoversus.com/mcp`. Send a single JSON-RPC 2.0 message per HTTPS POST with `Content-Type: application/json` and `Accept: application/json, text/event-stream`. Use an MCP client to negotiate `initialize`, then call `tools/list` and `tools/call`. Responses to calls are JSON and the transport is stateless. Supply the intended credential on every request and send `arguments: {}` explicitly for calls that use defaults. GET streaming is unsupported. If an `Origin` header is supplied, the server requires the configured public origin.

- **Public.** Omit `Authorization` entirely. Anonymous access is configurable and disabled by code default.
- **Developer.** Send `Authorization: Bearer <MCP_TOKEN>` over HTTPS using secure client settings. A supplied invalid, expired or revoked token yields HTTP 401 even if Public is enabled.
- **Wallet sign-in.** The [portal](https://mcp.criptoversus.com/) signs a one-use Solana challenge with the wallet. To integrate the management flow directly, POST `{walletAddress}` to `/auth/challenge`. It returns `message`, `nonce` and `expiresAt` for a five-minute challenge. Sign the exact UTF-8 message using Ed25519 and POST `{walletAddress,message,signature}` with a Base58 signature to `/auth/verify`. It returns `sessionToken`, valid for 24 hours.
- **Token management.** Use the session bearer for GET `/tokens` (wallet and token metadata), POST `/tokens` (optional string `name` of up to 200 characters, returns HTTP 201 with `token`, `name`, `createdAt`, `dailyLimit`), and DELETE `/tokens/:id` (positive integer ID owned by the wallet, HTTP 204 on revocation). The portal-issued MCP token is shown at creation and has no scheduled expiry in this flow. Operator-provisioned personal tokens default to 90 days and are managed by the operator. Revocation invalidates subsequent calls. Server-side token storage uses hashes.
- **Premium.** The code reserves a policy level for future use. There is no issued Premium tier in the current access flow.

The checked-in [Registry manifest](src/public/server.json) identifies `com.criptoversus/mcp` and its Streamable HTTP remote. It describes discovery metadata. Use `tools/list` with the intended credential to discover the active contract. Registry presence does not imply platform certification or an official integration with a client.

## Tool and access matrix

All tools are read-only. Optional pairs require the corresponding MCP feature and its backing API capability. The four optional MCP feature flags default to off.

| Tool | Public when enabled | Developer | Feature |
| --- | --- | --- | --- |
| `get_live_matches` | Yes | Yes | Base |
| `get_hot_matches` | Yes | Yes | Base |
| `get_multiverse_forecast` | Yes | Yes | Futures Multiverse |
| `get_whale_activity` | Yes | Yes | Whale Ocean |
| `get_arena_pressure` | Yes | Yes | Arena Pressure |
| `get_candle_battle` | Yes | Yes | Candle Battle |
| `get_match_stats` | — | Yes | Base |
| `get_rankings` | — | Yes | Base |
| `get_universe_distribution` | — | Yes | Futures Multiverse |
| `get_money_flow` | — | Yes | Whale Ocean |
| `get_market_dominance` | — | Yes | Arena Pressure |
| `get_candle_battle_rounds` | — | Yes | Candle Battle, personal bearer |

The optional flags are `MCP_FUTURES_MULTIVERSE_ENABLED`, `MCP_WHALE_OCEAN_ENABLED`, `MCP_ARENA_PRESSURE_ENABLED` and `MCP_CANDLE_BATTLE_ENABLED`.

## Tool contracts

Inputs below are JSON objects. Every specialized tool takes required numeric integer `matchId` ≥ 1. The four optional pairs cap it at 2,147,483,647 in their schemas. All successful results have a `result.structuredContent` object and equivalent serialized JSON in a text entry of `result.content`. All 12 structured outputs have `cachedAt` and `cacheHit`. Where provided, `publicUrls` has `en`, `pt`, `zh` and `publicUrl` is the English URL. Read nullable fields as unavailable for that response. [Request bodies and response examples](TOOL_EXAMPLES.md)

### get_live_matches

Use for ongoing match discovery and score checks. Optional integer `limit` is 1–50 for Developer or up to the configured Public cap. Default is the smaller of 10 and that cap. There is no pagination. The API source is `GET /api/matches?status=Ongoing&take=…`. The default TTL is 15 s, keyed by effective limit.

`matches[]` contains `matchId`, `homeSymbol`, `awaySymbol`, `score` (arena points as home x away), `status` (always `Ongoing`), `elapsedMinutes`, `minute` (legacy alias), `remainingMinutes`, nullable `startTimeUtc`, `scheduledEndTimeUtc`, `scoreUpdatedAtUtc` and `pctA/B` (market change in percent), and both link fields. An empty list means the feed returned no eligible ongoing matches. Upstream failures produce a tool error.

### get_hot_matches

Use for a shortlist in social-feed order. Optional integer `limit` has the same cap as Live and defaults to the smaller of 5 and that cap. Optional numeric `minHotScore` is inclusive, 0–100, default 50. Use 0 for the broadest feed shortlist. MCP filters and slices the upstream list. Source is `GET /api/social/hot-matches`. The default TTL is 30 s for the shared feed.

`matches[]` contains `matchId`, `homeSymbol`, `awaySymbol`, `score`, `status`, `minute` (elapsed match minutes), `hotScore` (unitless 0–100 index) and `reason` (upstream text, typically Portuguese), and both link fields. Goals, closeness, bet count, pool balance, a recent goal and comeback signals can affect the index. An empty list is valid when nothing meets the threshold. Upstream failures produce a tool error.

### get_match_stats

Developer. Input is `matchId`. Use for one match, aggregate pool figures and the scoring record. Source is the combined read of `GET /api/matches/{id}` and `GET /api/matches/{id}/score-events`. Default TTL per match is 15 s, or 300 s for `Completed` and `Cancelled`.

- `match` contains `matchId`, `homeSymbol/awaySymbol`, nullable `homeTeamId/awayTeamId`, `score`, `scoreA/B` (points), `status`, `isFinished` from the API or inferred from `Completed`, nullable `startTimeUtc`, `endTimeUtc`, `scheduledEndTimeUtc`, `scoreUpdatedAtUtc`, `elapsedMinutes`, `remainingMinutes`, nullable `pctA/B` (percent) and `quoteVolumeA/B` (market quote units). It also contains `scoringRuleType`, `candleBattleLeftWins/RightWins` from match data, nullable `winnerTeamId`, `winnerTeamSymbol`, `endReasonCode`, and the two link fields.
- `pool` contains `totalPoolAmount`, `totalAmountTeamA/B` (SOL), `totalWalletCount`, `walletCountTeamA/B` (counts), and `hasBetsOnBothSides`.
- `scoreEvents` contains `total`, `byRuleType` and `byTeam` counts over returned events, plus the last 20 feed entries at most in `recent[]`. Each has `eventSequence`, `teamSymbol`, `ruleType`, `eventType`, `points` (arena points), nullable `eventTimeUtc` and `description`.

Missing match yields a tool error, as do failures in either upstream read. Empty event history is valid. For confirmed arcade rounds use `get_candle_battle_rounds`.

### get_rankings

Developer. Optional `type` is a string, default `teams`. Only `teams` is accepted after normalization; `assets` and `agents` yield a tool error. Optional integer `limit` is 1–100, default 20. Use to compare completed-match team standings. Source is page 1 of `GET /api/stats/teams`; MCP requests at least 10 upstream rows then slices to the limit. There is no client page parameter. Default TTL is 60 s per effective limit.

Output has `type: "teams"`, `totalItems` (upstream team count before slicing) and `rankings[]` with `rank`, `teamId`, `symbol`, `displaySymbol`, `displayName`, `matches`, `wins`, `losses`, `draws`, `winRate` (percent), `averageScore`, `totalScore` (arena points), `currentStreak`, `momentum`, and nullable `lastMatchUtc`. A sparse upstream response can leave `draws` at 0 and `currentStreak` empty. Upstream failure produces a tool error. See [standings semantics](#e--statistics-and-standings) for the repository hotfix.

### get_multiverse_forecast

Public when enabled. Input is `matchId`. Summarizes the latest persisted correlated geometric Brownian motion Monte Carlo simulation. Source is the protected latest forecast read, `GET /api/v1/futures-multiverse/{id}`. It shares a fixed 10 s cache per match with Distribution.

Output has `matchId`, `assetA/B` symbols, `matchStatus`, `isFinished`, links, `disclaimer`, `availability`, `freshness` and nullable `forecast`. An available forecast contains `model`, `modelVersion`, `horizonMinutes`, `historicalWindowMinutes`, `candleIntervalMinutes`, `minimumAdvantagePercentagePoints`, `totalUniverses`, `sourceType` (`live` or `backtest`), `generatedAtUtc`, `targetAtUtc`, `probabilityA`, `probabilityB`, `probabilityDraw` (simulated fractions 0–1). The advantage is the terminal return lead required to count a scenario win. If no forecast exists, `availability` is `no_forecast_yet` or `no_historical_forecast` with null forecast and freshness. Finished matches and backtests are `historical`. Other forecasts are `stale` at the target or when age exceeds the configured default of 180 s, and `current` otherwise. Missing match and invalid or failed upstream reads yield tool errors.

### get_universe_distribution

Developer with a validated bearer. Input is `matchId`. Uses the same projection source, availability, freshness and cache as Forecast. Use it to examine simulated dispersion or outcome counts. The `forecast` adds `winsA/B`, `draws`, `alignedSampleCount`, `projectedMeanReturnAPercent/BPercent`, `horizonVolatilityAPercent/BPercent` and `correlation` (−1 to 1).

Nullable `charts` contains `totalUniverses`, `returnHistogram[]` (`minPercent`, `maxPercent`, `countA/B`), `spreadHistogram[]` (`minPercentagePoints`, `maxPercentagePoints`, `count`, `dominantOutcome` of `asset_a`, `asset_b` or `draw`), and `distributionA`, `distributionB`, `spreadDistribution`. Each distribution has `meanPercent`, `stdDevPercent`, `minPercent`, `p05Percent`, `p50Percent`, `p95Percent`, `maxPercent`. Spread statistics use percentage points despite the suffix. Each histogram holds up to 24 bins. Older usable forecasts may lack chart aggregates. The tool returns aggregates only. Simulated results and backtests provide neither guarantees nor investment recommendations.

### get_whale_activity

Public when enabled. Input is `matchId`. Use for activity categories, observed aggregate trade counts and visual Ocean Control. Source is the protected Whale Ocean summary read. It shares a fixed 10 s cache per match with Money Flow.

Output has `matchId`, `windowKind` (`live`, `final`, `unavailable`), `windowStartUtc` inclusive, `windowEndUtc` exclusive, `generatedAtUtc`, links, `freshness`, `interpretation`, nullable `oceanControl` (`assetAPercent/BPercent`, shares of visual points) and `assets[]` (one or two). Each asset has `symbol`, nullable `lastEventAtUtc`, `aggTradeCount`, `visualPoints`, `financialDominance` (`buy`, `sell`, `balanced`), `excludedBatchCount`, `partialBatchCount`, `financialCoverage` and `classificationCoverage` (each `status` and nullable `coveredAggTradeCount`), plus nullable `largeTradeCounts` (combined buy/sell counts for `large`, `shark`, `whale`).

The window is at most 30 s and includes retained batches wholly inside it. Final is the last historical window. For other windows, no event time yields `unavailable`, an event age greater than 15 s yields `stale` and otherwise it is `current`. A partial window describes observed coverage only. Missing match or failed/invalid snapshot yields a tool error.

### get_money_flow

Developer with a validated bearer. Input is `matchId`. Same window, source, cache, freshness and shared fields as Whale Activity. Instead of `largeTradeCounts`, each asset has nullable `categories` with `buy` and `sell` counts for `small`, `medium`, `large`, `shark`, `whale`; nullable `quoteCurrency`; `takerBuyQuote`, `takerSellQuote`, `netQuote` as nullable exact decimal strings in that currency; and nullable `takerBuyShare`, `takerSellShare` (fractions 0–1). Net is buy minus sell. Partial financial coverage can still yield amounts. Shares and financial dominance require complete financial coverage among retained observations. Compare amounts within compatible quote units. Aggregate trade sizes do not identify participants.

### get_arena_pressure

Public when enabled. Input is `matchId`. Use for the gamified pressure split. Source is the protected Arena Pressure summary read. It shares a fixed 10 s cache per match with Market Dominance.

Output has `matchId`, `matchStatus`, `phase` (`live`, `reconstructed_final`, `unavailable`), `coverage` (`both_assets`, `partial`, `unavailable`), `generatedAtUtc`, nullable `asOfUtc` (evaluation time or match end), `marketObservedAtUtc` (earlier timestamp when both exist), `scoreUpdatedAtUtc`, links, `inputMode: "match_only"`, `interpretation`, `freshness`, nullable `dominantSide` (`asset_a`, `asset_b`, `balanced`) and nullable `differencePercentagePoints` (0–30). Each `assetA/B` has `symbol`, nullable `pressurePercent` (35–65 when present), `observedAtUtc`, `marketSource` (`currency_ticker` or `match_metric_snapshot`). The two percentages sum to 100 when present.

Live pressure uses current ticker snapshots. A completed match is reconstructed from available match metric snapshots at or before the end. With one observation, fallback can still produce two pressure values. With none, freshness and coverage are unavailable. Available reconstructed data is historical. Live observations older than 120 s make the result stale. Missing match or failed/invalid snapshot yields a tool error.

### get_market_dominance

Developer with a validated bearer. Input is `matchId`. Same source, cache and availability as Pressure. Each asset adds nullable `variationPercent`, `quoteVolume24h` (decimal string of observed rolling 24-hour quote volume) and `quoteCurrency` (`USDT` when present). Nullable `components` adds `scoreA/B` (arena points), `leaderSymbol`, `momentumOwnerSymbol`, `competitiveness` and `effectiveHotScore` (unitless fallback indices, 38–96). The match-only calculation uses a heat fallback and can differ from Web sessions with hot-match enrichment. The result describes visual dominance.

### get_candle_battle

Public when enabled. Input is `matchId`. Use for the arcade score and confirmation state. Source is the protected Candle Battle summary read from persisted rounds and feed state. Fixed 10 s per-match cache, separate from Rounds.

Output has `matchId`, `matchStatus`, `leftSymbol/rightSymbol`, `scoreLeft/Right` (confirmed round points), nullable `result` (`left`, `right`, `draw`) and `winnerSymbol`, `final`, `feedStatus`, `phase`, `completedRounds`, `expectedRounds` (0–18), nullable `currentRound`, `coverage` (`complete`, `partial`, `unavailable`), nullable `matchStartTimeMs`, `matchEndTimeMs`, `observedAtMs`, `generatedAtMs` (Unix milliseconds), nullable `elapsedSeconds`, `remainingSeconds`, `freshness`, `source: "candle_battles_round_and_state"` and links. `feedStatus` describes upstream feed conditions and `phase` describes match confirmation. Final requires a terminal match, durable finished state and contiguous complete rounds. Terminal results are historical and can be incomplete. For a non-terminal snapshot, an unobserved feed is unavailable and delayed observable state is stale; the API marks incomplete state delayed after 120 s. A missing match or failed/invalid snapshot yields a tool error. A valid unfinished snapshot can have a null result.

### get_candle_battle_rounds

Developer personal wallet or provisioned token. Accepts `matchId`, optional integer `offset` 0–18 default 0, and optional integer `limit` 1–50 default 20. Reads the protected Rounds endpoint and caches the bounded confirmed history for 10 s per match. Slices that cached history for pagination. Output adds `offset`, `limit`, nullable `nextOffset` and `rounds[]` to the summary fields. An empty page and null next offset can be valid. There are at most 18 confirmed rounds.

Each round includes `roundNumber`, `startTimeMs`, `endTimeMs`, `confirmedAtMs` (Unix milliseconds), `winner` (`left`, `right`, `draw`), `state: "confirmed"`, `pointLeft/Right` (0 or 1), cumulative `scoreLeft/Right`, `ruleVersion`, and `returnLeftPercent/RightPercent`. The winning side gets one point; draws award zero. Confirmed return history is historical observation, with no future candle forecast. Missing match or inconsistent or failed upstream history yields a tool error.

## Composition and glossary

### A — Match discovery

Call Live for ongoing matches or Hot for feed-ranked matches. Read `matches[].matchId`, then pass that integer as `matchId` to a specialized tool returned by `tools/list`. A **match** is a particular head-to-head arena contest. A **team** is a competitor representing a market asset. **Market symbol** is the ticker identifier from the upstream market, such as `BTCUSDT`. **Score** is the arena points assigned by game rules.

### B — Market pressure and flow

For one match, start with **Arena Pressure** (bounded visual percentages) and **Whale Activity** (observed Binance Spot aggregate trades in a window up to 30 s). **Ocean Control** is each asset's share of weighted visual points; retained trade-size categories have weights 1, 3, 8, 20 and 60. For Developer analysis, **Money Flow** reports observed aggressor-side amounts in quote currency in that same window, while **Market Dominance** exposes the visual formula's inputs, which may include rolling 24-hour ticker quote volume. Ticker volume and short-window aggressor flow have different time bases. Trade counts measure aggregate market events. Visual points and rendered entities have game units.

### C — Candle Battle

Read **Candle Battle** for the arcade score and whether final coverage is complete. A **round** is a confirmed comparison of five-minute candle returns with its own winner, assigned point and cumulative arcade score. Follow `nextOffset` with Rounds when a personal token is available. Use Match Stats for the match's general score, rule-specific candle-win counters and scoring events. Interpret each metric in its own scoring context and check `final` before calling the arcade result final.

### D — Futures Multiverse

Read **Futures Multiverse** for model, horizon, simulated win/draw fractions and freshness. If available, add **Universe Distribution** to see simulated return and spread counts and percentiles. A universe is a sampled model scenario, and its terminal return is simulated. A backtest is a historical model run. Use simulation output for descriptive analysis of the model's scenarios. These probabilities provide no guarantee of future market movements and carry no investment recommendation.

### E — Statistics and standings

Use Match Stats for one contest and Rankings for team context. In repository API code, `matches` counts completed appearances, `wins` and `losses` use the official winner when recorded, and absent winner falls back to comparison of the completed score. Draws have no resolved winner. Win rate is wins divided by appearances, expressed as percent. **Current Streak** counts consecutive identical outcomes from the latest result (`W` win, `L` loss, `D` draw followed by count). **Momentum** is an API standings label based on win rate, total and average score, appearances and recent participation (UTC dates from today minus 29 days). Rule order is `Dominant`, `Hot`, `Aggressive`, `Veteran`, `Rising`, `Struggling`, otherwise `Volatile`. These are arena-performance labels. The hotfix in repository commit `b6bdb89f` writes draws and streak directly into both ranking and team-detail projections. Production API deployment and populated values remain to be confirmed.

## Freshness, cache and limits

`cachedAt` is the cache timestamp, separate from observation and generation time. `cacheHit: true` can mean reuse of a cached value or joining a concurrent fetch for the same key. `false` means this call fetched it. See each tool's TTL above. Core TTLs are configurable and the process cache defaults to 200 entries. Snapshot capture can predate cache insertion. Check `forecast.generatedAtUtc`, top-level `generatedAtUtc` for Whale/Arena, or `generatedAtMs` for Candle Battle. The core four tools have no general `freshness` label or generation field. Only a present Multiverse forecast has `sourceType`. Arena uses `phase` and asset `marketSource`; Whale uses `windowKind`; Candle uses `source`, `phase` and `coverage`. Labels and clocks vary by data product. Empty, partial and unavailable data describe the returned evidence, and market activity may have occurred outside that evidence.

| Scope | Configurable code default |
| --- | --- |
| Public daily | 20 admitted tool calls per origin bucket, 300 global |
| Developer daily | 1,000 admitted tool calls per token by default |
| Public fixed minute | 30 requests and 6 tool requests per public origin bucket |
| Global request window | 600 requests per 60 s |
| Credential-less / failed-credential origin request window | 60 per 60 s |
| Authenticated request window | 120 per credential per 60 s |
| Wallet management request window | 20 per origin for `/auth`, 30 per origin for `/tokens`, per 60 s |
| Upstream concurrency | 8 overall with up to 2 Public fetches, with a 5 s default wait for each acquisition and a 10 s request timeout |
| Output caps | Live/Hot Public default maximum 10 (configurable 1–50), Developer maximum 50; Rankings maximum 100; confirmed rounds bounded at 18 |

Daily quotas reset at 00:00 UTC. Public may share a bucket, or use pseudonymous per-origin accounting under verified proxy configuration. Request rate limits are separate and can apply to discovery. Admitted calls reserve daily quota before argument validation and cache lookup, including hits. Defaults describe the code, and deployed limits may differ. The portal uses `GET /access` for selected active limits.

## Error contracts

Check HTTP status, then JSON-RPC `error`, then `result.isError`, then availability and coverage.

| Condition | Wire behavior |
| --- | --- |
| Missing required, malformed, expired or revoked bearer | HTTP 401, JSON `{error: string}`; expiry and revocation are intentionally indistinguishable from invalid tokens |
| Invalid Origin | HTTP 403 with an error body |
| Rate limit or daily quota | HTTP 429, `{error: string}`, `Retry-After` in seconds. Request rate limits also report `X-RateLimit-Limit` and `X-RateLimit-Remaining` |
| Non-POST MCP method | HTTP 405 with `Allow: POST`, provided earlier middleware admits the request |
| Batch array | HTTP 400, `{error: string}` |
| Transport validation | The SDK can return HTTP 406 or 415 with JSON-RPC error `-32000` for invalid media headers, or HTTP 400 with `-32700` for an invalid JSON-RPC message; malformed JSON may be rejected earlier by HTTP parsing |
| Unknown method | JSON-RPC error `-32601` in the SDK response |
| Tool omitted by access policy, missing tool, invalid tool arguments | SDK normally returns HTTP 200 and `result.isError: true`, with text content. Its internal tool lookup and input validation use Invalid Params `-32602` and are wrapped as tool results |
| Match missing, upstream timeout, capacity exhaustion, API failure or rejected snapshot | `result.isError: true`, typically HTTP 200. Error text varies by tool; protected tools use bounded generic messages. An upstream 404/502 is not the outer HTTP status |
| Valid unavailable/partial result | Successful `structuredContent`, with the tool's empty, nullable, coverage or availability fields |

An unchanged 401 requires a new valid credential. For a 429, honor `Retry-After`. Retry only transient failures within the applicable budgets.

## Internationalization and analytics

The developer portal UI supports English and Portuguese. The JSON-RPC methods, field names and tool descriptions use English. Feed text can reflect its upstream language. The generated website links have `en`, `pt` and `zh` variants. Example slugs for synthetic match 42 include `/en/match/42/btc-vs-eth` and `/pt/partida/42/%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F-vs-btc` for `币安人生USDT` versus `BTCUSDT`. Slugs strip known quote suffixes and percent-encode the resulting path segment. Preserve UTF-8 symbols in JSON and use returned URLs without re-encoding them. Specialized market schemas that use the market symbol validator accept 2–30 BMP letters or decimal digits. Use numeric `matchId` for calls.

Optional server-side GA4 exports normalized `client_category`, `client_family` and `client_role` from per-request declarations. User-Agent and `clientInfo` are indicative; a known name does not establish a verified commercial consumer. Canonical tool success/error events carry `cache_status` as `hit`, `miss` or `unknown`. Raw declarations, credential and request IDs, IP, IP hash, full wallets, signatures and tool arguments stay out of the GA4 payload. Local SQLite keeps the existing audit schema; the new dimensions are available in structured logs. The shared GA4 `client_id` makes unique-user counts unsuitable as a count of distinct MCP consumers. Presence of the new dimensions in production reporting remains unverified. [Telemetry definitions and settings](PHASE_2.md)
