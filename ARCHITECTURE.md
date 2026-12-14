# CriptoVersus Architecture

## Purpose

This document is the architecture reference for the CriptoVersus repository. It is intended for maintainers, new contributors, code-review tools, and AI coding agents.

The document describes the architecture observed in the source code. It does not expose or depend on production secrets. When this document conflicts with executable code, project manifests and source code are the source of truth, and this document should be updated in the same change.

## Scope

The active and related projects are:

- `CriptoVersus`: current Blazor Web frontend (`CriptoVersus.Web`).
- `CriptoVersus.API`: ASP.NET Core API and SignalR server.
- `CriptoVersus.Worker`: market, scoring, settlement, and retention worker.
- `CriptoVersus.Mcp`: read-only Node.js/TypeScript MCP server.
- `Businnes`: business layer, compiled as `BLL`.
- `DAL`: EF Core entities, mappings, migrations, and PostgreSQL context.
- `DTOs`: shared transport and presentation contracts.
- `CriptoVersus.API.Tests`: API-focused tests; currently outside `EthicAI.sln`.
- `CriptoVersus.Worker.Tests`: worker, scoring, and retention tests.
- `CriptoVersus.Tests.Integration`: opt-in black-box financial tests against a running API.
- `EthicAI.test`: mixed tests for current Web, API, BLL, and DAL behavior.
- `EthicAI`: legacy Blazor application that still builds as part of the solution.
- `docs`: operational SQL documentation.
- `solana`: ancillary Anchor/Rust program and scripts, outside the .NET solution.

## High-Level Architecture

### Arena Pressure match lifecycle

The Worker owns match completion. Its `CriptoVersusWorker:MatchDurationMinutes` option defaults to 90 minutes; `Worker.GetMatchDuration()` enforces a positive value. The API's match DTO exposes `ScheduledEndTimeUtc` as `StartTime` plus that configured duration. This is a projected deadline, whereas `EndTime` is the persisted effective UTC completion or cancellation instant. The Web countdown uses the projection and refreshes its display locally each second; existing dashboard events and the five-second recovery refresh fetch authoritative status and pressure. The DEV sandbox supplies the same host component with a simulated match and clock, without API access. Official `WinnerTeamId`, scores, status, and `EndTime` are used for the final presentation; gauge pressure never decides the winner.

```mermaid
flowchart LR
    Browser[Browser]
    Wallet[Solana wallet extension]
    Web[CriptoVersus.Web<br/>Blazor Interactive Server]
    Api[CriptoVersus.API<br/>REST + SignalR]
    Worker[CriptoVersus.Worker]
    Bll[BLL / Businnes]
    Dal[DAL / EF Core]
    Dtos[DTOs]
    Pg[(PostgreSQL)]
    McpClient[MCP client]
    Mcp[CriptoVersus.Mcp]
    Sqlite[(SQLite)]
    Market[Binance / market providers]
    External[DexScreener / Turnstile / AI / Solana RPC]
    Legacy[EthicAI legacy Web]

    Browser <-->|HTTPS + Blazor circuit| Web
    Browser <-->|Wallet provider API| Wallet
    Browser -->|Solana JSON-RPC when enabled| External

    Web -->|HTTP JSON + bearer| Api
    Web <-->|SignalR client| Api
    Web --> Dtos
    Web -->|limited policy/options usage| Bll

    Api --> Bll
    Api --> Dal
    Api --> Dtos
    Api -->|EF Core / Npgsql| Pg
    Api -->|HTTPS / JSON-RPC| External

    Worker --> Bll
    Worker --> Dal
    Worker --> Dtos
    Worker -->|EF Core / Npgsql| Pg
    Worker -->|dashboard notify + audio resolve| Api
    Worker -->|HTTPS| Market
    Bll -->|Arena Sentiment| Market

    Bll --> Dal
    Bll --> Dtos
    Dal -->|Npgsql| Pg

    McpClient -->|MCP Streamable HTTP| Mcp
    Mcp -->|public and protected internal HTTP GET| Api
    Mcp -->|better-sqlite3| Sqlite
    Mcp -.->|optional GA4 Measurement Protocol| Ga4[Google Analytics 4]
    Browser -->|MCP portal| Mcp
    Browser -.->|MCP portal analytics after consent| Ga4

    Legacy --> Bll
    Legacy --> Dal
    Legacy -->|EF Core / Npgsql| Pg
```

Important qualifications:

- The browser normally talks to the API through the Blazor Server process, not as a browser-side SPA.
- The active SignalR client is `DashboardHubClient` in the Web server process. SignalR events reach the browser through the Blazor circuit.
- API and Worker both access PostgreSQL directly. Their main integration contract is the shared schema, not only HTTP.
- The Web project has a direct build reference to DAL, but no direct DAL usage was found in current Web source.
- MCP is a solution folder, not an MSBuild project. It has an independent npm build.

## Solution and Build Dependencies

The root solution is `EthicAI.sln`.

```mermaid
flowchart TD
    DTOs[DTOs]
    DAL[DAL]
    BLL[BLL / Businnes]
    Web[CriptoVersus.Web]
    API[CriptoVersus.API]
    Worker[CriptoVersus.Worker]
    Legacy[EthicAI]
    Unit[EthicAI.test]
    WorkerTests[CriptoVersus.Worker.Tests]
    Integration[CriptoVersus.Tests.Integration]
    ApiTests[CriptoVersus.API.Tests<br/>outside solution]

    BLL --> DAL
    BLL --> DTOs
    Web --> BLL
    Web --> DAL
    Web --> DTOs
    API --> BLL
    API --> DAL
    API --> DTOs
    Worker --> BLL
    Worker --> DAL
    Worker --> DTOs
    Legacy --> BLL
    Legacy --> DAL

    Unit --> BLL
    Unit --> Web
    Unit --> API
    Unit --> DAL
    Unit --> DTOs
    WorkerTests --> Worker
    WorkerTests --> API
    WorkerTests --> DAL
    WorkerTests --> DTOs
    Integration --> DTOs
    ApiTests --> API
    ApiTests --> Web
    ApiTests --> DAL
    ApiTests --> DTOs
```

### Manifest Evidence

| Origin | Direct project references | Manifest |
|---|---|---|
| BLL | DAL, DTOs | `Businnes/BLL.csproj` |
| CriptoVersus.Web | BLL, DAL, DTOs | `CriptoVersus/CriptoVersus.Web.csproj` |
| CriptoVersus.API | BLL, DAL, DTOs | `CriptoVersus.API/CriptoVersus.API.csproj` |
| CriptoVersus.Worker | BLL, DAL, DTOs | `CriptoVersus.Worker/CriptoVersus.Worker.csproj` |
| EthicAI | BLL, DAL | `EthicAI/EthicAI.csproj` |
| EthicAI.test | BLL, Web, API, DAL, DTOs | `EthicAI.test/EthicAI.test.csproj` |
| Worker.Tests | Worker, API, DAL, DTOs | `CriptoVersus.Worker.Tests/CriptoVersus.Worker.Tests.csproj` |
| Integration Tests | DTOs | `CriptoVersus.Tests.Integration/CriptoVersus.Tests.Integration.csproj` |
| API.Tests | API, Web, DAL, DTOs | `CriptoVersus.API.Tests/CriptoVersus.API.Tests.csproj` |
| MCP | npm dependencies only | `CriptoVersus.Mcp/package.json` |

`DAL` has no project reference to `DTOs`. This direction is intentionally absent.

## Project Responsibilities

MatchDetail renders the live header timer in the browser from the same UTC start and scheduled end used by the Web server. The browser stops its display timer at the deadline or on DOM removal. The Web circuit coalesces SignalR and connected-only recovery polls into fresh reads by match ID, with a slower cadence after the deadline. Match detail API responses are marked no-store. MatchDetail uses the authoritative status to render the result and stop refreshing. The Worker owns match completion.

### CriptoVersus.Web

Primary files:

- `CriptoVersus/Program.cs`
- `CriptoVersus/Components`
- `CriptoVersus/Services/CriptoVersusApiClient.cs`
- `CriptoVersus/Services/DashboardHubClient.cs`
- `CriptoVersus/wwwroot/js`

Responsibilities:

- Public match, statistics, ranking, token, roadmap, FAQ, and risk pages.
- Static SSR landing page (`CriptoVersus/Components/Pages/Internet/LandingPage.razor` at `/landing` and `/{culture}/landing`): `App.razor` conditionally omits `@rendermode InteractiveServer`, `blazor.web.js`, and arena-only global assets (Solana, ECharts, GSAP, Bootstrap CSS/Icons) when `RouteLocalizationService.IsLandingPath` matches, letting `gatewayFlow.js` and `landingScroll.js` auto-initialize on the initial HTML without waiting for a SignalR circuit.
- TV and broadcast presentation.
- Wallet, position, dashboard, and administration pages.
- Localized routes and content for the cultures registered in `CriptoVersus/Services/SupportedLanguageCatalog.cs` (en-US, pt-BR, zh-CN, es-ES, fr-FR, de-DE, it-IT, ja-JP, hi-IN).
- SEO, canonical URLs, sitemaps, redirects, and social images.
- Futurebol experimental 3D frontend.
- Whale Ocean 3D market-flow visualization, an independent presentation module for match routes.
- Development-only Match preview at `/dev/match-preview`, explicitly gated by `MatchPreview:Enabled`. It reuses `MatchDetail` through a scoped in-memory deterministic data source; it does not call the API, Worker, PostgreSQL or SignalR and is rejected outside Development.
- Arena Pressure video capture reuses the public historical replay at `/{culture}/tv/pressure/{matchId}/{slug}?mode=videoCapture&speed=4`. The Web host loads real score events and metric snapshots through the existing API client and exposes a restricted browser control contract (`window.__arenaPressureCapture`) only in capture mode, supporting both the initial 4× preview (`start()`) and deterministic segmented seek + dynamic replay speeds (`seek()`, `prepareSegment()`, `start({ startSeconds, speed, videoStartSeconds })`). Development permits the local workflow; every other environment is disabled by default and requires `ArenaPressureCapture:Enabled`, a configured access key, and the `X-Arena-Capture-Key` request header, compared in constant time. The authorization result from the initial HTTP request is persisted across prerender and the Interactive Server circuit; only that authorized capture state suppresses canonical slug redirects, so the technical `/match` capture URL never causes a second navigation that would lose the header. Public routes retain localized canonical redirects (`MatchRouteRedirectResolver` for `/tv/pressure/{id}/{slug}` and `/{culture}/tv/pressure/{id}/{slug}`, bypassing authorized capture) and dynamic status-aware SEO metadata (`MatchExperienceSeo.ArenaPressure`, emitting `WebPage` + `SportsEvent` JSON-LD and sitemap/hreflang parity across all 9 cultures via `MainLayout` + `BasicSeoHead`). `CriptoVersus/tools/arena-pressure/capture-video.mjs` drives the local contract. `capture-browserless.mjs` streams the fixed ten-second, 1280×720 VP8 4× preview from Browserless v1 `/screencast`, and `capture-full-match.mjs` + `capture-planner.mjs` probe finished match metadata via Browserless `/function`, compute dynamic speed (`historicalDuration / targetVideoDuration`), capture sequential seeked segments within Browserless session limits, normalize per-segment frames/timestamps, and assemble a single `+faststart` H.264 MP4 with resume support via `capture-media.mjs`. Artifacts remain under the Git-ignored `.codex-artifacts-local` directory. Neither tool has publication integration.
- HTTP client facade for the API.
- Candle Battle video capture uses the protected technical route
  `/{culture}/tv/candle-battle/{matchId}/match?mode=videoCapture`. It renders a
  dedicated 1280×720 cinematic broadcast composition (`candle-battles-video-capture.css`,
  omitting replay chrome, asset cards, the blocking result modal, and unpersisted
  Money Flow indicators while keeping the compact match header, full 1280×480
  `Phaser.CANVAS` arena, and bottom Territory Control bar). It replays only
  persisted, validated five-minute rounds and exposes the versioned
  `window.__candleBattleCapture` contract (`v2`, including `prepareSegment`, `stepTo`,
  and `start`) without changing LIVE, TV, interactive replay, or social capture
  behavior. `candle-battle-planner.mjs` enforces the unified 120-second timeline
  (0–100 s accelerated match history at `historicalDuration / 100`, e.g. 54× for
  90-minute matches, followed by 100–120 s for KO, celebration, and settled final pose).
  The orchestrator (`capture-full-candle-battle.mjs`) captures sequential segments
  using deterministic frame stepping (`CBFR` JPEG bundles via Browserless `/function`
  + CDP `Page.captureScreenshot`, with automatic fallback to `/screencast`), reuses
  `capture-media.mjs` for FFmpeg encoding/concatenation/validation without altering
  Arena Pressure, persists an atomic resumable manifest, and outputs an exact-frame
  3600-frame H.264 MP4 while reporting actual unique `realCaptureFps`. Publication
  jobs and idempotency state remain separate.
- Candle Battle — Arcade Turbo (`arcade_turbo`) is an independent second video
  format preserved separately from `replay_cinematic`. It captures
  `/{culture}/tv/candle-battle/{matchId}/match?mode=arcadeTurboCapture` under the
  same `ArenaPressureCaptureAccess` header guard using a dedicated full normal-game
  accelerated HUD (`CandleBattleVideoCapture.razor` + `CandleBattlesHost.razor` +
  `candle-battles-arcade-turbo.css`, completely decoupled from
  `candle-battles-video-capture.css` and `candle-battles--video-capture`), while
  leaving `?mode=videoCapture` (`replay_cinematic`) untouched. It loads
  authoritative official rounds (`FirstRequiredOpen..RequiredWindowClose`,
  excluding pre-start partial intervals) from
  `GET /api/social/candle-battle-arcade-turbo/{matchId}?includeRounds=true`
  and historical quote-backed Money Flow from
  `GET /api/matches/{matchId}/candle-battles/money-flow` (enforcing `>= 75%`
  coverage ratio, `>= 12` covered rounds across all 3 timeline thirds, and
  `>= 20` quote batches without fabricating events), separates logical match
  state, compressed historical clock, and deterministic visual/animated clock
  (`CandleRenderer` `deterministicFrames` + forming candles + side-lane Angels/Demons),
  masters a mandatory 3-layer AAC soundtrack (`music`, `combat`, `money_flow`) via
  `arcade-turbo-audio-engine.mjs`, and enforces 6 independent fail-closed gates
  (`CV_CAPTURE_VALID`, `CV_AUDIO_VALID`, `CV_COLLECTORS_VALID`,
  `CV_HISTORICAL_COVERAGE_VALID`, `CV_OFFICIAL_MATCH_VALID`, `CV_PUBLISH_READY`)
  across `arcade-turbo-planner.mjs`, `arcade-turbo-browserless-function.mjs`,
  `capture-candle-battle-arcade-turbo.mjs`, and `candle-battle-arcade-turbo-publish.sh`.
  A Development-only calibration sandbox lives at
  `/dev/candle-battle-arcade-turbo-preview` (404 outside Development).
- Server-side SignalR client for dashboard invalidation events.

