# Candle Battle — Arcade Turbo (`arcade_turbo`)

> Independent second Candle Battle video format that compresses complete 85–90 minute matches into deterministic 120-second arcade broadcasts featuring historical Money Flow, full Angel and Demon collector cycles, money bags, combat cinematics, and mastered 3-layer arcade audio — while preserving `replay_cinematic` completely untouched.

---

## 1. Format Isolation vs `replay_cinematic`

| Concern | `replay_cinematic` (Preserved) | `arcade_turbo` (New Independent Format) |
|---|---|---|
| Format Identifier | `replay_cinematic` | `arcade_turbo` |
| Web Capture URL | `/{culture}/tv/candle-battle/{matchId}/match?mode=videoCapture` | `/{culture}/tv/candle-battle/{matchId}/match?mode=arcadeTurboCapture` |
| Host & Visual Mode | Compact cinematic capture layout (`candle-battles--video-capture`) | Full normal-game accelerated HUD (`candle-battles--arcade-turbo`), decoupled from `videoCapture` |
| Stylesheet | `candle-battles-video-capture.css?v=20261128b` | Standalone `candle-battles-arcade-turbo.css?v=20261129b` |
| Header Badge | `CANDLE BATTLE` | `ARCADE TURBO` |
| Official Round Source | `/api/matches/{matchId}/candle-battles` | Authoritative `/api/social/candle-battle-arcade-turbo/{matchId}?includeRounds=true` (`FirstRequiredOpen..RequiredWindowClose`) |
| Historical Money Flow & Collectors | Explicitly disabled (`moneyFlowVisualEffects: false`) | Enabled via persisted quote-backed Money Flow history |
| Audio Output | Silent Browserless screencast / frame capture | Mandatory 3-layer soundtrack (`Music` + `Combat` + `Money Flow`), AAC 48 kHz stereo ~192 kbps, ~`-16 LUFS` |
| API Social Endpoints | `/api/social/candle-battle/*` | `/api/social/candle-battle-arcade-turbo/*` |
| Publication Idempotency Key | `candle_battle_highlight:{matchId}` | `candle_battle_arcade_turbo:{matchId}` |
| Planner / Browserless / Capture CLI | `candle-battle-planner.mjs`, `browserless-video-function.mjs`, `capture-full-candle-battle.mjs` | `arcade-turbo-planner.mjs`, `arcade-turbo-browserless-function.mjs`, `capture-candle-battle-arcade-turbo.mjs` |
| VPS Publish Wrapper | `candle-battle-publish.sh` | `candle-battle-arcade-turbo-publish.sh` |
| n8n Workflow | `CriptoVersus_Candle_Battle_AUTO_6h_FIRECRAWL.json` (`0 3,9,15,21 * * *`, `active: false`) | `CriptoVersus_Candle_Battle_Arcade_Turbo_AUTO_6h_FIRECRAWL.json` (`15 2,8,14,20 * * *`, `active: false`) |

Both formats can evaluate and publish the same match independently without colliding in `social_post_history` or `/tmp` locks (both respect the shared global `browserless-preview.lock`).

---

## 2. Money Flow Technical Findings & Persistence

### Live Pipeline Investigation Summary
1. **Binance Ingestion**: `CriptoVersus.Worker/MarketFlow` consumes Binance `@aggTrade` streams and aggregates into 250 ms windows (`MoneyFlowBatchDto`), deduplicated by `aggregateTradeId`.
2. **BUY vs SELL Classification**: Derived from Binance `isBuyerMaker`: taker-buy (`!isBuyerMaker`) adds to `TakerBuyQuote`, taker-sell (`isBuyerMaker`) adds to `TakerSellQuote`.
3. **Match Side Resolution**: Symbols are normalized (`MoneyFlowMatchRegistry.Normalize`) and mapped to `left` (`TeamA.Currency.Symbol`) or `right` (`TeamB.Currency.Symbol`).
4. **Deduplication**: API persistence deduplicates on `(MatchId, Symbol, SourceId, Sequence)` via unique constraint/insert-if-new semantics (`WhaleOceanScoreStore`).
5. **Pre-existing Gap**: Historically, SignalR replay in `MoneyFlowDispatcher._replayByMatch` kept only 10 minutes in memory, and `whale_ocean_activity_batch` persisted only creature counts (`SmallBuy..WhaleSell`) without `TakerBuyQuote` or `TakerSellQuote`.
6. **Runtime Live Suppressor**: Live `CandleBattlesHost` unsubscribed when `feed.Finished == true` and suppressed Money Flow during `VideoCapture`.

