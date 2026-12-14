import { ARENA_BACKDROPS, ARENA_BACKDROP_PREFIX, ORIGINAL_ARENA, arenaBackdropKey, arenaBackdropUrl, getArenaBackdrop } from './arena-backdrops.js?v=20261214a';
import { MarketHeartbeat, BattleClock, BattleStateMachine, FinaleStateMachine, TerritoryManager, TEAM, PERIOD, MATCH_DURATION, MATCH_ROUNDS, demoRound, sharedRange, validRound, roundInMatch, roundInRequiredMatch, requiredMatchWindow, roundClosedAt, roundSupersededAt, clockParts, nextCandleCountdown, combatFrame, combatAdvantage, resolveFinalePose, FINALE_PHASES } from './model.js?v=20261214a';
import { impactLevel, personalityFor, resolveCombatState, CombatSequencer } from './combat-animations.js?v=20261214a';
import { CandleRenderer } from './renderer.js?v=20261214a';
import { AudioManager } from './audio.js?v=20261214a';
import { DialogueClock, lineDuration, mouthAt, speechBeats } from './dialogue.js?v=20261214a';
import { CandleBattleDialogueEngine } from './dialogue-engine.js?v=20261214a';
import { MoneyFlowController, formatMoneyFlowAmount } from './money-flow-visual.js?v=20261214a';
import { buildMoneyFlowAnchors } from './money-flow-collectors.js?v=20261214a';
import { CandleCharacterBehaviorController } from './character-behavior-controller.js?v=20261214a';
import { MonotonicCaptureClock } from './capture-clock.js?v=20261214a';
import { HistoricalMoneyFlowStream, historyBatchToMoneyFlowBatch, normalizeArcadeTurboDensity, } from './arcade-turbo-money-flow.js?v=20261214a';
import { ArcadeTurboAudioTimeline, ArcadeTurboWebAudioPreview, } from './arcade-turbo-audio.js?v=20261214a';
const CANDLE_BATTLE_RUNTIME_REVISION = '20261214a';
const ARENA_WIDTH = 1280;
const SHELL_ARENA_HEIGHT = 480;
const SHELL_FIGHTER_GROUND = 374;
const emptyCollectorThird = () => ({
    angelsStarted: 0,
    angelsCompleted: 0,
    demonsStarted: 0,
    demonsCompleted: 0,
    positiveBags: 0,
    negativeBags: 0,
});
const CANDLE_FREEZE_DIAGNOSTIC_VERSION = 'diagnostic-v1';
const displaySymbol = (symbol) => symbol.replace(/USDT$/i, '');
export async function create(host, options) {
    const url = '/games/candle-battles/vendor/phaser-3.90.0.esm.min.js';
    const Phaser = await import(url);
    const engine = new GameEngine(host, options, Phaser);
    try {
        await engine.ready;
        if (options.videoCapture || options.arcadeTurboCapture || options.arcadeTurboPreview) {
            installVideoCaptureContract(engine, Boolean(options.arcadeTurboCapture || options.arcadeTurboPreview));
        }
        return engine;
    }
    catch (error) {
        engine.dispose();
        throw error;
    }
}
function installVideoCaptureContract(engine, isArcadeTurbo = false) {
    const target = window;
    let state = 'loading';
    let lastError = null;
    let videoStartedAt = 0;
    const refresh = () => {
        const snapshot = engine.captureState(videoStartedAt);
        const mfReady = !isArcadeTurbo || snapshot.moneyFlowLoaded === true;
        if (snapshot.isFinished && snapshot.historyPoints > 0 && mfReady && state === 'loading')
            state = 'ready';
        if (snapshot.completed && state === 'playing')
            state = 'completed';
        return snapshot;
    };
    const capabilities = ['metadata', 'prepareSegment', 'cinematicTimeline', 'separateAnimationClock', 'deterministicFrameStep', 'perfMetrics'];
    if (isArcadeTurbo) {
        capabilities.push('arcadeTurbo', 'historicalMoneyFlow', 'audioTimeline', 'collectorMetrics', 'densityControl', 'officialMatchValidation', 'separatedClocks');
    }
    target.__candleBattleCapture = {
        version: 2,
        format: isArcadeTurbo ? 'arcade_turbo' : 'replay_cinematic',
        capabilities,
        getState: () => { const snapshot = refresh(); return { state, ...snapshot, lastError }; },
        getMetadata: () => engine.captureMetadata(),
        prepareSegment: async (settings) => {
            const before = refresh();
            if (!before.isFinished || before.historyPoints < 1)
                throw new Error('capture_not_ready');
            const prepared = engine.prepareVideoCaptureSegment(settings);
            videoStartedAt = 0;
            state = 'ready';
            return prepared;
        },
        stepTo: (videoSeconds) => {
            const before = refresh();
            if (!before.isFinished || before.historyPoints < 1)
                throw new Error('capture_not_ready');
            const stepped = engine.stepVideoCaptureTo(videoSeconds);
            state = stepped.completed ? 'completed' : 'playing';
            return { state, ...stepped };
        },
        start: (settings) => {
            const before = refresh();
            if (state !== 'ready' || !before.isFinished || before.historyPoints < 1)
                throw new Error('capture_not_ready');
            const preparedSpeed = before.historicalSpeed;
            const speed = Number(settings?.videoStartSeconds != null
                ? (preparedSpeed && preparedSpeed > 0 ? preparedSpeed : Math.max(1, before.durationSeconds / 100))
                : (settings?.speed ?? Math.max(1, before.durationSeconds / 100)));
            if (!Number.isFinite(speed) || speed <= 0 || speed > 10000)
                throw new Error('invalid_capture_speed');
            videoStartedAt = performance.now();
            if (settings?.videoStartSeconds != null)
                engine.startPreparedVideoCapture(settings);
            else
                engine.startVideoCapture(speed);
            state = 'playing';
            return { state, speed };
        },
        pause: () => engine.command('pause'),
        seek: (round) => engine.command('seek', round),
        getPerfMetrics: () => engine.capturePerfMetrics(),
        ...(isArcadeTurbo ? {
            getMoneyFlowMetrics: () => engine.getArcadeTurboMoneyFlowMetrics(),
            getAudioTimeline: (startSeconds, endSeconds) => engine.getArcadeTurboAudioTimeline(startSeconds, endSeconds),
            setDensityConfig: (partial) => engine.setArcadeTurboDensity(partial),
            scanFullTimeline: (settings) => engine.scanArcadeTurboTimeline(settings),
        } : {}),
        fail: (reason) => { lastError = String(reason ?? 'capture_error'); state = 'error'; }
    };
    engine.onDispose(() => { delete target.__candleBattleCapture; });
}
export class GameEngine {
    get isArcadeTurbo() { return Boolean(this.options.arcadeTurboCapture || this.options.arcadeTurboPreview); }
    get isVideoCaptureCinematic() { return Boolean(this.options.videoCapture && !this.isArcadeTurbo); }
    get isCaptureCanvasSurface() { return this.isVideoCaptureCinematic || this.isArcadeTurbo; }
    constructor(host, options, Phaser) {
        this.host = host;
        this.options = options;
        this.disposeCallbacks = [];
        this.showAllHistory = false;
        this.lastDashboardSecond = -1;
        this.logos = new Map();
        this.logoSymbols = new Map();
        this.logoFallbacks = new Map();
        this.loadingLogos = new Set();
        this.ownedLogoTextures = new Set();
        this.prices = { left: [], right: [] };
        this.hud = new Map();
        this.tileImages = [];
        this.effects = [];
        this.market = new MarketHeartbeat();
        this.clock = new BattleClock();
        this.territory = new TerritoryManager();
        this.audio = new AudioManager();
        this.history = [];
        this.replayHistory = [];
        this.paused = false;
        this.captureFrozen = false;
        this.started = false;
        this.reduced = false;
        this.speed = 1;
        this.renderedRounds = [];
        this.arcadeTurboVisualElapsed = 0;
        this.lastMoneyFlowPayload = null;
        this.collectorsByThird = {
            early: emptyCollectorThird(),
            middle: emptyCollectorThird(),
            late: emptyCollectorThird(),
        };
        this.captureVideoElapsed = 0;
        this.capturePrepared = false;
        this.captureFrames = 0;
        this.captureMaxDelta = 0;
        this.captureMaxRawDelta = 0;
        this.captureSubsteps = 0;
        this.captureStartedAt = 0;
        this.capturePreparationMs = 0;
        this.capturePreparationSubsteps = 0;
        this.capturePreparing = false;
        this.captureManualStepping = false;
        this.captureStepped = false;
        this.captureSegmentEndMs = 0;
        this.captureClock = new MonotonicCaptureClock();
        this.stadiumDrawn = false;
        this.dashboardNodes = new Map();
        this.demoIndex = 0;
        this.demoElapsed = 0;
        this.replayIndex = 0;
        this.replayElapsed = 0;
        this.focusRound = -1;
        this.autoplayInitialized = false;
        this.catchUpReplay = false;
        this.completedRounds = 0;
        this.terminal = false;
        this.serverReceivedAt = 0;
        this.flash = 0;
        this.disposed = false;
        this.pendingReconcile = false;
        this.backgrounded = false;
        this.time = 0;
        this.combatElapsed = 0;
        /** In-round combat beats. Presentation only: never touches score or rounds. */
        this.combatSequencer = { left: new CombatSequencer(), right: new CombatSequencer() };
        this.characterBehavior = {
            left: new CandleCharacterBehaviorController('left'), right: new CandleCharacterBehaviorController('right')
        };
        this.combatPlans = { left: undefined, right: undefined };
        this.roundEvent = 'none';
        this.lastLeader = null;
        this.roundImpact = { left: undefined, right: undefined };
        this.dialogue = new DialogueClock();
        this.dialogueEngine = new CandleBattleDialogueEngine();
        // Keep loose bags off the fighters' path, including during the dash.
        this.mockLanes = this.options.mockFlow ? {
            left: buildMoneyFlowAnchors({ side: 'left', centreX: 255, groundY: 374, fighterScale: 1.25, laneLeft: 160, laneRight: 330 }),
            right: buildMoneyFlowAnchors({ side: 'right', centreX: 1025, groundY: 374, fighterScale: 1.25, laneLeft: 950, laneRight: 1120 }),
        } : undefined;
        this.mockLevel = 2;
        this.mockSequence = 0;
        this.nextMockAt = 0;
        this.flowPanels = new Map();
        /** Short paint window so a frame that lands just after close still shows 00:00. */
        this.closeDisplayUntil = 0;
        /** Presentation-only freeze; liveNow() and all financial processing continue. */
        this.finaleStatus = 'none';
        this.finaleRoundStartUtc = 0;
        this.finaleFreezeStartedAtUtc = 0;
        this.finaleWaitDeadlineUtc = 0;
        this.timedOutFinaleRounds = new Set();
        this.resolutionReceivedAt = new Map();
        this.speechDuration = 0;
        this.speechAge = 0;
        this.beats = [];
        this.finaleDelay = 0;
        this.finalHolds = [0, 0];
        this.finaleElapsed = 0;
        /** Closing cinematic. Presentation-only: never touches score, candles or rounds. */
        this.finaleSequence = new FinaleStateMachine();
        this.finaleRoles = { left: 'draw', right: 'draw' };
        this.finaleIntensity = 1;
        this.historicalMoneyFlow = new HistoricalMoneyFlowStream();
        this.arcadeTurboAudio = new ArcadeTurboAudioTimeline();
        this.moneyFlowHistoryLoaded = false;
        this.moneyFlowCoverage = null;
        this.lastArcadeTurboAudioSec = -1;
        this.mode = options.mode;
        this.arcadeTurboDensity = normalizeArcadeTurboDensity(options.arcadeTurboDensity);
        if (options.arcadeTurboPreview)
            this.audioPreview = new ArcadeTurboWebAudioPreview();
        if (this.mode === 'live') {
            console.info(`[CANDLE-FREEZE] VERSION=${CANDLE_FREEZE_DIAGNOSTIC_VERSION} runtime=${CANDLE_BATTLE_RUNTIME_REVISION} mode=live`);
            host.dataset.candleFreezeRuntime = CANDLE_FREEZE_DIAGNOSTIC_VERSION;
        }
        this.state = new BattleStateMachine(options.battleDurationMs);
        this.bubble = host.querySelector('[data-cb-bubble]');
        this.ready = new Promise((resolve, reject) => { this.readyResolve = resolve; this.readyReject = reject; });
        this.readyTimer = setTimeout(() => this.readyReject(new Error('Candle Battles asset load timeout')), 20000);
        this.controls = host.closest('.candle-battles') ?? host;
        if (this.isVideoCaptureCinematic) {
            this.controls.classList.add('candle-battles--video-capture');
            this.controls.dataset.videoCapture = 'true';
        }
        if (this.isArcadeTurbo) {
            this.controls.classList.add('candle-battles--arcade-turbo');
            this.controls.dataset.videoFormat = 'arcade_turbo';
        }
        this.dashboard = this.controls.querySelector('[data-cb-shell]');
        this.shell = options.shell ?? !!this.dashboard;
        this.matchBackdrop = this.shell ? getArenaBackdrop(options.matchId) : undefined;
        this.controlClick = (event) => { const button = event.target.closest('button[data-cb-action]'); if (button)
            this.command(button.dataset.cbAction); };
        this.controlInput = (event) => { const element = event.target; if (element.dataset.cbAction)
            this.command(element.dataset.cbAction, Number(element.value)); };
        this.controls.addEventListener('click', this.controlClick);
        this.controls.addEventListener('input', this.controlInput);
        this.motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
        this.reduced = options.reducedMotion ?? this.motionQuery.matches;
        const owner = this;
        class BattleScene extends Phaser.Scene {
            constructor() { super('CandleBattles'); }
            preload() {
                this.load.on('loaderror', (file) => {
                    if (String(file.key).startsWith(ARENA_BACKDROP_PREFIX))
                        return;
                    // candle-finishers is optional: its absence only selects the
                    // modular.png fallback. Every other asset failure is fatal.
                    if (['candle-finishers', 'money-flow-collectors', 'money-flow-effects'].includes(String(file?.key))) {
                        console.warn(`Candle Battles: optional finisher atlas unavailable (${String(file.src)}); keeping modular.png fallback.`);
                        return;
                    }
                    owner.readyReject(new Error(`Candle Battles asset failed to load: ${String(file.key)} (${String(file.src)})`));
                });
                if (owner.matchBackdrop) {
                    this.load.image(arenaBackdropKey(owner.matchBackdrop), arenaBackdropUrl(owner.matchBackdrop));
                }
                if (owner.isCaptureCanvasSurface || owner.options.socialCapture)
                    this.load.atlas('modular', '/games/candle-battles/assets/modular-v2.png', '/games/candle-battles/assets/modular-v2.json');
                else
                    this.load.atlas('modular', '/games/candle-battles/assets/modular-v3.png', '/games/candle-battles/assets/modular-v3.json');
                this.load.atlas('candle-finishers', '/games/candle-battles/assets/candle-finishers-v2.png', '/games/candle-battles/assets/candle-finishers-v2.json');
                // The effects atlas carries the money bags themselves, so it is
                // required whenever visual effects run, with or without collectors.
                if ((owner.options.moneyFlowVisualEffects && !owner.options.socialCapture && !owner.options.videoCapture) || owner.isArcadeTurbo) {
                    this.load.atlas('money-flow-effects', '/games/candle-battles/assets/money-flow-effects.png?v=20261106b', '/games/candle-battles/assets/money-flow-effects.json?v=20261106b');
                }
                if ((owner.options.moneyFlowVisualEffects && owner.options.moneyFlowCollectorsEnabled && !owner.options.socialCapture && !owner.options.videoCapture) || owner.isArcadeTurbo) {
                    this.load.atlas('money-flow-collectors', '/games/candle-battles/assets/money-flow-collectors.png?v=20261106b', '/games/candle-battles/assets/money-flow-collectors.json?v=20261106b');
                }
            }
            create() { owner.setup(this); }
            update(_time, delta) { if (owner.captureManualStepping)
                return; owner.update(delta); }
        }
        this.game = new Phaser.Game({ type: this.isCaptureCanvasSurface ? Phaser.CANVAS : Phaser.AUTO, parent: host, width: ARENA_WIDTH, height: this.shell ? SHELL_ARENA_HEIGHT : 800,
            backgroundColor: '#101722', transparent: false, antialias: false,
            scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
            render: { preserveDrawingBuffer: !!this.isCaptureCanvasSurface }, audio: { noAudio: true }, scene: BattleScene,
            banner: false, fps: { target: this.isCaptureCanvasSurface ? 30 : 60 }, input: { keyboard: false, mouse: false, touch: false } });
        this.observer = new ResizeObserver(() => { if (!this.disposed)
            this.game.scale.refresh(); });
        this.observer.observe(host);
        this.viewportResize = () => { if (!this.disposed)
            this.game.scale.refresh(); };
        window.addEventListener('resize', this.viewportResize, { passive: true });
        this.backgrounded = document.hidden;
        this.visibility = () => {
            this.backgrounded = document.hidden;
            if (document.hidden) {
                if ((this.options.videoCapture || this.options.arcadeTurboCapture) && this.captureTimeline)
                    this.captureClock.pause();
                this.audio.pause();
            }
            else {
                // Wake and paint from the deterministic simulation state; no
                // timer or browser-focus side effect is used to advance it.
                if (!this.captureStepped)
                    this.game.loop.wake();
                if (this.mode === 'live') {
                    this.pendingReconcile = true;
                    if (this.feed)
                        this.reconcile();
                }
                else if (this.started && !this.paused && !this.captureStepped) {
                    if ((this.options.videoCapture || this.options.arcadeTurboCapture) && this.captureTimeline)
                        this.captureClock.start();
                    this.audio.loop('arena');
                }
                if (!this.paused && !this.captureStepped)
                    this.update(0);
            }
        };
        document.addEventListener('visibilitychange', this.visibility);
        this.motionChange = () => { this.reduced = this.motionQuery.matches; this.left?.setReducedMotion(this.reduced); this.right?.setReducedMotion(this.reduced); this.moneyFlow?.setReducedMotion(this.reduced); };
        this.motionQuery.addEventListener('change', this.motionChange);
    }
    text(key, fallback = key) { return this.options.labels[key] ?? fallback; }
    setup(scene) {
        if (this.disposed)
            return;
        this.scene = scene;
        this.scenery = scene.add.graphics();
        this.grid = scene.add.graphics();
        if (this.shell) {
            this.showArenaBackdrop(scene, this.matchBackdrop);
            this.setupBackdropSelector(scene);
        }
        else {
            const g = this.scenery;
            g.fillGradientStyle(0x182430, 0x182430, 0x080e16, 0x080e16).fillRect(0, 0, 1280, 800);
            for (let i = 0; i < 7; i++) {
                g.fillStyle(0x243342, .32).fillRect(0, 210 + i * 30, 240 - i * 18, 12).fillRect(1040 + i * 18, 210 + i * 30, 240 - i * 18, 12);
            }
            g.lineStyle(1, 0x648395, .12);
            for (let x = 0; x < 1280; x += 40)
                g.lineBetween(x, 170, x, 460);
            for (let y = 170; y < 460; y += 40)
                g.lineBetween(0, y, 1280, y);
            g.lineStyle(3, 0x668789, .5).lineBetween(35, 451, 1245, 451);
            g.fillStyle(0x1e2430, .9).fillRoundedRect(24, 24, 1232, 154, 16);
            g.lineStyle(1, 0x4c6069, .45).strokeRoundedRect(24, 24, 1232, 154, 16);
        }
        this.label('brand', 'CANDLE BATTLES', 640, 42, 30, '#f3f5f7', .5);
        this.label('subtitle', this.text('arcade'), 640, 80, 14, '#94a3b8', .5);
        this.label('mode', this.mode.toUpperCase() + ' · 5M', 640, 181, 13, '#c1f20f', .5);
        this.label('leftName', '—', 124, 48, 30, '#c1f20f');
        this.label('rightName', '—', 1150, 48, 30, '#30d7ca', 1);
        this.label('leftPrice', '—', 62, 120, 18);
        this.label('rightPrice', '—', 1218, 120, 18, '#f3f5f7', 1);
        this.label('score', '0 : 0', 640, 105, 34, '#f3f5f7', .5);
        this.label('status', this.text('waiting'), 640, 201, 16, '#94a3b8', .5);
        this.label('result', '', 640, 225, 24, '#f3f5f7', .5);
        this.label('matchTime', '', 265, 145, 16, '#f3f5f7', .5);
        this.label('nextBattle', '', 1015, 145, 16, '#c1f20f', .5);
        this.label('round', '', 640, 151, 15, '#94a3b8', .5);
        this.label('leftStrength', '', 70, 411, 17, '#c1f20f');
        this.label('rightStrength', '', 1210, 411, 17, '#30d7ca', 1);
        this.label('history', this.text('recent'), 48, 470, 17);
        this.label('lines', this.text('lines') + ' 0', 1230, 470, 17, '#94a3b8', 1);
        this.label('recent', '', 48, 502, 14, '#94a3b8');
        this.label('territory', this.text('territory'), 640, 744, 16, '#94a3b8', .5);
        this.label('percent', '50% / 50%', 640, 772, 16, '#f3f5f7', .5);
        this.chart = scene.add.graphics();
        this.lineFlash = scene.add.graphics().setDepth(20);
        this.left = new CandleRenderer(scene, 'left', 330, this.shell ? 185 : 260, { deterministicFrames: this.isArcadeTurbo });
        this.right = new CandleRenderer(scene, 'right', 950, this.shell ? 185 : 260, { deterministicFrames: this.isArcadeTurbo });
        if ((this.options.moneyFlowVisualEffects && !this.options.socialCapture && !this.options.videoCapture) || this.isArcadeTurbo) {
            this.moneyFlow = new MoneyFlowController(scene, {
                collectorsEnabled: this.isArcadeTurbo ? true : this.options.moneyFlowCollectorsEnabled,
                collectorQuality: this.isArcadeTurbo ? 'high' : this.options.moneyFlowCollectorQuality,
                reducedMotion: this.reduced,
                diagnostics: this.options.diagnostics,
                historicalMode: this.isArcadeTurbo || !!this.options.mockFlow,
                deterministicFrames: this.isArcadeTurbo,
                densityConfig: this.options.mockFlow ? { ...this.arcadeTurboDensity, maxWaitingBagsPerSide: 2 } : this.arcadeTurboDensity,
                onVisualEvent: this.isArcadeTurbo ? ev => this.onArcadeTurboVisualEvent(ev) : undefined,
            });
        }
        this.createMoneyFlowPanels();
        if (this.shell) {
            this.left.root.setDepth(2);
            this.right.root.setDepth(2);
        }
        this.left.setReducedMotion(this.reduced);
        this.right.setReducedMotion(this.reduced);
        if (this.shell) {
            this.left.setPresentationScale(1.55);
            this.right.setPresentationScale(1.55);
        }
        if (this.shell) {
            for (const label of this.hud.values())
                label.setVisible(false);
            this.chart?.setVisible(false);
            this.grid?.setVisible(false);
        }
        this.drawTerritory();
        if (this.options.socialCapture) {
            this.frameCapturePoster(scene);
            // Hide the arena until the poster frame is mounted so the capture
            // never shows an intermediate or first-battle frame.
            this.game.canvas.style.visibility = 'hidden';
            this.left?.freezePose();
            this.right?.freezePose();
        }
        if (this.feed)
            this.receive(this.feed, this.pendingReconcile);
        if (this.mode === 'demo') {
            this.showDemoForming(0);
            this.command('start');
        }
        if (this.readyTimer)
            clearTimeout(this.readyTimer);
        this.readyResolve();
        this.host.dataset.ready = 'true';
        this.host.dispatchEvent(new CustomEvent('candle-battles-ready'));
        this.ensureFrameLoop();
    }
    label(id, text, x, y, size = 18, color = '#f3f5f7', origin = 0) {
        this.hud.set(id, this.scene.add.text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: size + 'px', color, fontStyle: 'bold' }).setOrigin(origin, 0));
    }
    /** Compact presentation-only counters; their source of truth stays in MoneyFlowController. */
    createMoneyFlowPanels() {
        if (!this.scene || !this.moneyFlow || this.options.socialCapture || (this.options.videoCapture && !this.isArcadeTurbo))
            return;
        const y = this.shell ? 12 : 188;
        const height = this.shell ? 44 : 66;
        const width = this.options.mockFlow ? 286 : this.shell ? 208 : 258;
        for (const side of ['left', 'right']) {
            const left = side === 'left' ? 34 : 1280 - 34 - width;
            const color = side === 'left' ? 0xb8ff00 : 0x31d3d0;
            const background = this.scene.add.graphics().setDepth(22);
            background.fillStyle(0x07131f, .82).fillRoundedRect(left, y, width, height, 7)
                .lineStyle(1, color, .72).strokeRoundedRect(left, y, width, height, 7);
            const labelStyle = { fontFamily: 'system-ui, sans-serif', fontSize: this.shell ? '11px' : '13px', fontStyle: 'bold', stroke: '#07131f', strokeThickness: 2 };
            const valueStyle = { fontFamily: 'system-ui, sans-serif', fontSize: this.shell ? '17px' : '22px', fontStyle: 'bold' };
            const rowHeight = height / 2;
            const buyLabel = this.scene.add.text(left + 9, y + rowHeight * .5, `↑ ${this.text('buyPressure', 'BUY PRESSURE')}`, { ...labelStyle, color: '#b9ff69' }).setOrigin(0, .5).setDepth(23);
            const buyValue = this.scene.add.text(left + width - 9, y + rowHeight * .5, '0', { ...valueStyle, color: '#d9ffaf' }).setOrigin(1, .5).setDepth(23);
            const sellLabel = this.scene.add.text(left + 9, y + rowHeight * 1.5, `↓ ${this.text('sellPressure', 'SELL PRESSURE')}`, { ...labelStyle, color: '#ff8585' }).setOrigin(0, .5).setDepth(23);
            const sellValue = this.scene.add.text(left + width - 9, y + rowHeight * 1.5, '0', { ...valueStyle, color: '#ffd0d0' }).setOrigin(1, .5).setDepth(23);
            this.flowPanels.set(side, { background, buyLabel, buyValue, sellLabel, sellValue, lastBuy: -1, lastSell: -1 });
        }
    }
    updateMoneyFlowPanels() {
        if (!this.moneyFlow || !this.flowPanels.size)
            return;
        const counters = this.moneyFlow.inspect();
        if (!counters.counters)
            return;
        for (const side of ['left', 'right']) {
            const panel = this.flowPanels.get(side);
            const value = counters.counters[side];
            if (!panel || !value)
                continue;
            const buyLabelText = `↑ ${this.text('buyPressure', 'BUY PRESSURE')}`;
            const sellLabelText = `↓ ${this.text('sellPressure', 'SELL PRESSURE')}`;
            if (panel.buyLabel.text !== buyLabelText)
                panel.buyLabel.setText(buyLabelText);
            if (panel.sellLabel.text !== sellLabelText)
                panel.sellLabel.setText(sellLabelText);
            if (panel.lastBuy !== value.buy) {
                panel.lastBuy = value.buy;
                const symbol = side === 'left' ? this.feed?.leftSymbol : this.feed?.rightSymbol;
                panel.buyValue.setText(`${value.partial ? '~' : ''}${formatMoneyFlowAmount(value.buy, symbol ?? '')}`);
            }
            if (panel.lastSell !== value.sell) {
                panel.lastSell = value.sell;
                const symbol = side === 'left' ? this.feed?.leftSymbol : this.feed?.rightSymbol;
                panel.sellValue.setText(`${value.partial ? '~' : ''}${formatMoneyFlowAmount(value.sell, symbol ?? '')}`);
            }
        }
    }
    showArenaBackdrop(scene, requested) {
        const previous = this.activeBackdrop;
        const key = requested && arenaBackdropKey(requested);
        if (requested && key && scene.textures.exists(key)) {
            if (this.backdropImage)
                this.backdropImage.setTexture(key);
            else
                this.backdropImage = scene.add.image(0, 0, key).setOrigin(0).setDepth(-1);
            const image = this.backdropImage;
            const scale = Math.max(ARENA_WIDTH / image.width, SHELL_ARENA_HEIGHT / image.height);
            const width = image.width * scale;
            const height = image.height * scale;
            // Crop away excess ceiling/floor while keeping the standing plane under the fighters.
            const top = Math.max(SHELL_ARENA_HEIGHT - height, Math.min(0, SHELL_FIGHTER_GROUND - height * requested.floor));
            image.setScale(scale).setPosition((ARENA_WIDTH - width) / 2, top);
            this.activeBackdrop = requested;
        }
        else {
            this.backdropImage?.destroy();
            this.backdropImage = undefined;
            this.activeBackdrop = undefined;
            if (!this.stadiumDrawn) {
                this.drawStadium();
                this.stadiumDrawn = true;
            }
        }
        const original = !this.activeBackdrop;
        this.scenery?.setVisible(original);
        this.stadiumImage?.setVisible(original);
        this.stadiumLights?.setVisible(original);
        this.host.dataset.arenaBackdrop = this.activeBackdrop?.id ?? ORIGINAL_ARENA;
        if (previous && previous !== this.activeBackdrop)
            scene.textures.remove(arenaBackdropKey(previous));
    }
    setupBackdropSelector(scene) {
        const select = this.controls.querySelector('[data-cb-arena-preview]');
        if (!select)
            return;
        select.replaceChildren(new Option('Automatic', ''), new Option('Original', ORIGINAL_ARENA), ...ARENA_BACKDROPS.map(backdrop => new Option(backdrop.label, backdrop.id)));
        select.disabled = false;
        const changeBackdrop = () => {
            const backdrop = select.value === ''
                ? this.matchBackdrop
                : ARENA_BACKDROPS.find(candidate => candidate.id === select.value);
            if (!backdrop || scene.textures.exists(arenaBackdropKey(backdrop))) {
                this.showArenaBackdrop(scene, backdrop);
                return;
            }
            select.disabled = true;
            scene.load.once('complete', () => {
                if (this.disposed)
                    return;
                this.showArenaBackdrop(scene, backdrop);
                select.disabled = false;
            });
            scene.load.image(arenaBackdropKey(backdrop), arenaBackdropUrl(backdrop));
            scene.load.start();
        };
        select.addEventListener('change', changeBackdrop);
        this.onDispose(() => select.removeEventListener('change', changeBackdrop));
    }
    drawStadium() {
        if (this.isCaptureCanvasSurface && this.drawCachedStadium())
            return;
        const g = this.scenery;
        g.fillGradientStyle(0x0b2233, 0x0b2233, 0x04101b, 0x04101b).fillRect(0, 0, 1280, 480);
        g.fillGradientStyle(0x12364b, 0x071a2c, 0x0a1726, 0x0b3545, .45, .22, .08, .36).fillRect(0, 0, 1280, 340);
        for (let side = 0; side < 2; side++) {
            const x = side ? 1180 : 100, color = side ? 0x31d3d0 : 0xb8ff00;
            g.fillStyle(color, .11).fillTriangle(x - 70, 55, x + 70, 55, side ? 980 : 300, 350);
            g.fillStyle(color, .65).fillRoundedRect(x - 52, 45, 104, 5, 2);
            g.fillStyle(0xffffff, .65).fillCircle(x, 48, 8);
            g.lineStyle(2, color, .28).strokeRoundedRect(side ? 1110 : 25, 145, 145, 185, 8);
            g.fillStyle(color, .12).fillRoundedRect(side ? 1115 : 30, 150, 135, 175, 5);
        }
        g.fillStyle(0x092337, .8).fillEllipse(640, 175, 1420, 285);
        for (let row = 0; row < 5; row++) {
            g.lineStyle(3, 0x226484, .25 + row * .04).strokeEllipse(640, 155 + row * 14, 1470 - row * 50, 250 + row * 6);
            for (let x = 35; x < 1280; x += 35) {
                const glow = (x * 37 + row * 19) % 7 === 0;
                g.fillStyle(glow ? 0x9bc6d4 : 0x284454, glow ? .55 : .27).fillCircle(x, 125 + row * 29, glow ? 3 : 2);
            }
        }
        g.fillStyle(0x061828).fillRect(0, 330, 1280, 150);
        g.lineStyle(2, 0x416179, .4).lineBetween(0, 345, 1280, 345);
        for (let i = -6; i <= 6; i++)
            g.lineStyle(2, 0x2786a4, .22).lineBetween(640 + i * 60, 345, 640 + i * 150, 480);
        for (let y = 365; y < 480; y += 28)
            g.lineStyle(1, 0x2786a4, .28).lineBetween(0, y, 1280, y);
        this.stadiumLights = this.scene.add.graphics().setDepth(.4);
        this.stadiumLights.fillStyle(0xb8ff00, .11).fillCircle(97, 237, 51);
        this.stadiumLights.fillStyle(0x31d3d0, .11).fillCircle(1183, 237, 51);
        g.fillStyle(0xb8ff00, .08).fillEllipse(320, 410, 440, 80);
        g.fillStyle(0x31d3d0, .09).fillEllipse(960, 410, 440, 80);
        g.lineStyle(4, 0xb8ff00, .55).lineBetween(25, 355, 180, 355);
        g.lineStyle(4, 0x31d3d0, .55).lineBetween(1100, 355, 1255, 355);
        for (let i = 0; i < 5; i++) {
            g.fillStyle(0xc8ee75, .12).fillCircle(65 + i * 35, 285 + i * 10, 5);
            g.fillStyle(0x73f2ff, .12).fillCircle(1215 - i * 35, 285 + i * 10, 5);
        }
    }
    /** Pre-bakes the static stadium into one Canvas2D bitmap for videoCapture FPS. */
    drawCachedStadium() {
        if (!this.scene)
            return false;
        const key = 'cb-stadium-bg';
        if (this.scene.textures.exists(key))
            this.scene.textures.remove(key);
        const tex = this.scene.textures.createCanvas(key, 1280, 480);
        if (!tex)
            return false;
        const ctx = tex.getContext();
        const roundRectPath = (x, y, w, h, r) => {
            const radius = Math.min(r, w / 2, h / 2);
            ctx.beginPath();
            ctx.moveTo(x + radius, y);
            ctx.lineTo(x + w - radius, y);
            ctx.arcTo(x + w, y, x + w, y + radius, radius);
            ctx.lineTo(x + w, y + h - radius);
            ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
            ctx.lineTo(x + radius, y + h);
            ctx.arcTo(x, y + h, x, y + h - radius, radius);
            ctx.lineTo(x, y + radius);
            ctx.arcTo(x, y, x + radius, y, radius);
            ctx.closePath();
        };
        const bg = ctx.createLinearGradient(0, 0, 0, 480);
        bg.addColorStop(0, '#0b2233');
        bg.addColorStop(1, '#04101b');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1280, 480);
        const glowGrad = ctx.createLinearGradient(0, 0, 1280, 340);
        glowGrad.addColorStop(0, 'rgba(18, 54, 75, 0.45)');
        glowGrad.addColorStop(0.5, 'rgba(10, 23, 38, 0.15)');
        glowGrad.addColorStop(1, 'rgba(11, 53, 69, 0.36)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(0, 0, 1280, 340);
        for (let side = 0; side < 2; side++) {
            const x = side ? 1180 : 100;
            const rgb = side ? '49, 211, 208' : '184, 255, 0';
            ctx.fillStyle = `rgba(${rgb}, 0.11)`;
            ctx.beginPath();
            ctx.moveTo(x - 70, 55);
            ctx.lineTo(x + 70, 55);
            ctx.lineTo(side ? 980 : 300, 350);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = `rgba(${rgb}, 0.65)`;
            roundRectPath(x - 52, 45, 104, 5, 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.beginPath();
            ctx.arc(x, 48, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = `rgba(${rgb}, 0.28)`;
            ctx.lineWidth = 2;
            roundRectPath(side ? 1110 : 25, 145, 145, 185, 8);
            ctx.stroke();
            ctx.fillStyle = `rgba(${rgb}, 0.12)`;
            roundRectPath(side ? 1115 : 30, 150, 135, 175, 5);
            ctx.fill();
        }
        ctx.fillStyle = 'rgba(9, 35, 55, 0.8)';
        ctx.beginPath();
        ctx.ellipse(640, 175, 710, 142.5, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let row = 0; row < 5; row++) {
            ctx.strokeStyle = `rgba(34, 100, 132, ${0.25 + row * 0.04})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(640, 155 + row * 14, (1470 - row * 50) / 2, (250 + row * 6) / 2, 0, 0, Math.PI * 2);
            ctx.stroke();
            for (let x = 35; x < 1280; x += 35) {
                const glow = (x * 37 + row * 19) % 7 === 0;
                ctx.fillStyle = glow ? 'rgba(155, 198, 212, 0.55)' : 'rgba(40, 68, 84, 0.27)';
                ctx.beginPath();
                ctx.arc(x, 125 + row * 29, glow ? 3 : 2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.fillStyle = '#061828';
        ctx.fillRect(0, 330, 1280, 150);
        ctx.strokeStyle = 'rgba(65, 97, 121, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 345);
        ctx.lineTo(1280, 345);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(39, 134, 164, 0.22)';
        ctx.lineWidth = 2;
        for (let i = -6; i <= 6; i++) {
            ctx.beginPath();
            ctx.moveTo(640 + i * 60, 345);
            ctx.lineTo(640 + i * 150, 480);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(39, 134, 164, 0.28)';
        ctx.lineWidth = 1;
        for (let y = 365; y < 480; y += 28) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(1280, y);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(184, 255, 0, 0.08)';
        ctx.beginPath();
        ctx.ellipse(320, 410, 220, 40, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(49, 211, 208, 0.09)';
        ctx.beginPath();
        ctx.ellipse(960, 410, 220, 40, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(184, 255, 0, 0.55)';
        ctx.beginPath();
        ctx.moveTo(25, 355);
        ctx.lineTo(180, 355);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(49, 211, 208, 0.55)';
        ctx.beginPath();
        ctx.moveTo(1100, 355);
        ctx.lineTo(1255, 355);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
            ctx.fillStyle = 'rgba(200, 238, 117, 0.12)';
            ctx.beginPath();
            ctx.arc(65 + i * 35, 285 + i * 10, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(115, 242, 255, 0.12)';
            ctx.beginPath();
            ctx.arc(1215 - i * 35, 285 + i * 10, 5, 0, Math.PI * 2);
            ctx.fill();
        }
        for (const side of ['left', 'right']) {
            const x = side === 'left' ? 97 : 1183;
            ctx.fillStyle = side === 'left' ? 'rgba(184, 255, 0, 0.11)' : 'rgba(49, 211, 208, 0.11)';
            ctx.beginPath();
            ctx.arc(x, 237, 51, 0, Math.PI * 2);
            ctx.fill();
        }
        tex.refresh();
        this.stadiumTextureKey = key;
        this.stadiumImage = this.scene.add.image(640, 240, key).setDepth(-1);
        return true;
    }
    resetArcadeTurboCollectorsByThird() {
        this.collectorsByThird = {
            early: emptyCollectorThird(),
            middle: emptyCollectorThird(),
            late: emptyCollectorThird(),
        };
    }
    arcadeTurboWindowBounds() {
        const rounds = this.replayHistory.length > 0 ? this.replayHistory : this.replaySourceRounds();
        if (rounds.length > 0) {
            return {
                startMs: rounds[0].left.openTime,
                endMs: rounds[rounds.length - 1].left.closeTime,
            };
        }
        if (this.feed?.matchStartTime != null) {
            const win = requiredMatchWindow(this.feed.matchStartTime, this.feed.matchEndTime);
            if (win.requiredRounds > 0) {
                return {
                    startMs: win.firstRequiredOpen,
                    endMs: win.firstRequiredOpen + win.requiredRounds * PERIOD,
                };
            }
        }
        return undefined;
    }
    officialHistoricalDurationMs() {
        const rounds = this.replayHistory.length > 0 ? this.replayHistory : this.replaySourceRounds();
        if (this.isArcadeTurbo && rounds.length > 0) {
            return rounds.length * PERIOD;
        }
        if (this.isArcadeTurbo && this.feed?.matchStartTime != null) {
            const win = requiredMatchWindow(this.feed.matchStartTime, this.feed.matchEndTime);
            if (win.requiredRounds > 0)
                return win.requiredRounds * PERIOD;
        }
        return this.matchLimit();
    }
    receiveOfficialMatch(official) {
        this.officialMatch = official ? { ...official } : undefined;
        if (this.isArcadeTurbo && this.lastMoneyFlowPayload) {
            this.historicalMoneyFlow.load(this.lastMoneyFlowPayload, this.arcadeTurboWindowBounds());
        }
    }
    receive(feed, reconcile = false) {
        if (this.disposed || this.captureFrozen)
            return;
        if (!this.feed || this.feed.matchId !== feed.matchId) {
            this.history = [];
            this.renderedRounds = [];
            this.arcadeTurboVisualElapsed = 0;
            this.resetArcadeTurboCollectorsByThird();
            this.market.clear();
            this.clock.clear();
            this.territory.reset();
            this.active = undefined;
            this.combatElapsed = 0;
            this.state.reset();
            this.autoplayInitialized = false;
            this.catchUpReplay = false;
            this.terminal = false;
            this.lastClosedRoundId = undefined;
            this.closeDisplayUntil = 0;
            this.resetRoundFreeze();
            this.resetFinale();
            this.clearDialogue();
            this.resetCharacterBehavior(feed.matchId);
        }
        this.feed = feed;
        this.pendingReconcile || (this.pendingReconcile = reconcile);
        if (!this.isCaptureCanvasSurface && !this.options.socialCapture && !this.options.mockFlow) {
            this.moneyFlow?.setLiveMatch(feed.matchId, feed.leftSymbol, feed.rightSymbol, this.mode === 'live' && !feed.finished);
        }
        if (feed.serverTime != null && Number.isFinite(feed.serverTime)) {
            this.serverAnchorMs = feed.serverTime;
            this.serverReceivedAt = performance.now();
        }
        if (!this.scene)
            return;
        for (const side of ['left', 'right']) {
            const candle = feed[side];
            const previous = this.market.get(side);
            if (candle && this.market.accept(side, candle)) {
                this.audio.play('data_tick');
                if (previous && Math.sign(previous.close - previous.open) !== Math.sign(candle.close - candle.open) && candle.close !== candle.open)
                    this.audio.play(candle.close > candle.open ? 'buy_green' : 'sell_red');
                this.prices[side].push(candle.close);
                if (this.prices[side].length > 30)
                    this.prices[side].shift();
            }
        }
        const known = new Set(this.history.map(r => r.id));
        const fresh = feed.rounds.filter(r => r.matchId === feed.matchId && validRound(r) && !known.has(r.id)
            && (feed.matchStartTime == null || (this.isArcadeTurbo ? roundInRequiredMatch(r, feed.matchStartTime, feed.matchEndTime) : roundInMatch(r, feed.matchStartTime, feed.matchEndTime))));
        this.history.push(...fresh);
        this.history.sort((a, b) => a.left.openTime - b.left.openTime);
        if (this.isArcadeTurbo && this.lastMoneyFlowPayload && fresh.length > 0) {
            this.historicalMoneyFlow.load(this.lastMoneyFlowPayload, this.arcadeTurboWindowBounds());
        }
        for (const round of fresh) {
            const receivedAtUtc = Date.now();
            this.resolutionReceivedAt.set(round.id, receivedAtUtc);
            this.traceRound('resolution_received', round, {
                resolutionReceivedAtUtc: receivedAtUtc,
                candleConfirmedAtUtc: round.confirmedAtTime ?? null,
                resolutionCreatedAtUtc: round.confirmedAtTime ?? null,
                confirmationToReceiveMs: round.confirmedAtTime == null ? null : receivedAtUtc - round.confirmedAtTime,
            });
        }
        if (!this.options.socialCapture && !this.autoplayInitialized && feed.matchStartTime != null) {
            this.autoplayInitialized = true;
            // A user joining a live match adopts persisted state directly.
            // Replaying previously resolved rounds would duplicate results and
            // break the boundary of the candle currently forming.
            this.mode = 'live';
            this.started = true;
            this.reconcile();
            this.host.dataset.mode = this.mode;
            this.hud.get('mode')?.setText(this.mode.toUpperCase() + ' · 5M');
        }
        if (this.mode === 'live') {
            // Social capture owns its state through mountCapturePoster below:
            // a generic reconcile would settle the finale before the poster
            // frame resets presentation and then block finish() forever.
            if (this.options.socialCapture)
                this.pendingReconcile = false;
            else if (this.pendingReconcile)
                this.reconcile();
            else
                for (const round of fresh)
                    this.clock.enqueue(round);
            this.resolvePendingRoundFreeze();
            if (!this.options.socialCapture && !this.terminal)
                this.hud.get('status')?.setText(this.text(feed.finished ? 'finished' : feed.status === 'live' ? 'forming' : 'waiting'));
        }
        else if (this.mode === 'replay')
            this.hud.get('status')?.setText(this.text('forming'));
        this.setLogo('left', feed.leftSymbol);
        this.setLogo('right', feed.rightSymbol);
        this.releaseUnusedLogoTextures();
        this.hud.get('leftName')?.setText(displaySymbol(feed.leftSymbol));
        this.hud.get('rightName')?.setText(displaySymbol(feed.rightSymbol));
        if (this.options.socialCapture) {
            this.mountCapturePoster();
            return;
        }
        this.updateMarket();
        if (!this.paused) {
            this.ensureFrameLoop();
            this.updateClocks();
        }
        this.updateDashboard(true);
        if (!this.paused && feed.finished && this.mode === 'live' && !this.active && this.clock.count === 0)
            this.finish();
        this.maybeFreezeForCapture();
    }
    /**
     * The Phaser visibility handler pauses its frame loop on blur.  Wake it
     * whenever a visible renderer receives replay state so direct navigation
     * into a completed social match cannot wait for a later focus transition.
     */
    ensureFrameLoop() {
        if (!this.disposed && !this.paused && !document.hidden && !this.captureStepped)
            this.game.loop.wake();
    }
    // Social capture mounts one poster frame directly: the persisted history is
    // applied without cinematics and the fighters hold their final pose, so the
    // capture never runs the replay timeline. A captureTarget may pin a specific
    // confrontation/phase for frame-accurate deterministic screenshots.
    mountCapturePoster() {
        this.clearDialogue();
        this.autoplayInitialized = true;
        this.mode = 'live';
        this.started = true;
        this.catchUpReplay = false;
        this.active = undefined;
        this.combatElapsed = 0;
        this.clock.clear();
        this.territory.reset();
        this.state.reset();
        this.completedRounds = 0;
        this.updateMarket();
        const rounds = this.history;
        const target = this.options.captureTarget;
        const total = rounds.length;
        const focus = total === 0 ? null : Math.max(0, Math.min(total - 1, Math.round(target?.round ?? total - 1)));
        const phase = target?.phase ?? null;
        const midBattle = phase !== null && ['SPAWNING', 'APPROACHING', 'ATTACKING', 'COLLISION', 'DESTROYING'].includes(phase);
        const applyCount = focus == null ? 0 : focus + (midBattle ? 0 : 1);
        for (const r of rounds.slice(0, applyCount)) {
            this.territory.apply(r);
            this.clock.enqueue(r);
        }
        while (this.clock.next()) { /* deduplication baseline only, no cinematics */ }
        this.completedRounds = applyCount;
        this.left?.root.setPosition(330, this.shell ? 185 : 260);
        this.right?.root.setPosition(950, this.shell ? 185 : 260);
        this.left?.resetPresentation();
        this.right?.resetPresentation();
        const focused = focus == null ? undefined : rounds[focus];
        if (focused) {
            const range = sharedRange([focused.left, focused.right]);
            this.left?.setCandle(focused.left, range, true);
            this.right?.setCandle(focused.right, range, true);
            if (phase) {
                const asPhase = phase;
                this.left?.setPose(asPhase, focused.winner === 'left', focused.winner === 'draw');
                this.right?.setPose(asPhase, focused.winner === 'right', focused.winner === 'draw');
            }
        }
        // Asset logos load asynchronously: hold the poster until the textures
        // settle so the captured frame never shows a placeholder.
        const settle = () => {
            if (this.disposed || this.captureFrozen)
                return;
            if (this.loadingLogos.size > 0) {
                this.scene?.load.once('complete', settle);
                return;
            }
            if (phase)
                this.freezeForCapture(true);
            else if (this.feed?.finished)
                this.finish();
            else
                this.freezeForCapture();
        };
        settle();
    }
    reconcile() {
        if (!this.terminal)
            this.clearDialogue();
        this.active = undefined;
        this.state.reset();
        this.clock.clear();
        this.territory.reset();
        this.tile?.destroy();
        this.tile = undefined;
        this.dropTarget = undefined;
        for (const e of this.effects)
            e.image.destroy();
        this.effects = [];
        for (const r of this.history) {
            this.territory.apply(r);
            this.clock.enqueue(r);
        }
        while (this.clock.next()) { /* establish deduplication baseline without cinematics */ }
        this.pendingReconcile = false;
        this.hud.get('result')?.setText('');
        this.left?.resetPresentation();
        this.right?.resetPresentation();
        this.left?.root.setPosition(330, this.shell ? 185 : 260);
        this.right?.root.setPosition(950, this.shell ? 185 : 260);
        this.drawTerritory();
        this.updateMarket();
        this.completedRounds = this.history.length;
        if (this.feed?.finished)
            this.finish();
        // Rebuilds clear every pose, so an already-decided match settles the
        // cinematic again to restore the definitive composition.
        if (this.terminal)
            this.finaleSequence.settle(phase => this.enterFinale(phase));
        this.updateDashboard(true);
    }
    updateMarket() {
        if (this.mode === "replay")
            return;
        if (this.isRoundFreezeActive())
            return;
        const a = this.market.get('left'), b = this.market.get('right');
        for (const [side, c] of [['left', a], ['right', b]])
            if (c) {
                const pct = (c.close / c.open - 1) * 100;
                this.hud.get(side + 'Strength')?.setText(this.text('nextStrength') + ' ' + (c.strength?.toFixed(1) ?? '—'));
                this.hud.get(side + 'Price')?.setText(c.close.toLocaleString(undefined, { maximumSignificantDigits: 10 }) + '  ' + (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%');
            }
        this.drawCharts();
        if (this.active)
            return;
        const range = sharedRange([a, b].filter((x) => !!x));
        if (a)
            this.left?.setCandle(a, range);
        if (b)
            this.right?.setCandle(b, range);
    }
    command(action, value) {
        if (this.disposed)
            return;
        // Social capture never runs playback: only the idempotent freeze exists.
        if (this.options.socialCapture && action !== 'socialFreeze')
            return;
        if (this.options.mockFlow && action === 'mockFlow' && value != null && [0, 1, 2, 3].includes(value)) {
            this.mockLevel = value;
            this.nextMockAt = this.time;
            if (!value)
                this.moneyFlow?.reset();
            this.updateMoneyFlowPanels();
            return;
        }
        if (this.options.mockFlow && action === 'mockFight') {
            this.seekRound(Math.max(0, this.focusRound));
            return;
        }
        this.audio.unlock();
        if (['start', 'replay', 'restart', 'live'].includes(action))
            this.audio.play('menu_select');
        if (action === 'start') {
            this.started = true;
            this.paused = false;
            this.audio.loop('arena');
        }
        if (action === 'pause') {
            this.paused = !this.paused;
            this.audio.play('pause');
            if ((this.options.videoCapture || this.options.arcadeTurboCapture) && this.captureTimeline) {
                if (this.paused)
                    this.captureClock.pause();
                else
                    this.captureClock.start();
            }
            if (this.paused)
                this.audio.pause();
            else
                this.audio.loop('arena');
        }
        if (action === 'mute') {
            this.audio.configure(this.audio.master, this.audio.musicVolume, this.audio.effectsVolume, !this.audio.muted);
            this.audio.loop(this.started ? 'arena' : 'menu');
        }
        if (action === 'volume')
            this.audio.configure(value ?? .65, this.audio.musicVolume, this.audio.effectsVolume, this.audio.muted);
        if (action === 'music')
            this.audio.configure(this.audio.master, value ?? .35, this.audio.effectsVolume, this.audio.muted);
        if (action === 'effects')
            this.audio.configure(this.audio.master, this.audio.musicVolume, value ?? .7, this.audio.muted);
        if (action === 'speed' && [1, 2, 5, 10].includes(value ?? 0))
            this.setSpeed(value);
        if (action === 'fullscreen') {
            if (document.fullscreenElement)
                void document.exitFullscreen().catch(() => { });
            else
                void this.host.parentElement?.requestFullscreen().catch(() => { });
        }
        if (action === 'replay') {
            this.catchUpReplay = false;
            this.replayHistory = this.history.map(r => ({ ...r, left: { ...r.left }, right: { ...r.right } }));
            this.mode = 'replay';
            this.restart();
        }
        if (action === 'live' && this.options.mode === 'live') {
            this.catchUpReplay = false;
            this.mode = 'live';
            this.terminal = false;
            this.setSpeed(1);
            this.reconcile();
        }
        if (action === 'restart')
            this.restart();
        if (action === 'history')
            this.showAllHistory = !this.showAllHistory;
        if (action === 'socialFreeze')
            this.freezeForCapture();
        // Timeline inspection commands (dev tooling). They only move the
        // replay simulation clock; production controls never emit them.
        if (action === 'seek' && Number.isFinite(value))
            this.seekRound(Number(value));
        if (action === 'step' && Number.isFinite(value))
            this.seekRound(this.focusRound + (Number(value) < 0 ? -1 : 1));
        if (action === 'replayRound' && Number.isFinite(value)) {
            this.seekRound(Number(value));
            this.started = true;
            this.paused = false;
            this.audio.unlock();
            this.audio.loop('arena');
        }
        if (action === 'end')
            this.seekRound(this.replaySourceRounds().length);
        if (action === 'freeze')
            this.devFreeze();
        if (action === 'resume')
            this.devResume();
        this.host.dataset.paused = String(this.paused);
        this.host.dataset.mode = this.mode;
        this.hud.get('mode')?.setText(this.mode.toUpperCase() + ' · 5M');
        this.controls.querySelector('[data-cb-action="pause"]')?.setAttribute('aria-pressed', String(this.paused));
        this.controls.querySelector('[data-cb-action="mute"]')?.setAttribute('aria-pressed', String(!this.audio.muted));
        this.updateDashboard(true);
    }
    setSpeed(speed) {
        this.speed = speed;
        const select = this.controls.querySelector('[data-cb-action="speed"]');
        if (select)
            select.value = String(speed);
    }
    restart() {
        this.captureClock.reset();
        this.captureStepped = false;
        this.clearDialogue();
        delete this.host.dataset.finished;
        this.resetRoundFreeze();
        this.active = undefined;
        this.combatElapsed = 0;
        this.clock.clear();
        this.territory.reset();
        this.state.reset();
        this.market.clear();
        this.completedRounds = 0;
        this.replayElapsed = 0;
        this.renderedRounds = [];
        this.arcadeTurboVisualElapsed = 0;
        this.terminal = false;
        this.time = 0;
        this.resetFinale();
        this.tile?.destroy();
        this.tile = undefined;
        this.dropTarget = undefined;
        this.demoIndex = 0;
        this.demoElapsed = 0;
        this.replayIndex = 0;
        this.focusRound = -1;
        for (const effect of this.effects)
            effect.image.destroy();
        this.effects = [];
        this.flash = 0;
        this.lineFlash?.clear();
        this.left?.resetPresentation();
        this.right?.resetPresentation();
        this.left?.root.setPosition(330, this.shell ? 185 : 260);
        this.right?.root.setPosition(950, this.shell ? 185 : 260);
        this.resetCharacterBehavior(this.feed?.matchId ?? 0);
        this.started = true;
        this.paused = false;
        this.hud.get('result')?.setText('');
        if (this.isCaptureCanvasSurface)
            this.hud.get('status')?.setText('');
        if (this.isArcadeTurbo) {
            this.resetArcadeTurboCollectorsByThird();
            if (this.lastMoneyFlowPayload) {
                this.historicalMoneyFlow.load(this.lastMoneyFlowPayload, this.arcadeTurboWindowBounds());
            }
            else {
                this.historicalMoneyFlow.reset();
            }
            this.arcadeTurboAudio.reset();
            this.moneyFlow?.reset();
            this.audioPreview?.resetTriggered();
            this.lastArcadeTurboAudioSec = -1;
            const mfAvailable = Boolean(this.moneyFlowCoverage?.available);
            if (this.feed) {
                this.moneyFlow?.setHistoricalMatch(this.feed.matchId, this.feed.leftSymbol, this.feed.rightSymbol, mfAvailable);
            }
            this.updateMoneyFlowPanels();
        }
        this.drawTerritory();
        this.audio.loop('arena');
        if (this.mode === 'live')
            this.reconcile();
        if (this.mode === 'demo')
            this.history = [];
        this.updateClocks();
    }
    replaySourceRounds() {
        return [...this.history].sort((a, b) => a.left.openTime - b.left.openTime);
    }
    /**
     * Seek the replay simulation to a confrontation boundary. Rounds before the
     * target are applied instantly (no cinematics), every transient visual is
     * cleared first, and the shared simulation clock lands on the close of the
     * target candle so the requested confrontation plays on the next tick.
     */
    seekRound(index) {
        if (this.disposed || this.options.socialCapture)
            return;
        const all = this.replaySourceRounds();
        const total = all.length;
        const n = Math.max(0, Math.min(Math.round(index), total));
        this.clearDialogue();
        this.time = 0;
        this.active = undefined;
        this.combatElapsed = 0;
        this.clock.clear();
        this.territory.reset();
        this.state.reset();
        this.market.clear();
        this.tile?.destroy();
        this.tile = undefined;
        this.dropTarget = undefined;
        for (const effect of this.effects)
            effect.image.destroy();
        this.effects = [];
        this.flash = 0;
        this.lineFlash?.clear();
        this.left?.clearCandle();
        this.right?.clearCandle();
        this.left?.resetPresentation();
        this.right?.resetPresentation();
        this.left?.root.setPosition(330, this.shell ? 185 : 260);
        this.right?.root.setPosition(950, this.shell ? 185 : 260);
        this.resetCharacterBehavior(this.feed?.matchId ?? 0);
        this.left?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        this.right?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        this.roundEvent = 'none';
        this.combatSequencer.left.reset();
        this.combatSequencer.right.reset();
        this.combatPlans = { left: undefined, right: undefined };
        this.mode = 'replay';
        this.autoplayInitialized = true;
        this.catchUpReplay = false;
        this.terminal = false;
        this.resetFinale();
        delete this.host.dataset.finished;
        this.replayHistory = all.map(r => ({ ...r, left: { ...r.left }, right: { ...r.right } }));
        this.replayIndex = n;
        for (const round of all.slice(0, n))
            this.territory.apply(round);
        this.completedRounds = n;
        this.focusRound = Math.min(n, Math.max(0, total - 1));
        this.replayElapsed = total > 0 && n >= total ? this.matchLimit()
            : Math.min(this.matchLimit(), (n + 1) * PERIOD);
        this.started = true;
        this.paused = false;
        this.hud.get('result')?.setText('');
        this.drawTerritory();
        this.updateClocks();
        this.updateDashboard(true);
        this.host.dataset.mode = this.mode;
        this.hud.get('mode')?.setText(this.mode.toUpperCase() + ' · 5M');
        if (total > 0 && n >= total && this.feed?.finished)
            this.finish();
    }
    /** Freeze fighters mid-pose so sprites/frames can be inspected. */
    devFreeze() {
        if (this.disposed)
            return;
        this.paused = true;
        this.audio.pause();
        this.left?.freezePose();
        this.right?.freezePose();
        this.host.dataset.paused = 'true';
        this.updateDashboard(true);
    }
    devResume() {
        if (this.disposed)
            return;
        this.paused = false;
        this.left?.releaseFrame();
        this.right?.releaseFrame();
        if (this.started && !this.terminal)
            this.audio.loop('arena');
        this.host.dataset.paused = 'false';
        this.updateDashboard(true);
    }
    /** Frame/state inspection payload for the development panel. */
    inspect() {
        const fighter = (renderer) => renderer ? {
            animation: renderer.poseAction,
            direction: renderer.poseDirection,
            phase: renderer.posePhase,
            frame: renderer.frameName,
            frozen: renderer.isFrozen,
            finalState: renderer.finalVisualState,
            overlays: renderer.overlayKinds,
            x: renderer.root.x,
            y: renderer.root.y,
            geometry: renderer.geometry ?? null
        } : null;
        return {
            mode: this.mode,
            paused: this.paused,
            started: this.started,
            speed: this.speed,
            terminal: this.terminal,
            finished: this.host.dataset.finished === 'true',
            phase: this.state.phase,
            progress: this.state.progress,
            finalePhase: this.finaleSequence.phase,
            finaleRunning: this.finaleSequence.running,
            finaleSettled: this.finaleSequence.settled,
            completedRounds: this.completedRounds,
            focusRound: this.focusRound,
            replayIndex: this.replayIndex,
            replayElapsed: this.replayElapsed,
            activeRoundId: this.active?.id ?? null,
            moneyFlow: this.moneyFlow?.inspect() ?? null,
            captureFrame: this.host.dataset.captureFrame ?? 'none',
            totalRounds: this.replaySourceRounds().length,
            left: fighter(this.left),
            right: fighter(this.right)
        };
    }
    receiveMoneyFlowHistory(payload) {
        this.moneyFlowHistoryLoaded = true;
        this.lastMoneyFlowPayload = payload;
        this.moneyFlowCoverage = payload?.coverage ?? null;
        this.historicalMoneyFlow.load(payload, this.isArcadeTurbo ? this.arcadeTurboWindowBounds() : undefined);
        this.host.dataset.moneyFlowAvailable = String(Boolean(this.moneyFlowCoverage?.available));
        if (this.isArcadeTurbo && this.feed) {
            this.moneyFlow?.setHistoricalMatch(this.feed.matchId, this.feed.leftSymbol, this.feed.rightSymbol, Boolean(this.moneyFlowCoverage?.available));
            this.updateMoneyFlowPanels();
        }
    }
    setArcadeTurboDensity(partial) {
        this.arcadeTurboDensity = normalizeArcadeTurboDensity({ ...this.arcadeTurboDensity, ...partial });
        return this.moneyFlow?.updateDensityConfig(this.arcadeTurboDensity) ?? this.arcadeTurboDensity;
    }
    getArcadeTurboMoneyFlowMetrics() {
        const stats = this.moneyFlow?.getArcadeTurboStats() ?? {
            angelCyclesStarted: 0,
            angelCyclesCompleted: 0,
            demonCyclesStarted: 0,
            demonCyclesCompleted: 0,
            activeAngels: 0,
            activeDemons: 0,
            positiveBagsEmitted: 0,
            negativeBagsEmitted: 0,
            waitingBags: 0,
            activeTerminalFx: 0,
        };
        const collectorsByThird = {
            early: { ...this.collectorsByThird.early },
            middle: { ...this.collectorsByThird.middle },
            late: { ...this.collectorsByThird.late },
        };
        const coveredBattleThirds = ['early', 'middle', 'late']
            .filter(key => collectorsByThird[key].angelsCompleted + collectorsByThird[key].demonsCompleted > 0)
            .length;
        return {
            moneyFlowEventsLoaded: this.historicalMoneyFlow.eventsLoaded,
            moneyFlowEventsProcessed: this.historicalMoneyFlow.eventsProcessed,
            moneyFlowEventsDeduplicated: this.historicalMoneyFlow.eventsDeduplicated,
            angelCyclesStarted: stats.angelCyclesStarted,
            angelCyclesCompleted: stats.angelCyclesCompleted,
            demonCyclesStarted: stats.demonCyclesStarted,
            demonCyclesCompleted: stats.demonCyclesCompleted,
            positiveBagsEmitted: stats.positiveBagsEmitted,
            negativeBagsEmitted: stats.negativeBagsEmitted,
            activeAngels: stats.activeAngels,
            activeDemons: stats.activeDemons,
            waitingBags: stats.waitingBags,
            activeTerminalFx: stats.activeTerminalFx,
            collectorsByThird,
            coveredBattleThirds,
            moneyFlowCoverage: this.moneyFlowCoverage,
        };
    }
    getArcadeTurboAudioTimeline(startSeconds, endSeconds) {
        const events = startSeconds != null && endSeconds != null
            ? this.arcadeTurboAudio.eventsInRange(startSeconds, endSeconds)
            : this.arcadeTurboAudio.allEvents();
        return { events, audit: this.arcadeTurboAudio.audit() };
    }
    async configureArcadeTurboAudio(volumes) {
        this.audioPreview?.configure(volumes);
        if (volumes.muted === false && !this.paused && this.options.arcadeTurboPreview) {
            await this.audioPreview?.unlock();
            this.audioPreview?.startMusic();
        }
        else if (volumes.muted === true) {
            this.audioPreview?.stopMusic();
        }
    }
    async playArcadeTurboPreview() {
        if (!this.options.arcadeTurboPreview || this.disposed)
            return;
        const currentSec = this.captureVideoElapsed / 1000;
        const totalSec = (this.captureTimeline?.totalMs ?? 120000) / 1000;
        const startSec = currentSec >= totalSec - 0.05 ? 0 : currentSec;
        if (!this.capturePrepared || startSec === 0) {
            this.prepareVideoCaptureSegment({ videoStartSeconds: startSec, roundWindowSeconds: 100, finaleWindowSeconds: 20, captureFps: 15 });
        }
        await this.audioPreview?.unlock();
        this.audioPreview?.startMusic();
        this.lastArcadeTurboAudioSec = this.captureVideoElapsed / 1000;
        this.startPreparedVideoCapture({ videoStartSeconds: this.captureVideoElapsed / 1000, roundWindowSeconds: 100, finaleWindowSeconds: 20 });
    }
    pauseArcadeTurboPreview() {
        if (!this.options.arcadeTurboPreview || this.disposed)
            return;
        this.paused = true;
        this.captureClock.pause();
        this.audioPreview?.stopMusic();
        this.host.dataset.paused = 'true';
        this.updateDashboard(true);
    }
    scrubArcadeTurboPreview(videoSeconds) {
        const clamped = Math.max(0, Math.min(120, Number(videoSeconds) || 0));
        this.audioPreview?.stopMusic();
        this.prepareVideoCaptureSegment({ videoStartSeconds: clamped, roundWindowSeconds: 100, finaleWindowSeconds: 20, captureFps: 15 });
        const state = this.stepVideoCaptureTo(clamped);
        this.paused = true;
        this.host.dataset.paused = 'true';
        return state;
    }
    scanArcadeTurboTimeline(settings) {
        const roundWindow = Number(settings?.roundWindowSeconds ?? 100);
        const finaleWindow = Number(settings?.finaleWindowSeconds ?? 20);
        const total = roundWindow + finaleWindow;
        const captureFps = Number(settings?.captureFps ?? 15);
        this.prepareVideoCaptureSegment({
            videoStartSeconds: total,
            videoEndSeconds: total,
            roundWindowSeconds: roundWindow,
            finaleWindowSeconds: finaleWindow,
            captureFps,
        });
        const finalState = this.captureState();
        const audioTimeline = this.getArcadeTurboAudioTimeline();
        const moneyFlowMetrics = this.getArcadeTurboMoneyFlowMetrics();
        this.prepareVideoCaptureSegment({
            videoStartSeconds: 0,
            videoEndSeconds: total,
            roundWindowSeconds: roundWindow,
            finaleWindowSeconds: finaleWindow,
            captureFps,
        });
        return {
            finalState,
            audioTimeline,
            moneyFlowMetrics,
        };
    }
    evaluateOfficialMatchValid(rounds, renderedScore, officialScore, expectedRounds) {
        if (!this.feed || rounds.length === 0 || rounds.length !== expectedRounds)
            return false;
        if (this.officialMatch?.rounds && this.officialMatch.rounds.length > 0) {
            if (this.officialMatch.rounds.length !== rounds.length)
                return false;
            for (let i = 0; i < rounds.length; i++) {
                const a = rounds[i];
                const b = this.officialMatch.rounds[i];
                if (a.id !== b.id || a.left.openTime !== b.openTime || a.winner !== b.winner)
                    return false;
            }
        }
        if (this.terminal) {
            if (officialScore == null)
                return false;
            if (this.completedRounds !== expectedRounds)
                return false;
            if (renderedScore.left !== officialScore.left || renderedScore.right !== officialScore.right)
                return false;
            if (this.mode === 'replay') {
                if (this.renderedRounds.length !== expectedRounds)
                    return false;
                for (let i = 0; i < this.renderedRounds.length; i++) {
                    const rr = this.renderedRounds[i];
                    const src = rounds[i];
                    if (!src || rr.id !== src.id || rr.openTime !== src.left.openTime || rr.winner !== src.winner)
                        return false;
                }
            }
        }
        return true;
    }
    captureState(videoStartedAt = 0) {
        const rounds = this.replayHistory.length > 0 ? this.replayHistory : this.replaySourceRounds();
        const total = rounds.length;
        const finished = (this.feed?.finished === true && this.feed.status === 'finished')
            || (this.officialMatch != null && (this.officialMatch.isFinished === true || this.officialMatch.finished === true));
        const officialLeft = this.officialMatch?.scoreLeft ?? this.officialMatch?.scoreA ?? this.feed?.scoreLeft ?? this.territory.score.left;
        const officialRight = this.officialMatch?.scoreRight ?? this.officialMatch?.scoreB ?? this.feed?.scoreRight ?? this.territory.score.right;
        const renderedScore = { ...this.territory.score };
        const officialScore = finished ? { left: officialLeft, right: officialRight } : null;
        const expectedRounds = this.isArcadeTurbo
            ? (this.officialMatch?.expectedConfrontations ?? (total > 0 ? total : (this.feed?.expectedRounds ?? MATCH_ROUNDS)))
            : (total > 0 ? total : (this.feed?.expectedRounds ?? MATCH_ROUNDS));
        const historicalDurationSeconds = this.officialHistoricalDurationMs() / 1000;
        const bounds = this.arcadeTurboWindowBounds();
        const currentRound = this.active
            ? Math.max(1, this.replayIndex)
            : this.terminal
                ? total
                : Math.min(total, this.completedRounds + 1);
        const officialMatchValid = this.isArcadeTurbo
            ? this.evaluateOfficialMatchValid(rounds, renderedScore, officialScore, expectedRounds)
            : (officialScore == null || (renderedScore.left === officialScore.left && renderedScore.right === officialScore.right));
        return {
            matchId: this.feed?.matchId ?? null,
            videoFormat: this.isArcadeTurbo ? 'arcade_turbo' : 'replay_cinematic',
            isFinished: finished,
            durationSeconds: historicalDurationSeconds,
            historyPoints: total,
            expectedRounds,
            moneyFlowLoaded: this.moneyFlowHistoryLoaded,
            moneyFlowAvailable: Boolean(this.moneyFlowCoverage?.available),
            moneyFlowUnavailableReason: this.moneyFlowCoverage?.unavailableReason ?? (this.moneyFlowHistoryLoaded ? 'no_money_flow_history' : 'loading'),
            moneyFlowCoverage: this.moneyFlowCoverage,
            videoSeconds: this.isCaptureCanvasSurface ? this.captureVideoElapsed / 1000 : videoStartedAt > 0 ? Math.max(0, (performance.now() - videoStartedAt) / 1000) : 0,
            renderProgress: total === 0 ? 0 : Math.min(1, this.completedRounds / total),
            completed: finished && this.terminal && this.completedRounds === total,
            finalScore: officialScore,
            officialScore,
            renderedScore,
            scoreMatchesOfficial: officialScore != null && renderedScore.left === officialScore.left && renderedScore.right === officialScore.right,
            officialMatch: this.officialMatch ?? null,
            officialMatchValid,
            historicalPositionSeconds: this.replayElapsed / 1000,
            timelinePositionSeconds: this.captureVideoElapsed / 1000,
            plannedVideoDurationSeconds: (this.captureTimeline?.totalMs ?? 120000) / 1000,
            currentRound,
            completedRounds: this.completedRounds, totalRounds: total,
            combatPhase: this.state.phase,
            finalePhase: this.finaleSequence.running ? this.finaleSequence.phase : null,
            historicalSpeed: this.speed,
            progress: this.captureTimeline ? Math.min(1, this.captureVideoElapsed / this.captureTimeline.totalMs) : 0,
            logicalMatchState: {
                currentRound,
                completedRounds: this.completedRounds,
                totalRounds: total,
                expectedRounds,
                renderedScore,
                officialScore,
                renderedRounds: this.renderedRounds.map(r => ({ ...r })),
                combatPhase: this.state.phase,
                finalePhase: this.finaleSequence.running ? this.finaleSequence.phase : null,
                terminal: this.terminal,
            },
            historicalClock: {
                startUtcMs: bounds?.startMs ?? this.feed?.matchStartTime ?? null,
                currentUtcMs: bounds?.startMs != null ? bounds.startMs + this.replayElapsed : null,
                elapsedSeconds: this.replayElapsed / 1000,
                durationSeconds: historicalDurationSeconds,
                speed: this.captureTimeline?.historicalSpeed ?? this.speed,
            },
            visualClock: {
                videoElapsedSeconds: this.captureVideoElapsed / 1000,
                visualElapsedSeconds: this.arcadeTurboVisualElapsed / 1000,
                combatVisualScale: this.captureTimeline?.combatVisualScale ?? this.captureTimeline?.animationScale ?? 1,
                finaleVisualScale: this.captureTimeline?.finaleVisualScale ?? this.captureTimeline?.finaleScale ?? 1,
                moneyFlowVisualScale: 1,
            },
        };
    }
    captureMetadata() {
        const rounds = this.replaySourceRounds();
        const total = rounds.length;
        const durationSeconds = this.officialHistoricalDurationMs() / 1000;
        const roundWindowSeconds = 100, finaleWindowSeconds = 20;
        const officialLeft = this.officialMatch?.scoreLeft ?? this.officialMatch?.scoreA ?? this.feed?.scoreLeft ?? 0;
        const officialRight = this.officialMatch?.scoreRight ?? this.officialMatch?.scoreB ?? this.feed?.scoreRight ?? 0;
        const expectedRounds = this.isArcadeTurbo
            ? (this.officialMatch?.expectedConfrontations ?? (total > 0 ? total : (this.feed?.expectedRounds ?? MATCH_ROUNDS)))
            : (total > 0 ? total : (this.feed?.expectedRounds ?? MATCH_ROUNDS));
        return { version: 2, videoFormat: this.isArcadeTurbo ? 'arcade_turbo' : 'replay_cinematic', matchId: this.feed?.matchId ?? null, isFinished: this.feed?.finished === true && this.feed.status === 'finished',
            historyPoints: total, expectedRounds, historicalDurationSeconds: durationSeconds, durationSeconds, historySpanSeconds: durationSeconds,
            supportsSegmentedCapture: true, plannedVideoDurationSeconds: roundWindowSeconds + finaleWindowSeconds,
            roundWindowSeconds, finaleWindowSeconds, historicalSpeed: durationSeconds / roundWindowSeconds,
            officialScore: this.feed?.finished ? { left: officialLeft, right: officialRight } : null,
            officialMatch: this.officialMatch ?? null,
            leftSymbol: this.feed?.leftSymbol ?? null, rightSymbol: this.feed?.rightSymbol ?? null, status: this.feed?.status ?? null,
            moneyFlowLoaded: this.moneyFlowHistoryLoaded, moneyFlowAvailable: Boolean(this.moneyFlowCoverage?.available),
            moneyFlowUnavailableReason: this.moneyFlowCoverage?.unavailableReason ?? null, moneyFlowCoverage: this.moneyFlowCoverage };
    }
    prepareVideoCaptureSegment(settings) {
        const start = Number(settings.videoStartSeconds), roundWindow = Number(settings.roundWindowSeconds ?? 100), finaleWindow = Number(settings.finaleWindowSeconds ?? 20);
        if (!Number.isFinite(start) || start < 0 || !Number.isFinite(roundWindow) || roundWindow <= 0 || !Number.isFinite(finaleWindow) || finaleWindow < 2)
            throw new Error('invalid_segment_settings');
        if (this.options.arcadeTurboCapture && (!this.moneyFlowHistoryLoaded || !this.moneyFlowCoverage?.available)) {
            throw new Error(`money_flow_unavailable:${this.moneyFlowCoverage?.unavailableReason ?? 'missing'}`);
        }
        this.replayHistory = this.replaySourceRounds().map(r => ({ ...r, left: { ...r.left }, right: { ...r.right } }));
        const totalRounds = this.replayHistory.length;
        const roundWindowMs = roundWindow * 1000, finaleWindowMs = finaleWindow * 1000, totalMs = roundWindowMs + finaleWindowMs;
        if (this.isArcadeTurbo) {
            const historicalMs = Math.max(PERIOD, totalRounds * PERIOD);
            const historicalSpeed = historicalMs / roundWindowMs;
            const slotMs = roundWindowMs / Math.max(1, totalRounds);
            const formingMs = slotMs * 0.44;
            const combatMs = Math.max(200, slotMs - formingMs);
            const combatVisualScale = this.state.durationMs / Math.max(1, combatMs * 0.94);
            const finaleVisualScale = this.finaleSequence.durationMs / (finaleWindowMs * 0.65);
            this.captureTimeline = {
                roundWindowMs,
                finaleWindowMs,
                totalMs,
                historicalMs,
                historicalSpeed,
                animationScale: combatVisualScale,
                finaleScale: finaleVisualScale,
                slotMs,
                formingMs,
                combatMs,
                combatVisualScale,
                finaleVisualScale,
            };
        }
        else {
            const historicalMs = this.matchLimit();
            const historicalSpeed = historicalMs / roundWindowMs;
            const origin = totalRounds > 0 ? Math.min(this.feed?.matchStartTime ?? this.replayHistory[0].left.openTime, this.replayHistory[0].left.openTime) : (this.feed?.matchStartTime ?? 0);
            const lastOpenOffset = totalRounds > 0 ? Math.max(0, this.replayHistory[totalRounds - 1].left.openTime - origin) : 0;
            const remainingAfterLastStart = Math.max(1000, roundWindowMs - (lastOpenOffset / Math.max(1, historicalMs)) * roundWindowMs) * .9;
            const slotMs = Math.min(roundWindowMs * .9 / Math.max(1, totalRounds), remainingAfterLastStart);
            // Compress rounds into 0..roundWindow and the 5 active closing phases into 75% of finaleWindow
            // so the final 25% (e.g., 115..120s) cleanly holds SOCIAL_FINAL_POSE.
            this.captureTimeline = { roundWindowMs, finaleWindowMs, totalMs, historicalMs, historicalSpeed,
                animationScale: this.state.durationMs / Math.max(1, slotMs), finaleScale: this.finaleSequence.durationMs / (finaleWindowMs * .75) };
        }
        const historicalSpeed = this.captureTimeline.historicalSpeed;
        this.mode = 'replay';
        this.restart();
        this.setSpeed(historicalSpeed);
        this.captureVideoElapsed = 0;
        this.captureFrames = 0;
        this.captureMaxDelta = 0;
        this.captureMaxRawDelta = 0;
        this.captureSubsteps = 0;
        this.capturePreparationSubsteps = 0;
        this.captureStartedAt = 0;
        this.capturePrepared = false;
        this.captureStepped = false;
        this.captureSegmentEndMs = this.captureTimeline.totalMs;
        // Preparation owns the simulation explicitly. Keep the normal frame
        // loop frozen even when restart() previously enabled playback.
        this.started = true;
        this.paused = true;
        this.audio.pause();
        this.host.dataset.paused = 'true';
        this.game.loop.sleep();
        // Preparation advances a deterministic, non-render-delayed simulation.
        // For Arcade Turbo, align preparation ticks with the capture frame grid and
        // 50ms substeps so Segment N+1 is bit-identical to Segment N at the boundary.
        const target = Math.min(start * 1000, this.captureTimeline.totalMs);
        const requestedCaptureFps = Number(settings.captureFps);
        const preparationStartedAt = performance.now();
        this.capturePreparing = true;
        try {
            if (this.isArcadeTurbo) {
                const subStep = 50;
                if (Number.isFinite(requestedCaptureFps) && requestedCaptureFps >= 5 && requestedCaptureFps <= 60) {
                    const frameInterval = 1000 / requestedCaptureFps;
                    const maxFrames = Math.ceil(target / frameInterval) + 2;
                    for (let k = 1; k <= maxFrames && this.captureVideoElapsed < target - 0.001; k++) {
                        const frameTarget = Math.min(target, k * frameInterval);
                        let rem = frameTarget - this.captureVideoElapsed;
                        let guard = 0;
                        while (rem > 0.001) {
                            if (++guard > 200)
                                throw new Error('segment_preparation_iteration_limit');
                            const previous = this.captureVideoElapsed;
                            const step = Math.min(rem, subStep);
                            this.simulate(step, false);
                            this.capturePreparationSubsteps++;
                            this.assertCapturePreparationProgress(previous, target);
                            rem = frameTarget - this.captureVideoElapsed;
                        }
                    }
                }
                else {
                    const maxIterations = Math.ceil(this.captureTimeline.totalMs / subStep) + 10;
                    let iterations = 0;
                    while (this.captureVideoElapsed + subStep < target) {
                        if (++iterations > maxIterations)
                            throw new Error('segment_preparation_iteration_limit');
                        const previous = this.captureVideoElapsed;
                        this.simulate(subStep, false);
                        this.capturePreparationSubsteps++;
                        this.assertCapturePreparationProgress(previous, target);
                    }
                    if (target > this.captureVideoElapsed) {
                        const previous = this.captureVideoElapsed;
                        this.simulate(target - this.captureVideoElapsed, true);
                        this.capturePreparationSubsteps++;
                        this.assertCapturePreparationProgress(previous, target);
                    }
                }
            }
            else {
                const step = 100;
                const maxIterations = Math.ceil(this.captureTimeline.totalMs / step) + 1;
                let iterations = 0;
                while (this.captureVideoElapsed + step < target) {
                    if (++iterations > maxIterations)
                        throw new Error('segment_preparation_iteration_limit');
                    const previous = this.captureVideoElapsed;
                    this.simulate(step, false);
                    this.capturePreparationSubsteps++;
                    this.assertCapturePreparationProgress(previous, target);
                }
                if (target > this.captureVideoElapsed) {
                    const previous = this.captureVideoElapsed;
                    this.simulate(target - this.captureVideoElapsed, true);
                    this.capturePreparationSubsteps++;
                    this.assertCapturePreparationProgress(previous, target);
                }
            }
        }
        catch (error) {
            // Return to a deterministic frozen origin. A failed partial rebuild
            // must never be accepted by startPreparedVideoCapture().
            this.restart();
            this.captureVideoElapsed = 0;
            this.captureFrames = 0;
            this.captureSubsteps = 0;
            this.capturePreparationSubsteps = 0;
            this.captureStartedAt = 0;
            this.capturePrepared = false;
            this.captureSegmentEndMs = 0;
            this.paused = true;
            this.audio.pause();
            this.host.dataset.paused = 'true';
            throw error;
        }
        finally {
            this.capturePreparing = false;
        }
        this.renderPreparedVideoCaptureState();
        this.capturePreparationMs = performance.now() - preparationStartedAt;
        const requestedEnd = Number(settings.videoEndSeconds ?? this.captureTimeline.totalMs / 1000);
        this.captureSegmentEndMs = Math.min(this.captureTimeline.totalMs, Math.max(target, requestedEnd * 1000));
        this.captureClock.prepare(target, this.captureSegmentEndMs);
        this.capturePrepared = true;
        this.paused = true;
        this.audio.pause();
        this.host.dataset.paused = 'true';
        return { prepared: true, ...this.captureState(), requestedVideoStartSeconds: start,
            preparationMs: this.capturePreparationMs, preparationSubsteps: this.capturePreparationSubsteps };
    }
    assertCapturePreparationProgress(previous, target) {
        if (this.captureVideoElapsed > previous)
            return;
        const diagnostic = { previousPositionMs: previous, currentPositionMs: this.captureVideoElapsed, requestedPositionMs: target,
            paused: this.paused, backgrounded: this.backgrounded, started: this.started, disposed: this.disposed,
            capturePreparing: this.capturePreparing, captureSegmentEndMs: this.captureSegmentEndMs };
        throw new Error(`segment_preparation_no_progress:${JSON.stringify(diagnostic)}`);
    }
    renderCaptureFrame(animDeltaMs) {
        if (this.disposed)
            return;
        const prevManual = this.captureManualStepping;
        this.captureManualStepping = true;
        try {
            this.game.step(this.time, Math.max(0, animDeltaMs));
        }
        finally {
            this.captureManualStepping = prevManual;
        }
    }
    renderPreparedVideoCaptureState() {
        for (const effect of this.effects)
            effect.image.destroy();
        this.effects = [];
        this.tile?.destroy();
        this.tile = undefined;
        this.dropTarget = undefined;
        this.lineFlash?.clear();
        this.drawTerritory();
        if (!this.active && this.isArcadeTurbo && this.captureTimeline && !this.terminal && this.captureVideoElapsed < this.captureTimeline.roundWindowMs) {
            const slotMs = this.captureTimeline.slotMs ?? (this.captureTimeline.roundWindowMs / Math.max(1, this.replayHistory.length));
            const formingMs = this.captureTimeline.formingMs ?? slotMs * 0.44;
            const slotIndex = Math.min(Math.max(0, this.replayHistory.length - 1), Math.floor(this.captureVideoElapsed / slotMs));
            const round = this.replayHistory[slotIndex];
            if (round) {
                const slotElapsed = Math.max(0, this.captureVideoElapsed - slotIndex * slotMs);
                const formingFraction = Math.max(0, Math.min(1, slotElapsed / Math.max(1, formingMs)));
                this.updateArcadeTurboFormingCandles(round, formingFraction, round.left.openTime + formingFraction * PERIOD, true);
            }
        }
        else if (this.active) {
            const range = sharedRange([this.active.left, this.active.right]);
            this.left?.setCandle(this.active.left, range, true);
            this.right?.setCandle(this.active.right, range, true);
            this.left?.setPose(this.state.phase, this.active.winner === 'left', this.active.winner === 'draw');
            this.right?.setPose(this.state.phase, this.active.winner === 'right', this.active.winner === 'draw');
            if (this.isArcadeTurbo && this.replayHistory.length > 0) {
                this.drawCharts({
                    left: this.replayHistory.slice(0, this.replayIndex).slice(-30).map(x => x.left.close),
                    right: this.replayHistory.slice(0, this.replayIndex).slice(-30).map(x => x.right.close),
                });
            }
        }
        else if (this.replayHistory.length > 0) {
            const refIndex = Math.max(0, Math.min(this.replayHistory.length - 1, this.completedRounds > 0 ? this.completedRounds - 1 : 0));
            const refRound = this.replayHistory[refIndex];
            const range = sharedRange([refRound.left, refRound.right]);
            this.left?.setCandle(refRound.left, range, true);
            this.right?.setCandle(refRound.right, range, true);
        }
        this.capturePreparing = true;
        try {
            if (this.finaleSequence.running)
                this.enterFinale(this.finaleSequence.phase);
            if (this.terminal) {
                this.updateDialogue(0);
            }
            this.simulate(0, true);
        }
        finally {
            this.capturePreparing = false;
        }
        this.updateClocks();
        this.updateDashboard(true);
        this.renderCaptureFrame(0);
    }
    stepVideoCaptureTo(videoSeconds) {
        if (this.disposed || !this.capturePrepared || !this.captureTimeline)
            throw new Error('capture_not_ready');
        const requested = Number(videoSeconds);
        if (!Number.isFinite(requested) || requested < 0)
            throw new Error('invalid_capture_step');
        const limit = this.captureSegmentEndMs || this.captureTimeline.totalMs;
        const target = Math.min(limit, requested * 1000);
        if (this.captureStartedAt === 0)
            this.captureStartedAt = performance.now();
        this.captureStepped = true;
        this.game.loop.sleep();
        this.captureClock.prepare(target, limit);
        this.started = true;
        this.paused = false;
        this.host.dataset.paused = 'false';
        const previousTime = this.time;
        const prevManual = this.captureManualStepping;
        this.captureManualStepping = true;
        try {
            let remaining = Math.max(0, target - this.captureVideoElapsed);
            let iterations = 0;
            if (remaining <= 0.001) {
                this.renderCaptureFrame(0);
            }
            else {
                while (remaining > 0.001) {
                    if (++iterations > 2400)
                        throw new Error('capture_step_iteration_limit');
                    const step = Math.min(remaining, 50);
                    this.simulate(step, true);
                    remaining = Math.max(0, target - this.captureVideoElapsed);
                    this.captureSubsteps++;
                }
                const animDelta = Math.max(0, this.time - previousTime);
                this.renderCaptureFrame(animDelta);
            }
            this.captureFrames++;
            this.updateDashboard(true);
        }
        finally {
            this.captureManualStepping = prevManual;
        }
        return this.captureState();
    }
    startPreparedVideoCapture(settings) {
        if (!this.capturePrepared)
            this.prepareVideoCaptureSegment(settings);
        this.captureStepped = false;
        this.paused = false;
        this.started = true;
        this.captureStartedAt = performance.now();
        this.game.loop.wake();
        this.captureClock.start();
        this.audio.pause();
        this.host.dataset.paused = 'false';
    }
    capturePerfMetrics() {
        const realMs = this.captureStartedAt > 0 ? Math.max(0, performance.now() - this.captureStartedAt) : 0;
        return { frames: this.captureFrames, maxDeltaMs: this.captureMaxDelta, maxRawDeltaMs: this.captureMaxRawDelta, videoSeconds: this.captureVideoElapsed / 1000,
            historicalSeconds: this.replayElapsed / 1000, realElapsedMs: realMs, realFps: realMs > 0 ? this.captureFrames * 1000 / realMs : 0,
            substeps: this.captureSubsteps, preparationMs: this.capturePreparationMs, preparationSubsteps: this.capturePreparationSubsteps, completedRounds: this.completedRounds,
            driftMs: this.captureStartedAt > 0 ? (this.captureVideoElapsed - (this.captureClock.position())) : 0 };
    }
    startVideoCapture(speed) {
        this.replayHistory = this.history.map(r => ({ ...r, left: { ...r.left }, right: { ...r.right } }));
        this.mode = 'replay';
        this.restart();
        this.setSpeed(speed);
    }
    onDispose(callback) { this.disposeCallbacks.push(callback); }
    showDemoForming(fraction) {
        const r = demoRound(this.demoIndex);
        for (const side of ['left', 'right']) {
            const c = r[side];
            const close = c.open + (c.close - c.open) * fraction;
            this.market.accept(side, { ...c, close, high: Math.max(c.open, close) + c.open * .003 * fraction,
                low: Math.min(c.open, close) - c.open * .002 * fraction, confirmed: false, strength: (side === 'left' ? r.leftStrength : r.rightStrength) * fraction, updatedAt: c.openTime + Math.round(fraction * 299999) });
        }
        this.setLogo('left', 'BTC');
        this.setLogo('right', 'ETH');
        this.hud.get('leftName')?.setText('BTC');
        this.hud.get('rightName')?.setText('ETH');
        this.updateMarket();
        this.drawCharts({ left: [...this.history.slice(-29).map(x => x.left.close), this.market.get('left').close], right: [...this.history.slice(-29).map(x => x.right.close), this.market.get('right').close] });
        this.hud.get('status')?.setText(this.text('forming'));
    }
    update(delta) {
        if (this.disposed || this.paused || this.backgrounded)
            return;
        if (this.isCaptureCanvasSurface && this.captureTimeline && !this.capturePreparing) {
            const target = this.captureClock.position();
            const pending = Math.max(0, target - this.captureVideoElapsed);
            this.captureFrames++;
            this.captureMaxRawDelta = Math.max(this.captureMaxRawDelta, delta);
            const prevAudioSec = this.lastArcadeTurboAudioSec >= 0 ? this.lastArcadeTurboAudioSec : this.captureVideoElapsed / 1000;
            let remaining = pending, iterations = 0;
            while (remaining > .001) {
                if (++iterations > 1200)
                    throw new Error('capture_catch_up_iteration_limit');
                const step = Math.min(remaining, this.isArcadeTurbo ? 50 : 100);
                this.simulate(step, remaining <= (this.isArcadeTurbo ? 50 : 100));
                remaining = target - this.captureVideoElapsed;
                this.captureSubsteps++;
            }
            if (this.options.arcadeTurboPreview && this.audioPreview) {
                const nextSec = this.captureVideoElapsed / 1000;
                this.audioPreview.playNewlyReached(this.arcadeTurboAudio.allEvents(), prevAudioSec, nextSec);
                this.lastArcadeTurboAudioSec = nextSec;
                if (this.captureVideoElapsed >= this.captureTimeline.totalMs - 1) {
                    this.pauseArcadeTurboPreview();
                }
            }
            return;
        }
        this.simulate(Math.min(delta, 100), true);
    }
    updateArcadeTurboFormingCandles(round, formingFraction, historicalTimeMs, skipCharts = false) {
        const f = Math.max(0, Math.min(1, formingFraction));
        const pair = {};
        for (const side of ['left', 'right']) {
            const c = round[side];
            const streamedPrice = this.historicalMoneyFlow.latestPriceInRange(side, c.openTime, historicalTimeMs);
            const linearClose = c.open + (c.close - c.open) * f;
            const close = streamedPrice != null
                ? streamedPrice * (1 - f * f) + linearClose * (f * f)
                : linearClose;
            const high = f < 0.05 ? Math.max(c.open, close) : Math.max(c.open, close, c.open + (c.high - c.open) * f);
            const low = f < 0.05 ? Math.min(c.open, close) : Math.min(c.open, close, c.open + (c.low - c.open) * f);
            const rawStrength = side === 'left' ? round.leftStrength : round.rightStrength;
            pair[side] = {
                ...c,
                close,
                high,
                low,
                volume: c.volume == null ? null : Math.max(0, c.volume * f),
                confirmed: false,
                strength: rawStrength * (0.15 + 0.85 * f),
                updatedAt: Math.round(c.openTime + f * (PERIOD - 1)),
            };
        }
        this.presentationMarket = { left: pair.left, right: pair.right };
        const range = sharedRange([pair.left, pair.right]);
        this.left?.setCandle(pair.left, range);
        this.right?.setCandle(pair.right, range);
        if (!skipCharts && !this.capturePreparing) {
            const prevLeft = this.replayHistory.slice(0, this.replayIndex).slice(-29).map(x => x.left.close);
            const prevRight = this.replayHistory.slice(0, this.replayIndex).slice(-29).map(x => x.right.close);
            this.drawCharts({ left: [...prevLeft, pair.left.close], right: [...prevRight, pair.right.close] });
        }
    }
    flushPendingArcadeTurboRounds() {
        if (!this.isArcadeTurbo || this.terminal)
            return;
        let safety = 0;
        while (!this.terminal && (this.active || this.replayIndex < this.replayHistory.length)) {
            if (++safety > 500)
                break;
            if (!this.active && this.replayIndex < this.replayHistory.length) {
                const candidate = this.replayHistory[this.replayIndex++];
                this.clock.enqueue(candidate);
                const next = this.clock.next();
                if (next)
                    this.begin(next);
            }
            if (this.active) {
                this.state.advance(250, p => this.enter(p));
                if (this.active)
                    this.combatElapsed += 250;
            }
        }
        if (this.captureTimeline) {
            this.replayElapsed = this.captureTimeline.historicalMs;
        }
    }
    simulate(dt, renderPresentation) {
        if (this.disposed)
            return;
        if (!this.capturePreparing && !this.captureManualStepping && (this.paused || this.backgrounded))
            return;
        if (this.isArcadeTurbo && this.captureTimeline) {
            const elapsedCap = this.capturePreparing ? this.captureTimeline.totalMs : (this.captureSegmentEndMs || this.captureTimeline.totalMs);
            this.captureVideoElapsed = Math.min(elapsedCap, this.captureVideoElapsed + dt);
            this.captureMaxDelta = Math.max(this.captureMaxDelta, dt);
            const visualScale = this.finaleSequence.running
                ? (this.captureTimeline.finaleVisualScale ?? this.captureTimeline.finaleScale)
                : this.active
                    ? (this.captureTimeline.combatVisualScale ?? this.captureTimeline.animationScale)
                    : 1;
            const battleDt = dt * visualScale;
            this.arcadeTurboVisualElapsed += dt;
            this.time += battleDt;
            const roundWindowMs = Math.max(1, this.captureTimeline.roundWindowMs);
            const historicalMs = this.captureTimeline.historicalMs;
            this.replayElapsed = this.terminal
                ? historicalMs
                : Math.min(historicalMs, (this.captureVideoElapsed / roundWindowMs) * historicalMs);
            if (!this.terminal && this.replayHistory.length > 0 && this.captureVideoElapsed < roundWindowMs) {
                const slotMs = this.captureTimeline.slotMs ?? (roundWindowMs / Math.max(1, this.replayHistory.length));
                const formingMs = this.captureTimeline.formingMs ?? slotMs * 0.44;
                const slotIndex = Math.min(this.replayHistory.length - 1, Math.floor(this.captureVideoElapsed / slotMs));
                const slotElapsed = Math.max(0, this.captureVideoElapsed - slotIndex * slotMs);
                const candidate = this.replayHistory[slotIndex];
                if (!this.active && this.replayIndex === slotIndex && candidate) {
                    if (slotElapsed < formingMs) {
                        const formingFraction = Math.max(0, Math.min(1, slotElapsed / Math.max(1, formingMs)));
                        this.updateArcadeTurboFormingCandles(candidate, formingFraction, candidate.left.openTime + formingFraction * PERIOD, !renderPresentation);
                    }
                    else if (this.clock.enqueue(candidate)) {
                        this.replayIndex++;
                        const next = this.clock.next();
                        if (next)
                            this.begin(next);
                    }
                }
            }
            if (this.active) {
                this.state.advance(battleDt, p => this.enter(p));
                if (this.active)
                    this.combatElapsed += battleDt;
            }
            if (!this.terminal && this.captureVideoElapsed >= roundWindowMs) {
                this.flushPendingArcadeTurboRounds();
                this.finish();
            }
            const p = this.state.progress;
            if (this.finaleSequence.running) {
                this.finaleSequence.advance(battleDt, phase => this.enterFinale(phase));
            }
            let leftX = this.left?.root.x ?? 330;
            let rightX = this.right?.root.x ?? 950;
            if (this.active) {
                const frame = combatFrame(this.active.left, this.active.right, this.active.leftStrength, this.active.rightStrength, this.combatElapsed, this.state.durationMs, this.active.left.openTime, this.active.winner);
                const center = 640 + frame.centerOffset;
                leftX = center - frame.separation / 2;
                rightX = center + frame.separation / 2;
                this.left?.root.setPosition(leftX, this.shell ? 185 : 260);
                this.right?.root.setPosition(rightX, this.shell ? 185 : 260);
                this.left?.setLocomotion('idle');
                this.right?.setLocomotion('idle');
                this.left?.setCombatMotion(frame.left);
                this.right?.setCombatMotion(frame.right);
                this.applyCombatBeats(frame, 0);
            }
            else {
                const remaining = this.candleRemaining();
                const tension = remaining == null ? 0 : remaining <= 10000 ? 1 : remaining <= 60000 ? 1 - (remaining - 10000) / 50000 : 0;
                const movement = this.updateCharacterBehavior(dt, this.terminal);
                leftX = movement.left.x;
                rightX = movement.right.x;
                this.left?.root.setPosition(leftX, this.shell ? 185 : 260);
                this.right?.root.setPosition(rightX, this.shell ? 185 : 260);
                this.left?.setLocomotion(movement.left.locomotion, movement.left.blink);
                this.right?.setLocomotion(movement.right.locomotion, movement.right.blink);
                this.left?.setPreparation(tension, this.time);
                this.right?.setPreparation(tension, this.time + 650);
                this.applyCombatBeats(null, tension);
            }
            const laneLeftAnchor = this.buildSideAnchor('left', leftX);
            const laneRightAnchor = this.buildSideAnchor('right', rightX);
            if (dt > 0) {
                this.stepArcadeTurboMoneyFlow(dt, laneLeftAnchor, laneRightAnchor, renderPresentation);
            }
            else if (renderPresentation) {
                this.updateMoneyFlowPanels();
            }
            this.left?.update(this.time, battleDt, p);
            this.right?.update(this.time, battleDt, p);
            if (renderPresentation) {
                this.updateDialogue(battleDt);
                if (this.tile && this.dropTarget)
                    this.tile.setPosition(this.dropTarget.x, 470 + (this.dropTarget.y - 470) * p * p);
                this.flash = Math.max(0, this.flash - dt / 500);
                this.lineFlash?.clear();
                if (this.tile && this.dropTarget)
                    this.lineFlash?.lineStyle(8, 0xb9ff65, .2).lineBetween(this.tile.x, this.tile.y - 65, this.tile.x, this.tile.y - 18);
                if (this.flash > 0) {
                    const row = this.territory.history[this.territory.history.length - 1]?.row ?? 5;
                    this.lineFlash?.lineStyle(26, 0xf3ffae, this.flash * .7).lineBetween(320, 550 + row * 32, 958, 550 + row * 32);
                }
                for (let i = this.effects.length - 1; i >= 0; i--) {
                    const e = this.effects[i];
                    e.age += dt;
                    e.image.x += e.vx * dt / 1000;
                    e.image.y += e.vy * dt / 1000;
                    e.vy += dt * .3;
                    e.image.setAlpha(Math.max(0, 1 - e.age / 650));
                    if (e.age >= 650) {
                        e.image.destroy();
                        this.effects.splice(i, 1);
                    }
                }
                this.updateClocks();
            }
            else if (this.terminal && this.finale) {
                this.finaleElapsed += battleDt;
            }
            return;
        }
        if (this.isVideoCaptureCinematic && this.captureTimeline) {
            const elapsedCap = this.capturePreparing ? this.captureTimeline.totalMs : (this.captureSegmentEndMs || this.captureTimeline.totalMs);
            this.captureVideoElapsed = Math.min(elapsedCap, this.captureVideoElapsed + dt);
            this.captureMaxDelta = Math.max(this.captureMaxDelta, dt);
        }
        const captureScale = this.isVideoCaptureCinematic && this.captureTimeline ? (this.terminal || this.finaleSequence.running ? this.captureTimeline.finaleScale : this.captureTimeline.animationScale) : null;
        const battleDt = dt * (captureScale ?? (this.mode === 'replay' ? this.speed : 1));
        this.time += battleDt;
        if (this.mode === 'replay' && this.started && !this.terminal) {
            const historicalDt = this.isVideoCaptureCinematic && this.captureTimeline
                ? dt * this.captureTimeline.historicalMs / this.captureTimeline.roundWindowMs : battleDt;
            this.replayElapsed = Math.min(this.matchLimit(), this.replayElapsed + historicalDt);
        }
        if (this.mode === 'demo' && this.started) {
            this.demoElapsed += dt;
            this.showDemoForming(Math.min(1, this.demoElapsed / (this.state.durationMs + 400)));
            if (this.demoElapsed >= this.state.durationMs + 500) {
                const r = demoRound(this.demoIndex++);
                this.history.push(r);
                this.clock.enqueue(r);
                this.demoElapsed = 0;
            }
        }
        if (!this.terminal && (this.started || this.mode === 'live'))
            this.observeCandleClose();
        if (this.finaleStatus !== 'none')
            this.advanceRoundFreeze(battleDt);
        if (this.finaleStatus === 'none' && !this.active && !this.terminal && (this.started || this.mode === 'live')) {
            if (this.mode === 'replay' && this.clock.count === 0 && this.replayIndex < this.replayHistory.length) {
                const candidate = this.replayHistory[this.replayIndex];
                const start = this.feed?.matchStartTime ?? this.replayHistory[0].left.openTime;
                const origin = this.isVideoCaptureCinematic ? Math.min(start, this.replayHistory[0].left.openTime) : start;
                // Finished capture already owns confirmed rounds. Schedule each
                // confrontation at its historical window start so all rounds
                // fit inside the 100 s battle window and leave the full 20 s
                // closing-cinematic window. Normal replay still waits for close.
                const availableAt = candidate.left.closeTime - (this.isVideoCaptureCinematic ? PERIOD : 0);
                if (this.catchUpReplay || availableAt <= origin + this.replayElapsed) {
                    if (this.catchUpReplay)
                        this.replayElapsed = Math.max(this.replayElapsed, candidate.left.closeTime - origin);
                    this.clock.enqueue(candidate);
                    this.replayIndex++;
                }
            }
            if (this.mode !== 'live' || roundClosedAt(this.clock.peek(), this.liveNow())) {
                const next = this.clock.next();
                if (next) {
                    // A delayed backend confirmation belongs to its closed
                    // candle, but must never replace the active next window.
                    if (this.mode === 'live' && (roundSupersededAt(next, this.liveNow()) || this.timedOutFinaleRounds.has(next.id)))
                        this.settleLateRound(next);
                    else
                        this.begin(next);
                }
            }
        }
        if (this.finaleStatus === 'none' && this.active && this.mode === 'live' && roundSupersededAt(this.active, this.liveNow()))
            this.settleLateRound(this.active);
        if (this.finaleStatus === 'none' && this.active) {
            this.state.advance(battleDt, p => this.enter(p));
            if (this.active)
                this.combatElapsed += battleDt;
        }
        const p = this.state.progress;
        // Closing cinematic runs after the last round and never touches score.
        if (this.finaleSequence.running)
            this.finaleSequence.advance(battleDt, phase => this.enterFinale(phase));
        // Deterministic preparation advances the state machines above, but
        // intermediate frames are never recorded. Paint only the final target
        // frame instead of issuing thousands of discarded Phaser/DOM updates.
        let arcadeLeftAnchor;
        let arcadeRightAnchor;
        if ((renderPresentation || this.isArcadeTurbo) && this.active) {
            const frame = combatFrame(this.active.left, this.active.right, this.active.leftStrength, this.active.rightStrength, this.combatElapsed, this.state.durationMs, this.active.left.openTime, this.active.winner);
            const center = 640 + frame.centerOffset;
            const leftX = center - frame.separation / 2;
            const rightX = center + frame.separation / 2;
            if (this.isCaptureCanvasSurface || this.options.socialCapture || this.reduced) {
                this.left?.root.setPosition(leftX, this.shell ? 185 : 260);
                this.right?.root.setPosition(rightX, this.shell ? 185 : 260);
            }
            else {
                const offset = (motion) => frame.intensity * (motion.attack * 32 - motion.dodge * 60 - motion.hit * 75);
                this.left?.moveTo(Math.min(570, leftX + offset(frame.left)), battleDt, frame.intensity);
                this.right?.moveTo(Math.max(710, rightX - offset(frame.right)), battleDt, frame.intensity);
            }
            if (this.isArcadeTurbo) {
                arcadeLeftAnchor = this.buildSideAnchor('left', leftX);
                arcadeRightAnchor = this.buildSideAnchor('right', rightX);
            }
            if (renderPresentation) {
                this.left?.setLocomotion('idle');
                this.right?.setLocomotion('idle');
                this.left?.setCombatMotion(frame.left);
                this.right?.setCombatMotion(frame.right);
                this.applyCombatBeats(frame, 0);
            }
        }
        else if (renderPresentation || this.isArcadeTurbo) {
            const remaining = this.finaleStatus === 'pending' ? 0 : this.candleRemaining();
            const tension = this.finaleStatus === 'pending' ? 1 : remaining == null ? 0 : remaining <= 10000 ? 1 : remaining <= 60000 ? 1 - (remaining - 10000) / 50000 : 0;
            const walk = !this.isCaptureCanvasSurface && !this.options.socialCapture && !this.reduced;
            const movement = this.updateCharacterBehavior(walk ? battleDt : dt, this.finaleStatus !== 'none' || this.terminal, walk);
            if (walk) {
                this.left?.moveTo(movement.left.x, battleDt, 0);
                this.right?.moveTo(movement.right.x, battleDt, 0);
            }
            else {
                this.left?.root.setPosition(movement.left.x, this.shell ? 185 : 260);
                this.right?.root.setPosition(movement.right.x, this.shell ? 185 : 260);
            }
            if (this.isArcadeTurbo) {
                arcadeLeftAnchor = this.buildSideAnchor('left', movement.left.x);
                arcadeRightAnchor = this.buildSideAnchor('right', movement.right.x);
            }
            if (renderPresentation) {
                this.left?.setLocomotion(walk ? 'idle' : movement.left.locomotion, movement.left.blink);
                this.right?.setLocomotion(walk ? 'idle' : movement.right.locomotion, movement.right.blink);
                this.left?.setPreparation(tension, this.time);
                this.right?.setPreparation(tension, this.time + 650);
                this.applyCombatBeats(null, tension);
            }
        }
        if (this.isArcadeTurbo) {
            if (dt > 0) {
                this.stepArcadeTurboMoneyFlow(dt, arcadeLeftAnchor, arcadeRightAnchor, renderPresentation);
            }
            else if (renderPresentation) {
                this.updateMoneyFlowPanels();
            }
        }
        if (renderPresentation) {
            this.left?.update(this.time, dt, p);
            this.right?.update(this.time, dt, p);
            this.updateMoneyFlow(dt);
            this.updateDialogue(battleDt);
            if (this.tile && this.dropTarget)
                this.tile.setPosition(this.dropTarget.x, 470 + (this.dropTarget.y - 470) * p * p);
            this.flash = Math.max(0, this.flash - dt / 500);
            this.lineFlash?.clear();
            if (this.tile && this.dropTarget)
                this.lineFlash?.lineStyle(8, 0xb9ff65, .2).lineBetween(this.tile.x, this.tile.y - 65, this.tile.x, this.tile.y - 18);
            if (this.flash > 0) {
                const row = this.territory.history[this.territory.history.length - 1]?.row ?? 5;
                this.lineFlash?.lineStyle(26, 0xf3ffae, this.flash * .7).lineBetween(320, 550 + row * 32, 958, 550 + row * 32);
            }
            for (let i = this.effects.length - 1; i >= 0; i--) {
                const e = this.effects[i];
                e.age += dt;
                e.image.x += e.vx * dt / 1000;
                e.image.y += e.vy * dt / 1000;
                e.vy += dt * .3;
                e.image.setAlpha(Math.max(0, 1 - e.age / 650));
                if (e.age >= 650) {
                    e.image.destroy();
                    this.effects.splice(i, 1);
                }
            }
        }
        else if (this.terminal && this.finale && this.finaleStatus === 'none') {
            this.finaleElapsed += battleDt;
        }
        if (renderPresentation)
            this.updateClocks();
        if (this.mode === 'replay' && this.catchUpReplay && !this.active && this.clock.count === 0 && this.replayIndex >= this.replayHistory.length) {
            this.catchUpReplay = false;
            if (this.feed?.finished)
                this.finish();
            else {
                this.mode = 'live';
                this.setSpeed(1);
                this.reconcile();
                this.host.dataset.mode = this.mode;
                this.hud.get('mode')?.setText(this.mode.toUpperCase() + ' · 5M');
            }
        }
        if (this.mode === 'replay' && !this.active && this.replayElapsed >= this.matchLimit() && this.replayIndex >= this.replayHistory.length)
            this.finish();
        // Capture mode always settles through mountCapturePoster so a pinned
        // captureTarget phase is never overwritten by the live finish path.
        if (this.mode === 'live' && !this.options.socialCapture && this.feed?.finished && !this.active && this.clock.count === 0)
            this.finish();
        this.maybeFreezeForCapture();
    }
    buildSideAnchor(side, x) {
        const clampedX = side === 'left'
            ? Math.max(220, Math.min(350, x))
            : Math.max(930, Math.min(1060, x));
        const renderer = side === 'left' ? this.left : this.right;
        if (renderer && (!this.isArcadeTurbo || Math.abs(renderer.root.x - clampedX) <= 1)) {
            return renderer.moneyFlowAnchors;
        }
        const ground = this.shell ? 374 : 449;
        return buildMoneyFlowAnchors({
            side,
            centreX: clampedX,
            groundY: ground,
            fighterScale: this.shell ? 1.55 : .8,
            laneLeft: side === 'left' ? 80 : 720,
            laneRight: side === 'left' ? 560 : 1200,
        });
    }
    stepArcadeTurboMoneyFlow(dt, leftAnchor, rightAnchor, renderVisuals = true) {
        if (!this.moneyFlow || !this.feed || !this.moneyFlowCoverage?.available)
            return;
        const roundWindowMs = this.captureTimeline?.roundWindowMs ?? 100000;
        const bounds = this.arcadeTurboWindowBounds();
        const rounds = this.replayHistory.length > 0 ? this.replayHistory : this.replaySourceRounds();
        const origin = bounds?.startMs
            ?? (rounds.length > 0 ? rounds[0].left.openTime : (this.feed.matchStartTime ?? 0));
        const historicalTimeMs = origin + this.replayElapsed;
        const firstOpen = rounds.length > 0 ? rounds[0].left.openTime : origin;
        const roundIdx = Math.max(0, Math.min(Math.max(0, rounds.length - 1), Math.floor(Math.max(0, historicalTimeMs - firstOpen) / PERIOD)));
        const activeRound = rounds[roundIdx];
        const roundOpen = activeRound ? activeRound.left.openTime : firstOpen + roundIdx * PERIOD;
        const roundClose = activeRound ? activeRound.left.closeTime : roundOpen + PERIOD;
        const currentRound = {
            id: `${this.feed.matchId}:5m:${roundOpen}`,
            startMs: roundOpen,
            endMs: roundClose,
        };
        this.moneyFlow.setHistoricalMatch(this.feed.matchId, this.feed.leftSymbol, this.feed.rightSymbol, true);
        this.moneyFlow.setHistoricalRound(currentRound);
        const drained = this.historicalMoneyFlow.drainUpTo(historicalTimeMs);
        for (const item of drained) {
            const batchOpen = Math.floor(Date.parse(item.eventTimeUtc) / PERIOD) * PERIOD;
            const batchRound = {
                id: `${this.feed.matchId}:5m:${batchOpen}`,
                startMs: batchOpen,
                endMs: batchOpen + PERIOD,
            };
            this.moneyFlow.ingestHistoricalBatch(batchRound, historyBatchToMoneyFlowBatch(item), item.side);
        }
        const allowBagSpawns = !this.terminal
            && !this.finaleSequence.running
            && this.captureVideoElapsed < Math.max(0, roundWindowMs - this.arcadeTurboDensity.stopNewSpawnsBeforeFinaleMs);
        const allowCollectorSpawns = !this.finaleSequence.running
            && this.captureVideoElapsed < roundWindowMs;
        this.moneyFlow.updateHistorical(dt, leftAnchor ?? this.buildSideAnchor('left', 330), rightAnchor ?? this.buildSideAnchor('right', 950), allowBagSpawns, allowCollectorSpawns, renderVisuals);
        if (renderVisuals)
            this.updateMoneyFlowPanels();
    }
    recordCollectorThirdEvent(videoTimeSeconds, ev) {
        const roundWindowSeconds = Math.max(1, (this.captureTimeline?.roundWindowMs ?? 100000) / 1000);
        const ratio = Math.max(0, Math.min(1, videoTimeSeconds / roundWindowSeconds));
        const bucketKey = ratio < 1 / 3 ? 'early' : ratio < 2 / 3 ? 'middle' : 'late';
        const bucket = this.collectorsByThird[bucketKey];
        if (ev.kind === 'bag_spawned') {
            if (ev.positive)
                bucket.positiveBags++;
            else
                bucket.negativeBags++;
            return;
        }
        const c = ev.collector;
        if (c.polarity === 'positive') {
            if (c.kind === 'started')
                bucket.angelsStarted++;
            else if (c.kind === 'completed')
                bucket.angelsCompleted++;
        }
        else {
            if (c.kind === 'started')
                bucket.demonsStarted++;
            else if (c.kind === 'completed')
                bucket.demonsCompleted++;
        }
    }
    onArcadeTurboVisualEvent(ev) {
        if (!this.isArcadeTurbo || !this.captureTimeline)
            return;
        const videoTimeSeconds = this.captureVideoElapsed / 1000;
        if (videoTimeSeconds < 0 || videoTimeSeconds >= this.captureTimeline.totalMs / 1000)
            return;
        this.recordCollectorThirdEvent(videoTimeSeconds, ev);
        const pan = ev.kind === 'bag_spawned'
            ? (ev.side === 'left' ? -0.42 : 0.42)
            : (ev.collector.side === 'left' ? -0.42 : 0.42);
        if (ev.kind === 'bag_spawned') {
            const type = ev.sizeCategory === 'large' || ev.sizeCategory === 'very-large'
                ? 'money_flow_surge'
                : ev.positive ? 'money_flow_positive' : 'money_flow_negative';
            this.arcadeTurboAudio.record({
                id: `mf:bag:${ev.bagId}:${type}`,
                type,
                layer: 'money_flow',
                videoTimeSeconds,
                volume: ev.sizeCategory === 'very-large' ? 0.85 : ev.sizeCategory === 'large' ? 0.72 : 0.54,
                priority: ev.sizeCategory === 'very-large' ? 6 : 4,
                pan,
                visualEventId: `bag-${ev.bagId}`,
            });
            return;
        }
        const c = ev.collector;
        if (c.polarity === 'positive') {
            if (c.kind === 'started' && c.state === 'angel-fly-empty') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:angel_enter`,
                    type: 'angel_enter',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.72,
                    priority: 7,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'angel-approach') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:angel_approach`,
                    type: 'angel_approach',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.58,
                    priority: 6,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'angel-grab') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:angel_grab`,
                    type: 'angel_grab',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.86,
                    priority: 8,
                    pan,
                    visualEventId: c.collectorId,
                });
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:angel_coin_reward`,
                    type: 'angel_coin_reward',
                    layer: 'money_flow',
                    videoTimeSeconds: videoTimeSeconds + 0.08,
                    volume: 0.82,
                    priority: 8,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'angel-ascend') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:angel_ascend`,
                    type: 'angel_ascend',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.68,
                    priority: 6,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
        }
        else {
            if (c.kind === 'started' && c.state === 'demon-emerge') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:demon_emerge`,
                    type: 'demon_emerge',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.82,
                    priority: 7,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'demon-approach') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:demon_approach`,
                    type: 'demon_approach',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.56,
                    priority: 5,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'demon-grab') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:demon_grab`,
                    type: 'demon_grab',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.86,
                    priority: 8,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && (c.state === 'demon-carry' || c.state === 'demon-tug')) {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:demon_carry`,
                    type: 'demon_carry',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.64,
                    priority: 6,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
            else if (c.kind === 'state_changed' && c.state === 'demon-disappear') {
                this.arcadeTurboAudio.record({
                    id: `mf:${c.collectorId}:demon_vanish`,
                    type: 'demon_vanish',
                    layer: 'money_flow',
                    videoTimeSeconds,
                    volume: 0.72,
                    priority: 7,
                    pan,
                    visualEventId: c.collectorId,
                });
            }
        }
    }
    // Manual mock arena only. Reuse historical ingestion so the simulation
    // cannot publish to, drain or clear the live SignalR buffer.
    stepMockFlow(delta, flow, feed) {
        if (!this.mockLevel)
            return;
        flow.setHistoricalMatch(feed.matchId, feed.leftSymbol, feed.rightSymbol, true);
        const playing = !this.terminal && !this.finaleSequence.running;
        if (playing && this.time >= this.nextMockAt) {
            const level = this.mockLevel;
            this.nextMockAt = this.time + 4800 / level;
            const startMs = Math.floor(this.time / PERIOD) * PERIOD;
            const round = { id: 'mock-' + startMs, startMs, endMs: startMs + PERIOD };
            const stamp = new Date(this.time).toISOString();
            const sequence = ++this.mockSequence;
            for (const side of ['left', 'right']) {
                const samples = this.options.mockFlow?.[side];
                if (!samples?.length)
                    continue;
                const sample = samples[(sequence - 1) % samples.length];
                const batch = historyBatchToMoneyFlowBatch({ ...sample, sequence,
                    eventTimeUtc: stamp, windowStartUtc: stamp, windowEndUtc: stamp });
                flow.ingestHistoricalBatch(round, batch, side);
            }
        }
        if (this.mockLanes)
            flow.updateHistorical(delta, this.mockLanes.left, this.mockLanes.right, playing, playing);
        this.updateMoneyFlowPanels();
    }
    updateMoneyFlow(delta) {
        if (!this.moneyFlow || !this.feed || this.isCaptureCanvasSurface)
            return;
        if (this.options.mockFlow)
            return this.stepMockFlow(delta, this.moneyFlow, this.feed);
        if (this.isRoundFreezeActive()) {
            // Keep the frozen round's counters and particles visible. The
            // controller will consume current-window batches during resume,
            // then discard only accumulated visual parcels.
            this.updateMoneyFlowPanels();
            return;
        }
        const enabled = this.mode === 'live' && !this.feed.finished && !this.options.socialCapture;
        this.moneyFlow.setLiveMatch(this.feed.matchId, this.feed.leftSymbol, this.feed.rightSymbol, enabled);
        const round = enabled ? this.liveRoundWindow() : undefined;
        this.moneyFlow.setLiveRound(round);
        if (round?.id !== this.lastOfficialRoundId) {
            this.lastOfficialRoundId = round?.id;
            if (round)
                this.traceRoundWindow('round_transition', round);
        }
        if (!enabled) {
            this.updateMoneyFlowPanels();
            return;
        }
        const fallback = (side, x) => {
            const ground = this.shell ? 374 : 449;
            return buildMoneyFlowAnchors({
                side,
                centreX: x,
                groundY: ground,
                fighterScale: this.shell ? 1.55 : .8,
                laneLeft: side === 'left' ? 80 : 720,
                laneRight: side === 'left' ? 560 : 1200,
            });
        };
        const suppressPhases = ['DESTROYING', 'VICTORY', 'BLOCK_FALLING', 'BLOCK_LOCKING', 'ROUND_COMPLETE'];
        const allowCollectors = !this.finaleSequence.running && !suppressPhases.includes(this.state.phase);
        this.moneyFlow.update(delta, this.left?.moneyFlowAnchors ?? fallback('left', 330), this.right?.moneyFlowAnchors ?? fallback('right', 950), allowCollectors);
        this.updateMoneyFlowPanels();
    }
    resetCharacterBehavior(seed) {
        if (this.options.mockFlow) {
            this.mockSequence = this.nextMockAt = 0;
            this.moneyFlow?.reset();
        }
        this.characterBehavior.left.reset(seed, 330, this.time);
        this.characterBehavior.right.reset(seed, 950, this.time);
    }
    updateCharacterBehavior(delta, disabled, footwork = false) {
        const left = this.market.get('left');
        const right = this.market.get('right');
        const advantage = left && right
            ? combatAdvantage(left, right, left.strength ?? 50, right.strength ?? 50)
            : { leftPressure: .5, rightPressure: .5 };
        const common = { footwork, deltaMs: delta, minX: 170, maxX: 1110, minSeparation: 300, active: disabled, terminal: disabled, reducedMotion: this.reduced };
        const leftResult = this.characterBehavior.left.update({ ...common, nowMs: this.time, pressure: advantage.leftPressure, opponentX: this.characterBehavior.right.position, baseX: 330 });
        const rightResult = this.characterBehavior.right.update({ ...common, nowMs: this.time, pressure: advantage.rightPressure, opponentX: leftResult.x, baseX: 950 });
        // Leave the two outside collection lanes free during mock sparring.
        const inset = this.mockLanes ? 80 : 0;
        let leftX = leftResult.x + inset, rightX = rightResult.x - inset;
        if (leftX + common.minSeparation > rightX) {
            const centre = (leftX + rightX) / 2;
            leftX = Math.max(common.minX, centre - common.minSeparation / 2);
            rightX = Math.min(common.maxX, centre + common.minSeparation / 2);
        }
        return { left: { ...leftResult, x: leftX }, right: { ...rightResult, x: rightX } };
    }
    matchLimit() {
        const start = this.feed?.matchStartTime, end = this.feed?.matchEndTime;
        return this.feed?.finished && start != null && end != null ? Math.max(0, Math.min(MATCH_DURATION, end - start)) : MATCH_DURATION;
    }
    liveNow() { return this.serverAnchorMs == null ? Date.now() : this.serverAnchorMs + performance.now() - this.serverReceivedAt; }
    /** The one official UTC window which owns the visible money-flow ledger. */
    liveRoundWindow() {
        const start = this.feed?.matchStartTime;
        if (start == null)
            return undefined;
        const firstOpen = Math.floor(start / PERIOD) * PERIOD;
        const scheduledEnd = firstOpen + MATCH_DURATION;
        const matchEnd = this.feed?.matchEndTime == null ? scheduledEnd : Math.min(scheduledEnd, this.feed.matchEndTime);
        const now = this.liveNow();
        if (now < firstOpen || now >= matchEnd)
            return undefined;
        const open = Math.max(firstOpen, Math.floor(now / PERIOD) * PERIOD);
        const close = Math.min(open + PERIOD, matchEnd);
        return { id: `${this.feed.matchId}:5m:${open}`, startMs: open, endMs: close };
    }
    candleRemaining() {
        if (this.isArcadeTurbo && this.captureTimeline) {
            if (this.terminal)
                return null;
            if (this.active)
                return 0;
            const totalRounds = Math.max(1, this.replayHistory.length);
            const slotMs = this.captureTimeline.slotMs ?? (this.captureTimeline.roundWindowMs / totalRounds);
            const formingMs = this.captureTimeline.formingMs ?? slotMs * 0.44;
            const slotIndex = Math.min(totalRounds - 1, Math.floor(this.captureVideoElapsed / slotMs));
            const slotElapsed = Math.max(0, this.captureVideoElapsed - slotIndex * slotMs);
            if (slotElapsed >= formingMs)
                return 0;
            const formingFraction = Math.max(0, Math.min(1, slotElapsed / Math.max(1, formingMs)));
            return Math.max(0, (1 - formingFraction) * PERIOD);
        }
        if (this.mode === 'demo')
            return Math.max(0, PERIOD - this.demoElapsed / (this.state.durationMs + 500) * PERIOD);
        const start = this.feed?.matchStartTime;
        if (start == null || this.terminal)
            return null;
        const now = this.mode === 'replay' ? start + this.replayElapsed : this.liveNow();
        const limit = this.matchLimit();
        return now >= start + limit ? null : nextCandleCountdown(now, start, limit);
    }
    /**
     * Observes the market boundary independently from backend result delivery.
     * A missing result enters a neutral pending presentation; it never creates
     * a winner and it never advances score or territory.
     */
    observeCandleClose() {
        if (this.mode !== 'live' || this.terminal || this.feed?.matchStartTime == null)
            return;
        const now = this.liveNow();
        // Drain a confirmed round that is already queued before freezing a
        // later unresolved candle. Late history must settle first, otherwise
        // the missing result could block its authoritative score forever.
        const queued = this.clock.peek();
        if (queued && roundSupersededAt(queued, now))
            return;
        const firstOpen = Math.floor(this.feed.matchStartTime / PERIOD) * PERIOD;
        const closedOpen = Math.floor(now / PERIOD) * PERIOD - PERIOD;
        const matchEnd = this.feed.matchStartTime + this.matchLimit();
        if (closedOpen < firstOpen || now < closedOpen + PERIOD || closedOpen >= matchEnd)
            return;
        const roundId = `${this.feed.matchId}:5m:${closedOpen}`;
        if (this.lastClosedRoundId === roundId)
            return;
        this.lastClosedRoundId = roundId;
        this.closeDisplayUntil = performance.now() + 100;
        this.finaleRoundId = roundId;
        this.finaleRound = this.history.find(candidate => candidate.id === roundId);
        this.finaleRoundStartUtc = closedOpen;
        this.presentationMarket = { left: this.market.get('left'), right: this.market.get('right') };
        this.finaleFreezeStartedAtUtc = Date.now();
        this.finaleWaitDeadlineUtc = now + Math.max(1000, this.options.finaleFreezeTimeoutMs ?? 20000);
        this.finaleStatus = this.finaleRound ? 'finale' : 'pending';
        this.host.dataset.finaleFreeze = this.finaleStatus;
        this.freezeDiagnostic('ROUND_CLOSED', {
            roundId,
            roundEndUtc: new Date(closedOpen + PERIOD).toISOString(),
            resultAvailable: !!this.finaleRound,
            resultConfirmed: !!this.finaleRound,
        });
        if (!this.active)
            this.state.reset();
        this.left?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        this.right?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        if (this.finaleRound)
            this.startFrozenFinale(this.finaleRound);
        else
            this.host.dataset.candleResolution = 'pending';
        const round = this.finaleRound;
        if (round) {
            this.traceRound('candle_closed', round, {
                candleClosed: true,
                resultConfirmed: true,
                resultWinner: round.winner,
                closeObservedAtUtc: Date.now(),
                freezeStartedAtUtc: this.finaleFreezeStartedAtUtc,
                resultConfirmedAtUtc: round.confirmedAtTime ?? null,
            });
        }
        else {
            this.traceRoundWindow('candle_closed_pending', {
                id: roundId,
                startMs: closedOpen,
                endMs: closedOpen + PERIOD,
            });
        }
    }
    isRoundFreezeActive() { return this.mode === 'live' && (this.finaleStatus === 'pending' || this.finaleStatus === 'finale'); }
    resetRoundFreeze() {
        this.finaleStatus = 'none';
        this.finaleRoundId = undefined;
        this.finaleRound = undefined;
        this.presentationMarket = undefined;
        this.finaleRoundStartUtc = 0;
        this.finaleFreezeStartedAtUtc = 0;
        this.finaleWaitDeadlineUtc = 0;
        this.timedOutFinaleRounds.clear();
        delete this.host.dataset.finaleFreeze;
        delete this.host.dataset.candleResolution;
    }
    resolvePendingRoundFreeze() {
        if (this.finaleStatus !== 'pending' || !this.finaleRoundId)
            return;
        const round = this.history.find(candidate => candidate.id === this.finaleRoundId);
        if (!round)
            return;
        this.finaleRound = round;
        // The result arrived while the presentation was waiting at 00:00.
        // Promote the same freeze instance before starting the existing
        // collision path; startFrozenFinale intentionally rejects unrelated
        // states so a stale snapshot cannot start an animation.
        this.finaleStatus = 'finale';
        this.host.dataset.finaleFreeze = 'finale';
        this.freezeDiagnostic('RESULT_CONFIRMED', {
            roundId: round.id,
            roundEndUtc: new Date(round.left.closeTime).toISOString(),
            resultAvailable: true,
            resultConfirmed: true,
            resultConfirmedAtUtc: this.utcIso(round.confirmedAtTime ?? Date.now()),
        });
        this.startFrozenFinale(round);
        this.traceRound('result_confirmed_during_freeze', round, {
            freezeStartedAtUtc: this.finaleFreezeStartedAtUtc,
            resultConfirmedAtUtc: round.confirmedAtTime ?? Date.now(),
            resultReceivedAtUtc: this.resolutionReceivedAt.get(round.id) ?? Date.now(),
        });
    }
    startFrozenFinale(round) {
        if (this.finaleStatus !== 'finale' || this.active?.id === round.id)
            return;
        this.finaleStatus = 'finale';
        delete this.host.dataset.candleResolution;
        this.host.dataset.finaleFreeze = 'finale';
        if (this.active && this.active.id !== round.id)
            this.settleLateRound(this.active);
        this.clock.take(round.id);
        this.freezeDiagnostic('FINALE_STARTED', {
            roundId: round.id,
            roundEndUtc: new Date(round.left.closeTime).toISOString(),
            resultAvailable: true,
            resultConfirmed: true,
        });
        this.begin(round, true);
        this.traceRound('finale_started', round, {
            freezeStartedAtUtc: this.finaleFreezeStartedAtUtc,
            finaleStartedAtUtc: Date.now(),
        });
    }
    advanceRoundFreeze(battleDt) {
        if (this.finaleStatus === 'pending') {
            if (this.liveNow() >= this.finaleWaitDeadlineUtc) {
                const roundId = this.finaleRoundId;
                if (roundId)
                    this.timedOutFinaleRounds.add(roundId);
                this.freezeDiagnostic('TIMEOUT', {
                    roundId: roundId ?? null,
                    roundEndUtc: new Date(this.finaleRoundStartUtc + PERIOD).toISOString(),
                    resultAvailable: !!this.finaleRound,
                    resultConfirmed: !!this.finaleRound,
                });
                this.traceRoundWindow('freeze_timeout', {
                    id: roundId ?? 'unknown',
                    startMs: this.finaleRoundStartUtc,
                    endMs: this.finaleRoundStartUtc + PERIOD,
                });
                this.resumeFrozenPresentation('timeout');
            }
            return;
        }
        if (this.finaleStatus !== 'finale')
            return;
        if (this.active) {
            this.state.advance(battleDt, phase => {
                this.enter(phase);
                if (phase === 'FORMING_CANDLE')
                    this.completeFrozenFinale(this.active?.id);
            });
        }
    }
    completeFrozenFinale(roundId) {
        if (this.finaleStatus !== 'finale')
            return;
        const round = this.finaleRound;
        this.finaleStatus = 'resuming';
        this.host.dataset.finaleFreeze = 'resuming';
        this.freezeDiagnostic('FINALE_COMPLETED', {
            roundId: round?.id ?? roundId ?? null,
            roundEndUtc: round ? new Date(round.left.closeTime).toISOString() : null,
            resultAvailable: !!round,
            resultConfirmed: !!round,
        });
        if (round)
            this.traceRound('finale_completed', round, {
                freezeStartedAtUtc: this.finaleFreezeStartedAtUtc,
                finaleCompletedAtUtc: Date.now(),
                completedRoundId: roundId ?? round.id,
            });
        this.resumeFrozenPresentation('completed');
    }
    resumeFrozenPresentation(reason) {
        if (this.finaleStatus === 'none')
            return;
        const round = this.finaleRound;
        const resumeStartedAtUtc = Date.now();
        this.finaleStatus = 'resuming';
        this.host.dataset.finaleFreeze = 'resuming';
        const liveRound = this.liveRoundWindow();
        this.freezeDiagnostic('RESUMING', {
            roundId: round?.id ?? this.finaleRoundId ?? null,
            roundEndUtc: round ? new Date(round.left.closeTime).toISOString() : null,
            resultAvailable: !!round,
            resultConfirmed: !!round,
        });
        this.presentationMarket = undefined;
        this.finaleRound = undefined;
        this.finaleRoundId = undefined;
        this.finaleRoundStartUtc = 0;
        delete this.host.dataset.candleResolution;
        this.updateMarket();
        this.moneyFlow?.resumeAfterFreeze(liveRound);
        this.finaleStatus = 'none';
        delete this.host.dataset.finaleFreeze;
        this.updateClocks();
        this.updateDashboard(true);
        if (round)
            this.traceRound('resume_completed', round, {
                resumeStartedAtUtc,
                resumeCompletedAtUtc: Date.now(),
                liveRoundIdAfterResume: liveRound?.id ?? null,
                displayRemainingMsAfterResume: liveRound ? Math.max(0, liveRound.endMs - this.liveNow()) : 0,
                resumeReason: reason,
            });
        this.freezeDiagnostic('RESUMED', {
            roundId: round?.id ?? null,
            roundEndUtc: round ? new Date(round.left.closeTime).toISOString() : null,
            activeMarketRoundId: liveRound?.id ?? null,
            presentationRoundId: liveRound?.id ?? null,
            displayRemainingMs: liveRound ? Math.max(0, liveRound.endMs - this.liveNow()) : 0,
            resultAvailable: !!round,
            resultConfirmed: !!round,
        });
        if (this.feed?.finished && !this.terminal)
            this.finish();
    }
    updateClocks() {
        const start = this.feed?.matchStartTime;
        const durationLimit = this.isArcadeTurbo ? this.officialHistoricalDurationMs() : this.matchLimit();
        const elapsed = this.mode === 'demo' ? Math.min(MATCH_DURATION, this.demoIndex * PERIOD + this.demoElapsed / (this.state.durationMs + 500) * PERIOD)
            : start == null ? 0 : this.mode === 'replay' ? this.replayElapsed : this.feed?.finished ? durationLimit : Math.max(0, this.liveNow() - start);
        const capped = Math.min(durationLimit, elapsed);
        this.hud.get('matchTime')?.setText(this.text('matchTime', 'MATCH TIME') + '  ' + clockParts(capped) + ' / ' + clockParts(durationLimit));
        const remaining = this.isRoundFreezeActive() ? 0 : this.candleRemaining();
        const closeFrame = this.isRoundFreezeActive() || (this.mode === 'live' && performance.now() <= this.closeDisplayUntil);
        this.hud.get('nextBattle')?.setText(this.terminal ? '' : this.text('nextBattle', '5-MINUTE CANDLES') + '  ' + (closeFrame ? '00:00' : remaining == null ? '--:--' : clockParts(Math.ceil(remaining / 1000) * 1000)));
        const configuredRounds = this.isArcadeTurbo && this.feed?.finished && (this.replayHistory.length > 0 || this.replaySourceRounds().length > 0)
            ? (this.replayHistory.length > 0 ? this.replayHistory.length : this.replaySourceRounds().length)
            : (this.feed?.expectedRounds ?? MATCH_ROUNDS);
        const expectedRounds = this.terminal && this.feed?.status === 'finished' ? this.completedRounds : configuredRounds;
        const round = this.terminal ? this.completedRounds : Math.min(configuredRounds, this.completedRounds + 1);
        this.hud.get('round')?.setText(this.text('round', 'ROUND') + '  ' + round + ' / ' + expectedRounds);
        this.updateDashboard();
    }
    finish() {
        if (this.terminal || !this.feed?.finished)
            return;
        this.terminal = true;
        this.started = false;
        this.presentationMarket = undefined;
        this.audio.pause();
        const incomplete = this.feed.status === 'incomplete' || this.feed.status !== 'finished';
        const left = this.officialMatch?.scoreLeft ?? this.officialMatch?.scoreA ?? this.feed.scoreLeft ?? this.territory.score.left;
        const right = this.officialMatch?.scoreRight ?? this.officialMatch?.scoreB ?? this.feed.scoreRight ?? this.territory.score.right;
        const winner = left === right ? this.text('draw', 'DRAW') : displaySymbol(left > right ? this.feed.leftSymbol : this.feed.rightSymbol);
        const decisive = !incomplete && left !== right;
        const winningSide = left > right ? 'left' : 'right';
        const losingSide = winningSide === 'left' ? 'right' : 'left';
        const scoredRounds = Math.max(1, left + right);
        this.finaleIntensity = decisive ? 1 + Math.min(1, Math.abs(left - right) / scoredRounds) * .7 : 1;
        this.host.dataset.finaleIntensity = this.finaleIntensity.toFixed(2);
        if (decisive) {
            (winningSide === 'left' ? this.left : this.right)?.setFinalState('winner');
            (losingSide === 'left' ? this.left : this.right)?.setFinalState('loser');
            if (!this.capturePreparing) {
                this.burst(winningSide === 'left' ? 360 : 920, 385, winningSide, this.finaleIntensity);
                this.burst(winningSide === 'left' ? 390 : 890, 300, winningSide, this.finaleIntensity);
                this.audio.play('big_win');
            }
        }
        else {
            this.left?.setFinalState('draw');
            this.right?.setFinalState('draw');
        }
        const championBanner = left === right
            ? `${this.text('matchFinished', 'MATCH FINISHED')} — ${this.text('draw', 'DRAW')} · ${left} × ${right}`
            : `${this.text('matchFinished', 'MATCH FINISHED')} — ${this.text('champion', 'CHAMPION')}: ${winner} · ${left} × ${right}`;
        this.hud.get('status')?.setText(this.isCaptureCanvasSurface
            ? (incomplete ? this.text('incomplete', 'INCOMPLETE RESULT') : championBanner)
            : (this.text('matchFinished', 'MATCH FINISHED') + (incomplete ? '' : ' — ' + winner + (left === right ? '' : ' ' + this.text('wins', 'WINS')))));
        this.hud.get('result')?.setText(incomplete ? this.text('incomplete', 'INCOMPLETE RESULT') : `${this.text('finalScore', 'FINAL SCORE')}: ${left} × ${right}`);
        this.hud.get('nextBattle')?.setText('');
        // Let the current speaker finish before the result exchange.
        this.finaleDelay = this.currentLine && !this.options.socialCapture
            ? Math.max(0, this.speechDuration - this.speechAge) + 520 : 0;
        this.finaleElapsed = 0;
        if (incomplete)
            this.clearDialogue();
        if (!incomplete) {
            this.finale = this.dialogueEngine.captureExchange({
                matchId: this.feed.matchId,
                culture: this.options.culture ?? 'en',
                leftSymbol: this.feed.leftSymbol,
                rightSymbol: this.feed.rightSymbol,
                scoreA: left,
                scoreB: right,
                round: this.completedRounds,
                expectedRounds: this.feed.expectedRounds ?? 18,
                finished: true,
                winner: left === right ? 'draw' : left > right ? 'left' : 'right'
            });
            this.finalHolds = this.finale.map(line => lineDuration(line.text));
            if (!this.capturePreparing)
                this.updateDialogue(0);
        }
        this.beginFinale(decisive ? (winningSide === 'left' ? 'winner' : 'loser') : 'draw', decisive ? (losingSide === 'left' ? 'winner' : 'loser') : 'draw');
        this.updateClocks();
        this.updateDashboard(true);
        this.host.dataset.finished = 'true';
        this.host.dispatchEvent(new CustomEvent('candle-battles-finished'));
        this.maybeFreezeForCapture();
    }
    /**
     * Starts the ~8s closing cinematic. The social poster never replays it:
     * capture settles the timeline deterministically so the frame is final.
     */
    beginFinale(leftRole, rightRole) {
        this.finaleSequence.reset();
        this.finaleRoles = { left: leftRole, right: rightRole };
        this.finaleSequence.start(phase => this.enterFinale(phase));
        if (this.options.socialCapture)
            this.finaleSequence.settle(phase => this.enterFinale(phase));
    }
    enterFinale(phase) {
        this.host.dataset.finaleState = phase;
        this.left?.applyFinalePose(resolveFinalePose(phase, this.finaleRoles.left, this.left.finishersAvailable));
        this.right?.applyFinalePose(resolveFinalePose(phase, this.finaleRoles.right, this.right.finishersAvailable));
        this.applyFinaleOverlays(phase);
        if (this.isArcadeTurbo && this.captureTimeline) {
            const videoTimeSeconds = this.captureVideoElapsed / 1000;
            const winnerSide = this.finaleRoles.left === 'winner' ? 'left' : this.finaleRoles.right === 'winner' ? 'right' : null;
            const loserSide = this.finaleRoles.left === 'loser' ? 'left' : this.finaleRoles.right === 'loser' ? 'right' : null;
            const winPan = winnerSide === 'left' ? -0.35 : winnerSide === 'right' ? 0.35 : 0;
            const losePan = loserSide === 'left' ? -0.35 : loserSide === 'right' ? 0.35 : 0;
            if (phase === 'MATCH_FINISHED') {
                this.arcadeTurboAudio.record({ id: 'finale:MATCH_FINISHED', type: 'combat_round_end', layer: 'combat', videoTimeSeconds, volume: 0.92, priority: 10, pan: 0, visualEventId: 'finale-end' });
            }
            else if (phase === 'FINISHER_CHARGE') {
                this.arcadeTurboAudio.record({ id: 'finale:FINISHER_CHARGE', type: 'combat_finisher_charge', layer: 'combat', videoTimeSeconds, volume: 0.88, priority: 9, pan: winPan, visualEventId: 'finale-charge' });
            }
            else if (phase === 'FINISHER_ATTACK') {
                this.arcadeTurboAudio.record({ id: 'finale:FINISHER_ATTACK', type: 'combat_punch', layer: 'combat', videoTimeSeconds, volume: 0.96, priority: 10, pan: 0, visualEventId: 'finale-attack' });
            }
            else if (phase === 'KNOCKOUT') {
                this.arcadeTurboAudio.record({ id: 'finale:KNOCKOUT', type: 'combat_ko', layer: 'combat', videoTimeSeconds, volume: 1.0, priority: 10, pan: losePan, visualEventId: 'finale-ko' });
            }
            else if (phase === 'VICTORY_CELEBRATION') {
                this.arcadeTurboAudio.record({ id: 'finale:VICTORY_CELEBRATION', type: 'combat_victory', layer: 'combat', videoTimeSeconds, volume: 0.96, priority: 10, pan: winPan, visualEventId: 'finale-victory' });
            }
        }
        if (!this.capturePreparing && this.isArcadeTurbo && (phase === 'VICTORY_CELEBRATION' || phase === 'SOCIAL_FINAL_POSE')) {
            this.updateDashboard(true);
        }
        if (this.capturePreparing)
            return;
        const loserSide = this.finaleRoles.left === 'loser' ? 'left' : this.finaleRoles.right === 'loser' ? 'right' : null;
        const winnerSide = this.finaleRoles.left === 'winner' ? 'left' : this.finaleRoles.right === 'winner' ? 'right' : null;
        if (phase === 'FINISHER_ATTACK' && !this.reduced)
            this.scene?.cameras.main.shake(Math.round(120 * this.finaleIntensity), .003 * this.finaleIntensity);
        if (phase === 'KNOCKOUT' && loserSide)
            this.burst(loserSide === 'left' ? 330 : 950, 385, loserSide, this.finaleIntensity);
        if (phase === 'VICTORY_CELEBRATION' && winnerSide)
            this.burst(winnerSide === 'left' ? 360 : 920, 385, winnerSide, this.finaleIntensity);
    }
    /** Damage/celebration decals. Each call degrades to a no-op without the optional atlas. */
    applyFinaleOverlays(phase) {
        const rank = FINALE_PHASES.indexOf(phase);
        const loserSide = this.finaleRoles.left === 'loser' ? 'left' : this.finaleRoles.right === 'loser' ? 'right' : null;
        const of = (side) => side === 'left' ? this.left : this.right;
        if (loserSide && rank >= FINALE_PHASES.indexOf('KNOCKOUT')) {
            of(loserSide)?.attachOverlay('bruise', loserSide === 'left' ? 1 : 2);
            of(loserSide)?.attachOverlay('star', 2);
        }
        if (loserSide && rank >= FINALE_PHASES.indexOf('VICTORY_CELEBRATION'))
            of(loserSide)?.attachOverlay('bandage', loserSide === 'left' ? 1 : 2);
        if (!loserSide && rank >= FINALE_PHASES.indexOf('VICTORY_CELEBRATION')) {
            this.left?.attachOverlay('star', 1);
            this.right?.attachOverlay('star', 1);
        }
    }
    resetFinale() {
        this.finaleSequence.reset();
        this.finaleRoles = { left: 'draw', right: 'draw' };
        this.finaleIntensity = 1;
        delete this.host.dataset.finaleState;
        delete this.host.dataset.finaleIntensity;
    }
    begin(r, forceResolved = false) {
        if (!this.capturePreparing)
            delete this.host.dataset.candleResolution;
        this.presentationMarket = undefined;
        this.roundEvent = 'none';
        this.combatSequencer.left.reset();
        this.combatSequencer.right.reset();
        this.active = r;
        this.combatElapsed = 0;
        this.focusRound = this.completedRounds;
        const resolvedAtClose = forceResolved || (this.mode === 'live' && roundClosedAt(r, this.liveNow()));
        if (!this.capturePreparing)
            this.traceRound('animation_started', r, {
                resolutionReceivedAtUtc: this.resolutionReceivedAt.get(r.id) ?? null,
                animationStartedAtUtc: Date.now(),
                startedAtOfficialClose: resolvedAtClose,
            });
        if (!this.capturePreparing || this.isArcadeTurbo) {
            const range = sharedRange([r.left, r.right]);
            this.left?.setCandle(r.left, range, true);
            this.right?.setCandle(r.right, range, true);
        }
        if (!this.capturePreparing) {
            this.hud.get('status')?.setText(`${this.text('round', 'ROUND')} ${this.completedRounds + 1} — ${this.text('fight', 'FIGHT!')}`);
            if (this.mode === 'replay') {
                for (const side of ['left', 'right']) {
                    const c = r[side], pct = (c.close / c.open - 1) * 100;
                    this.hud.get(side + 'Price')?.setText(c.close.toLocaleString(undefined, { maximumSignificantDigits: 10 }) + '  ' + (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%');
                    this.hud.get(side + 'Strength')?.setText(this.text('strength') + ' ' + (side === 'left' ? r.leftStrength : r.rightStrength).toFixed(1));
                }
                this.drawCharts({ left: this.replayHistory.slice(0, this.replayIndex).slice(-30).map(x => x.left.close), right: this.replayHistory.slice(0, this.replayIndex).slice(-30).map(x => x.right.close) });
            }
            this.hud.get('result')?.setText('');
        }
        if (resolvedAtClose) {
            // Reuse the existing machine but enter its collision phase now;
            // no normal attack cooldown or idle animation may delay the hit.
            this.state.startResolved();
            this.enter('COLLISION');
        }
        else {
            this.state.start();
            this.enter('SPAWNING');
        }
        if (!this.capturePreparing)
            this.updateDashboard(true);
    }
    /**
     * A confirmed result may arrive after the following five-minute window has
     * started. Preserve the official score/history, but do not let a stale
     * finisher cover the new forming candle.
     */
    settleLateRound(r) {
        if (this.active?.id === r.id)
            this.active = undefined;
        this.state.reset();
        this.combatElapsed = 0;
        // A block caught mid-fall must not keep animating over the new candle.
        this.tile?.destroy();
        this.tile = undefined;
        this.dropTarget = undefined;
        const oldLines = this.territory.lines;
        const tile = this.territory.apply(r);
        this.noteRoundEvent(r);
        this.completedRounds++;
        if (tile && this.territory.lines > oldLines)
            this.flash = 1;
        this.left?.resetPresentation();
        this.right?.resetPresentation();
        this.left?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        this.right?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
        this.hud.get('status')?.setText(this.text('forming'));
        this.updateMarket();
        this.drawTerritory();
        this.updateDashboard(true);
        this.traceRound('late_resolution_settled', r, {
            resolutionReceivedAtUtc: this.resolutionReceivedAt.get(r.id) ?? null,
            roundTransitionAtUtc: Date.now(),
            skippedStaleAnimation: true,
        });
    }
    /**
     * Records a real match event from the territory and the authoritative
     * round result. Nothing here invents a market event: the flags only fire
     * when the score, streak or strength gap actually produced them.
     */
    noteRoundEvent(r) {
        const score = this.territory.score;
        const leader = score.left === score.right ? 'draw' : score.left > score.right ? 'left' : 'right';
        const leadChanged = this.lastLeader != null && leader !== 'draw' && leader !== this.lastLeader;
        this.lastLeader = leader;
        const crushing = this.options.crushingDifference ?? 25;
        if (this.territory.special === 'comeback')
            this.roundEvent = 'recovery';
        else if (leadChanged)
            this.roundEvent = 'lead_change';
        else if (r.winner !== 'draw' && this.territory.streak >= 3)
            this.roundEvent = 'win_streak';
        else if (r.winner !== 'draw' && Math.abs(r.leftStrength - r.rightStrength) >= crushing)
            this.roundEvent = 'dominant_win';
        else
            this.roundEvent = 'none';
        this.host.dataset.combatEvent = this.roundEvent;
    }
    /**
     * Drives the in-round and between-round combat beats for both fighters.
     * The winner is only ever the authoritative round result and the impact band
     * only uses real pressure, strength and hit data, so a large red candle can
     * never look like the winner just because its sprite is bigger.
     */
    applyCombatBeats(frame, tension) {
        const round = this.active;
        // Between confrontations only the preparation pose may own a fighter.
        // Leaving the previous CombatSequencer plan alive made its manual
        // frame writer race the normal idle animation after a winner returned
        // to its corner, which reads as a frantic flicker.
        if (!round) {
            for (const side of ['left', 'right']) {
                this.combatSequencer[side].reset();
                this.combatPlans[side] = undefined;
                (side === 'left' ? this.left : this.right)?.clearCombatPlan();
                this.host.dataset[side === 'left' ? 'combatLeft' : 'combatRight'] = 'none';
            }
            return;
        }
        const seed = round?.left.openTime ?? this.feed?.matchStartTime ?? 0;
        const advantage = round ? combatAdvantage(round.left, round.right, round.leftStrength, round.rightStrength, round.winner) : null;
        const idle = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        for (const side of ['left', 'right']) {
            // The renderer's phase is authoritative for presentation: a pinned
            // capture pose must never be contradicted by the engine's timeline.
            const phase = (side === 'left' ? this.left?.posePhase : this.right?.posePhase)
                ?? (round ? this.state.phase : 'FORMING_CANDLE');
            const role = !round ? 'none'
                : round.winner === 'draw' ? 'draw' : round.winner === side ? 'winner' : 'loser';
            const impactInputs = {
                pressure: advantage ? (side === 'left' ? advantage.leftPressure : advantage.rightPressure) : Number.NaN,
                opponentPressure: advantage ? (side === 'left' ? advantage.rightPressure : advantage.leftPressure) : Number.NaN,
                strength: round ? (side === 'left' ? round.leftStrength : round.rightStrength) : Number.NaN,
                opponentStrength: round ? (side === 'left' ? round.rightStrength : round.leftStrength) : Number.NaN,
                hit: frame ? (side === 'left' ? frame.left.hit : frame.right.hit) : Number.NaN,
                role,
            };
            this.roundImpact[side] = impactInputs;
            const personalityInputs = {
                role, event: this.roundEvent, tension, seed,
                roundIndex: this.completedRounds, streak: this.territory.streak,
            };
            const inputs = {
                phase,
                role,
                motion: frame ? (side === 'left' ? frame.left : frame.right) : idle,
                impact: impactLevel(impactInputs),
                personality: personalityFor(personalityInputs),
                event: this.roundEvent,
                tension,
                elapsedMs: this.combatElapsed,
                seed,
            };
            const sequencer = this.combatSequencer[side];
            sequencer.request(resolveCombatState(inputs), this.combatElapsed);
            const plan = sequencer.update(this.combatElapsed);
            this.combatPlans[side] = plan;
            const renderer = side === 'left' ? this.left : this.right;
            renderer?.setCombatPlan(plan ?? null, this.time);
            this.host.dataset[side === 'left' ? 'combatLeft' : 'combatRight'] = plan?.state ?? 'none';
        }
    }
    enter(phase) {
        const r = this.active;
        if (!r)
            return;
        if (this.isArcadeTurbo && this.captureTimeline) {
            const videoTimeSeconds = this.captureVideoElapsed / 1000;
            const winPan = r.winner === 'left' ? -0.35 : r.winner === 'right' ? 0.35 : 0;
            const losePan = r.winner === 'left' ? 0.35 : r.winner === 'right' ? -0.35 : 0;
            const crushing = Math.abs(r.leftStrength - r.rightStrength) >= (this.options.crushingDifference ?? 25);
            if (phase === 'APPROACHING') {
                this.arcadeTurboAudio.record({ id: `${r.id}:APPROACHING`, type: 'combat_dash', layer: 'combat', videoTimeSeconds, volume: 0.58, priority: 4, pan: winPan, visualEventId: r.id });
            }
            else if (phase === 'COLLISION') {
                this.arcadeTurboAudio.record({ id: `${r.id}:COLLISION`, type: crushing ? 'combat_heavy_hit' : 'combat_punch', layer: 'combat', videoTimeSeconds, volume: crushing ? 0.92 : 0.80, priority: 8, pan: 0, visualEventId: r.id });
            }
            else if (phase === 'DESTROYING') {
                this.arcadeTurboAudio.record({ id: `${r.id}:DESTROYING`, type: 'combat_heavy_hit', layer: 'combat', videoTimeSeconds, volume: 0.84, priority: 7, pan: losePan, visualEventId: r.id });
            }
            else if (phase === 'VICTORY') {
                this.arcadeTurboAudio.record({
                    id: `${r.id}:VICTORY`,
                    type: r.winner === 'draw' ? 'combat_draw' : crushing ? 'combat_combo' : 'combat_score',
                    layer: 'combat',
                    videoTimeSeconds,
                    volume: r.winner === 'draw' ? 0.72 : 0.88,
                    priority: 9,
                    pan: winPan,
                    visualEventId: r.id,
                });
            }
            else if (phase === 'BLOCK_FALLING' && r.winner !== 'draw') {
                this.arcadeTurboAudio.record({ id: `${r.id}:BLOCK_FALLING`, type: 'combat_block_fall', layer: 'combat', videoTimeSeconds, volume: 0.45, priority: 3, pan: winPan, visualEventId: r.id });
            }
            else if (phase === 'BLOCK_LOCKING' && r.winner !== 'draw') {
                this.arcadeTurboAudio.record({ id: `${r.id}:BLOCK_LOCKING`, type: 'combat_block_lock', layer: 'combat', videoTimeSeconds, volume: 0.56, priority: 5, pan: winPan, visualEventId: r.id });
            }
        }
        if (!this.capturePreparing || this.isArcadeTurbo) {
            this.left?.setPose(phase, r.winner === 'left', r.winner === 'draw');
            this.right?.setPose(phase, r.winner === 'right', r.winner === 'draw');
        }
        if (!this.capturePreparing) {
            if (phase === 'SPAWNING')
                this.audio.play('candle_spawn');
            if (phase === 'APPROACHING')
                this.audio.play('dash');
        }
        if (phase === 'COLLISION') {
            this.freezeDiagnostic('COLLISION_STARTED', {
                roundId: r.id,
                roundEndUtc: new Date(r.left.closeTime).toISOString(),
                resultAvailable: true,
                resultConfirmed: true,
            });
            this.traceRound('attack_animation_started', r, {
                attackAnimationStartedAtUtc: Date.now(),
                firstAttackFrameAtUtc: Date.now(),
            });
            this.freezeDiagnostic('ATTACK_FIRST_FRAME', {
                roundId: r.id,
                roundEndUtc: new Date(r.left.closeTime).toISOString(),
                resultAvailable: true,
                resultConfirmed: true,
            });
            this.traceRound('impact_occurred', r, { impactOccurredAtUtc: Date.now() });
            if (!this.capturePreparing) {
                this.audio.play('punch_impact');
                this.burst(640, 400, r.winner === 'right' ? 'right' : 'left');
                if (!this.reduced)
                    this.scene?.cameras.main.shake(100, .002);
            }
        }
        if (phase === 'DESTROYING' && !this.capturePreparing) {
            this.audio.play('candle_destroy');
            this.burst(r.winner === 'left' ? 720 : 560, 400, r.winner === 'left' ? 'right' : 'left');
        }
        if (phase === 'VICTORY' && !this.capturePreparing) {
            this.traceRound('winner_displayed', r, { winnerDisplayedAtUtc: Date.now() });
            this.hud.get('result')?.setText(r.winner === 'draw' ? this.text('draw') : (displaySymbol(r[r.winner].symbol) + ' +1'));
            this.hud.get('status')?.setText(`${this.text('round', 'ROUND')} ${this.completedRounds + 1} — ${r.winner === 'draw' ? this.text('draw') : displaySymbol(r[r.winner].symbol) + ' ' + this.text('wins', 'WINS')}`);
            this.audio.play(r.winner === 'draw' ? 'draw' : 'score_point');
            if (r.winner !== 'draw' && Math.abs(r.leftStrength - r.rightStrength) >= (this.options.crushingDifference ?? 25)) {
                this.hud.get('result')?.setText(displaySymbol(r[r.winner].symbol) + ' +1 · ' + this.text('crushing'));
                this.audio.play('big_win');
                this.burst(640, 300, r.winner);
            }
        }
        if (phase === 'BLOCK_FALLING' && !this.shell && !this.capturePreparing) {
            if (r.winner !== 'draw') {
                const n = this.territory.history.length, col = n % 20, row = 5 - Math.floor(n % 120 / 20);
                if (n > 0 && n % 120 === 0) {
                    for (const image of this.tileImages)
                        image.destroy();
                    this.tileImages = [];
                }
                this.dropTarget = { x: 335 + col * 32, y: 550 + row * 32 };
                this.tile = this.scene.add.image(this.dropTarget.x, 470, 'modular', 'tile-' + r.winner).setDisplaySize(30, 30);
                this.audio.play('block_fall');
            }
        }
        if (phase === 'BLOCK_LOCKING') {
            if (this.isArcadeTurbo && !this.renderedRounds.some(x => x.id === r.id)) {
                this.renderedRounds.push({ id: r.id, openTime: r.left.openTime, closeTime: r.left.closeTime, winner: r.winner });
            }
            const oldLines = this.territory.lines;
            const tile = this.territory.apply(r);
            this.noteRoundEvent(r);
            if (!this.capturePreparing) {
                this.tile?.destroy();
                this.tile = undefined;
                this.dropTarget = undefined;
                if (tile)
                    this.audio.play('block_lock');
                if (this.territory.lines > oldLines) {
                    this.audio.play('line_complete');
                    this.flash = 1;
                    this.burst(640, 700, r.winner === 'right' ? 'right' : 'left');
                }
                if (this.territory.special) {
                    this.hud.get('result')?.setText(this.text(this.territory.special));
                    this.audio.play(this.territory.special === 'combo' ? 'combo' : 'big_win');
                }
                this.drawTerritory();
                this.updateDashboard(true);
            }
        }
        if (phase === 'FORMING_CANDLE') {
            this.active = undefined;
            this.combatElapsed = 0;
            this.completedRounds++;
            if (!this.capturePreparing || this.isArcadeTurbo) {
                this.left?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
                this.right?.setCombatMotion({ attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 });
                this.left?.setPose(phase, true);
                this.right?.setPose(phase, true);
            }
            if (!this.capturePreparing) {
                this.hud.get('status')?.setText(this.text('forming'));
                this.updateMarket();
            }
            this.traceRound('round_transition', r, { roundTransitionAtUtc: Date.now() });
            if (!this.capturePreparing)
                this.updateDashboard(true);
        }
    }
    traceRoundWindow(event, round) {
        if (!this.options.diagnostics || !this.feed)
            return;
        const now = this.liveNow();
        console.info('[CandleBattle]', event, {
            matchId: this.feed.matchId,
            roundId: round.id,
            roundStartUtc: new Date(round.startMs).toISOString(),
            roundEndUtc: new Date(round.endMs).toISOString(),
            serverNowUtc: new Date(now).toISOString(),
            monotonicNowMs: performance.now(),
            remainingMs: Math.max(0, round.endMs - now),
            candleClosed: event.includes('closed'),
            resultConfirmed: false,
            resultWinner: 'pending',
            candleConfirmedAtUtc: null,
            resolutionCreatedAtUtc: null,
            resolutionReceivedAtUtc: null,
            animationStartedAtUtc: null,
            impactStartedAtUtc: null,
            winnerDisplayedAtUtc: null,
            roundTransitionAtUtc: new Date().toISOString(),
            freezeStartedAtUtc: null,
            resultConfirmedAtUtc: null,
            finaleStartedAtUtc: null,
            finaleCompletedAtUtc: null,
            resumeStartedAtUtc: null,
            resumeCompletedAtUtc: null,
            liveRoundIdAfterResume: null,
            displayRemainingMsAfterResume: null,
            finaleScheduled: false,
            finaleTriggered: false,
            attackAnimationStarted: false,
            impactOccurred: false,
        });
    }
    freezeDiagnostic(event, details = {}) {
        if (this.mode !== 'live')
            return;
        const now = this.liveNow();
        const round = this.finaleRound;
        const roundEnd = round?.left.closeTime ?? (this.finaleRoundStartUtc ? this.finaleRoundStartUtc + PERIOD : undefined);
        console.info('[CANDLE-FREEZE]', event, {
            matchId: this.feed?.matchId ?? null,
            roundId: this.finaleRoundId ?? this.active?.id ?? null,
            roundEndUtc: roundEnd == null ? null : new Date(roundEnd).toISOString(),
            serverNowUtc: new Date(now).toISOString(),
            displayRemainingMs: this.isRoundFreezeActive() ? 0 : Math.max(0, this.candleRemaining() ?? 0),
            activeMarketRoundId: this.active?.id ?? null,
            presentationRoundId: this.finaleRoundId ?? this.active?.id ?? null,
            freezeState: this.finaleStatus,
            currentCombatPhase: this.state.phase,
            resultAvailable: !!this.finaleRound,
            resultConfirmed: !!this.finaleRound,
            monotonicNowMs: performance.now(),
            ...details,
        });
    }
    traceRound(event, round, timings = {}) {
        if (!this.options.diagnostics)
            return;
        const now = this.liveNow();
        const start = round.left.openTime, end = round.left.closeTime;
        console.info('[CandleBattle]', event, {
            matchId: round.matchId,
            roundId: round.id,
            roundStartUtc: new Date(start).toISOString(),
            roundEndUtc: new Date(end).toISOString(),
            serverNowUtc: new Date(now).toISOString(),
            monotonicNowMs: performance.now(),
            remainingMs: Math.max(0, end - now),
            candleConfirmedAtUtc: this.utcIso(round.confirmedAtTime),
            resolutionCreatedAtUtc: this.utcIso(round.confirmedAtTime),
            resolutionReceivedAtUtc: this.utcIso(this.resolutionReceivedAt.get(round.id)),
            animationStartedAtUtc: null,
            impactStartedAtUtc: null,
            winnerDisplayedAtUtc: null,
            roundTransitionAtUtc: null,
            freezeStartedAtUtc: null,
            resultConfirmedAtUtc: null,
            finaleStartedAtUtc: null,
            finaleCompletedAtUtc: null,
            resumeStartedAtUtc: null,
            resumeCompletedAtUtc: null,
            liveRoundIdAfterResume: null,
            displayRemainingMsAfterResume: null,
            resultConfirmed: true,
            resultWinner: round.winner,
            finaleScheduled: event === 'animation_started',
            finaleTriggered: event === 'impact_occurred',
            attackAnimationStarted: event === 'attack_animation_started',
            impactOccurred: event === 'impact_occurred',
            ...Object.fromEntries(Object.entries(timings).map(([key, value]) => [key,
                key.endsWith('AtUtc') ? this.utcIso(typeof value === 'number' ? value : null) : value])),
        });
    }
    utcIso(value) {
        return typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : null;
    }
    localLogoUrl(symbol) {
        const local = this.options.localLogos?.[symbol.trim().toUpperCase()]
            ?? this.options.localLogos?.[displaySymbol(symbol.trim().toUpperCase())];
        return local ?? '/futurebol/team-logo/' + encodeURIComponent(symbol);
    }
    setLogo(side, symbol) {
        if (!this.scene || this.logoSymbols.get(side) === symbol)
            return;
        this.logoSymbols.set(side, symbol);
        this.logos.get(side)?.destroy();
        this.logos.delete(side);
        this.logoFallbacks.get(side)?.destroy();
        this.logoFallbacks.delete(side);
        const normalized = symbol.trim().toUpperCase();
        const base = displaySymbol(normalized);
        if (!this.shell && (base === 'BTC' || base === 'ETH')) {
            const x = side === 'left' ? 76 : 1208;
            this.logos.set(side, this.scene.add.image(x, 67, 'modular', 'logo-' + base).setDisplaySize(58, 61));
            return;
        }
        if (!/^[A-Z0-9]{1,20}$/.test(normalized)) {
            this.showLogoFallback(side);
            return;
        }
        const scene = this.scene, key = 'coin-' + normalized;
        if (scene.textures.exists(key)) {
            this.showLogo(side, key);
            return;
        }
        this.showLogoFallback(side);
        if (this.loadingLogos.has(key))
            return;
        this.loadingLogos.add(key);
        const completed = () => {
            scene.load.off('loaderror', failed);
            this.loadingLogos.delete(key);
            this.ownedLogoTextures.add(key);
            if (!this.disposed) {
                for (const activeSide of ['left', 'right'])
                    if (this.logoKey(activeSide) === key)
                        this.showLogo(activeSide, key);
                this.releaseUnusedLogoTextures();
            }
        };
        const failed = (file) => {
            if (file.key !== key)
                return;
            scene.load.off('filecomplete-image-' + key, completed);
            scene.load.off('loaderror', failed);
            this.loadingLogos.delete(key);
        };
        scene.load.once('filecomplete-image-' + key, completed);
        scene.load.on('loaderror', failed);
        scene.load.image(key, this.localLogoUrl(normalized));
        scene.load.start();
    }
    logoKey(side) {
        const symbol = this.logoSymbols.get(side)?.trim().toUpperCase();
        return symbol && /^[A-Z0-9]{1,20}$/.test(symbol) ? 'coin-' + symbol : undefined;
    }
    logoAnchor(side) {
        if (this.options.socialCapture)
            return { x: side === 'left' ? 185 : 1095, y: 385 };
        return this.shell ? { x: side === 'left' ? 97 : 1183, y: 237 } : { x: side === 'left' ? 76 : 1208, y: 67 };
    }
    // Poster framing: enlarge the fighters and keep heads, feet, wicks and
    // logos inside the captured social frame without scaling the sprites.
    frameCapturePoster(scene) {
        scene.cameras.main.setZoom(1.25).centerOn(640, 240);
    }
    showLogo(side, key) {
        if (!this.scene || !this.scene.textures.exists(key))
            return;
        this.logoFallbacks.get(side)?.destroy();
        this.logoFallbacks.delete(side);
        this.logos.get(side)?.destroy();
        const { x, y } = this.logoAnchor(side);
        const image = this.scene.add.image(x, y, key).setDepth(.6);
        const texture = image.texture.getSourceImage();
        const maxSize = this.shell ? 82 : 58;
        image.setScale(Math.min(maxSize / texture.width, maxSize / texture.height));
        this.logos.set(side, image);
    }
    showLogoFallback(side) {
        if (!this.scene)
            return;
        const { x, y } = this.logoAnchor(side);
        const label = displaySymbol(this.logoSymbols.get(side) ?? '?').slice(0, 5);
        const color = side === 'left' ? '#b8ff00' : '#31d3d0';
        this.logoFallbacks.set(side, this.scene.add.text(x, y, label, { fontFamily: 'system-ui, sans-serif', fontSize: this.shell ? '22px' : '15px', fontStyle: 'bold', color, align: 'center' }).setOrigin(.5).setDepth(.6));
    }
    releaseUnusedLogoTextures() {
        if (!this.scene)
            return;
        const active = new Set(['left', 'right'].map(side => this.logoKey(side)));
        for (const key of this.ownedLogoTextures)
            if (!active.has(key)) {
                this.scene.textures.remove(key);
                this.ownedLogoTextures.delete(key);
            }
    }
    drawCharts(series = this.prices) {
        if (!this.chart)
            return;
        this.chart.clear();
        for (const side of ['left', 'right']) {
            const points = series[side];
            if (points.length < 2)
                continue;
            const low = Math.min(...points), span = Math.max(...points) - low || 1, x = side === 'left' ? 350 : 890;
            this.chart.lineStyle(2, side === 'left' ? 0xc1f20f : 0x28cfc3).beginPath();
            points.forEach((p, i) => { const xx = x + i * 95 / (points.length - 1), yy = 132 - (p - low) / span * 27; if (i === 0)
                this.chart.moveTo(xx, yy);
            else
                this.chart.lineTo(xx, yy); });
            this.chart.strokePath();
        }
    }
    burst(x, y, side, intensity = 1) {
        if (!this.scene || this.reduced)
            return;
        const count = Math.round((this.host.clientWidth < 600 ? 8 : 18) * Math.max(1, Math.min(1.7, intensity)));
        for (let i = 0; i < count && this.effects.length < 48; i++) {
            const angle = i * 2.39996;
            const image = this.scene.add.image(x, y, 'modular', i === 0 ? 'impact-' + side : 'tile-' + side);
            const size = i === 0 ? 140 * Math.max(1, Math.min(1.45, intensity)) : 9;
            image.setDisplaySize(size, size);
            this.effects.push({ image, age: 0, vx: Math.cos(angle) * (60 + i * 7), vy: Math.sin(angle) * (60 + i * 5) - 50 });
        }
    }
    drawTerritory() {
        if (!this.grid || !this.scene)
            return;
        if (this.shell) {
            this.hud.get('score')?.setText(this.territory.score.left + ' : ' + this.territory.score.right);
            this.updateDashboard(true);
            return;
        }
        const g = this.grid.clear();
        g.fillStyle(0x101925).fillRoundedRect(310, 524, 660, 210, 8).lineStyle(1, 0x334354);
        for (let col = 0; col < 20; col++)
            for (let row = 0; row < 6; row++)
                g.strokeRect(320 + col * 32, 535 + row * 32, 30, 30);
        for (const image of this.tileImages)
            image.destroy();
        this.tileImages = [];
        for (const tile of this.territory.history.filter(t => t.page === this.territory.page))
            this.tileImages.push(this.scene.add.image(335 + tile.column * 32, 550 + tile.row * 32, 'modular', 'tile-' + tile.side).setDisplaySize(30, 30));
        const percent = this.territory.percentLeft;
        g.fillStyle(TEAM.right).fillRoundedRect(280, 774, 720, 12, 4);
        if (percent > 0)
            g.fillStyle(TEAM.left).fillRect(280, 774, 720 * percent / 100, 12);
        this.hud.get('percent')?.setPosition(640, 752).setText(percent.toFixed(1) + '% / ' + (100 - percent).toFixed(1) + '%');
        this.hud.get('territory')?.setPosition(640, 730);
        this.hud.get('score')?.setText(this.territory.score.left + ' : ' + this.territory.score.right);
        this.hud.get('lines')?.setText(this.text('lines') + ' ' + this.territory.lines + ' · ' + this.text('page') + ' ' + (this.territory.page + 1));
        this.hud.get('recent')?.setText(this.territory.history.slice(-7).reverse().map(t => (t.side === 'left' ? this.hud.get('leftName')?.text : this.hud.get('rightName')?.text) + '  +1').join('\n\n'));
    }
    setLabels(labels, culture) {
        this.options.labels = labels;
        const cultureChanged = !!culture && culture !== this.options.culture;
        if (culture)
            this.options.culture = culture;
        if (cultureChanged) {
            this.clearDialogue();
            if (this.terminal && this.feed?.status === 'finished') {
                const left = this.feed.scoreLeft ?? this.territory.score.left, right = this.feed.scoreRight ?? this.territory.score.right;
                this.finale = this.dialogueEngine.captureExchange({
                    matchId: this.feed.matchId,
                    culture: culture,
                    leftSymbol: this.feed.leftSymbol,
                    rightSymbol: this.feed.rightSymbol,
                    scoreA: left,
                    scoreB: right,
                    round: this.completedRounds,
                    expectedRounds: this.feed.expectedRounds ?? 18,
                    finished: true,
                    winner: left === right ? 'draw' : left > right ? 'left' : 'right'
                });
                this.finalHolds = this.finale.map(line => lineDuration(line.text));
                this.updateDialogue(0);
            }
        }
        this.hud.get('subtitle')?.setText(this.text('arcade'));
        this.hud.get('history')?.setText(this.text('recent'));
        this.drawTerritory();
        this.updateDashboard(true);
    }
    dashboardNode(key) {
        if (this.dashboardNodes.has(key))
            return this.dashboardNodes.get(key) ?? null;
        const el = this.controls.querySelector(`[data-cb="${key}"]`);
        this.dashboardNodes.set(key, el);
        return el;
    }
    updateDashboard(force = false) {
        if (!this.dashboard || !this.scene)
            return;
        const timeline = this.isArcadeTurbo && this.captureTimeline
            ? this.captureVideoElapsed
            : (this.mode === 'live' ? this.liveNow() : this.mode === 'replay' ? this.replayElapsed : this.demoElapsed);
        const tickBucket = this.isArcadeTurbo && this.captureTimeline
            ? Math.floor(timeline / 50)
            : Math.floor(timeline / 1000);
        if (!force && tickBucket === this.lastDashboardSecond)
            return;
        this.lastDashboardSecond = tickBucket;
        const node = (key) => this.dashboardNode(key);
        const put = (key, value) => { const el = node(key); if (el && el.textContent !== value)
            el.textContent = value; };
        const start = this.feed?.matchStartTime;
        const durationLimit = this.isArcadeTurbo ? this.officialHistoricalDurationMs() : this.matchLimit();
        const elapsed = this.mode === 'demo' ? Math.min(MATCH_DURATION, this.demoIndex * PERIOD + this.demoElapsed / (this.state.durationMs + 500) * PERIOD)
            : start == null ? 0 : this.mode === 'replay' ? this.replayElapsed : this.feed?.finished ? durationLimit : Math.max(0, this.liveNow() - start);
        const matchTime = `${clockParts(Math.min(durationLimit, elapsed))} / ${clockParts(durationLimit)}`;
        if (!this.isVideoCaptureCinematic) {
            const remaining = this.candleRemaining();
            const closeFrame = this.isRoundFreezeActive() || (this.mode === 'live' && performance.now() <= this.closeDisplayUntil) || (this.isArcadeTurbo && Boolean(this.active));
            const countdown = this.terminal ? '--:--' : closeFrame ? '00:00' : remaining == null ? '--:--' : clockParts(Math.ceil(remaining / 1000) * 1000);
            put('countdown', countdown);
            put('countdownCaption', this.terminal ? this.text('finished') : this.text('candleClose'));
            put('countdownNote', this.terminal ? this.text('matchFinished') : this.isRoundFreezeActive() ? this.finaleStatus === 'pending' ? this.text('awaitingClose') : this.text('fight') : this.active ? this.text('fight') : this.text('forming'));
            const progress = node('progress');
            const fraction = this.isRoundFreezeActive() || (this.isArcadeTurbo && Boolean(this.active)) ? 1 : remaining == null ? 0 : Math.max(0, Math.min(1, 1 - remaining / PERIOD));
            if (progress) {
                progress.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
                const fill = progress.querySelector('i');
                if (fill)
                    fill.style.width = `${(fraction * 100).toFixed(2)}%`;
            }
            const countdownCard = this.dashboard.querySelector('.candle-battles__countdown');
            countdownCard?.classList.toggle('is-soon', remaining != null && remaining > 0 && remaining <= 30000);
            countdownCard?.classList.toggle('is-imminent', remaining != null && remaining > 0 && remaining <= 10000);
        }
        put('matchTime', matchTime);
        put('infoMatchTime', matchTime);
        const sourceRoundsCount = this.replayHistory.length > 0 ? this.replayHistory.length : this.replaySourceRounds().length;
        const configuredTotal = this.isArcadeTurbo && this.feed?.finished && sourceRoundsCount > 0
            ? sourceRoundsCount
            : (this.feed?.expectedRounds ?? MATCH_ROUNDS);
        const expected = this.terminal && this.feed?.status === 'finished' ? this.completedRounds : configuredTotal;
        const current = this.terminal ? this.completedRounds : Math.min(expected, this.completedRounds + 1);
        const roundText = `${current} / ${expected}`;
        put('round', `${this.text('round')} ${roundText}`);
        put('infoRound', roundText);
        const score = this.territory.score;
        put('leftScore', String(score.left));
        put('rightScore', String(score.right));
        put('infoScore', `${score.left} : ${score.right}`);
        const modeEl = node('mode');
        const modeLabel = this.isArcadeTurbo
            ? (this.terminal ? this.text('matchFinished', 'MATCH FINISHED') : 'ARCADE TURBO')
            : this.options.videoCapture
                ? (this.terminal ? this.text('matchFinished', 'MATCH FINISHED') : 'CANDLE BATTLE')
                : (this.mode === 'replay' ? 'REPLAY' : this.mode === 'demo' ? 'DEMO' : '● LIVE');
        put('mode', modeLabel);
        modeEl?.classList.toggle('is-finished', this.isCaptureCanvasSurface && this.terminal);
        put('infoStatus', this.terminal ? this.text('finished') : this.isRoundFreezeActive() ? this.finaleStatus === 'pending' ? this.text('awaitingClose') : this.text('fight') : this.isCaptureCanvasSurface ? (this.active ? this.text('fight') : this.text('forming')) : this.mode === 'replay' ? 'REPLAY' : this.feed?.status === 'live' ? this.text('forming') : this.text('waiting'));
        put('candleState', this.terminal ? this.text('finished') : this.isRoundFreezeActive() ? this.finaleStatus === 'pending' ? this.text('awaitingClose') : this.text('fight') : this.active ? this.text('fight') : this.feed?.status === 'waiting-confirmation' ? this.text('awaitingClose') : this.text('forming'));
        put('battleStatus', this.hud.get('status')?.text ?? '');
        node('battleStatus')?.classList.toggle('is-finished', this.isCaptureCanvasSurface && this.terminal);
        const recent = this.mode === 'replay' ? this.replayHistory.slice(0, this.completedRounds) : this.history.slice(0, this.completedRounds);
        const candleFor = (side) => this.finaleRound?.[side] ?? this.presentationMarket?.[side] ?? this.active?.[side] ?? (this.mode === 'replay' ? recent[recent.length - 1]?.[side] : this.market.get(side));
        for (const side of ['left', 'right']) {
            const symbol = this.feed?.[side + 'Symbol'] ?? (side === 'left' ? 'BTC' : 'ETH');
            const shown = displaySymbol(symbol);
            const c = candleFor(side);
            const pct = c ? (c.close / c.open - 1) * 100 : null;
            const change = pct == null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
            put(side + 'Symbol', shown);
            put(side === 'left' ? 'territoryLeftSymbol' : 'territoryRightSymbol', shown);
            const strength = this.active ? (side === 'left' ? this.active.leftStrength : this.active.rightStrength) : c?.strength;
            put(side + 'ArenaStrength', strength == null ? '—' : strength.toFixed(1));
            const forceFill = node(side + 'ForceFill');
            if (forceFill)
                forceFill.style.width = `${Math.max(0, Math.min(100, strength ?? 0)).toFixed(1)}%`;
            if (!this.isVideoCaptureCinematic) {
                put(side + 'Asset', shown);
                put(side + 'Price', c ? `$ ${c.close.toLocaleString(this.options.culture, { maximumSignificantDigits: 8 })}` : '—');
                put(side + 'Change', change);
                put(side + 'Delta', change);
                put(side + 'Strength', strength == null ? '—' : strength.toFixed(1));
                put(side + 'Volume', c?.volume == null ? '—' : new Intl.NumberFormat(this.options.culture, { notation: 'compact', maximumFractionDigits: 1 }).format(c.volume));
                for (const key of [side + 'Change', side + 'Delta']) {
                    const el = node(key);
                    el?.classList.toggle('is-up', pct != null && pct > 0);
                    el?.classList.toggle('is-down', pct != null && pct < 0);
                }
                const logo = node(side + 'Logo');
                if (logo && logo.dataset.symbol !== symbol) {
                    const fallback = node(side + 'LogoFallback');
                    logo.dataset.symbol = symbol;
                    if (fallback)
                        fallback.textContent = shown.slice(0, 3);
                    logo.onload = () => { logo.hidden = false; if (fallback)
                        fallback.hidden = true; };
                    logo.onerror = () => { logo.hidden = true; if (fallback)
                        fallback.hidden = false; };
                    logo.src = this.localLogoUrl(symbol);
                }
            }
        }
        if (!this.isVideoCaptureCinematic) {
            const list = node('history');
            if (list) {
                list.replaceChildren();
                const allOrdered = this.mode === 'replay' ? this.replayHistory : this.history;
                const historyOrigin = this.isArcadeTurbo ? (this.arcadeTurboWindowBounds()?.startMs ?? start) : start;
                const visibleLimit = this.isArcadeTurbo ? 3 : 5;
                const entries = this.showAllHistory ? recent : recent.slice(-visibleLimit);
                for (const r of [...entries].reverse()) {
                    const row = document.createElement('div');
                    const number = allOrdered.findIndex(x => x.id === r.id) + 1;
                    const round = document.createElement('span');
                    round.textContent = `${this.text('round')} ${number}`;
                    const winner = document.createElement('strong');
                    winner.textContent = r.winner === 'draw' ? this.text('draw') : `${displaySymbol(r[r.winner].symbol)} +1`;
                    const time = document.createElement('time');
                    time.textContent = historyOrigin == null ? new Date(r.left.closeTime).toLocaleTimeString(this.options.culture, { hour: '2-digit', minute: '2-digit' }) : clockParts(r.left.closeTime - historyOrigin);
                    row.append(round);
                    if (r.winner !== 'draw') {
                        const symbol = r[r.winner].symbol;
                        const logo = document.createElement('img');
                        logo.alt = '';
                        logo.src = this.localLogoUrl(symbol);
                        logo.onerror = () => { const fallback = document.createElement('span'); fallback.className = 'candle-battles__history-fallback'; fallback.textContent = displaySymbol(symbol).slice(0, 2); logo.replaceWith(fallback); };
                        row.append(logo);
                    }
                    row.append(winner, time);
                    list.append(row);
                }
            }
        }
        const grid = node('territory');
        if (grid) {
            grid.style.setProperty('--cb-expected-rounds', String(expected));
            if (grid.children.length !== expected) {
                const fragment = document.createDocumentFragment();
                for (let i = 0; i < expected; i++)
                    fragment.append(document.createElement('i'));
                grid.replaceChildren(fragment);
            }
            for (let i = 0; i < expected; i++) {
                const tile = grid.children[i];
                const winner = recent[i]?.winner;
                const nextClass = winner === 'left' || winner === 'right' ? 'is-' + winner : '';
                if (tile.className !== nextClass)
                    tile.className = nextClass;
                const nextLabel = winner ? `${this.text('round')} ${i + 1}: ${winner === 'draw' ? this.text('draw') : displaySymbol(recent[i][winner].symbol)}` : `${this.text('round')} ${i + 1}`;
                if (tile.getAttribute('aria-label') !== nextLabel)
                    tile.setAttribute('aria-label', nextLabel);
            }
        }
        const decided = score.left + score.right;
        const leftPercent = decided ? score.left / decided * 100 : 0;
        const rightPercent = decided ? score.right / decided * 100 : 0;
        put('territoryCount', `${this.completedRounds} / ${expected}`);
        put('territoryPercent', `${leftPercent.toFixed(1)}% / ${rightPercent.toFixed(1)}%`);
        const fill = node('domainFill');
        if (fill)
            fill.style.width = `${leftPercent.toFixed(1)}%`;
        const domainBar = node('domainBar') ?? fill?.parentElement ?? null;
        domainBar?.classList.toggle('is-empty', decided === 0);
        const final = node('finalPanel');
        if (final) {
            const arcadeFinaleReady = this.finaleSequence.settled
                || this.finaleSequence.phase === 'VICTORY_CELEBRATION'
                || this.finaleSequence.phase === 'SOCIAL_FINAL_POSE';
            const showFinal = !this.isVideoCaptureCinematic && this.terminal && (!this.isArcadeTurbo || arcadeFinaleReady);
            final.hidden = !showFinal;
            if (showFinal) {
                const incomplete = this.feed?.status !== 'finished';
                const finalLeft = this.officialMatch?.scoreLeft ?? this.officialMatch?.scoreA ?? this.feed?.scoreLeft ?? score.left;
                const finalRight = this.officialMatch?.scoreRight ?? this.officialMatch?.scoreB ?? this.feed?.scoreRight ?? score.right;
                const champion = finalLeft === finalRight ? this.text('draw') : displaySymbol(finalLeft > finalRight ? this.feed?.leftSymbol ?? '' : this.feed?.rightSymbol ?? '');
                put('champion', incomplete ? this.text('incomplete') : `${this.text('champion')}: ${champion}`);
                put('finalScore', `${finalLeft} : ${finalRight}`);
                put('finalDetails', `${this.text('round')} ${this.completedRounds} / ${expected} · ${this.text('territory')} ${leftPercent.toFixed(1)}% / ${rightPercent.toFixed(1)}%`);
            }
        }
    }
    snapshot() { return { mode: this.mode, phase: this.state.phase, score: { ...this.territory.score }, tiles: this.territory.history.map(t => ({ ...t })), lines: this.territory.lines, left: this.left?.geometry, right: this.right?.geometry, faceSize: this.left?.faceSize, finaleStatus: this.finaleStatus, finaleRoundId: this.finaleRoundId, presentationRoundId: this.finaleRoundId ?? this.active?.id ?? null, displayRemainingMs: this.isRoundFreezeActive() ? 0 : this.candleRemaining() }; }
    clearDialogue() {
        this.dialogueEngine.reset();
        this.dialogue.reset();
        this.conversation = undefined;
        this.currentLine = undefined;
        this.finale = undefined;
        this.finaleElapsed = 0;
        this.finaleDelay = this.speechAge = 0;
        this.displayedLine = undefined;
        this.left?.speak(0);
        this.right?.speak(0);
        if (this.bubble)
            this.bubble.hidden = true;
    }
    updateDialogue(delta) {
        if (this.terminal) {
            if (!this.finale)
                return;
            this.finaleElapsed += delta;
            const t = this.finaleElapsed - this.finaleDelay;
            if (t < 0) {
                this.speechAge = this.speechDuration + t + 520;
                if (this.speechAge >= this.speechDuration)
                    this.currentLine = undefined;
            }
            else {
                const replyAt = this.finalHolds[0] + 520;
                const index = t >= replyAt ? 1 : 0;
                this.speechAge = index ? t - replyAt : t;
                this.currentLine = this.speechAge < this.finalHolds[index] ? this.finale[index] : undefined;
            }
        }
        else if (this.started || this.mode === 'live') {
            const turns = this.conversation?.length ?? 2;
            const duration = this.currentLine ? this.speechDuration : 3500;
            const step = this.dialogue.advance(delta, this.feed?.matchId ?? 0, this.completedRounds + 1, turns, duration);
            if (step) {
                if (step.line === 0) {
                    const previous = this.mode === 'replay' ? this.replayHistory[this.completedRounds - 1] : undefined;
                    const speaker = step.slot % 2 === 0 ? 'left' : 'right';
                    const speakerCandle = previous ? { ...previous[speaker], strength: speaker === 'left' ? previous.leftStrength : previous.rightStrength }
                        : this.mode === 'replay' ? undefined : this.market.get(speaker);
                    const opponent = speaker === 'left' ? 'right' : 'left';
                    const opponentCandle = previous ? { ...previous[opponent], strength: opponent === 'left' ? previous.leftStrength : previous.rightStrength }
                        : this.mode === 'replay' ? undefined : this.market.get(opponent);
                    const change = speakerCandle && speakerCandle.open > 0 ? (speakerCandle.close / speakerCandle.open - 1) * 100 : undefined;
                    const lead = this.territory.score.left - this.territory.score.right;
                    const fromSpeaker = speaker === 'left' ? lead : -lead;
                    const last = this.territory.lastWinner;
                    const moment = fromSpeaker === 0 ? 'draw'
                        : last === speaker ? 'roundWin' : last && last !== 'draw' ? 'roundLoss' : 'banter';
                    this.conversation = this.dialogueEngine.pickExchange({
                        matchId: this.feed?.matchId ?? 0,
                        culture: this.options.culture ?? 'en',
                        speaker,
                        speakerSymbol: speakerCandle?.symbol ?? (speaker === 'left' ? 'LEFT' : 'RIGHT'),
                        opponentSymbol: opponentCandle?.symbol ?? (opponent === 'left' ? 'LEFT' : 'RIGHT'),
                        round: this.completedRounds + 1,
                        expectedRounds: this.feed?.expectedRounds ?? 18,
                        score: this.territory.score,
                        moment,
                        changePercent: change,
                        hasVolume: !!speakerCandle?.volume
                    }, step.slot);
                }
                this.currentLine = this.conversation?.[step.line];
            }
            else if (!this.dialogue.visible)
                this.currentLine = undefined;
            this.speechAge = this.dialogue.elapsed;
        }
        else
            this.currentLine = undefined;
        this.positionBubble();
    }
    positionBubble() {
        const bubble = this.bubble, line = this.currentLine, fighter = line?.side === 'left' ? this.left : this.right;
        if (!bubble || !line || !fighter) {
            if (bubble && !bubble.hidden)
                bubble.hidden = true;
            this.left?.speak(0);
            this.right?.speak(0);
            this.displayedLine = undefined;
            return;
        }
        if (line !== this.displayedLine) {
            this.displayedLine = line;
            this.speechDuration = lineDuration(line.text);
            this.beats = speechBeats(line.text);
            bubble.className = 'candle-battles__bubble candle-battles__bubble--' + line.kind;
            const content = bubble.querySelector('[data-cb-bubble-text]');
            if (content)
                content.textContent = line.text;
            bubble.hidden = false;
        }
        const fade = this.reduced || this.options.socialCapture ? 1 :
            Math.min(1, this.speechAge / 210, (this.speechDuration - this.speechAge) / 320);
        const opacity = fade * fade * (3 - 2 * fade);
        const open = this.reduced || line.kind === 'thought' ? 0 : mouthAt(this.beats, this.speechAge, this.speechDuration);
        this.left?.speak(line.side === 'left' ? open : 0, opacity);
        this.right?.speak(line.side === 'right' ? open : 0, opacity);
        const canvas = this.game.canvas.getBoundingClientRect(), host = this.host.getBoundingClientRect();
        const scale = canvas.width / 1280;
        const x = canvas.left - host.left + fighter.root.x * scale;
        const y = canvas.top - host.top + fighter.speechAnchorY * scale;
        const width = bubble.offsetWidth, height = bubble.offsetHeight;
        const margin = 8, gap = 23 * scale + 6;
        const outward = line.side === 'left' ? x - width - gap : x + gap;
        const left = Math.max(margin, Math.min(host.width - width - margin, host.width <= 600 ? x - width / 2 : outward));
        const tail = line.kind === 'thought' ? 26 : line.kind === 'shout' ? 0 : 19;
        const compact = host.width <= 600 && this.shell && !this.isCaptureCanvasSurface;
        const top = compact ? Math.max(1, canvas.top - host.top - height - tail) :
            Math.max(4, Math.min(host.height - height - tail, y - height - tail + 18 * scale));
        bubble.style.left = Math.round(left) + 'px';
        bubble.style.top = Math.round(top) + 'px';
        bubble.style.opacity = String(opacity);
        bubble.style.translate = '0 ' + Math.round((1 - opacity) * 5) + 'px';
        bubble.style.setProperty('--tail-x', Math.max(18, Math.min(width - 18, x - left)) + 'px');
    }
    // Social capture freezes one poster frame: the settled victory/defeat pose
    // when the battle is over, or the home stance once the replay caught up.
    maybeFreezeForCapture() {
        if (!this.options.socialCapture || this.captureFrozen || !this.feed || this.catchUpReplay)
            return;
        if (this.loadingLogos.size > 0)
            return;
        if (!this.terminal && this.mode !== 'live')
            return;
        this.freezeForCapture();
    }
    freezeForCapture(force = false) {
        if (this.captureFrozen || this.disposed)
            return;
        const holdPose = force || this.options.captureTarget?.phase != null;
        if (!holdPose && this.feed?.finished && !this.terminal) {
            this.finish();
            return;
        }
        // The definitive composition must exist before a frozen frame is
        // announced, so an in-flight cinematic settles first.
        if (this.finaleSequence.running)
            this.finaleSequence.settle(phase => this.enterFinale(phase));
        this.captureFrozen = true;
        this.paused = true;
        this.audio.pause();
        this.clearDialogue();
        if (!this.terminal && !holdPose) {
            this.active = undefined;
            this.combatElapsed = 0;
            this.left?.resetPresentation();
            this.right?.resetPresentation();
        }
        // A pinned capture pose is authoritative: an ambient idle beat must not
        // replace the phase frame the poster is supposed to show.
        if (holdPose) {
            this.combatSequencer.left.reset();
            this.combatSequencer.right.reset();
            this.combatPlans = { left: undefined, right: undefined };
            this.left?.clearCombatPlan();
            this.right?.clearCombatPlan();
        }
        this.left?.root.setPosition(330, this.shell ? 185 : 260);
        this.right?.root.setPosition(950, this.shell ? 185 : 260);
        this.left?.freezePose();
        this.right?.freezePose();
        this.left?.update(this.time, 0);
        this.right?.update(this.time, 0);
        this.game.canvas.style.visibility = 'visible';
        this.host.dataset.paused = 'true';
        this.updateClocks();
        this.updateDashboard(true);
        // Announce readiness only after one fully rendered frame of the frozen
        // poster so screenshot automation never captures a half-drawn canvas.
        let announced = false;
        const announce = () => {
            if (announced || this.disposed)
                return;
            if (this.finaleSequence.running && !this.finaleSequence.settled) {
                this.game.events.once('postrender', announce);
                setTimeout(announce, 250);
                return;
            }
            announced = true;
            this.host.dataset.captureFrame = 'frozen';
            this.host.dispatchEvent(new CustomEvent('candle-battles-capture-frozen'));
        };
        this.game.events.once('postrender', announce);
        setTimeout(announce, 250);
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        for (const callback of this.disposeCallbacks.splice(0))
            callback();
        this.clearDialogue();
        if (this.readyTimer)
            clearTimeout(this.readyTimer);
        this.controls.removeEventListener('click', this.controlClick);
        this.controls.removeEventListener('input', this.controlInput);
        this.observer.disconnect();
        window.removeEventListener('resize', this.viewportResize);
        document.removeEventListener('visibilitychange', this.visibility);
        this.motionQuery.removeEventListener('change', this.motionChange);
        this.audio.dispose();
        this.audioPreview?.dispose();
        this.audioPreview = undefined;
        this.moneyFlow?.destroy();
        this.moneyFlow = undefined;
        this.stadiumImage = undefined;
        if (this.stadiumTextureKey && this.scene?.textures.exists(this.stadiumTextureKey)) {
            this.scene.textures.remove(this.stadiumTextureKey);
        }
        this.stadiumTextureKey = undefined;
        this.dashboardNodes.clear();
        const canvas = this.game.canvas;
        this.game.destroy(true);
        canvas?.remove();
        this.history = [];
        this.market.clear();
        this.clock.clear();
        this.effects = [];
        this.hud.clear();
        this.logos.clear();
        this.logoFallbacks.clear();
        this.logoSymbols.clear();
        this.loadingLogos.clear();
        this.ownedLogoTextures.clear();
        this.scene = undefined;
        delete this.host.dataset.ready;
        delete this.host.dataset.arenaBackdrop;
    }
}