The application is an Interactive Server Blazor application. Component C# runs on the Web server. Browser-side JavaScript is used for wallet providers, media, charts, audio, TV effects, and Futurebol.

Culture resolution is owned by `CriptoVersus/Services/AppCultureService.cs` and uses this priority:

1. Explicit culture segment in the request path.
2. Persisted user preference (`cv_culture` cookie, mirrored from `localStorage` by `wwwroot/js/culturePreference.mjs`).
3. Browser language (`Accept-Language` on the server, `navigator.languages` in the browser module).
4. Approximate region from the infrastructure-provided `CF-IPCountry` header (Cloudflare). No GPS and no external geolocation API are used.
5. `en-US`.

`Program.cs` pins `CultureInfo.DefaultThreadCurrentCulture`/`DefaultThreadCurrentUICulture` to `en-US` so interactive Blazor rendering can never inherit the host OS culture. Components must resolve culture from the route or `AppCultureService`, never from `CultureInfo.CurrentUICulture`. Culture-selection redirects are temporary (302) because they depend on the visitor; canonical slug corrections stay permanent (301).

### CriptoVersus.API

Primary files:

- `CriptoVersus.API/Program.cs`
- `CriptoVersus.API/Controllers`
- `CriptoVersus.API/Hubs/DashboardHub.cs`
- `CriptoVersus.API/Service`

Responsibilities:

- Wallet-signature login and JWT issuance.
- Matches, bets, positions, wallet actions, settlement views, and administration.
- Dashboard, Worker status, statistics, tokenomics, TV, social, and audio APIs.
- Community match creation and captcha validation.
- SignalR dashboard hub.
- PostgreSQL access and startup migrations.
- External integrations such as DexScreener, Turnstile, AI narration, Solana verification/transfers, and image sources.
- Authenticated, read-only Arena Pressure daily ranking at `GET /api/arena-pressure/rankings/today`. It selects only officially completed matches by effective `EndTime` within the `America/Sao_Paulo` calendar day, batch-loads persisted metric snapshots and score events, and scores movement, sustained reversals, and a cached Binance Spot 24h Top Gainers snapshot. Binance failure produces an explicitly partial normalized score. No browser rendering or video capture is invoked. The repository currently has no durable video-generation ledger, so the contract reports duplicate control as unavailable instead of claiming idempotency.

The fallback authorization policy requires authentication unless an endpoint explicitly allows anonymous access.

### CriptoVersus.Worker

Primary files:

- `CriptoVersus.Worker/Program.cs`
- `CriptoVersus.Worker/Worker.cs`
- `CriptoVersus.Worker/DataRetentionService.cs`
- `CriptoVersus.Worker/DataRetentionWorker.cs`

Responsibilities:

- Load market snapshots.
- Maintain current currency and price data.
- Normalize, create, start, cancel, and complete matches.
- Persist metric snapshots.
- Execute scoring rules, Candle Battle, and Arena Pressure.
- Persist score events with deduplication.
- Settle bets and persistent positions.
- Maintain pending and ongoing match pools.
- Update Worker heartbeat and health state.
- Notify the API after state changes.
- Request procedural audio resolution from the API.
- Aggregate and delete old metric data.
- Optionally ingest Binance Spot `@aggTrade` market-flow data in a separate, feature-flagged hosted service. The Worker deduplicates aggregate-trade identities before its bounded 250 ms aggregation windows. Each window transports real per-trade Whale Ocean creature counts (BUY/SELL and Small/Medium/Large/Shark/Whale) alongside quote-denominated volumes (`TakerBuyQuote`, `TakerSellQuote`, `NetQuote`), base quantities, `WindowEndUtc`, and OHLC prices persisted on `whale_ocean_activity_batch` (additive migration `20261129120000_AddMoneyFlowQuotePersistence`, indexed by `(MatchId, EventTimeUtc)`) without affecting authoritative match scoring, settlement, or lifecycle rules.
- `DataRetentionService` also enforces bounded retention of completed-match `whale_ocean_activity_batch` rows (`DataRetention:MoneyFlowBatchRetentionDays`, default 14 days, respecting `DryRun`).

The Worker is not called by the API to perform a cycle. It runs independently as hosted services. The general worker cycle keeps its existing cadence for match, scoring, settlement, and retention stages. Candle Battle confirmation runs in the dedicated `CandleBattlesWorker` hosted service, using the shared `CandleBattlesRoundService`. It makes a first confirmation attempt at each UTC candle boundary plus the exchange confirmation grace (1.5 seconds), with a five-second default recovery interval (`CriptoVersusWorker:CandleBattlesIntervalSeconds`, bounded to 1–60 seconds). After a transaction commits a new round, the dedicated worker publishes the existing `dashboard_changed` invalidation through `CriptoVersusWorker:DashboardNotifyUrl`; the Web one-second request remains recovery for missed notifications. The service logs exchange server time, candle close, confirmation eligibility, persistence and publication timestamps. This isolates five-minute candle-result delivery from unrelated cycle latency without creating a second financial clock or changing scoring ownership.

#### Optional Market Flow ingestion

`CriptoVersus.Worker/MarketFlow` is a non-authoritative Binance Spot `@aggTrade` pipeline. When `CandleBattles:MoneyFlow:Enabled` is true, one Worker instance derives the subscription set from every ongoing match in PostgreSQL, merges any explicitly configured supplemental symbols, and opens one combined-stream connection for the bounded normalized set. It refreshes the active set at `SubscriptionRefreshSeconds` (15 seconds by default) and reconnects only when that set changes; per-symbol batch sequences remain monotonic across those reconnects and are seeded from a wall-clock watermark so a Worker process restart also yields higher sequences than any prior session, keeping the API's source/symbol deduplication from dropping a restarted or reconnected stream as duplicates. It validates aggregate trades, deduplicates `(symbol, aggregateTradeId)`, bounds the input buffer, marks batches partial after a detected gap or overflow, and aggregates non-empty 250 ms event-time windows. Release is based on a monotonic processing clock, so Binance/local wall-clock skew cannot delay realtime delivery; original event timestamps and local receive/publish diagnostics remain separate.

When both `CandleBattles:MoneyFlow:Enabled` and `TransportEnabled` are true, the bounded HTTP sink sends compact snapshot batches to `POST /internal/market-flow/batches`, authenticated with `X-Money-Flow-Worker-Key` and deduplicated by source/symbol/sequence. The API refreshes an in-memory active-match registry on a controlled interval, resolves one symbol to many ongoing matches, and publishes the dedicated `money_flow_batch` event only to `candle-battles-moneyflow:{matchId}` groups. On a successful group join, the API first sends the bounded in-memory catch-up retained for `ReplayWindowMinutes`; duplicates remain harmless because sequence deduplication is preserved. The Web `DashboardHubClient` rejoins groups after reconnect and `CandleBattlesHost` forwards the payload to the bounded, presentation-only `money-flow` JavaScript buffer without rerendering Blazor or changing official candles.

The same bounded `money_flow_batch` SignalR contract is consumed by the independent Web route `/[culture]/tv/whale-ocean/{matchId}/{slug}`. `WhaleOceanPage` loads the official match and price snapshot through `CriptoVersusApiClient`, subscribes through `DashboardHubClient`, and forwards only the received batches to the Babylon.js renderer. It does not open a Binance connection, write match data, or participate in scoring. Replay catch-up is marked with `IsReplay` in the client DTO so the renderer can display historical context without generating new live whale/shark alerts. The `WhaleOceanRuntime` owns the fixed front-facing camera and applies the approved `whale-ocean-reference-v1` geometry profile to both DEV calibration and LIVE; `createOceanEnvironment` consumes the camera for post-processing and material uniforms but does not overwrite it. The renderer uses Babylon `SpriteManager` atlas pools for small, medium and large fish, sharks and whales. The 4×3 RGBA atlas bounds are precomputed once into `sprites/manifest.json`; the browser only consumes those metrics and scales the full sprite cell so each species renders a target visible body length in CSS pixels (45–65 px small fish, 70–95 px medium, 100–135 px large, 145–185 px shark, 190–240 px whale on a ~1400 px scene), converted to world units through the live camera projection; transparent margins cannot shrink the animal or trigger a main-thread pixel scan. Every entity is assigned to one of five invisible proportional corridors (surface, high, central, deep and bottom) at spawn time by projected screen occupancy in its territory. Species retain soft depth preferences (small fish farther away, large fish/sharks intermediate, whales near), but no species owns a corridor; when shark or whale highlights are absent their lower-band reserves relax so normal fish use the full ocean. Vertical positions and band boundaries are recalculated from the actual canvas viewport on resize, while the existing horizontal territory paths remain unchanged. Spawn selection and frame-time separation use Babylon projection and projected sprite/label bounds in CSS pixels, including across depth planes; short pending queues retain blocked event actors and compatible micro-flow is aggregated without changing market data. Volume labels are fixed-size (15 CSS px) screen-space chips projected from each animal's world position onto a dedicated label layer, prioritized by event/flow/species/notional and capped per viewport before collision resolution against sprites and other labels. Entity ceilings adapt to viewport area and quality while preserving financial windows, and explicit `BOOTSTRAP_PENDING`/`LIVE`/`PAUSED`/`REPLAY` presentation states are preserved. The Blazor component disposes its Babylon scene, engine, observers and SignalR subscription. In Development only, the page adds a read-only per-territory/per-aggressor panel that reports the client-received 30-second lots, origin, target population and visible sprite count; it does not mutate renderer density. The Development-only `/dev/whale-ocean-diagnostics` route renders either all ten atlas variants or a deterministic showcase with aggregated flow actors, a shark and a whale, without API, Worker or SignalR input.

The same Whale Ocean route exposes an optional `?calibration=1` panel only when the Web host is running in Development and `WhaleOcean:Calibration:Enabled` is true. The panel calls the existing `WhaleOceanRuntime` instance: its camera controls, projected world/screen geometry, territory/path overrides, guide overlay, localStorage version `cv:whale-ocean-calibration:v2`, and `TEST-*` actors never create a second Babylon scene or touch SignalR, API, scoring, settlement, or financial state. Test actors reuse the runtime sprite creation, depth bands, transit paths and completion/despawn handling; their adjustable speed is presentation-only. Production ignores the calibration panel and does not expose calibration controls because the server-side environment/configuration gate is false.

The active Whale Ocean catalog contains ten atlas species (sardine through whale) in lima and ciano variants. Normal aggregated Money Flow parcels are classified against a symbol-local baseline across the first eight species, with a small hysteresis band; shark and whale sprites remain reserved for extraordinary detector events. The renderer uses one shared visual budget (24 animals on desktop, 12 on mobile, as ceilings without mandatory filling), at most two large animals per territory (counting school fish, transient flow actors and events together), a 14/7 territory occupancy budget, and a 30-second rolling window. The budget includes school fish, transient flow actors, and event actors; small lots are aggregated into symbol/direction parcels, an empty school remains empty, and schools keep headroom so transit animals and large events can still enter. The 20 combinations are available in the Development sprite diagnostic scene. The HUD territory cards display the base-asset coin logo through the existing `api/icons/binance/{symbol}` proxy with a text-initials fallback, and a presentation-only dashed territory divider (a `pointer-events: none` overlay positioned from the real canvas bounds on resize) visually splits the two territories without affecting fish or actors. Visual regression coverage runs through Playwright (`npm run test:whale-ocean:visual`), which asserts projected body sizes, the five depth-band assignments, label legibility, the animal caps and complete buy/sell traversals on desktop and mobile, the divider centering on the canvas area at 1920×1080, 3440×1440 and mobile viewports across resizes, and the coin logos inside the territory cards, and captures screenshots and videos into `tmp/whale-ocean-visual-results`.

The shared service key is supplied only through configuration/environment (`CandleBattles__MoneyFlow__WorkerApiKey`); no key is stored in repository settings.

On the Web side, the optional Phaser-only `MoneyFlowController` is created only when the Web process has `Enabled`, `TransportEnabled`, and `VisualEffectsEnabled` set. It reads the bounded buffer through the same immutable runtime module used by `CandleBattlesHost`. Its four panel counters are a presentation ledger keyed by match, UTC five-minute round window, side and **taker-flow polarity** (`buy`/`sell`): they accumulate non-negative quote-volume values in `TakerBuyQuote` and `TakerSellQuote`, not event counts and not price-motion effects. A missing or unparseable taker field is unavailable data and never a measured zero; partial batches are accumulated as observed volume and marked with an approximate display indicator. The server-anchored live clock changes that identity at a candle boundary, resets only the transient round display, and rejects delayed events whose event time belongs to another interval. Buy and sell streams are ingested independently, including when both are present in the same batch. Each stream keeps pending quote volume until a bounded visual parcel is emitted, so sprite suppression cannot change the counters and one parcel cannot claim the same volume twice. Parcel scale uses a per-symbol/per-polarity exponentially smoothed baseline with a log-relative intensity mapped to four categories (`small`, `medium`, `large`, `very-large`); the compact text label preserves the detected quote asset (`USDT`, `USDC`, `BTC`, and supported quote suffixes) and follows the pooled bag text object through flight, collection, carrying, and removal. Bags and terminal effects render from the `money-flow-effects` atlas (`bag-fall`, `bag-squash`, `bag-burn`, `positive-coins`, `negative-arrows`, `infernal-pit` frames, nearest-neighbour sampled) inside a dynamic fighter-relative region owned by `buildMoneyFlowAnchors`; emission spread, landing points and collector reach scale with the fighter sprite and clamp to the arena half and fixed HUD margins. A negative bag stays available after landing and only burns at the demon portal or at expiry, so the collection handoff (`AVAILABLE`/`RESERVED`/`COLLECTING`/`CARRIED`/`REMOVED`) is never consumed by its own effects. When the separately disabled-by-default `CollectorsEnabled` flag is set, `CollectorController` may reserve already emitted positive or negative bags and `CollectorRenderer` animates their visual handoff to angel or demon sprites. Collector concurrency is bounded by `CollectorQuality` (`Low`, `Medium`, or `High`), and a missing optional atlas falls back to the original procedural Money Flow. These collectors never emit money, receive market batches, or mutate the financial state. Money Flow and its collectors never run in historical replay or social capture and never change official OHLC, score, or match state.

The Worker deployment topology and API backplane are external to this repository; no replica coordinator or SignalR backplane is present. The flags must remain disabled unless deployment has designated exactly one ingesting Worker instance and single/multi-instance routing has been validated. Active match symbols come from the existing shared PostgreSQL match state; `Symbols` remains an optional supplemental list and `MaxSymbols` remains the hard safety bound. When the combined set exceeds `MaxSymbols`, explicitly configured symbols are reserved first and ongoing-match symbols then fill the remaining budget in a stable ordinal order, so the same symbols are selected on every refresh and no match ordering can silently drop a symbol; a warning lists the deliberately unscribed symbols. A transient symbol-refresh failure retains the current Binance subscription. The pipeline remains in-memory and does not write database records, replay trades, or affect scoring/settlement.

### BLL / Businnes

Primary areas:

- `GameRules`: match lifecycle decisions.
- `NFTFutebol`: match service, scoring engine, and Candle Battle.
- `ArenaSentiment`: public market pressure and Arena Pressure scoring.
- `Blockchain`: off-chain, hybrid, and full-on-chain fund abstractions.
- `Positions`: persistent position orchestration.
- Legacy services for users, posts, pre-sale, GitHub, Binance, and Solana.

The physical directory name `Businnes` is misspelled. The logical project and assembly are named `BLL`.

### DAL

Primary files:

- `DAL/EthicAIDbContext.cs`
- `DAL/EthicAIDbContextFactory.cs`
- `DAL/MigrationConnectionResolver.cs`
- `DAL/NftFutebol`
- `DAL/Migrations`

Responsibilities:

- EF Core context and entity mappings.
- PostgreSQL migrations.
- Design-time connection resolution and update guard for `dotnet ef` (see `docs/ef-migrations.md`).
- Match, team, currency, bet, scoring, snapshot, ledger, position, social, audio, narration, and Worker status entities.
- Legacy user, post, category, and pre-sale entities.
- Runtime schema helpers for scoring state.

DAL currently exposes the EF context and entities directly to API, Worker, BLL, and legacy EthicAI code. It is not a repository abstraction.

### DTOs

Responsibilities:

- Shared request, response, presentation, and event contracts.
- Match, scoring, wallet, position, dashboard, Worker, statistics, social, token, TV, community match, and audio models.
- Shared text and procedural audio utilities.

DTOs should remain infrastructure-independent.

### CriptoVersus.Mcp

Primary files:

- `CriptoVersus.Mcp/src/index.ts` (bootstrap only; app wiring lives in `src/app.ts`)
- `CriptoVersus.Mcp/src/http/criptoversusClient.ts` and `src/http/ttlCache.ts`
- `CriptoVersus.Mcp/src/auth`
- `CriptoVersus.Mcp/src/db`
- `CriptoVersus.Mcp/src/tools`
- `CriptoVersus.Mcp/src/mcp` (per-request server factory and instrumented tool registration)
- `CriptoVersus.Mcp/src/audit` (structured audit log, bot classification, retention)
- `CriptoVersus.Mcp/src/audit/ga4.ts` (optional export of allowlisted audit events via HTTPS)
- `CriptoVersus.Mcp/src/routes/webRoutes.ts` and `src/public` (portal, agent guide and public discovery documents)
- `CriptoVersus.Mcp/src/utils/logger.ts`, `src/utils/rateLimit.ts` (zero-dependency logging and limiting)

Responsibilities:

- Expose read-only public CriptoVersus tools through MCP Streamable HTTP.
- Authenticate users through locally verified Solana wallet signatures.
- Create and revoke MCP tokens.
- Store challenges, sessions, token hashes, daily usage counters, and audit events in SQLite.
- Consume public API endpoints through HTTP GET.
- Enforce per-credential daily tool quotas and per-IP/per-credential/global rate limits (429 + Retry-After).
- Cache upstream API responses in memory (TTL per data category, bounded size, single-flight).
- Emit structured JSON logs to stdout and classify callers (discovery crawlers, indexers, scanners, generic MCP clients, authenticated clients) without ever using User-Agent for authorization.

All four tools map to verified public API endpoints: `get_live_matches` → `GET /api/matches?status=Ongoing`, `get_hot_matches` → `GET /api/social/hot-matches`, `get_match_stats` → `GET /api/matches/{id}` + `GET /api/matches/{id}/score-events` (summarized), `get_rankings` → `GET /api/stats/teams` (category `teams` only). The `get_rankings` contract changed: `type` accepts only `teams`; `assets`/`agents` are rejected with an explicit message because no backing endpoint exists. Public match URLs are built in `src/publicUrls.ts`, mirroring the Web route rules in `CriptoVersus/Services/RouteLocalizationService.cs` and `MatchSlugHelper.cs`. MCP tests run with the Node built-in test runner (`npm test`, `CriptoVersus.Mcp/test`).

### Test Projects

- `EthicAI.test`: mixed unit tests for BLL, API, Web services, SEO, routes, TV, wallet, and Arena Sentiment.
- `CriptoVersus.API.Tests`: API and Web utility tests; not included in `EthicAI.sln`.
- `CriptoVersus.Worker.Tests`: Worker, scoring, Candle Battle, endpoint, and retention tests.
- `CriptoVersus.Tests.Integration`: opt-in black-box financial tests against a running API.
- Frontend npm tests: Futurebol and TV/audio/chart modules.

### EthicAI Legacy Application

`EthicAI/EthicAI.csproj` is a legacy Blazor Server application. It directly uses BLL, DAL, PostgreSQL, and historical blog/pre-sale functionality. It remains in `EthicAI.sln` and applies migrations at startup, but it is not the current CriptoVersus frontend.

## Web, API, and Worker Flow

There is no synchronous `API -> Worker` command path. The actual flow is a combination of HTTP and a shared database.

```mermaid
sequenceDiagram
    participant Browser
    participant Web as CriptoVersus.Web
    participant API as CriptoVersus.API
    participant DB as PostgreSQL
    participant Worker as CriptoVersus.Worker
    participant Market as Binance

    Browser->>Web: Blazor interaction
    Web->>API: HTTP JSON request
    API->>DB: Query or command through EF Core
    DB-->>API: Data
    API-->>Web: DTO JSON
    Web-->>Browser: Blazor render update

    loop Worker cycle
        Worker->>Market: Load ticker and kline data
        Market-->>Worker: Market JSON
        Worker->>DB: Snapshots, match state, scoring, settlement, heartbeat
        Worker->>API: POST dashboard notification
        Worker->>API: POST audio resolve when enabled
    end

    loop Optional Money Flow transport
        Worker->>API: POST /internal/market-flow/batches (bounded, keyed)
        API->>API: Resolve symbol to active match groups
        API-->>Web: SignalR money_flow_batch per match group
        Web-->>Browser: Bounded JavaScript buffer (visual-only)
    end
```

The API reads Worker state from PostgreSQL. It does not query the Worker process directly.

## SignalR Flow

```mermaid
sequenceDiagram
    participant Worker
    participant DB as PostgreSQL
    participant API
    participant Hub as DashboardHub
    participant Web as DashboardHubClient
    participant Browser

    Worker->>DB: Persist state change
    Worker->>API: POST /api/dashboard/notify
    API->>Hub: Send dashboard_changed
    Hub-->>Web: SignalR event
    Web-->>Browser: Blazor circuit update

    DB-->>API: PostgreSQL NOTIFY cripto_change
    API->>Hub: Send dashboard_changed
    Hub-->>Web: SignalR event
```

Notes:

- `DashboardHubClient` runs in the Web server process.
- The active general event contract is the string `dashboard_changed`; Money Flow uses the separate `money_flow_batch` event and per-match groups.
- Money Flow group membership is validated against ongoing matches by `MoneyFlowMatchRegistry`; the internal Worker endpoint fails closed without its configured service key.
- A legacy JavaScript hub client exists but is not the active path.
- Multi-instance API deployment would require a SignalR backplane or managed SignalR service.

## PostgreSQL Flow

```mermaid
flowchart TD
    API[CriptoVersus.API]
    Worker[CriptoVersus.Worker]
    BLL[BLL services]
    Legacy[EthicAI legacy]
    Context[EthicAIDbContext]
    Schema[MatchScoreStateSchema and Worker DDL]
    DB[(PostgreSQL)]
    Listener[PostgresChangeListener]
    Hub[DashboardHub]

    API --> Context
    Worker --> Context
    BLL --> Context
    Legacy --> Context
    Context --> DB
    API -->|Database.Migrate| DB
    Worker -->|Database.Migrate| DB
    Legacy -->|Database.Migrate| DB
    API --> Schema
    Worker --> Schema
    Schema --> DB
    DB -->|LISTEN / NOTIFY| Listener
    Listener --> Hub
```

The shared schema is a strong runtime contract. API and Worker must be deployed with compatible entity and migration versions.

EF Core design-time tooling (`dotnet ef`) does not use runtime configuration. `DAL/EthicAIDbContextFactory.cs` resolves the connection through `DAL/MigrationConnectionResolver.cs` with priority `CRIPTOVERSUS_MIGRATION_CONNECTION`, `ConnectionStrings__Default`, then `ConnectionStrings:Default` in appsettings files, and fails clearly when none is set. There is no hardcoded credential fallback. Read-only commands (`migrations list`, `migrations script`) run against any target; `database update` against a non-local target requires `CRIPTOVERSUS_MIGRATION_ALLOW_UPDATE=true`. Operational procedure: `docs/ef-migrations.md`.

## Futurebol Flow

Futurebol is the official 3D field renderer for fixed Match TV and rotating Broadcast. The `/lab/futurebol` route remains its diagnostic laboratory.

```mermaid
flowchart TD
    Lab[FuturebolLab.razor]
    TvPages[TvMatchPage + TvPage/Broadcast]
    MatchDetail[MatchDetail]
    InvestmentModal[MatchInvestmentModal<br/>shared investment UI + flow]
    Stage[TvStage]
    TvField[TvFuturebolField]
    Adapter[FuturebolMatchAdapter]
    Options[FuturebolOptions]
    APIClient[CriptoVersusApiClient]
    MatchApi[Match + score-events endpoints]
    Bootstrap[futurebol-bootstrap.ts/js]
    Engine[futurebol-engine.ts]
    State[futurebol-match-state.ts<br/>official score authority + local cinematics]
    AI[futurebol-player-ai.ts<br/>contextual deterministic decisions]
    Ball[futurebol-ball-controller.ts<br/>kinematic ball simulation]
    Rules[futurebol-match-rules.ts<br/>goals, boundaries, restarts]
    Official[Futurebol official match state]
    MarketFactory[market source factory]
    Mock[Mock market source]
    ApiSource[API market source]
    BabylonLoader[futurebol-babylon-loader.ts]
    Babylon[Babylon.js local runtime]
    Renderer[renderer + camera + players]
    Arena[futurebol-arena.ts<br/>static stadium visuals]
    GLB[futurebol-humanoid.glb]

    Lab --> Options
    Lab --> APIClient
    TvPages --> Stage
    Stage -->|left/right investment callback| TvPages
    TvPages --> InvestmentModal
    MatchDetail --> InvestmentModal
    Stage --> TvField
    Lab --> Adapter
    TvField --> Adapter
    APIClient --> MatchApi
    MatchApi -->|score, status, time, score events| Official
    Official --> Adapter
    Lab -->|JS module import| Bootstrap
    TvField -->|JS module import| Bootstrap
    Bootstrap --> Engine
    Engine --> State
    State --> AI
    State --> Ball
    State --> Rules
    Engine --> MarketFactory
    MarketFactory --> Mock
    MarketFactory --> ApiSource
    Adapter -->|market snapshots| ApiSource
    Adapter -->|initial + polled official state| Engine
    Engine --> BabylonLoader
    BabylonLoader --> Babylon
    Engine --> Renderer
    Renderer --> Arena
    Renderer --> GLB
```

Source locations:

- Blazor host: `CriptoVersus/Components/Pages/Futurebol`.
- Official TV host: `CriptoVersus/Components/Pages/Internet/TvFuturebolField.razor` through `TvStage`.
- Shared Partida/TV investment overlay: `CriptoVersus/Components/Pages/Internet/MatchInvestmentModal.razor`.
- Shared DTO-to-presentation boundary: `CriptoVersus/Services/FuturebolMatchAdapter.cs`.
- TypeScript source: `CriptoVersus/wwwroot/js/futurebol`.
- Compiled output: `CriptoVersus/wwwroot/js/dist/futurebol`.
- Babylon vendor files: `CriptoVersus/wwwroot/js/futurebol/vendor`.
- Player model: `CriptoVersus/wwwroot/assets/futurebol/players/futurebol-humanoid.glb`.

The TypeScript source is authoritative. Files under `wwwroot/js/dist` are generated output. Futurebol supports deterministic mock data and API-fed match snapshots.

`FuturebolArena` owns only the static stadium presentation used by Lab, Match, and Broadcast: open stepped stands, thin-instanced individual seat backs and stylized spectators, concourses, framed tunnels, advertising boards, shell ribs, roof trusses, decorative scoreboards, and thin-instanced emissive floodlight bulbs. Repeated structural boxes are merged by shared material, thin instances keep the repeated seating/crowd/light geometry inexpensive, static transforms and materials are frozen, and secondary detail groups are disabled in Low quality. Because these browser modules are emitted as nested native ESM files rather than a fingerprinted bundle, the bootstrap, engine, renderer, and arena import chain carries the same release query token so an updated arena cannot be hidden by a stale transitive module cache. The arena adds no dynamic lights, physics bodies, gameplay state, textures, or camera behavior.

`FuturebolLedAdvertising` is a separate dynamic presentation module owned by the renderer. Its fixed emissive boards mount on the near canopy: the existing canopy occludes ground-level advertising from the broadcast camera. It consumes the renderer's home/away market assets and borrows the player logo canvases without owning or fetching them. Existing engine snapshot callbacks also populate a per-instance cache of at most 16 symbols, expiring five minutes after receipt, so rotating Broadcast can advertise previously observed coins. There is no new market/news request and no invented-price fallback. Textures upload only on staggered five-second rotations; fades change texture intensity. Quality controls board count and resolution, and renderer disposal releases board meshes/materials/textures and the cache. Short phrases use the document language (pt/en/zh); optional headlines remain an input seam, not a news integration. See `docs/futurebol-led-advertising.md` for geometry and validation limits.

`FuturebolMatchState` remains the gameplay coordinator and official/local score boundary. Player movement uses base positions, role zones, tactical intents, arrival steering, and separation inside that state. Contextual possession decisions and pass-target scoring are isolated in `FuturebolPlayerAI`; ball acceleration, rolling drag, bounce, and player/goal-frame collisions are isolated in `FuturebolBallController`; field-boundary, goal, and restart classification are isolated in `FuturebolMatchRules`. These modules are deterministic and do not own or modify player visuals. The Babylon renderer continues to consume positions and animation state without becoming authoritative for match rules.

In API mode, `MatchDto`, `TvHotMatchDto`, snapshots, and `MatchScoreEventDto` events are mapped by `FuturebolMatchAdapter` into a dedicated browser presentation contract. Both the Lab and TV host use that adapter. Official score and clock are authoritative. Local plays remain cinematic, cannot increment the official score, and are forced to visual saves unless a new deduplicated official score event requests a goal cinematic. Initial/reloaded events establish a baseline and are not replayed.

Team logo identity still comes from the match/API icon URL. `FuturebolTeamLogoUrl` maps the official icon route to the Web same-origin `/futurebol/team-logo/{symbol}` transport, which proxies the API image bytes so Babylon can safely upload them to a WebGL texture even when the API and Web origins differ. This transport does not maintain a symbol-to-logo table or become a second logo authority.

The TV host updates an existing `FuturebolEngine` for the same match and calls its match reconfiguration path during Broadcast rotation. A canvas retains one Babylon engine, scene, render loop, and loaded humanoid asset for its lifetime; match changes reset official/simulation state and replace team symbols/logo textures without rebuilding the scene. Container resize uses `ResizeObserver`. The existing TV polling remains the transport; Futurebol does not add a scoring or persistence path and does not subscribe to a dedicated SignalR event.