### Implemented Persistence & No-Fabrication Rule
- **DAL (`DAL/NftFutebol/WhaleOceanActivityBatch.cs` + `DAL/EthicAIDbContext.cs`)**: Added 11 nullable columns (`WindowEndUtc`, `TakerBuyQuote`, `TakerSellQuote`, `NetQuote`, `TotalBaseQuantity`, `TakerBuyBaseQuantity`, `TakerSellBaseQuantity`, `FirstPrice`, `LastPrice`, `HighPrice`, `LowPrice`, numeric precision `(38, 10)`) and index `IX_whale_ocean_activity_batch_match_event_time` on `(MatchId, EventTimeUtc)`.
- **Migration**: `DAL/Migrations/20261129120000_AddMoneyFlowQuotePersistence.cs` (additive expand-only schema migration).
- **Retention**: `DataRetentionService` + `DataRetentionOptions.MoneyFlowBatchRetentionDays` (default `14` days) prune completed-match `whale_ocean_activity_batch` rows older than the retention window while respecting `DryRun = true`.
- **No Fabricated Financial Events & Strict Timeline Coverage**: Pre-migration rows (`TakerBuyQuote IS NULL`) are never converted into synthetic quote volumes. `MoneyFlowHistoryService` (`CandleBattleArcadeTurboOptions`: `MinBatchesWithQuotes = 20`, `MinCoveredRounds = 12`, `MinCoverageRatio = 0.75`, `RequireAllTimelineThirds = true`) aligns coverage to `FirstRequiredOpen..RequiredWindowClose`, computes `EarlyCoveredRoundCount`, `MiddleCoveredRoundCount`, `LateCoveredRoundCount`, and `TimelineSpanRatio`, and classifies ineligible matches explicitly as `no_money_flow_history`, `legacy_rows_without_quotes`, `missing_left_side`, `missing_right_side`, `missing_both_polarities`, `insufficient_events`, `insufficient_coverage`, or `insufficient_timeline_distribution`.
- **Separated Clocks & Normal-Game Accelerated Presentation (`game.ts`, `renderer.ts`)**: `GameEngine` keeps `logicalMatchState` (official rounds/score via `receiveOfficialMatch` + `roundInRequiredMatch`), `historicalClock` (`replayElapsed` / BTC-pair timestamps), and `visualClock` (`combatVisualScale ~ 1.2x`, `finaleVisualScale ~ 0.62x`, `moneyFlowVisualScale = 1.0x`) cleanly separated, preserving candle formation, live countdown/progress bar, asset cards, recent top-3 rounds, full combat combos, side-lane Angels/Demons, and settled dark champion card across `deterministicFrames` without turning characters into static poses.
- **Separated Publication Validation Gates (`arcade-turbo-planner.mjs`, `capture-candle-battle-arcade-turbo.mjs`, `candle-battle-arcade-turbo-publish.sh`)**: Emits and enforces 6 distinct `CV_*` flags — `CV_CAPTURE_VALID`, `CV_AUDIO_VALID`, `CV_COLLECTORS_VALID` (including `coveredBattleThirds == 3`), `CV_HISTORICAL_COVERAGE_VALID`, `CV_OFFICIAL_MATCH_VALID` (1:1 round count, per-round ID/openTime/winner, score, and winner symbol vs API), and `CV_PUBLISH_READY` (all 5 gates valid and `!IsSyntheticFixture`). Partial matches such as late-only `4/17` (`23.53%`) return `CV_PUBLISH_READY=0`.
- **Synthetic Fixtures Strictly Isolated**: `MockCandleBattleDataSource.GetMoneyFlowHistoryAsync` runs only in `Development` and sets `Coverage.IsSyntheticFixture = true`. Both `arcade-turbo-planner.mjs` and `capture-candle-battle-arcade-turbo.mjs` reject `IsSyntheticFixture === true` unless an explicit `--allow-synthetic` homologation flag is passed.

---

## 3. Variable Confrontations (17, 18, or Resolved Count)

