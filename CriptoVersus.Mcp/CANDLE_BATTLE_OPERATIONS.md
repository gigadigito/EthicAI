# Candle Battles MCP operations

Phase 4.5 adds two read-only routes to the API and two feature-gated MCP tools. The public summary reads the arcade score and coverage. Confirmed round details require a personal wallet or developer token. Both switches default to false.

## Protected configuration

| Component | Environment variable | Purpose |
| --- | --- | --- |
| API | `CandleBattle__InternalRead__Enabled` | Enable the internal read. Default false. |
| API | `CandleBattle__InternalRead__InternalApiKey` | Dedicated secret sent only as `X-Candle-Battle-Read-Key`. |
| API | `CandleBattle__InternalRead__AllowedPeerAddresses__0` | Exact MCP socket peer seen by the API. Number further entries for allowed replicas. |
| MCP | `MCP_CANDLE_BATTLE_ENABLED` | Register both tools. Default false. |
| MCP | `MCP_CANDLE_BATTLE_INTERNAL_KEY` | The same dedicated secret. |
| MCP | `CRIPTO_VERSUS_API_BASE_URL` | Existing internal API origin. |

Generate a random 32-byte key through the protected runtime secret store. Use a different credential from the MCP administrative token, Whale Ocean, Arena Pressure, Futures Multiverse and Worker ingestion credentials. Keep it out of shell history, URLs, diagnostics and GA4. The personal bearer token terminates in MCP.

## Backup, publish and verify

1. Record API and MCP image digests and back up protected configuration via the existing stack workflows. Take a consistent SQLite backup using the WAL-safe procedure in [the MCP deployment checklist](DEPLOY_CHECKLIST.md). Candle Battle reads introduce no schema changes.
2. Publish the API first, then MCP, with their corresponding switches false. Recreate only the targeted service in its existing stack. Verify health, that both private routes return 404 when disabled, and that discovery omits the Candle Battle tools.
3. Verify the existing Nginx public-edge deny policy covers the entire `/internal/candle-battle` namespace. Apply the policy to normalized paths case-insensitively and verify it also blocks duplicated slashes and encoded segments. Include a normalized-prefix or equivalent check before proxying to the API. A deployment with an uncovered public path must remain disabled until the edge rule is approved and verified. No proxy, port, Docker network or firewall changes are part of this implementation.
4. Determine the API-observed MCP socket peer over the existing private network. Set its exact address, enable the API flag and recreate only the API. Recheck the address each time the MCP container is recreated. Start with staging and a disposable key.
5. Probe both `GET /internal/candle-battle/matches/{matchId}/summary` and `GET /internal/candle-battle/matches/{matchId}/rounds?offset=0&limit=1` from the allowed peer. Expect 401 with omitted or invalid credentials and 200 with the valid key and a known match. Inspect only status and headers for the credential probes. Expect `Cache-Control: private, no-store`, 404 for an absent match and 400 for invalid pagination.
6. Probe the public edge and any already reachable API listener from a disallowed peer. Try mixed case, doubled slashes and encoded segments such as `/internal//%63andle-battle/matches/{matchId}/summary`. Also send forwarding headers claiming an allowed transport address. The edge must deny the requests. A disallowed peer reaching the application must receive 404 even with the correct disposable staging key. Check both routes and record the blocking layer.
7. Enable the MCP flag and recreate only MCP. Recheck the peer address and rerun internal probes. With all features and public access enabled, verify six anonymous and twelve personal-token tools, PT/EN portal and `llms.txt`. Call each tool with a personal token and confirm that anonymous requests can only call the summary. Check EN/PT/ZH links, live and completed results, incomplete coverage and pagination. Check SQLite audit and GA4 attribution by tool name and compare CPU, RSS, API p95, PostgreSQL reads and cache hits with the baseline.

## Data, historical coverage and resource limits

- The Worker writes `candle_battles_round` and `candle_battles_state`. `CandleBattlesRoundService` uses closed paired Binance candles and `CandleBattlesResolver` selects the larger percentage return with strength as a tie-breaker. The regular window covers up to eighteen 5-minute candles (90 minutes), anchored to the exchange interval and capped by an earlier match end.
- The arcade replay uses persisted candles. The Phaser pending/finale/resuming phases and configurable 20-second wait are presentation state. The API reports durable feed status and a snapshot clock. Round wins award arcade points. The separate authoritative Candle Battle scorer uses a three-candle-win advantage threshold and persists dominance goals in `MatchScoreEvent`. Those events belong to the main match. Money Flow has its own bounded SignalR batches and optional retained history, and is outside the round score.
- The query uses match and state key lookups and the existing `candle_battles_round` primary key `("MatchId", "OpenTimeUtc")` for an ordered range with an 18-row limit. The API admits at most two concurrent Candle Battle reads. Both MCP caches use existing singleflight and upstream concurrency/timeout. Caps are 4 KiB for summary and 16 KiB for history. Every page for the same match reuses the same bounded history cache entry.
- Use `EXPLAIN (ANALYZE, BUFFERS)` in staging for a full match with the actual predicate `"MatchId" = $1 AND "OpenTimeUtc" >= $2 AND "OpenTimeUtc" <= $3 ORDER BY "OpenTimeUtc" LIMIT 18`. Use representative table size when assessing index choice. Record rows, reads and execution time, and compare cached and uncached load before activation.
- Missing rounds are omitted. Their absence can produce partial or unavailable coverage and prevents a final winner. No current ticker observations are used for historical matches. The existing Web feed remains public for the arcade and replay. The personal-token restriction applies to disclosure through MCP.

## Rollback

Disable `MCP_CANDLE_BATTLE_ENABLED` and recreate MCP, or restore the backed-up MCP image with its flag false. Preserve SQLite. Disable `CandleBattle__InternalRead__Enabled` and recreate the API, or restore its previous image. Verify private 404, removal from discovery and the public-edge deny policy. There is no migration, Worker release or Web release for this phase.