Investment from TV is an overlay interaction, not a route transition. `TvStage` emits a left/right callback to `TvMatchPage` or `TvPage`; those page hosts open the same `MatchInvestmentModal` used by `MatchDetail`. The modal owns the existing wallet-balance guard, on-chain preparation, authenticated bet request, and amount validation. It is rendered as a sibling of `TvStage`, so opening or closing it does not dispose the Futurebol canvas, Babylon engine, replay state, or audio. The `/partida/...#match-investment` fragment remains a separate external deep-link path handled by `MatchDetail`.

## Candle Battle Flow

Candle Battle has two related but separate implementations: authoritative scoring in BLL/Worker and presentation in Web.

```mermaid
flowchart LR
    Market[Binance data]
    Worker[Worker cycle]
    Snapshots[(MatchMetricSnapshot)]
    Service[CandleBattleScoringService]
    State[(MatchScoreState)]
    Events[(MatchScoreEvent)]
    API[CriptoVersus.API]
    Web[TvCandleBattle.razor]
    V2[CandleBattleV2.razor]
    Adapter[CandleBattleV2StateAdapter]
    JS[Legacy/auxiliary tvCandleBattle*.mjs]

    Market --> Worker
    Worker --> Snapshots
    Snapshots --> Service
    Service --> State
    Service --> Events
    State --> API
    Events --> API
    API -->|DTO JSON| Web
    API -->|match + snapshots + score events| Adapter
    Adapter -->|official/display score + animation queue| V2
    JS -. not verified as active integration .-> Web
```

Authoritative score path:

1. Worker persists paired metric snapshots.
2. `BLL.NFTFutebol.CandleBattleScoringService` evaluates candle dominance.
3. The service updates score state and produces deduplicated score events.
4. API exposes match, snapshot, and score event DTOs.

Presentation path:

1. Web receives price points and match data.
2. `Services/CandleBattleChartModelBuilder` pairs both assets by the exact snapshot timestamp, derives observed OHLC intervals from consecutive persisted prices, and normalizes every OHLC value against the first paired price for its asset.
3. The builder calculates one shared Y domain from the minimum normalized low and maximum normalized high across both assets.
4. `Components/Shared/TvCandleBattle.razor` renders both candle series in one responsive SVG, using a small horizontal offset inside each shared time slot and an integrated per-candle winner band.
5. The component continues to own presentation-only score, momentum, streak, and tactical UI. Authoritative score remains in BLL/Worker.

`MatchDetail` and `TvStageTelemetryStack` use the same `RenderBattleChart()`, model, shared domain, geometry builder, and internal CSS. The logical SVG height is fixed; CSS scales the viewport without a JavaScript resize callback or geometry cache. TV layout rules must size only the outer container: `tv-candle-battle__body` is an SVG candle rectangle, not a layout wrapper, and assigning CSS height to it overrides its financial open/close geometry. Tactical-panel visibility affects only the surrounding layout.

`MatchMetricSnapshot` currently persists only `LastPrice`, not exchange OHLC. The presentation therefore uses the actual consecutive observed prices as open/close and their observed extrema as high/low; it does not fabricate wick values. Adding exchange-interval OHLC later requires an explicit DTO/schema/Worker contract expansion and does not belong to the authoritative scoring rule by default.

The isolated V2 route `/{culture}/candle/{matchId}/{slug}` hosts `CandleBattleV2`. It bootstraps block piles directly from the official `MatchDto` score, records the existing `MatchScoreEventId` values without replaying them, and then orders new persisted `CANDLE_BATTLE_DOMINANCE` events by `EventSequence` in `CandleBattleV2StateAdapter`. Other rule events are never presented as candle battles; any authoritative score difference is reconciled without inventing an animation. SignalR `dashboard_changed` is only an invalidation signal; V2 refetches match, event, and snapshot DTOs, while periodic polling covers missed notifications. Returning from a background tab performs an immediate non-animated reconciliation. DOM/CSS phases render the candle collision and square-block drop, but cannot create or persist score.

V2 obtains prices and forming-candle input from `MatchMetricSnapshotDto`, logos from `CoinSocialProfile` (with the existing Binance icon transport as fallback), and registered colors from the same profile. A deterministic symbol-derived color is used only when no profile color exists. The original `TvCandleBattle` remains unchanged and active in TV presentation.

The Web visualization must not be treated as the authoritative scoring engine. The `tvCandleBattleEngine.mjs`, `tvCandleBattleHud.mjs`, and `tvCandleBattleMarkers.mjs` modules exist, but no active import path was verified for the current Razor implementation.


### Candle Battles arcade (independent 5M competition)

For matches completed at least a day ago, a confirmed history validation failure or invalid Spot symbol can suspend automatic round recovery for one day. The existing Candle Battles state row stores the suspension and recheck timestamp. Public readers project that status as market-unavailable. The Worker keeps the durable cursor and original round window for rechecks.

The additive arcade route is /{culture}/tv/candle/{matchId}/{slug}, with an API-free demo at /{culture}/games/candle-battles/demo. Existing TV and V2 routes remain available. CandleBattlesHost uses the existing DashboardHubClient invalidation and server-side CriptoVersusApiClient, then sends a dedicated DTO feed to the local Phaser 3.90.0 engine. There is no browser market connection or new Web-to-DAL access.

The dedicated `CandleBattlesWorker` uses an isolated scope and runs `CandleBattlesRoundService` independently of the general worker cycle. It obtains actual exchange OHLCV through BinanceKlineClient. That client also owns the existing volume-window kline transport. Both closed 5M intervals and twenty contiguous prior candles are validated against exchange server time. CandleBattlesResolver compares `((Close - Open) / Open) * 100` for the official arcade winner; the separately versioned 45/25/20/10 strength formula remains the explicit tie-breaker. The resolver never writes the financial match score, dominance state, ledger or settlement records.

Migration 20261015000000_AddCandleBattlesArcade adds candle_battles_round and candle_battles_state. Worker is the sole writer. A (MatchId, OpenTimeUtc) primary key plus per-match transaction advisory lock makes round insertion and durable cursor advancement atomic. API and Worker retain their existing migration-startup ownership. GET /api/matches/{matchId}/candle-battles exposes paginated immutable rounds, forming OHLCV, provisional strength, arcade score and failure/staleness status; for rounds written with a pre-return rule version, the API normalizes the projected winner from stored OHLC without mutating the immutable row. Replay and reconnection reconstruct points and territory only from these rounds.

The arcade match window uses the exchange five-minute interval containing Match.StartTime and at most eighteen consecutive closed intervals. The Worker caps processing at that eighteenth close and at an earlier Match.EndTime, requires paired confirmed candles, and marks the arcade state complete after the Match is terminal and its eligible intervals have been processed. If confirmed market data is still missing fifteen minutes after the final eligible close, the Worker marks the arcade feed incomplete and stops revisiting that match; it does not invent a round. The feed includes Match start/end timestamps, server response time and the expected round count. The Phaser replay advances a virtual clock from Match.StartTime; LIVE aligns its browser clock to the API response time and only animates persisted confirmed rounds. Both display the same match and candle timers, while scores and territory come only from confirmed stored rounds. The renderer uses the durable feed status to distinguish a finished result from incomplete history. The arcade score remains separate from the official Match.ScoreA/ScoreB and settlement winner.

The TypeScript renderer draws financial body/wicks and keeps the OHLC geometry separate from real, alpha-trimmed fighter action sprites. The atlas registers team and OHLC-direction variants for RUN, PUNCH, BREAK and RECOVER; uniform sprite scaling preserves artwork proportions while candle body size remains financial. A snapshot for an active battle is immutable while the independent heartbeat receives the next candle. Audio, resize and browser listeners are instance-owned and disposed. The build emits versioned local Phaser and native ESM modules; generated JS is not hand-edited. User-supplied source art stays outside wwwroot, and visual-test fixtures are excluded from publication. See docs/candle-battles.md for formula parameters, schema ownership, asset preparation and verification limits.

`character-behavior-controller.ts` is the presentation-only secondary behavior layer. It reuses the eight audited `fighter-*-neutral-run-*` frames for occasional walk-forward/walk-backward, approach, retreat and return-to-base motion. Pressure is sampled from the existing market heartbeat and strength values, with hysteresis, cooldowns, normalized arena bounds and a minimum fighter separation; no API call, score, OHLC value or Money Flow event is changed. The same simulation clock and seed drive movement and independent 3–7 second blink windows, so replay, pause, seeking and match changes reset without orphaned timers or unseeded randomness. `CandleRenderer` gives combat plans, round results and finishers priority over locomotion and performs an opaque pixel replacement for the eyes during compatible blink poses, suppressing it during incompatible poses. The preparation layer must not reset an active locomotion montage. Reduced-motion mode disables decorative displacement and blinking. Phaser is configured with smoothing disabled and the canvas uses pixelated sampling; the original atlases remain untouched, and the procedural base halo around the OHLC body is not rendered.

The generated Web bundle and the host-side Money Flow buffer import are one immutable runtime unit: `CandleBattlesHost` must import the exact same revision (`20261129a`) for `game.<revision>.js` and `money-flow.<revision>.js`. The Money Flow buffer is a module singleton consumed by `MoneyFlowController`; loading different revisions creates isolated buffers and makes server-forwarded batches invisible to the renderer and collectors even when both modules load successfully. For `arcade_turbo` (`arcadeTurboCapture` / `arcadeTurboPreview`), `arcade-turbo-money-flow.ts` (`HistoricalMoneyFlowStream`) and `arcade-turbo-audio.ts` (`ArcadeTurboAudioTimeline` + `ArcadeTurboWebAudioPreview`) drive deterministic collector lifecycles (per-side Angel/Demon concurrency caps and deterministic frame animation without Phaser sprite-clock drift) and record a globally deduplicated audio event timeline.

The arcade host now renders the market cards, one five-minute countdown, match clock, score, recent confirmed rounds, territory grid, and final result as localized HTML around the Phaser canvas. `game.ts` projects its existing LIVE server-time anchor or Replay virtual clock into that DOM; the five-minute countdown follows the server or virtual market clock, exposes the exact close as `00:00`, and enters a neutral pending presentation when confirmation is delayed; it never generates a score itself. LIVE has a presentation-only Round Finale Freeze with `pending`, `finale` and `resuming` states: after the close, it holds the closed candle and `00:00`, suspends normal attacks, applies the official result immediately when it arrives, and keeps that state until the existing finale animation completes. The freeze wait has a bounded configurable timeout (`CandleBattles:FinaleFreezeTimeoutMs`, default 20 seconds); a late result after timeout is reconciled into immutable history without replaying an obsolete collision. The financial `MarketHeartbeat`, OHLC, score, territory, labels and Money Flow accounting continue to use the authoritative timeline; only presentation parcels are suppressed during the freeze and the current live window is restored on resume. This also handles the eighteenth and final eligible round without fabricating a nineteenth round. The additive `ConfirmedAtTime` field on `CandleBattlesRoundDto` exposes the Worker persistence instant for opt-in browser diagnostics only. With `CandleBattles:Diagnostics:Enabled`, the client logs bounded transition/resolution/freeze timing records with UTC and monotonic timestamps; the temporary LIVE runtime marker `[CANDLE-FREEZE] VERSION=diagnostic-v1` confirms that the cache-busted bundle actually executed. It does not log per frame. Phaser remains responsible for the stadium, OHLC geometry, sprite combat, audio, and comic dialogue. The DOM territory grid is reconstructed from the same immutable rounds and score used by the engine.


`candle-battles/dialogue.ts` owns the local, nine-language comic dialogue catalog and deterministic selection by match, round and idle slot. `game.ts` advances one two-line conversation on the existing presentation clock, including Replay speed and pause, and interrupts it at combat. The HTML bubble tracks the Phaser sprite anchor through the fitted canvas and stays separate from scoring, market data, and the persisted round timeline. Final winner, loser and draw lines use the same presentation layer.

### Candle Battles closing cinematic

`wwwroot/js/candle-battles/model.ts` owns `FinaleStateMachine` and
`resolveFinalePose`. The closing timeline is presentation-only and separate from
`BattleStateMachine`: it never reads or writes score, candles, territory,
`BattleClock`, `MarketHeartbeat` or `candle_battles_round`, so the authoritative
arcade result cannot drift. The ordered phases are `MATCH_FINISHED`,
`FINISHER_CHARGE`, `FINISHER_ATTACK`, `KNOCKOUT`, `VICTORY_CELEBRATION` and
`SOCIAL_FINAL_POSE`; the first five total 8000 ms (`FINALE_TOTAL_MS`) and
`SOCIAL_FINAL_POSE` holds and keeps animating. `FinaleStateMachine.settle` walks
the remaining phases without wall-clock time, which is what the social poster and
`seekRound` use so a captured frame never depends on timing.

`resolveFinalePose` always returns an `animation`/`holdFrame` pair that exists in
`modular.png` (`idle`, `run`, `punch`, `break`, `recover`), so the whole
cinematic is visible before `candle-finishers.png` is produced. The optional
preferred sequence is returned only when the second atlas is loaded. Winner and
loser poses are independent roles: the winner keeps a continuous celebration and
the loser an animated defeat, driven by `CandleRenderer` intensities rather than
by a binary final-state flag. `modular.png` and `modular.json` are not modified.

`game.ts` loads `candle-finishers.png`/`.json` optionally: a `loaderror` for that
key is ignored and selects the fallback, while every other asset failure still
rejects readiness. `renderer.ts` registers `finisher-{side}-{action}-{n}`
sequences and `overlay-*` decals (bandage, bruise, star) only when the atlas
provides the frames; `CandleRenderer.attachOverlay` degrades to a no-op
otherwise, so no generic artwork is ever substituted. Overlay anchors are
sprite-local offsets from the measured 200x200 cell (feet at y=197, head top in
[82,115], speech anchor at y=32) and follow the fighter's scale, tilt and
orientation flip. Orientation flipping still distinguishes the two characters:
the teams are separate illustrations, never mirrored copies.

  Social capture composition and announcement are ordered. `freezeForCapture`
  settles an in-flight cinematic first, then composes, and only emits
  `candle-battles-capture-frozen` after a rendered frame of the definitive
  composition; `host.dataset.finaleState` reports the phase and is
  `SOCIAL_FINAL_POSE` when the poster freezes. The existing capture contracts
  (`data-capture-frame`, `data-social-ready`, `candle-battles-finished`,
  `freezeForCapture`, `captureTarget` phase pinning) are unchanged.
  
  ### Candle Battles in-round combat animations
  
  `wwwroot/js/candle-battles/combat-animations.ts` owns the in-round and
  between-round fighter beats. Like the closing cinematic it is
  presentation-only: it receives the authoritative round winner as an input and
  never re-derives a result from pressure, sprite size or candle colour. The
  winner is always `Round.winner` as resolved by `CandleBattlesResolver`
  (`((Close - Open) / Open) * 100` with the strength tie-breaker), so a large red
  candle can never look like the winner because its body is bigger.
  
  The module exposes a pure state machine: `resolveCombatState` picks one of 19
  named beats, `alignToPhase` keeps the beat on the sequence the battle phase
  already owns, `CombatSequencer` enforces the priority ladder
  (`finisher > heavyHit > attack > guard > recover > personality > idle`) and
  `COMBAT_TRANSITIONS` names an explicit cancellation rule for every beat. A
  lower tier can never cut a critical beat short. `impactLevel` bands an impact
  as none/light/medium/heavy from real pressure, strength and hit data and
  returns `none` whenever an input is not finite, so the presentation stays
  neutral instead of inventing a level. `personalityFor` and `combatHash` are
  seeded and deterministic; the module contains no `Math.random`.
  
  `frameAt` and `transformAt` are pure functions of the simulation clock, which
  `game.ts` advances with the replay speed. Live play, replay, accelerated
  replay, seeking and paused playback therefore land on the same drawing and the
  same transform. `CandleRenderer.setCombatPlan` applies the beat; it is refused
  while a round-result beat or the closing cinematic is on screen, so those keep
  their frames untouched. `game.ts` publishes `dataset.combatLeft`,
  `dataset.combatRight` and `dataset.combatEvent` for inspection and tests.
  
  Beats reference only frames already present in `modular.png`, and impact
  particles use the `overlay-spark`/`-dust`/`-ring`/`-trail` frames that already
  ship in `candle-finishers.png` but were never registered. Those are arena VFX
  rather than body decals, so they keep their own registry (`IMPACT_FX_*`) and
  never join `OVERLAY_KINDS`. No animation is registered from identical frames:
  `tools/candle-battles/audit-frames.py` writes `frame-audit.json`, which the
  test suite checks against the shipped PNG hashes. See
  `docs/candle-battle-combat-animations.md` for the frame inventory, the beat
  table and the pending sprite specification.
  