`CandleBattleArcadeTurboService`, `arcade-turbo-planner.mjs`, `game.ts`, and `candle-battles-arcade-turbo.css` never hardcode 18 rounds:
- Backend uses `CandleBattlesResolver.RequiredRounds(startMs, endMs)` (supporting 17-round mid-interval starts as well as 18-round boundary matches).
- Frontend territory tiles compute `grid-template-columns: repeat(var(--cb-expected-rounds, 18), minmax(0, 1fr))` from `game.ts`.
- HUD displays real match duration (`85:00` or `90:00`) and `ROUND N / expected`.

---

## 4. Historical Engine, Collector Determinism & Segment Continuity

- **`arcade-turbo-money-flow.ts`**: `HistoricalMoneyFlowStream` deterministically sorts, deduplicates by `side:symbol:sourceId:sequence`, and drains chronologically using the compressed historical clock (`replayElapsed`), independent of wall-clock time.
- **`money-flow-collectors.ts` & `money-flow-collector-renderer.ts`**:
  - Added `deterministicFrames` mode (`syncDeterministicFrame`) so Angel and Demon animations derive frame indices directly from cycle `stateAge` instead of wall-clock/Phaser `anims`, preventing resets or drift across 10-second segment rebuilds.
  - Added per-side concurrency caps (`maxAngelsPerSide`, `maxDemonsPerSide`, `maxCollectorsPerSide`, cooldowns, `startWaitMs`) and emitted `CollectorLifecycleEvent` callbacks cleanly for every Angel (`angel-fly-empty` -> `angel-approach` -> `angel-grab` -> `angel-ascend`) and Demon (`demon-emerge` -> `demon-approach` -> `demon-grab` -> `demon-carry`/`demon-tug` -> `demon-disappear`) transition.
- **Bit-Exact Segment Restart (`game.ts`)**: `restart()` resets `historicalMoneyFlow`, `arcadeTurboAudio`, `moneyFlow` (`MoneyFlowController.reset()` and `CollectorController.sequence = 0`), and `prepareVideoCaptureSegment` steps on the `captureFps` grid using `<= 50ms` substeps (`dt > 0` gating Money Flow spawns so zero-dt render passes do not extra-tick cooldowns). Verified identically at `t = 30.0s` vs continuous playback in Playwright E2E.

---

## 5. Mandatory 3-Layer Audio Architecture

- **Event Recording (`arcade-turbo-audio.ts`)**: Records deterministic global events (`id`, `type`, `layer`, `videoTimeSeconds`, `durationSeconds`, `volume`, `priority`, `pan`, `visualEventId`) across:
  - **`combat`**: dash, punch, heavy hit, dodge, block fall/lock, score, combo, draw, round end, finisher charge, KO explosion, victory fanfare.
  - **`money_flow`**: positive/negative money bag spawns, financial surges, Angel (`angel_enter`, `angel_approach`, `angel_grab`, `angel_coin_reward`, `angel_ascend`), and Demon (`demon_emerge`, `demon_approach`, `demon_grab`, `demon_carry`, `demon_vanish`).
- **Offline Synthesizer & Master (`tools/candle-battles/arcade-turbo-audio-engine.mjs`)**:
  - Resolves real project WAV assets under `CriptoVersus/wwwroot/games/candle-battles/assets/audio/{music,sfx}` (`music_arena_loop_132bpm.wav`, `sfx_*.wav`) and resamples cleanly to 48 kHz stereo PCM.
  - Pairs project WAVs with seeded procedural arcade cues for Angels (wing flutter + bright chimes), Demons (dark sub-rumble + gritty sweeps), Surges, Finisher Riser, and Fanfare.
  - Applies strict ID deduplication across segment boundaries, per-type cooldowns, simultaneous polyphony limits (`maxVoicesPerLayer = 3`, `maxTotalSfxVoices = 6`), equal-power stereo panning, sidechain music ducking (`~40ms` attack, `~220ms` release), intensity curve across climax/finale, and a smooth 3-second cosine fade-out at `[117s, 120s]`.
  - Runs FFmpeg **2-pass linear `loudnorm`** (`I=-16:TP=-1.0:LRA=11`) and encodes **AAC 48 kHz stereo at ~192 kbps**.
  - Fail-closed `validateArcadeTurboAudio` enforces stream codec/rate/channels/bitrate, A/V duration drift `<= 0.35s`, zero mid-video silence `> 2.0s` (`-45dB`), integrated LUFS in `[-19.0, -13.0]`, true peak `<= -0.5 dBTP`, and non-zero combat, finale, angel, demon, and money-flow cues.

---

## 6. Capture Pipeline & Pixel Format Fix

