# Futures Multiverse — production readiness runbook

This runbook prepares the existing CriptoVersus Web, API, Worker and PostgreSQL deployment. It does not define or authorize a production deployment and does not replace the external production compose/systemd topology, which is not stored in this repository.

## Architecture and capacity

The data path is `Binance -> FuturesMultiverseWorker -> PostgreSQL -> internal API -> Dashboard SignalR invalidation -> Blazor Server Web`. Only the Worker runs simulations. The API is read-only and never calls Binance or the simulator. Defaults are 10,000 universes, a 90-minute horizon, 1-minute candles and a 1,440-minute history.

The Worker processes matches sequentially, reuses a per-cycle candle cache by symbol, limits matches/outcomes per cycle, cancels a cycle after 45 seconds and cannot overlap cycles within one process. PostgreSQL advisory locks and unique constraints protect multi-replica persistence. This is deliberately conservative for a 4 GB VPS. Do not raise `MaxMatchesPerCycle`, `TotalUniverses` or the historical window until observing resident memory, CPU and the main match-cycle latency in homologation.

## Required configuration

Set the following through the existing protected environment/configuration mechanism. Never commit their values.

```text
FuturesMultiverse__Enabled=false
FuturesMultiverse__InternalApiKey=<same high-entropy value on Web and API only>
FuturesMultiverse__TotalUniverses=10000
FuturesMultiverse__HorizonMinutes=90
FuturesMultiverse__HistoricalWindowMinutes=1440
FuturesMultiverse__CandleIntervalMinutes=1
FuturesMultiverse__RefreshIntervalSeconds=60
FuturesMultiverse__CycleTimeoutSeconds=45
FuturesMultiverse__MaxMatchesPerCycle=50
FuturesMultiverse__MaxOutcomesPerCycle=25
FuturesMultiverse__RetentionDays=30
FuturesMultiverse__RetentionBatchSize=500
```

Keep `FuturesMultiverse__Enabled=false` through migration and smoke checks. Turn it on in API, Worker and Web only after all three releases are healthy. `FuturesMultiverse__Preview__Enabled` has no effect outside Development; `/dev/futures-multiverse-preview` is rejected with 404 before component rendering.

## Build and publication artifacts

Run from the repository root:

```powershell
npm ci --prefix CriptoVersus
npm run ts:build --prefix CriptoVersus
dotnet test "CriptoVersus.Worker.Tests/CriptoVersus.Worker.Tests.csproj" --filter "FullyQualifiedName~FuturesMultiverse"
dotnet test "CriptoVersus.API.Tests/CriptoVersus.API.Tests.csproj" --filter "FullyQualifiedName~FuturesMultiverse"
dotnet test "EthicAI.test/EthicAI.test.csproj" --filter "FullyQualifiedName~FuturesMultiverse"
dotnet build "EthicAI.sln" -c Release
dotnet publish "CriptoVersus/CriptoVersus.Web.csproj" -c Release -o ".codex-artifacts-local/publish/web" --no-build
dotnet publish "CriptoVersus.API/CriptoVersus.API.csproj" -c Release -o ".codex-artifacts-local/publish/api" --no-build
dotnet publish "CriptoVersus.Worker/CriptoVersus.Worker.csproj" -c Release -o ".codex-artifacts-local/publish/worker" --no-build
docker build -f Dockerfile -t criptoversus-api:release-candidate .
```

The root Dockerfile remains the existing API image mechanism. Web and Worker production service definitions are external to this repository; deploy the publish directories with those existing services. Do not invent a parallel compose stack.

## PostgreSQL homologation gate

API and Worker currently run EF migrations at startup. In homologation, start exactly one migration-owning process first with the feature disabled. Verify migrations `20261201120000_AddFuturesMultiversePersistence` and `20261201220000_AddFuturesMultiverseChartPayload`, table/index creation, the nullable `tx_chart_payload jsonb` column on `futures_multiverse_forecast`, the unique key, both immutable-update triggers and advisory-lock behavior. Legacy rows created before `20261201220000_AddFuturesMultiverseChartPayload` keep `tx_chart_payload = NULL` without rewriting history, and the public page degrades cleanly with a localized chart-unavailability notice while displaying probabilities, the 100-dot grid, and metrics. Run concurrent Worker instances only to prove that one forecast is persisted for the same match/as-of instant. Measure lock waits with the existing PostgreSQL observability tooling. Production migration remains forbidden without explicit authorization and a database backup/restore point.

## Health and smoke checks

1. Web `/healthz` returns 200.
2. API process is healthy through its existing service/container probe and can query PostgreSQL.
3. Worker logs `cycle_completed` within the configured timeout and the main Worker heartbeat remains current.
4. Direct API calls without `X-Futures-Multiverse-Key` return 401; valid server-to-server calls return 200 or a read-only 404.
5. `/dev/futures-multiverse-preview` returns 404 under `Production`, even if its flag is true.
6. Official routes follow `/{culture}/tv/futures-multiverso/{matchId}/{slug}` for all nine cultures.
7. SignalR `dashboard_changed` causes the Web page to refresh, with polling as recovery.

## Metrics to capture in homologation

Capture before/after baselines for Worker RSS, process CPU, cycle duration, main match-cycle duration, Candle Battle confirmation delay, Binance request count by symbol, forecast/outcome rows per day and database bytes per row/table/index. The automated simulator benchmark reports elapsed time and managed allocations, but VPS RSS/CPU and real PostgreSQL storage numbers must be measured on the target-like host; they are not safely inferable from unit tests.

## Rollout and rollback

Roll out in this order: database migrations (`20261201120000_AddFuturesMultiversePersistence` and expand-only `20261201220000_AddFuturesMultiverseChartPayload`, feature off), API, Worker, Web, smoke tests, then enable API/Worker/Web. Roll back immediately by setting `FuturesMultiverse__Enabled=false` on all three processes and restarting them through the existing deployment supervisor. This preserves forecasts for audit and leaves every other modality untouched. If binary rollback is needed, restore the previous Web/API/Worker artifacts. Do not run the migration `Down` in production during ordinary rollback; the additive tables/columns are harmless while disabled and dropping them destroys audit data.

## Known limits

- A real PostgreSQL homologation target and the external VPS service definitions are not present in this repository, so database lock/load validation and exact service restart commands must be executed by the operator in that environment.
- API/Worker startup migration ownership is shared by existing architecture; coordinate startup to avoid migration contention.
- The feature shares Worker CPU, PostgreSQL and Binance quotas. Keep the conservative defaults on a 4 GB VPS and disable the feature if existing modality latency regresses.