## Candle Battle Social Flow

`CandleBattleSocialController` exposes `/api/social/candle-battle/highlight`,
`/highlights/candidates`, `/{matchId}`, and the `reserve`/`confirm`/`release`
publication actions. Public GETs are side-effect free; candidate diagnostics and
mutations use the existing `SocialAutomation` policy. The service reads only
persisted `candle_battles_round` and `candle_battles_state` records and uses
`CandleBattlesRoundProjection`, shared with `CandleBattlesController`, to normalize
legacy winners. Its arcade score is separate from `Match.ScoreA/ScoreB`.
Battles are eligible for publication when the Worker state is `finished` and
every confrontation due in the match's valid window is present, contiguous and
valid: the closed five-minute intervals fully contained in `[StartTime,
min(EndTime, scheduled eighteenth close)]`. The partial interval containing a
mid-interval `StartTime` begins before the match existed and is never required,
so such matches require 17 confrontations; matches starting on an interval
boundary require up to 18. `ExpectedConfrontations` reports that window-derived
count. Real gaps or inconsistent histories remain viewable but cannot
be reserved. Highlight weights and selection limits are configured under
`CandleBattleSocial`.

`SocialPublicationService` owns the existing `social_post_history` state machine.
Price Crossover, Candle Battle (`replay_cinematic`, category
`candle_battle_highlight`), and Candle Battle Arcade Turbo (`arcade_turbo`,
category `candle_battle_arcade_turbo`) use separate category/idempotency keys
(`{category}:{matchId}`) on `social_post_history`, allowing both video formats
to coexist independently for the same match without cross-blocking or extra
publication migrations.

`CandleBattlesController` exposes `GET /api/matches/{matchId}/candle-battles/money-flow`
(anonymous, cursor-paginated, bucketed inside 5-minute round boundaries without
crossing round borders, explicitly classifying legacy null-quote batches as
`legacy_rows_without_quotes` without inventing financial data).
`CandleBattleArcadeTurboController` exposes `/api/social/candle-battle-arcade-turbo/highlight`,
`candidates`, `{matchId}`, `reserve`, `confirm`, and `release` backed by
`CandleBattleArcadeTurboService` and `CandleBattleArcadeTurboPublicationService`
(staggered inactive n8n automation in `Itens de Solução/n8n/CriptoVersus_Candle_Battle_Arcade_Turbo_AUTO_6h_FIRECRAWL.json`
and isolated VPS script `candle-battle-arcade-turbo-publish.sh`).

## Candle Battle Broadcast Flow (automatic TV director)

`CandleBattleBroadcastSelectionService` selects the content a continuous TV
broadcast should show next, without touching match state, arcade rounds, scoring
rules or the social publication flow. `TvController` exposes the two read-only
endpoints consumed by the external RTMPS transmitter:

- `GET /api/tv/candle-battle/next` picks the content now: a LIVE battle when an
  eligible one exists, otherwise an integral replay, otherwise `available: false`.
  The optional `currentMatchId` keeps the current content selected while it is
  still airing, so a higher-scoring battle never interrupts an ongoing broadcast.
- `GET /api/tv/candle-battle/{matchId}/broadcast-status` reports real match end
  (`isFinished`), remaining time and `shouldSwitch` with its reason.

Content priority is `LIVE > REPLAY > waiting screen`. LIVE eligibility requires
`MatchStatus.Ongoing`, two valid non-stablecoin assets, arcade render data
(`candle_battles_state` or confirmed rounds) and at least
`MinimumLiveRemainingSeconds` left; a match whose real end already passed is never
returned as LIVE. Real end is terminal status, reached `EndTime` or the configured
`MatchDurationMinutes`, never the close of a five-minute candle. After the real
end the content stays selected for `FinalResultDisplaySeconds` so the victory
animation and final result remain visible.

LIVE interest is a deterministic 0-100 score computed by
`CandleBattleBroadcastInterest` from persisted arcade rounds only: score balance,
recent candle movement, lead alternations, recent round cadence, remaining time
and the shared `TvPopularSymbols` recognition catalog. Criteria without real data
have their weight redistributed instead of being invented. REPLAY interest
reuses `CandleBattleSocialService` (same weights and `selectionReasons`) while
ignoring `CanPost`, `AlreadyPublished` and reservation state, which are social
publication constraints and not broadcast constraints. Replay candidates must be
integral: validated rounds covering exactly the required confrontation sequence
and Worker state `finished`. `CandleBattleBroadcastSessionStore` holds the light
in-process state (current selection, serve start, replay display history and the
empty-result cache); `CandleBattleBroadcastOptions` (section
`CandleBattleBroadcast`) holds the policy knobs and clamps them to safe ranges.
The API mirrors the public TV route `/{culture}/tv/candle/{matchId}/{slug}`
(`TvCandleBattlePublicUrl`, same mirror pattern as `PriceCrossoverSocialPublicUrl`)
and never builds URLs from request headers.

Both endpoints are anonymous (`[AllowAnonymous]`) because the external
transmitter has no JWT; the API-wide fallback policy keeps every other route
authenticated. They return only public match data and are rate limited per IP
(`TvBroadcastRateLimiter` policy `tv-broadcast`, 120 requests/minute, `429` with
`Retry-After`), with bounded server-side scans and the empty-result cache above.
Unmatched routes still get challenged with `401` by the fallback policy, so the
endpoints only answer once this code is deployed to the API.

The transmitter polls `broadcast-status`, keeps FFmpeg/RTMPS running across
switches and only navigates when `shouldSwitch` is true; 5xx answers mean a
transient source failure and must not end the stream. Stream keys and credentials
never appear in this API, its configuration or its logs. See
`docs/candle-battle-broadcast.md` for the transmitter integration contract.

## Candle Battle Mock Mode (Development only)

The Web acquires Candle Battle presentation data through one abstraction,
`CriptoVersus.Web.Services.ICandleBattleDataSource`, with two members for the
existing contracts (`CandleBattlesFeedDto` and `CandleBattleSocialResponse`) plus
presentation capabilities (`UpdateInterval`, `UsesLiveNotifications`,
`GetLocalLogos`). `CandleBattlesHost` and `CandleBattleSocial` only know this
interface.

```text
Browser -> CandleBattlesHost/CandleBattleSocial -> ICandleBattleDataSource
    RealCandleBattleDataSource -> CriptoVersusApiClient -> CriptoVersus.API -> DAL
    MockCandleBattleDataSource -> CandleBattleScenarioCatalog (mock-data JSON)
```

The composition root in `CriptoVersus/Program.cs` selects the source once:
`CandleBattleMockOptions.IsAllowed` requires `CandleBattle:Mock:Enabled=true`
and the `Development` environment. Production always gets the real source even
when the flag is misconfigured, and `/dev/candle-battle/*` answers HTTP 404
outside Development. No request, query string or hub message can enable the
mock at runtime.

Mock data is deterministic: `mock-data/candle-battles/scenarios/*.json` hold raw
OHLCV series (20 history + 18 match candles per asset) and are compiled by
`CandleBattleScenarioCompiler` through `BLL.NFTFutebol.CandleBattlesResolver`,
so winners, strengths and scores always follow the production combat rules.
`CandleBattleScenarioGenerator` is the fixed-seed (closed-form, RNG-free)
regeneration recipe. Each scenario owns a unique fictional `MatchId` (910001+);
the mock serves only those ids, never persists anything, never calls HTTP or
SignalR, and returns `CanPost=false` with no publication state or public URL, so
n8n reservations and social publishing can never fire from simulated data.
Asset logos travel as data URIs (`GetLocalLogos`) so mock screens render without
the external icon proxy.

Replay simulation time is the engine's own `replayElapsed` clock, shared by
combat animation, five-minute countdown and round release. Dev-only engine
commands (`seek`, `step`, `end`, `replayRound`, `freeze`, `resume`) and the
`autoplay`/`captureTarget`/`localLogos` options are additive with unchanged
defaults; production controls never emit them. The shared `game.ts`/`renderer.ts`
remain the only renderer for real and fictional matches.

Dev routes `/dev/candle-battle`, `/dev/candle-battle/replay/{matchId}` and
`/dev/candle-battle/social/{matchId}` reuse the production components
(`CandleBattlesHost`, `CandleBattleSocial`, `CandleBattleSocialCapture`) and the
same compiled scenario per MatchId, so Arena, Replay and Social always agree.
`?captureRound=`/`?capturePhase=` pin the compact capture poster to one
confrontation/frame; capture readiness keeps the existing
`data-social-ready`/`data-capture-frame` contract and now announces only after a
fully rendered frame. See `docs/candle-battle-mock-mode.md` for usage.
Existing publication rows are locked during reserve, confirm and release on
relational databases. Candle Battle mutations require the current
`reservedAtUtc` value returned by reserve; `posted` also requires a verified
external post identifier or URL.
The public Blazor route `/{culture}/social/candle-battle/{matchId}` prerenders
metadata and historical summary, then reuses `CandleBattlesHost` and its Phaser
replay. A static summary is shown when replay data is unavailable. The page
exposes `#candle-battle-social-card[data-social-ready="true"]` after its assets
and, for completed battles, the replay finale are ready for capture. The
`data-replay-ready` flag distinguishes the completed animation from a static
fallback if Phaser fails or exceeds the 45-second deadline. The Web reads the API through
`CriptoVersusApiClient`; there is no new DAL dependency.

The same route accepts `?mode=socialCompact` (case-insensitive) to render only
the compact social capture block, `CandleBattleSocialCapture`
(`#candle-battle-social-capture`), instead of the full public page. The block is
a fixed 1200x675 (16:9) poster — `data-poster-size="1200x675"` — built from
three regions (80px header, 515px arena stage, 80px footer) and is the only
screenshot target for Binance Square-style images. The header carries the brand,
the Candle Battle badge, the pairs and the match status; the arena stage is the
Phaser arena plus two pinned comic speech bubbles (`data-cb-capture-bubble`),
one compact strip of round tiles (`data-cb-capture-rounds`, one tile per
`ExpectedConfrontations`: neon in asset A's colour when A won the round, neon in
B's colour when B won, grey for a draw, dark for a confrontation that has not
happened yet) and one score band (`RUNE 9 x 8 STRK`, winner tag when finished);
the footer carries the single state line (`Placar atual · Rodada 8 de 18` or
`Resultado final · RUNE venceu!`) plus the discreet brand and disclaimer. It
reuses the same `CandleBattleSocialResponse` data (including `Rounds` for the
tiles); only the presentation differs. The full page keeps rendering unchanged
without the query parameter.

The capture never plays the replay timeline. `GameEngine.mountCapturePoster`
applies the persisted history without cinematics (territory and score from
`TerritoryManager.apply`), poses the fighters on the last confirmed candles and
freezes immediately: `finish()` for completed battles (victory/defeat pose) or
the home stance for ongoing ones, waiting only for the async asset-logo textures
before freezing. `replayElapsed`/`replayIndex` stay at zero and no
intermediate state is ever shown; readiness fires roughly one second after the
arena mounts.

`CandleBattlesHost` has two render paths: the full operational game (toolbar,
audio, dashboard, technical panels, replay controls) and an arena-only path used
when `SocialCapture=true`, which renders just the arena canvas and a hidden
`socialFreeze` control — the operational chrome is not in the DOM at all. The
arena-only path passes `socialCapture` and `shell` to the Phaser engine, which
frames the poster (`frameCapturePoster`: camera zoom around the fighters, asset
logos on the floor) and freezes one deterministic frame through
`GameEngine.freezeForCapture`, pausing the sprite montages via
`CandleRenderer.freezePose` and emitting `candle-battles-capture-frozen`. Once
frozen the engine ignores further feeds so the captured frame cannot move.

The host passes `MatchId` at Phaser startup so the live arena, replay and video
capture select the same backdrop before rendering. `arena-backdrops.ts` owns the
rotations and the standing plane for each WebP. Add future rotations with a
new first eligible match ID and preserve the earlier entries. An unavailable
backdrop uses the original procedural arena. The Development mock sandbox can
preview any backdrop without resetting the fight.

The capture readiness contract is
`#candle-battle-social-capture[data-social-ready="true"]`, produced by
`watchCaptureReadiness` in `wwwroot/js/candleBattleSocial.mjs` after fonts,
images and the frozen frame are ready (`data-capture-frame="frozen"`,
`data-replay-ready`, `data-match-status` with the tokens
`finished`/`in_progress`/`unknown`). Capture automation must screenshot only
that element at exactly 1200x675 (not the full page) and must not capture when
`data-social-ready` is absent. The poster styling lives in the versioned global
stylesheet `/css/candle-battle-social-capture.css` (like
`candle-battles-dialogue.css`) instead of Blazor scoped CSS, so the published
bundle cache can never desynchronize the capture layout.

Asset versioning is part of the capture contract: the runtime publishes
immutable file names (`game.{revision}.js`, see `tools/candle-battles/
build-runtime.mjs`) and the stylesheet/module links carry `?v=` query versions
because production caches do not vary static assets by content. **Every
behavioral change to the engine, the poster stylesheet or
`candleBattleSocial.mjs` must bump those versions in the same change**
(`build-runtime.mjs` revision + the `CandleBattlesHost.razor` import + the
`?v=` values in `CandleBattleSocialCapture.razor` and `CandleBattleSocial.razor`);
republishing different content under a reused name serves stale replay or
unstyled markup from the CDN. The build must rewrite both `from './x.js'` and
side-effect `import './x.js'` specifiers with the cache-busting tag, otherwise
a module graph can load two instances of the same file and split registries
(this happened to the dialogue catalogs).