- **`arcade-turbo-planner.mjs` & `arcade-turbo-browserless-function.mjs`**:
  - Enforces 12 segments × 10s = 120s (`100s` battle + `20s` finale), `15 FPS` deterministic capture -> `30 FPS` H.264 output (`3600` frames at `1280×720`), packed in `ATBF` binary frame+metadata bundles.
  - Security: `authorizedNavigation` requires `?mode=arcadeTurboCapture` and injects `X-Arena-Capture-Key` only on the single initial `GET` navigation.
- **`capture-candle-battle-arcade-turbo.mjs`**:
  - Converts Browserless JPEG frames using `scale=in_range=full:out_range=limited,format=yuv420p` and `-color_range tv`, ensuring standard `yuv420p` (TV range) instead of `yuvj420p` for maximum social/hardware decoder compatibility.
  - Resolves `capture-media.mjs` resiliently (colocated or `../arena-pressure/capture-media.mjs`) and coordinates via shared `browserless-preview.lock`.

---

## 7. DEV Calibration Preview

- Route: `/dev/candle-battle-arcade-turbo-preview` (`CandleBattleArcadeTurboPreviewPage.razor`).
- Environment gate: Returns `404` outside `Development` (in `Program.cs` middleware AND component check) and is excluded in `SitemapRouteCatalog`.
- Controls: Mock Scenario (`SYNTHETIC FIXTURE — DEV ONLY, NOT PUBLISHABLE`) or Real API `MatchId`, culture selector, 1280×720 stage, Play/Pause/Scrub/Step (`±0.1s`, `±1.0s`, `0s/50s/100s`), `Scan 120s Timeline`, live Money Flow density sliders, 3-layer WebAudio calibration mixer, and full deduplicated audio event table + collector counters.

---

## 8. API & n8n Contracts

- **API History**: `GET /api/matches/{matchId}/candle-battles/money-flow?bucketMs=1000&afterEventTimeMs=...&afterId=...&take=5000` (anonymous, 5m round-boundary-safe compaction).
- **API Automation**: `CandleBattleArcadeTurboController` at `/api/social/candle-battle-arcade-turbo`:
  - `GET highlight` (`AllowAnonymous`)
  - `GET candidates` (`SocialAutomation`)
  - `GET {matchId}` (`AllowAnonymous`)
  - `POST {matchId}/reserve`, `POST {matchId}/confirm`, `POST {matchId}/release` (`SocialAutomation`)
- **n8n Workflow**: `Itens de Solução/n8n/CriptoVersus_Candle_Battle_Arcade_Turbo_AUTO_6h_FIRECRAWL.json` (`"active": false`, staggered cron `15 2,8,14,20 * * *`). Automatically calls `/release` if capture/audio/collector validation fails before publishing, and sends `outcome: "unknown"` on ambiguous Binance receipts.

---

## 9. Local 120-Second Real-Match Homologation & Visual/Audio Audit Results

Executed via `node CriptoVersus/tools/candle-battles/homologate-arcade-turbo-local.mjs --real-match-snapshot tmp/arcade-turbo-real-audit/match-47295-snapshot.json --output tmp/arcade-turbo-real-audit/match-47295` using unmodified production API data from completed match **`47295` (`DOGEUSDT` vs `SOLUSDT`)** (`IsSyntheticFixture: false`):

- **Publication Validation Gates (`CV_*`)**:
  - `CV_CAPTURE_VALID=1`, `CV_AUDIO_VALID=1`, `CV_COLLECTORS_VALID=1`, `CV_HISTORICAL_COVERAGE_VALID=1`, `CV_OFFICIAL_MATCH_VALID=1`, `CV_PUBLISH_READY=1`.
  - Match `47274` (`PARTIUSDT` vs `WLDUSDT`) verified separately against the same gate suite: `HistoricalCoverageValid=false` (`4/17 = 23.53%`, early=0, mid=0, late=4), `OfficialMatchValid` enforces `17/17` (`8 x 9`, winner `WLDUSDT`) while rejecting 18-round `9 x 9` draw divergence, and `CV_PUBLISH_READY=0`.
- **Official Parity (`officialMatchCheck`)**:
  - `17/17` rounds (`DOGEUSDT 9 x 8 SOLUSDT`, winner `DOGEUSDT`), `all17RoundsExactMatch: true` across round ID, `openTime`, and `winner`.