### Candle Battle dialogue engine

Battles and the social capture share `CandleBattleDialogueEngine`
(`wwwroot/js/candle-battles/dialogue-engine.ts`); the compatibility surface for
the host is `dialogue.ts` (`dialogueLines`, `finalLines`, `DialogueClock`).
Phrase data lives in `dialogue-catalog.ts` (types, families, personalities,
templates) and the `dialogue-phrases-*.ts` modules (stable-id catalogs:
pt 600 base + 150 conversations; en as fallback; es/fr/de/it/ja/zh/hi cores with
explicit per-exchange fallback to English — a dialogue never mixes languages).
Selection is local and event-driven: no HTTP, no per-frame work. Contextual
moments (`banter`, `roundWin`, `roundLoss`, `draw`, `leadChange`, `opening`,
`finale`, `result`) map to categories; templates (`{asset}`, `{opponent}`,
`{round}`, `{remainingRounds}`, `{scoreDifference}`, `{changePercent}`,
`{streak}`) render only when the underlying market data exists; personalities
are a stable hash of the asset symbol. Anti-repetition is per match (no exact
line repeats while alternatives exist, semantic-family cool-down, controlled
reuse of the least recent lines) and selection uses seeded, id-stable rolls.
`updateDialogue`/`finish` in `game.ts` and `fillCaptureDialogue` in
`wwwroot/js/candleBattleSocial.mjs` are the only callers; the capture picks
deterministically from `data-dialogue-context` so the same battle always
screenshots the same lines.

Finished-match lines are bound to characters by role, never by arena position.
`RESULT_ROLES` in `dialogue-catalog.ts` is the single source of truth for which
role each `result.*` phrase and `seq.*` conversation was authored for (for
sequences the role belongs to the first turn and turns alternate). The winner
side is resolved only from official match data in `resolveWinnerSide`
(`winnerSymbol` matched against the asset symbols, falling back to the explicit
winner side): the left/right sides are then bound through that result, so a
loser-led conversation such as `seq.042` always puts the defeat line on the
loser regardless of which asset is on the left. `captureExchange` derives the
exchange from `winnerSymbol`/`scoreA`/`scoreB` (the social capture sends
`winnerSymbol` in `data-dialogue-context`; `game.ts` prefers the official
`scoreLeft`/`scoreRight` of the feed over its locally accumulated territory
score). Finished draws use the neutral `draw` moment content and never claim
victory or defeat.

See `docs/n8n-candle-battle-social.md` for the independent workflow contract.

## Arena Pressure Flow

Arena Pressure is a presentation-only tug-of-war game for one match. It never computes a new
market or score signal: it displays the same pressure value the Match Arena gauge shows.

```mermaid
flowchart LR
    Market[Binance data]
    Worker[Worker cycle]
    Snapshots[(MatchMetricSnapshot)]
    Events[(MatchScoreEvent)]
    Match[(Match)]
    Hot[HotMatchService]
    Pos[TvFieldPositionService]
    Source[ArenaPressureSource]
    API[CriptoVersus.API]
    Page[ArenaPressureGamePage.razor]
    Host[ArenaPressureGameHost.razor]
    Engine[wwwroot/js/arena-pressure]

    Market --> Worker
    Worker --> Snapshots
    Worker --> Events
    Worker --> Match
    Match --> API
    Snapshots --> API
    Events --> API
    API -->|match + snapshots + score events| Host
    API -->|match| Page
    Hot -->|TvHotMatchDto| Host
    Pos -->|BuildPossessionInputs| Source
    Source -->|GetPair / BuildHistory| Host
    Host -->|updatePressure + history samples| Engine
    Page --> Host
```

Pressure value ownership:

1. `CriptoVersus/Services/TvFieldPositionService.cs` resolves Web inputs and delegates
   possession composition to the shared calculator.
2. `CriptoVersus/Services/ArenaPressureSource.cs` delegates gauge normalization
   (`GetPair`) and owns the Web replay reconstruction (`BuildHistory`).
3. `TvStage.razor` and `ArenaPressureGameHost.razor` both resolve their value through
   `ArenaPressureSource`, so the game and the Match Arena cannot diverge for the same match
   and instant.
4. `ArenaPressureGameHost.razor` is the only writer of pressure into the Phaser engine. The
   engine interpolates values and never recomputes them.

`BLL.ArenaPressure.ArenaPressureCalculation` now owns the pure possession composition and
normalization used by the Web methods above and the API. The optional hidden
`GET /internal/arena-pressure/matches/{matchId}/summary` endpoint applies the same arithmetic to
official score and explicitly available market inputs. Live inputs come from the current currency
ticker. Completed inputs are the last raw metric snapshot within the match interval for each
asset, using the existing match/team/capture index. No post-match currency values enter
historical reconstruction. Web hot-feed enrichment, its last-known-good cache and replay
interpolation are outside the API read, so the visual percentage can differ when the inputs differ.
The API uses the early namespace guard, real socket peer allowlist and a separate dedicated
credential. The MCP projects public pressure and authenticated visual dominance from one
10-second single-flight cache, with neither direct database access nor a change to Worker or schema.

Route and lifecycle:

- `/{culture}/tv/pressure/{matchId}/{slug}` is served by
  `Components/Pages/Internet/ArenaPressureGamePage.razor`.
- Slug resolution, canonical URL and hreflang follow `MatchSlugHelper` and
  `RouteLocalizationService.BuildArenaPressurePath`.
- The page hosts exactly one `ArenaPressureGameHost`, keyed by match id, so changing route
  disposes the previous Phaser instance instead of stacking canvases.
- Live matches refresh through one loop (periodic plus `DashboardHubClient` invalidation) and
  push `updatePressure` into the running engine.

Replay of finished matches:

- `ArenaPressureSource.BuildHistory` rebuilds the pressure evolution from the real recorded
  history (score event points and metric snapshot percentage changes) using the same
   possession composition. Nothing is simulated.
- The last sample is pinned to the authoritative current pair, so a finished match ends on its
  real final pressure.
- Live-only hot match enrichment (hot score, momentum and pressure labels) is not persisted,
  so historical samples resolve those inputs through the same fallbacks the field state
  already defines.
- The engine samples the timeline statelessly (play, pause, seek), so a time jump cannot
  duplicate or drop pressure events.
- The host compresses long matches into a watchable playback window while the transport keeps
  reporting the real match clock.
- The canvas HUD resolves replay UTC from the match start and historical playhead, including
  segmented capture. The host derives the Arena Pressure winner from the final pressure pair
  once the lifecycle is terminal. Equal shares produce a draw, and cancellation takes precedence.

Frontend:

- TypeScript source `wwwroot/js/arena-pressure`; generated output
  `wwwroot/js/dist/arena-pressure` through `tools/arena-pressure/build-runtime.mjs`
  (versioned bundles referenced by the host). Changes to the runtime require a new revision
  for the entry point and its imports because versioned assets are served with immutable caching.
- Normal, expanded and browser fullscreen views share the mounted engine. The fullscreen
  request runs in the browser click handler and the host observes the native state change.
  Expanded keeps the dashboard data visible while moving the game into a wider grid column.
  The controls float over the edge of the interactive stage and never enter the capture layout.
  The Phaser camera uses a fixed 960×540 scene. When the wheel texture changes pixel size,
  its image updates its pixel origin before restoring the logical display size and rope anchors.
- Phaser 3.90 is reused from `wwwroot/games/candle-battles/vendor/phaser-3.90.0.esm.min.js`:
  the Arena Pressure wheel uses one internal 2D canvas converted to a Phaser `CanvasTexture`,
  so the page still has one Phaser game/canvas and no DOM sprite collection.
- The active wheel art is the user-supplied transparent pack in
  `wwwroot/games/arena-pressure/sprites`, indexed by its `manifest.json` 1254x1254 source
  coordinates. `WheelMechanism` keeps the pedestal and rope end caps fixed, selects the
  pre-rendered `wheel/wobble` frame for an independent organic +/-6 degree tension motion,
  transforms only the vitral/ray layers on the manifest pivot, and draws one central
  `hub/frames/{orange|cyan|neutral}/angulo_*.png` frame that already contains its crown.
  Hub angle is proportional to the existing pressure difference and crosses the neutral atlas
  during leadership changes; no pointer or second crown is rendered. Segment opacity is
  independently interpolated from the existing left-pressure value, with a bounded pulse and
  no rectangular overlays.
- Static wheel layers are preloaded, while hub angles are cached and loaded on demand. The
  Phaser visibility guard pauses the render loop for hidden tabs, and reduced-motion detection
  dampens wobble/pulses without hiding pressure data. The host passes the exact same live or
  replay pressure samples to the engine; the wheel never calculates a new market signal.
- Dynamic Meme Arena (`wwwroot/js/arena-pressure/arena-environment.ts`, runtime bundle revision
  `20261208g`) adds an optional layered background renderer strictly behind hero elements
  (depths `0.2..4.8` vs wheel `6`, ropes `9`, characters `10..13`, logos `16..17`, HUD `20..22`).
  When Dynamic Meme Arena is active, `TeamLogoRenderer` floating side badges (`16..17`) are hidden
  so the stadium banners remain the primary visual coin identifiers without cluttering the stage;
  classic mode retains the floating badges.
  It is gated by `ArenaPressure:DynamicMemeArena:Enabled` (default `false`, preserving the classic
  `arena-background.webp` backdrop in production) and enabled by default in the DEV sandbox at
  `/dev/arena-pressure-preview`. Dynamic flags reuse `/futurebol/team-logo/{SYMBOL}` with text
  fallback; Fear & Greed environmental mood defaults to `neutral` unless an explicit Fear & Greed
  context value is supplied (`ArenaSentimentService` match pressure is never conflated with the
  global Fear & Greed Index). Asset requirements and generation prompts for
  `wwwroot/games/arena-pressure/assets/meme-arena/` are documented in
  `docs/arena-pressure-dynamic-meme-arena-assets.md`, with per-layer graceful fallback when
  illustrated WebP files are absent.

## Price Crossover Social Flow

Read-only social analysis of a completed match plus the social capture page that renders the shareable image. The n8n workflow and the Browserless screenshot remain external to this repository; Binance Square publishing is not implemented here.

### Ownership of the two metric families

The Match screen shows two different "points" that must never be conflated. The API exposes both, separately labelled:

| Family | Source | Meaning |
|---|---|---|
| `PriceCrossoverSocialResponse.PriceCrossover`, `CrossoverEvents`, `Series` | Rebuilt by `BLL.NFTFutebol.PriceCrossoverAnalyzer` from `MatchMetricSnapshot.LastPrice` | Relative-performance analysis of the two curves. Basis for narrative and the future social chart. |
| `AssetA/AssetB.ChartRoundPoints` | Same reconstruction | Visual equivalent of the screen's "PONTOS DA RODADA". Explicitly not the official score. |
| `Official`, `OfficialEvents`, `AssetA/AssetB.OfficialScore` | `Match.ScoreA/ScoreB/WinnerTeamId/EndReasonCode` and `MatchScoreEvent`, read-only | The real match result. Never recalculated. |
| `ChartDivergence` | Compares the two above against what `TvMatchPriceBattleChart` would render today | Lets the future social chart reproduce the match faithfully. |

`PriceCrossoverAnalyzer` reproduces the chart rule: normalization `price / baselinePrice`, relative lead `normalizedA - normalizedB`, and a crossover on each sign change of that lead with the non-strict semantics of `CriptoVersus/Services/TvBattleScoreEvaluator.EvaluatePriceBattle` (`prev <= 0 && curr > 0` / `prev >= 0 && curr < 0`). Because the baseline is `1.0` for both sides at the first point, the first departure from equality counts as a crossover — the same behaviour the Match screen shows. Touching exactly zero counts as no crossover in either direction. There is no debounce.

Three deliberate deviations from the screen, all reported in `ChartDivergence`:

1. **Fixed baseline** (`first_complete_pair`) instead of the screen's sliding 500-row window. Required for determinism: the same finished match must always produce the same numbers. For a standard 90-minute match at 30-second cadence the window covers the whole match and the baselines coincide.
2. **Timestamp pairing** instead of index pairing. `MatchesController.GetMetricSnapshots` returns the latest N rows across both teams, so per-side counts differ and the screen's index pairing drifts. The analyzer pairs rows on exact `CapturedAtUtc`, following `MatchScoreRebuildService.PairSnapshots`; unpaired timestamps are excluded from metrics and reported.
3. **`LastPrice` only**, never `LastPrice ?? PercentageChange`, so a series never mixes dollars and percentages on one axis.

`PriceCrossoverAnalyzer` is pure: no EF Core, no I/O, no clock. It never touches match rules, scoring or settlement.

### Data flow

```text
MatchMetricSnapshot (Worker writes 2 rows per cycle, same CapturedAtUtc)
        |
        v
PriceCrossoverSocialService  --->  PriceCrossoverAnalyzer (pure)
        |                                |
        |                                +--> Series, CrossoverEvents, comparative metrics
        +--> Match + MatchScoreEvent ----+--> Official score/winner/events (read-only)
        |
        +--> PriceCrossoverSocialNarrativeService --> headline/summary/highlights/suggestedPostText
        |
        +--> PriceCrossoverPublicationService --> social_post_history (category-scoped)

PriceCrossoverHighlightSelector scans completed matches in the lookback window,
scores each with the interest index, and picks the highest-ranked eligible one.
```

No Binance call is ever made to reconstruct a historical result. The series always comes from persisted snapshots.

### Interest index

`GET /api/social/price-crossover/highlight` selects the most publishable finished match in `lookbackHours` (default 6, clamped 1..48), not merely the latest. Weights are 30/25/20/15/10 and live in `PriceCrossoverOptions`:

| Component | Weight | Basis |
|---|---:|---|
| Crossovers and comeback | 30 | relevant crossovers per hour + effective lead-reversal-and-win bonus |
| Competitiveness | 25 | closeness of the official score, of the visual round points, and of relative performance |
| Performance spread | 20 | readability of the relative gap (peaked at `IdealPerformanceGapPercent`) |
| Movement intensity | 15 | total variation of relative lead per hour on a fixed resampling grid |
| Remarkable events | 10 | official scoring events per hour + KO/WO end reason |

All rates are normalised by **observed time span**, and movement intensity is measured on a fixed 60-second resampling grid, so a match does not score higher merely because it received more updates. Ties break deterministically: smaller official score gap, then more recent, then lower `MatchId`.

Eligibility requires `MatchStatus.Completed`, a valid official result, sufficient data quality, a reconstructable chart, and no active publication. When nothing qualifies the response carries `skipReason` instead of a weak pick.

`GET /api/social/price-crossover/highlights/candidates` returns evaluated candidates with the complete eligibility contract on every row: nested `assetA`/`assetB` (`teamId`, `symbol`, `baseAsset`, `quoteAsset`), `canPost`/`skipReason`, `dataQuality` (`isSufficient`, `canReconstructChart`, `issues`, ...), `publicUrl`/`publicUrlAvailable`, `alreadyPublished`/`publicationStatus` and the reused narrative. Symbols come only from `Currency.Symbol`; a match without registered coins keeps empty symbols and is rejected with `missing_asset_symbols` — nothing is invented. All candidates are built through `PriceCrossoverSocialService.BuildResponseCoreAsync`, the single owner of calculation, eligibility validation, social URL and narrative; the selector adds only structured aggregation and coin rotation. The endpoint applies a `minInterestScore` floor (query override, default `PriceCrossover:MinInterestScore` = 50) and only returns candidates at or above it; when scored candidates are scarce the selector expands the scan (bounded at `2 * max(take, MaxCandidates)` detail analyses per request) instead of lowering the floor. Ordering is deterministic: eligible first (finished, sufficient data, social URL available, not published), then interest score, score proximity, recency and `MatchId`. `isEligible` includes coin rotation; `canPost` is the per-match publication verdict. Selecting a candidate (`selectedMatchId`/`isSelected`) is response-only and never writes to `social_post_history`; only `confirm` with `outcome=posted` counts as published (`already_published`) and feeds rotation.

Coin rotation (`PriceCrossover:CoinRotationEnabled`, default on) avoids assets already published on the same UTC day (`asset_already_published_today`) and repeated pairs inside `PriceCrossover:CoinRotationPairWindowHours` (default 72, `pair_recently_published`). The rotation window is derived exclusively from confirmed `posted` rows of the category, read through `IPriceCrossoverPublicationService.GetRecentlyPostedAsync`; reservations, failed attempts and selection never block another candidate.

### Publication control

`social_post_history` is extended (expand-only migration `20261017000000_AddSocialPublicationControl`) with nullable `category`, `status`, `idempotency_key`, `reserved_at_utc`, `lease_expires_at_utc`, `posted_at_utc`, `last_error`, plus a **partial unique index** on `idempotency_key`. Legacy rows keep all of these `NULL` and behave exactly as before; `post_text` stays `NOT NULL` and is never used as a reservation marker.

- Idempotency key: `price_crossover_highlight:{matchId}`.
- States: `reserved`, `publishing`, `posted`, `failed`, `reconciliation_required`.
- Reservation is atomic; a concurrent insert loses on the unique index. An expired `reserved`/`publishing` lease can be reclaimed.
- `outcome=unknown` on confirm sets `reconciliation_required`, which **blocks** any new reserve or confirm until explicitly released. Unknown outcomes never trigger automatic reposting.
- `SocialAutomationService` cooldown queries are scoped by `Category` (`null` matches legacy rows), so Win Rate 24H and other categories cannot block each other.

`GET /api/social/price-crossover/highlight` and `GET /api/social/price-crossover/{matchId}` are `[AllowAnonymous]` and side-effect free. `GET /highlights/candidates` and the `reserve`/`confirm`/`release` mutations require the `SocialAutomation` authorization policy (`CriptoVersus.API/Service/SocialAutomationKeyAuthenticationHandler.cs`): an authenticated JWT Bearer user **or** a valid `X-Social-Key` header checked against `SocialAutomation:ApiKey` (constant-time comparison, fail-closed when the key is unconfigured or empty). The policy runs before the controller actions and no write endpoint uses `[AllowAnonymous]` to grant access. `POST /api/social/coin-profile` uses the same policy; the former fail-open behaviour when `SocialAutomation:ApiKey` was unset is gone. n8n uses a Header Auth credential (`X-Social-Key`) instead of `$env` headers; see `docs/n8n-price-crossover-auth.md`.

`publicUrl` is populated by the API as `{origin}/{routeCulture}/social/price-crossover/{matchId}` (mirroring `RouteLocalizationService.BuildPriceCrossoverSocialPath`; the Web owns the route, the API keeps a documented mirror because it cannot reference the Web project). The origin comes only from configuration (`PriceCrossover:PublicBaseUrl`, then `CriptoVersus:PublicBaseUrl`, then `SocialAutomation:PublicBaseUrl`, then `PriceCrossoverSocialPublicUrl.DefaultPublicBaseUrl`), never from HTTP headers, and an invalid origin fails closed. `publicUrlAvailable` is an explicit readiness contract — the API never probes the page and never infers readiness from a `matchId`: it is true only when the match is finished, both symbols are present, data quality allows chart reconstruction and publication is allowed (`canPost`), mirroring `PriceCrossoverSocialCardModelBuilder.IsSocialReady` (the owner of `data-social-ready` on the page). When unavailable, `publicUrl` is `null` so no consumer can capture a page that is not ready.

### Social capture page and image presets

`CriptoVersus/Components/Pages/Internet/PriceCrossoverSocial.razor` renders the social card at `/{culture}/social/price-crossover/{matchId}` (BlankLayout, Interactive Server, `noindex`). It is a fixed-size card exported whole by an external Browserless screenshot; the viewport must equal the preset:

| Preset | Size | Request | Intended destination |
|---|---|---|---|
| 4:3 (default) | 1200x900 | route as-is | Binance Square and free-ratio feeds |
| 16:9 | 1200x675 | `?preset=16x9` | X/Twitter multi-image posts |

Both presets are full compositions (the 16:9 rows are compacted, never cropped). The chart canvas fills the largest grid row (~50% of the 4:3 height) and its time axis spans the official match window (`StartTimeUtc`..`EndTimeUtc`), so the first and last timestamps stay visible; no data point is invented or interpolated. The series, crossover markers, official score and official winner come only from `PriceCrossoverSocialCardModelBuilder` / the API — the page never recomputes a result.

Presentation layering: `Services/PriceCrossoverSocialCardModel.cs` formats numbers per culture, `wwwroot/js/priceCrossoverSocialCard.mjs` (plain Canvas 2D) draws normalized series, the 1.0 baseline reference line, and distinguishes mathematical crossover dots from relevant-crossover highlights. Capture readiness is the conjunction `data-capture-state` + `data-cs-ready` + `data-render-complete` + `data-fonts-ready` + `data-images-ready` + `data-i18n-ok` exposed as `data-social-ready`; the Browserless capture must wait for `data-social-ready="true"` instead of a fixed timeout. The capture element also exposes `data-data-complete` (required data loaded and complete) and `data-match-status` with the capture tokens `finished`/`in_progress`/`unknown` (the raw API status stays in `data-api-status`), and carries the `tv-price-battle` class alias so the compound selector used by the n8n Browserless node (`.tv-price-battle[data-social-ready="true"][data-match-status="finished"][data-data-complete="true"][data-render-complete="true"]`) resolves to the same card; the canonical selector remains `#price-crossover-social-card[data-social-ready="true"]`. The alias class inherits no styles from `TvMatchPriceBattleChart` because Blazor CSS is isolated per component.

Localization uses the existing `LocalizationService` resources: `social.priceCrossover.*` keys in `CriptoVersus/i18n.<culture>.json` (nested objects; flat dotted keys do not resolve in `GetNode`). Capture culture priority: `?culture`/`?lang`, then the route culture, then the user preference cookie/browser language, with `pt-BR` as the image fallback. Unresolved keys are replaced by empty text, logged, and block `data-social-ready` (`detectUnresolvedLocalizationKeys`).

### Testing

`CriptoVersus.API.Tests` covers crossover rules (including the non-strict zero semantics), statistics, selection, publication state machine, concurrency, and a cross-check that `ChartRoundPoints` matches `TvBattleScoreEvaluator.EvaluatePriceBattle` on the same points. The public capture URL readiness contract is covered by `PriceCrossoverPublicUrlTests` (finished/eligible match returns `publicUrl` + `publicUrlAvailable: true`; unknown match, insufficient data, in-progress match and already-published match never declare the page available; culture/origin resolution; `/highlight` integration). Social automation authentication is covered by `SocialAutomationAuthenticationTests` and `SocialAutomationEndpointAuthTests` (X-Social-Key accepted/rejected/missing, unconfigured key fail-closed, JWT valid/invalid, public GETs still open, duplicate reserve idempotency, no key material in logs).

The capture image is covered by `EthicAI.test/PriceCrossoverSocialCardTests.cs` (culture resolution of every `social.priceCrossover` key, per-culture number formatting, full-window chart mapping, `IsDataComplete`/`CaptureMatchStatus` capture-contract states), `npm run test:i18n` (`tools/i18n-price-crossover-validate.mjs` fails on any unresolved key in any culture) and `npm run test:price-crossover-social` (Playwright capture of the real match 41212 fixture asserting 1200x900/1200x675 dimensions, element bounds, no scroll, resolved translations, the complete 17:13–18:43 window, long-symbol/many-crossover/missing-metric regressions, the compound Browserless readiness selector with a non-empty 1200x900 PNG at 1280x900 viewport, and a not-ready page that must never match the readiness selector; PNGs land in `tmp/price-crossover-social-captures`).

## MCP Flow

```mermaid
sequenceDiagram
    participant User
    participant Wallet
    participant MCP
    participant SQLite
    participant API

    User->>MCP: Request auth challenge
    MCP->>SQLite: Store one-time challenge
    MCP-->>User: Message to sign
    User->>Wallet: Sign message
    Wallet-->>User: Ed25519 signature
    User->>MCP: Verify signature
    MCP->>MCP: Local Ed25519 verification
    MCP->>SQLite: Create session/token hash
    User->>MCP: MCP request with bearer token
    MCP->>API: Public HTTP GET
    API-->>MCP: Public JSON
    MCP-->>User: MCP tool result
```

MCP wallet authentication does not require a Solana RPC call.

Phase 2 adds optional server-side GA4 telemetry from new server audit events. The exporter queues normalized events in memory and sends one bounded batch at a time. SQLite remains the official audit log. See [PHASE_2.md](CriptoVersus.Mcp/PHASE_2.md). The public MCP portal can separately load the browser Google tag after explicit visitor consent. Both paths use the configured Measurement ID and set distinct values for `traffic_source_type`.

Phase 0 hardening (MCP only, no API/Web/Worker changes): every `POST /mcp` is rate limited (global flood wall, per-origin budget for credential-less and failed-credential traffic, per-credential budget for authenticated callers — so shared-proxy users are never throttled by neighbours) and audited; JSON-RPC batch arrays are rejected (batching is not part of the current MCP specification and would bypass per-call accounting); tool calls consume an atomic per-credential daily quota (`tool_usage_daily`, UTC renewal, admin quota is finite via `MCP_ADMIN_DAILY_LIMIT`); upstream API reads are cached per data category with single-flight protection; audit events (including `wallet_auth_succeeded`/`wallet_auth_failed`, `token_created`/`token_revoked`, using internal `wallet:<hash12>`/`token:<id>` identifiers only) are stored in SQLite (`audit_events`, configurable retention plus a hard row cap via `MCP_AUDIT_MAX_ROWS`) and mirrored as structured JSON logs on stdout; Docker log rotation is bounded in `docker-compose.yml`. Client IP resolution ignores forwarding headers unless `MCP_TRUST_PROXY_HOPS` is explicitly configured after verifying the Cloudflare → Nginx Proxy Manager chain; the container publishes no host port, so the chain cannot be bypassed externally.

### MCP Phase 1 access policy

The stateless MCP server resolves credential type before registering the tools admitted by the access plan. Public is opt-in and only lists and dispatches live and hot matches. Developer wallet and CLI credentials and the administrative fallback retain the four read tools. Premium is a reserved permission tier. The service validates a supplied browser Origin against the configured MCP public origin. Streamable HTTP POST uses JSON responses, and unsupported GET streams return HTTP 405.

The Public path is client → MCP authorization → request and tool rate limits → atomic SQLite UTC budgets → bounded cache → read-only HTTP GET to the existing API, subject to both public and global upstream concurrency. Shared origin accounting is the default. A verified proxy chain and a stable HMAC key can enable pseudonymous per-origin accounting. Anonymous discovery produces audit events without creating daily usage rows. SQLite keeps the public origin and global counters within `tool_usage_daily` and prunes expired dates during audit maintenance. The startup migration adds nullable `mcp_tokens.expires_at`. Server CLI tokens use a separate hash domain from wallet tokens, preserving expiration semantics across rollback. The API, Web, Worker and PostgreSQL boundaries are unchanged.

## Deployment Model

- Root `Dockerfile`: publishes `CriptoVersus.API` on port 8080.
- `CriptoVersus.Mcp/Dockerfile`: builds Node 20 TypeScript runtime on port 8787.
- `CriptoVersus.Mcp/docker-compose.yml`: mounts SQLite data and joins external `npm_network` for the proxy and `criptoversus-api_default` for the API.
- `EthicAI/Dockerfile`: legacy EthicAI image.
- Web and Worker production compose definitions are not stored in this repository.
- `CMD_SUBIR.txt` documents separate production stacks for API, Worker, Web, and MCP.
- No active CI/CD workflow or `.pubxml` publish profile was found.

## Architectural Risks

### High

1. API and Worker are coupled through the same PostgreSQL schema.
2. API, Worker, BLL, and legacy EthicAI directly use `EthicAIDbContext`.
3. API and Worker both run migrations during startup.
4. Worker also creates or alters runtime database structures outside normal migrations.
5. The Web project references DAL even though no direct DAL use was found.
6. Internal dashboard and audio integration endpoints need an explicit service-to-service authentication policy.
7. Full-on-chain fund mode is present as an abstraction but is not fully implemented.

### Medium

1. `Worker.cs` and `CriptoVersusApiClient.cs` have too many responsibilities.
2. Binance integration is duplicated between Worker and BLL Arena Sentiment.
3. SignalR uses an untyped string event and has no multi-instance backplane.
4. API knows Web public route shapes when generating links.
5. Web uses BLL investment policy types, weakening the API boundary.
6. API uses some Solnet types through transitive BLL dependencies instead of explicit package references.
7. Some test projects still rely on transitive references and linked production files; Worker tests now reference DTOs directly.
8. API includes an old explicit SignalR server package while targeting .NET 8.

Whale Ocean activity is persisted by the API in `whale_ocean_activity_batch` as deduplicated aggregated windows keyed by match, worker/source, symbol, and transport sequence. The public `GET /api/matches/{matchId}/whale-ocean/scoreboard` endpoint reconstructs match totals and the moving 30-second window. This is presentation telemetry; it is intentionally not used by official score, winner, settlement, or match-closing logic.

### Operational

1. The repository has no complete local or production compose topology.
2. Web and Worker deployment definitions live outside source control.
3. There is no versioned CI/CD pipeline.
4. Large temporary, backup, build, and diagnostic directories exist in the workspace.
5. Production configuration compatibility must be coordinated manually across separate stacks.

## Technical Debt

- Misspelled `Businnes` directory and `WorkerHealt.cs` file.
- Legacy `EthicAI` application remains in the active solution.
- `EthicAI/EthicAI - Backup.csproj` remains beside the active project.
- `CriptoVersus.API.Tests` is not included in `EthicAI.sln`.
- Legacy scoring and financial operations remain in `MatchService` beside newer engines and orchestration services.
- Candle Battle has current Razor presentation plus apparently inactive JavaScript modules.
- Multiple Solana browser modules overlap in provider, signing, transaction, and balance responsibilities.
- Web TypeScript has an `interob` versus `interop` path inconsistency in the project file.
- Root and project-level temporary build outputs and backup folders obscure the active source tree.
- MCP response contracts are manually shaped and do not share generated API contracts.