- **Video Validation (`ffprobe` + `ffmpeg -xerror`)**:
  - `codec`: `h264`, `width`: `1280`, `height`: `720`, `pixFmt`: `yuv420p` (`tv` range), `nbFrames`: `3600`, `duration`: `120.0s`, zero decode errors.
- **Collector & Coverage Metrics**:
  - Historical API coverage: `4816` quote batches, `17/17` rounds covered (`100%`, `early=5`, `middle=6`, `late=6`).
  - Playback collector metrics: `moneyFlowEventsProcessed`: `3847`, `positiveBagsEmitted`: `113`, `negativeBagsEmitted`: `71`, `angelCyclesCompleted`: `67` (`early: 20`, `middle: 22`, `late: 25`), `demonCyclesCompleted`: `70` (`early: 26`, `middle: 26`, `late: 18`), `coveredBattleThirds`: `3 / 3`.
- **Audio Scheduler & Mastering (`validateArcadeTurboAudio`)**:
  - `inputCount`: `953` -> `cooldownThrottled`: `83`, `polyphonyDropped`: `166`, `scheduledCount`: `704` (`combat`: `107`, `angel`: `291`, `demon`: `229`, `money_flow`: `77`, `finale`: `5`).
  - `codec`: `aac`, `sampleRate`: `48000` Hz, `channels`: `2` (stereo), `bitRate`: `196451` bps, `avDriftSeconds`: `0`.
  - `integratedLufs`: `-16.04` LUFS, `truePeakDbtp`: `-5.57` dBTP, `lra`: `8`, `silenceIntervals` (`-45dB`, `> 2.0s`): `[]` (none).
- **Visual & Waveform Audit (`tmp/arcade-turbo-real-audit/match-47295/audit/`)**:
  - Inspected 8 keyframes (`keyframe-01-start-02s.png` through `keyframe-08-final-117s.png`): confirmed full normal-game accelerated HUD (`Asset` cards, ticking `CANDLES 5M` countdown + bar, `TEMPO DE PARTIDA`, `ARCADE TURBO` badge, top-3 `ÚLTIMAS BATALHAS`, 17 `CONTROLE DE TERRITÓRIO` tiles, non-clipped 4-row `INFORMAÇÕES`, dark top-centered settled `CAMPEÃO: DOGE` card), zero `"REPLAY"` text, Angel/Demon/bag cycles across all 3 thirds, active Candle combat, and KO/victory animations.
  - Inspected `audio-waveform.png`: confirmed clean stereo channels, sustained action dynamics, finale climax spikes around `100–112s`, and smooth 3-second fade-out ending cleanly at `120s`.
  - **Verification Boundary Note**: All objective acoustic and technical checks (`ffprobe`, `ffmpeg -xerror`, `silencedetect`, 2-pass `loudnorm`, event audit, stereo `showwavespic`) passed; **human speaker listening on the generated MP4 is still recommended** before enabling production automation.

---

## 10. Manual VPS Deployment & Activation Checklist (Not Auto-Applied)

1. Apply database migration (`20261129120000_AddMoneyFlowQuotePersistence`) during coordinated API + Worker startup/deployment window so `whale_ocean_activity_batch` receives the 11 nullable quote/OHLC/window columns and index `IX_whale_ocean_activity_batch_match_event_time`.
2. Deploy updated `CriptoVersus.API`, `CriptoVersus.Worker`, and `CriptoVersus.Web` (ensure rebuilt `wwwroot/js/dist/candle-battles/*.20261129b.js` and `wwwroot/css/candle-battles-arcade-turbo.css` are included).
3. Copy the Arcade Turbo tools (`arcade-turbo-planner.mjs`, `arcade-turbo-browserless-function.mjs`, `arcade-turbo-audio-engine.mjs`, `capture-candle-battle-arcade-turbo.mjs`, `candle-battle-arcade-turbo-publish.sh`, `publication-utils.mjs`) to `$CANDLE_BATTLE_TOOLS_ROOT` and ensure `candle-battle-arcade-turbo-publish.sh` is `chmod +x` with LF endings and `assets/audio/{music,sfx}/*.wav` accessible (either via repo path or `CANDLE_BATTLE_AUDIO_ASSETS_DIR`).
4. Verify capture key & homologation against a real completed match with persisted Money Flow quotes before importing/activating `Itens de Solução/n8n/CriptoVersus_Candle_Battle_Arcade_Turbo_AUTO_6h_FIRECRAWL.json` in n8n (leave inactive until homologated on VPS).