## Evolution Suggestions

### Phase 1: Stabilize Contracts

1. Add `CriptoVersus.API.Tests` to the solution and make all test dependencies explicit.
2. Worker tests now reference the DTO project directly; retain this source dependency for reproducible isolated builds.
3. Introduce constants or typed contracts for SignalR event names and payloads.
4. Add service-to-service authentication for Worker notification and audio calls.
5. Remove the unused Web to DAL reference after build and test validation.
6. Correct the `interop` project path and define whether generated JS is committed.

### Phase 2: Reduce Database Coupling

1. Choose one deployment step or migrator process to apply database migrations.
2. Move Worker runtime DDL into versioned migrations.
3. Prevent controllers from receiving `EthicAIDbContext` directly where practical.
4. Introduce focused application services or repositories around matches, scoring, wallet, and positions.
5. Keep transaction boundaries explicit for settlement and ledger changes.

### Phase 3: Clarify Service Boundaries

1. Split `CriptoVersusApiClient` into domain clients such as Matches, Wallet, Stats, Audio, and Admin.
2. Split Worker stages into focused orchestrators while preserving ordering, heartbeat, and idempotency.
3. Centralize Binance access behind a market-data provider interface.
4. Separate Solana gateway/signing responsibilities from API controllers and business services.
5. Generate or validate HTTP contracts from OpenAPI where useful.

### Phase 4: Operations and Scale

1. Add a versioned local compose stack for PostgreSQL, API, Worker, Web, and MCP.
2. Version production deployment definitions or document the external deployment repository.
3. Add CI for .NET tests, TypeScript build, Futurebol tests, TV tests, and MCP type checking.
4. Add a SignalR backplane before running multiple API instances.
5. Add health checks and compatibility/version reporting across Web, API, Worker, and MCP.

### Phase 5: Retire Legacy Paths

1. Confirm whether `EthicAI` still serves production traffic.
2. Move legacy projects and backup files out of the active solution or archive them separately.
3. Remove obsolete scoring, financial, Candle Battle, and Solana implementations only after behavior parity tests exist.
4. Clean generated artifacts and expand `.gitignore` without removing required source assets.

## Futures Multiverse Flow

Futures Multiverse is an additive probabilistic visualization mode (`/{culture}/tv/futures-multiverso/{matchId}/{slug}`). It estimates 90-minute relative-return outcomes across 10,000 correlated Monte Carlo Geometric Brownian Motion (GBM) universes without modifying official match scoring, settlement, or other TV modalities.

```text
Binance 1m Klines (<= AsOfUtc) -> FuturesMultiverseWorker (FuturesMultiverseCycleService)
        |
        v
PostgreSQL (futures_multiverse_forecast / futures_multiverse_outcome)
        |
        +--> POST /api/dashboard/notify -> invalidates FuturesMultiverseCache + emits SignalR dashboard_changed
        v
CriptoVersus.API (FuturesMultiverseController: GET /api/v1/futures-multiverse/{matchId}) [read-only + IMemoryCache + FuturesMultiverseRateLimiter]
        |
        v
CriptoVersus.Web (FuturesMultiversePage.razor + multiverse-view.ts / multiverse-model.ts)
```

Key architectural boundaries:

- **Math & simulation (`BLL.FuturesMultiverse`)**:
  - `FuturesMultiverseSimulator` computes aligned consecutive 1-minute log returns $r_t = \ln(P_t / P_{t-1})$ over the configured historical window (default 1440 minutes / 24 hours) using strictly confirmed historical candles at or before `AsOfUtc` (zero future leakage).
  - Drift avoids double subtraction of the Ito correction via $\mu = m + \sigma^2 / 2$, simulating terminal correlated returns with Pearson correlation $\rho \in [-1, 1]$ ($Z_A = X$, $Z_B = \rho X + \sqrt{1 - \rho^2} Y$) from a deterministic `Xoshiro256StarStar` seed recorded per forecast.
  - Universe outcome classification uses the configurable minimum victory spread (default `0.2` percentage points). `BuildSpreadHistogram` classifies each bin using actual per-bin majority universe outcomes (falling back to midpoint only on empty bins).
  - `FuturesMultiverseChartPayload` packages and validates compact aggregated chart data (`24` return bins, `24` spread bins, `P05`/`P50`/`P95` distribution summaries, effective draw margin) produced inside `SimulateWithDiagnostics` without persisting individual 10,000-universe outcomes. `FuturesMultiverseSimulator.GenerateIllustrativePaths` deterministically derives 12 illustrative 18-step GBM trajectories from `seed ^ 0x517CC1B727220A95` without interfering with terminal universes.
  - `MultiverseDotGridAllocator` and `wwwroot/js/futures-multiverse/multiverse-model.ts` apply Hamilton's Largest Remainder Method over 100 cells and a deterministic 20x5 interleaving bijection.
  - `FuturesMultiverseEvaluator` computes observed post-horizon spreads, Multiclass Brier Score, LogLoss, volatility regimes, and chronological calibration/Brier Skill Score reports.
- **Worker (`CriptoVersus.Worker/FuturesMultiverseWorker.cs`)**: Runs on a dedicated cadence (`FuturesMultiverse:RefreshIntervalSeconds`, default 60s), executes `FuturesMultiverseCycleService` sequentially with a bounded cycle timeout, single-flight per-match locking and PostgreSQL transaction advisory lock (`20261201`). A per-cycle symbol cache prevents duplicate Binance kline requests across matches. `FuturesMultiverseCycleService` runs `SimulateWithDiagnostics` and persists immutable forecasts with aggregated `ChartPayloadJson` (omitting intermediate illustrative trajectories), appends outcomes after `TargetAtUtc`, and deletes settled forecast/outcome pairs in bounded batches after `FuturesMultiverse:RetentionDays` (default 30 days).
- **DAL (`20261201120000_AddFuturesMultiversePersistence`, `20261201220000_AddFuturesMultiverseChartPayload`)**: Adds `futures_multiverse_forecast` (including nullable `tx_chart_payload jsonb` via expand-only migration `20261201220000_AddFuturesMultiverseChartPayload`) and `futures_multiverse_outcome` to `EthicAIDbContext`. `SourceType` (`live` | `backtest`) separates real-time forecasts from historical reconstructions. PostgreSQL triggers reject `UPDATE` on both tables; outcome insertion and retention deletion remain the only post-forecast mutations, and historical rows with `tx_chart_payload IS NULL` remain valid.
- **API (`CriptoVersus.API/Controllers/FuturesMultiverseController.cs`)**: Exposes Swagger-documented, rate-limited (`futures-multiverse` policy), memory-cached read-only endpoints `GET /api/v1/futures-multiverse/{matchId}` and `GET /api/v1/futures-multiverse/{matchId}/history` returning normalized `[0, 1]` probabilities. On `GetLatestAsync`, `FuturesMultiverseQueryService` validates persisted `ChartPayloadJson` (`IsValidForForecast`), deterministically restores the 12 illustrative GBM trajectories via `FuturesMultiverseChartPayload.RestoreIllustrativePaths`, and populates `FuturesMultiverseDto.Charts` atomically with the forecast (or returns `null` when absent/invalid on legacy rows). `GetHistoryAsync` omits `Charts` (`includeCharts: false`) to minimize payload size. Both endpoints require the dedicated `FuturesMultiverseInternalOnly` policy and `X-Futures-Multiverse-Key`, which is attached by authorized server-side clients. Responses use private/no-store caching. API calls never trigger simulations. `DashboardNotifyController` invalidates `IFuturesMultiverseCacheInvalidator` on Worker notifications.
- **Configuration section**: `FuturesMultiverse` (bound to `FuturesMultiverseOptions`). `Enabled` is the shared rollout switch for Web, API and Worker. `InternalApiKey` must be supplied independently to Web and API through protected environment configuration.
- **Web (`FuturesMultiversePage.razor` + `FuturesMultiverseStage.razor` + `FuturesMultiverseCharts.razor`)**: Renders status-aware localized SEO metadata (`MatchExperienceSeo.FuturesMultiverse`, emitting `WebPage` + `SportsEvent` JSON-LD, crawlable SSR semantic summary, and non-duplicated 9-culture hreflang tags via `MainLayout` + `BasicSeoHead`), 20x5 dot matrix, horizontal dominance bar, favorite callout, shared inline-SVG analytical charts (`FuturesMultiverseCharts.razor` backed by `FuturesMultiverseChartSvg`, placed immediately after the favorite banner via `PostResultContent` and showing a localized unavailability notice when `Charts` is `null`), complementary model metrics, and discreet probabilistic disclaimer using the official CriptoVersus palette (`#c1f20f`, `#185957`, `#5ae2da`, `#737a82`, `#171c26`), updating atomically via `DashboardHubClient` + `multiverse-view.ts` without page reloads. `SitemapService` excludes cancelled matches, disallows internal/dev/capture paths in `robots.txt`, and omits `futures-multiverse` URLs when `FuturesMultiverse:Enabled` is explicitly `false`.

### Futures Multiverse MCP

The MCP server can reuse the existing protected latest-forecast route over its configured internal API origin. A server-side credential is sent only to that route. Set `MCP_FUTURES_MULTIVERSE_ENABLED` and supply `MCP_FUTURES_MULTIVERSE_INTERNAL_KEY` through protected runtime configuration. The API's `FuturesMultiverse:Enabled` flag still governs data availability. MCP's rollout flag defaults to disabled.

`get_multiverse_forecast` exposes the probability summary to both access plans. `get_universe_distribution` requires a token and exposes only bounded aggregate histograms, percentiles and outcome counts. Both share a 10-second per-match cache with single-flight and use the existing concurrency, authorization, quota and audit paths. MCP drops illustrative trajectories before caching and uses localized public match links. `MCP_FUTURES_MULTIVERSE_STALE_AFTER_SECONDS` (default 180) governs freshness for live snapshots alongside the simulated target timestamp. Finished matches and backtests are labeled historical. An otherwise usable legacy forecast can have null chart aggregates.

### Whale Ocean MCP

The API exposes `GET /internal/whale-ocean/matches/{matchId}/summary` behind `WhaleOcean:InternalRead:Enabled`, disabled by default. It requires a dedicated read credential and an exact allowlist of MCP connection peers captured before forwarded headers. It returns private/no-store responses and is excluded from Swagger. The public reverse proxy must separately block the namespace. The staging procedure checks the deployed proxy from an external network. See [Whale Ocean operations](CriptoVersus.Mcp/WHALE_OCEAN_OPERATIONS.md).

The query groups persisted `whale_ocean_activity_batch` rows in PostgreSQL and bounds the index scan by match and event time. The half-open analysis window is at most 30 seconds, aligned to the default Worker bucket size for live polling and anchored to the effective end time for completed matches. Candidate reads look ahead up to the maximum accepted bucket size to detect collisions at the final boundary. Overlapping batches for a symbol, including same-origin replays with a different sequence or simultaneous captures from different Worker origins, are excluded. The persisted rows lack individual aggregate trade IDs, so overlapping windows cannot be reconciled exactly. A cap of 4,096 candidates and a two-query concurrency limit bound database work. Volumes aggregate as PostgreSQL numeric and cross HTTP as decimal strings. Category counts and visual points use existing shared DTOs and product weights. Coverage is relative to observed batches. Null amounts and insufficient classification coverage are preserved.

`MCP_WHALE_OCEAN_ENABLED` defaults to false. Both tools share a 10-second cache per match with single-flight and reuse quota, rate limiting, SQLite and GA4 infrastructure. `get_whale_activity` projects a public market activity summary while `get_money_flow` requires a validated token even in open development mode and includes quote-denominated flow per asset. MCP consumes only bounded API snapshots, with no connections to PostgreSQL, Binance or SignalR.

### Futures Multiverse DEV Sandbox

- **Route & access gate**: `/dev/futures-multiverse-preview` (`CriptoVersus/Components/Pages/Dev/FuturesMultiversePreviewPage.razor`), excluded from sitemaps (`SitemapRouteCatalog.ExcludedRoutes`), carrying `noindex,nofollow,noarchive`, and fail-closed with HTTP `404` outside `Development` or when `FuturesMultiverse:Preview:Enabled` is not `true` (`FuturesMultiversePreviewOptions`).
- **Complete local isolation**: Runs standalone on `CriptoVersus.Web` via the `futures-multiverse-dev` profile in `CriptoVersus/Properties/launchSettings.json` without API, Worker, PostgreSQL, SignalR, Binance, or Internet access. When `Api:BaseUrl` is unset under `Development` with preview enabled, `CriptoVersus/Program.cs` supplies an in-memory loopback placeholder while preserving all production isolation checks.
- **Engine & UI reuse**: `FuturesMultiversePreviewService` executes the production C# `FuturesMultiverseSimulator` (`SimulateWithDiagnostics` for local synthetic 1m candle estimation and `SimulateFromParametersWithDiagnostics` for manual `(m, sigma, rho)` controls) across all 13 predefined regimes, maps diagnostics through `FuturesMultiverseChartPayload.FromDiagnostic`, and renders results directly inside the shared `FuturesMultiverseStage.razor` and `FuturesMultiverseCharts.razor` components without duplicating chart rendering code.

### Candle Battles MCP (Phase 4.5)

The optional MCP reads use `GET /internal/candle-battle/matches/{matchId}/summary` and `/rounds` through the same pre-forwarding socket-peer route guard as Whale Ocean and Arena Pressure, with a dedicated credential, exact peer allowlist and private/no-store responses. API and MCP flags default to disabled. The API queries the match, the durable worker state and at most eighteen indexed rounds, sharing the BLL window/return rules and existing API projection for legacy winners. A finished summary requires the durable finished state plus a contiguous eligible round timeline.

`get_candle_battle` serves the arcade summary and `get_candle_battle_rounds` requires a personal wallet/CLI token. Separate per-match 10-second caches isolate the public summary from the authenticated timeline; pagination slices the bounded historical snapshot. MCP does not connect to SignalR, PostgreSQL, the exchange or the Phaser renderer. See [Candle Battle operations](CriptoVersus.Mcp/CANDLE_BATTLE_OPERATIONS.md).

## Change Rules for This Document

Update `ARCHITECTURE.md` when a change modifies any of these:

- Project or package references.
- HTTP, SignalR, MCP, or database contracts.
- Worker stage ordering or settlement ownership.
- Database migration ownership.
- Futurebol runtime or asset pipeline.
- Candle Battle scoring or rendering ownership.
- Deployment topology.
- Active versus legacy project status.

Never place passwords, tokens, connection strings, private keys, production wallet identifiers, or private endpoint credentials in this document.

Whale Ocean environment ownership: `CriptoVersus/wwwroot/js/whale-ocean/ocean-environment.ts` receives the existing Babylon engine, scene and camera, owns the reference `seaV3`, `sandV3` and `oceanLightV3` shaders, `OceanSunRays` post-process and `OceanSediments`, and is updated and disposed by the existing Whale Ocean runtime. The module does not create a second engine, scene, camera or render loop.
