import type PhaserTypes from 'phaser';
import {
    ArenaPressureCapturePrepareResult,
    ArenaPressureCaptureStartOptions,
    ArenaPressureHistoryPoint,
    ArenaPressureMode,
    ArenaPressureOptions,
    ArenaPressureResult,
    ArenaPressureTimelineConfig,
    ArenaPressureTopHudState,
    ARENA_COLORS,
    clampCaptureSpeed,
    clampPercent,
    computeStageResolution,
    DEFAULT_LABELS,
    determineDominance,
    hasValidReplayHistory,
    LOGICAL_STAGE_HEIGHT,
    LOGICAL_STAGE_WIDTH,
    normalizePressure,
    resolveEngineMode,
    resolveHistoryDuration,
    resolveCapturePlayhead,
    resolveTopHudState,
    sampleHistory,
    shouldRevealResult,
    StageResolutionTarget
} from './model.js';
import { PreloadedWheelPack, preloadWheelPack, WheelMechanism } from './wheel.js';
import { CandleTeamManager } from './candles.js';
import { PressureArt } from './pressure-art.js';
import { PRESSURE_SPRITE_KEYS, resolvePressureVisualState } from './pressure-visual.js';
import { RopeRenderer } from './rope.js';
import { ArenaPressureHud } from './hud.js';
import { ArenaParticleSystem } from './particles.js';
import { TeamLogoRenderer } from './logos.js';
import {
    deriveMicroMotionSeed,
    MicroMotionConfig,
    normalizeMicroMotionConfig
} from './micro-motion.js';
import {
    ArenaEnvironmentConfig,
    ArenaEnvironmentRenderer,
    ArenaEnvironmentStatus,
    FearGreedMood,
    MEME_ARENA_ASSET_KEYS,
    MEME_ARENA_ASSET_PATHS,
    normalizeArenaEnvironmentConfig,
    resolveFearGreedMood
} from './arena-environment.js';

export interface ArenaPressureInitState {
    stage: string;
    hidden: boolean;
    error: string | null;
    updatedAtMs: number;
}

function recordInitStage(stage: string, error: string | null = null): void {
    if (typeof window === 'undefined') return;
    window.__arenaPressureInitState = {
        stage,
        hidden: typeof document !== 'undefined' ? Boolean(document.hidden) : false,
        error,
        updatedAtMs: typeof performance !== 'undefined' ? Math.round(performance.now()) : Date.now()
    };
}

export async function create(
    host: HTMLElement,
    options: ArenaPressureOptions = {}
): Promise<ArenaPressureEngine> {
    const phaserUrl = '/games/candle-battles/vendor/phaser-3.90.0.esm.min.js';
    try {
        recordInitStage('wheel_preload_start');
        const wheelPackPromise = preloadWheelPack(
            options.spriteBaseUrl || '/games/arena-pressure/sprites/',
            options.spriteManifestUrl
        );
        recordInitStage('phaser_import_start');
        const Phaser: typeof PhaserTypes = await import(phaserUrl);
        recordInitStage('phaser_boot');
        const engine = new ArenaPressureEngine(host, options, Phaser, wheelPackPromise);
        await engine.ready;
        recordInitStage('engine_ready');
        if (options.videoCapture) {
            engine.installVideoCaptureControl();
            recordInitStage('capture_control_ready');
        }
        return engine;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        recordInitStage('error', message);
        throw error;
    }
}

type CaptureStatus = 'ready' | 'recording' | 'completed' | 'error';

export interface ArenaPressurePerfMetrics {
    renderer: 'WEBGL' | 'CANVAS' | 'UNKNOWN';
    glRenderer: string;
    webglContextLost: number;
    updateFrames: number;
    updateFps: number;
    renderFrames: number;
    renderFps: number;
    avgFrameMs: number;
    p50FrameMs: number;
    p95FrameMs: number;
    maxFrameMs: number;
    avgUpdateMs: number;
    p95UpdateMs: number;
    avgRenderMs: number;
    p95RenderMs: number;
    avgWheelMs: number;
    avgGapMs: number;
    p50GapMs: number;
    p95GapMs: number;
    maxGapMs: number;
    avgDeltaMs: number;
    maxDeltaMs: number;
    overBudgetFrames: number;
    longTasks: number;
    longTaskTotalMs: number;
}

interface ArenaPressureCaptureControl {
    readonly version: 1;
    readonly capabilities: readonly string[];
    start(options?: ArenaPressureCaptureStartOptions): boolean;
    seek(seconds: number, videoStartSeconds?: number): boolean;
    prepareSegment(options?: ArenaPressureCaptureStartOptions): Promise<ArenaPressureCapturePrepareResult>;
    getState(): ReturnType<ArenaPressureEngine['getCaptureState']>;
    getPerfMetrics?(): ArenaPressurePerfMetrics;
}

interface PerfCollectorState {
    webglContextLost: number;
    updateFrames: number;
    firstUpdateMs: number | null;
    lastUpdateMs: number | null;
    renderFrames: number;
    firstRenderMs: number | null;
    lastRenderMs: number | null;
    renderStartMs: number;
    pendingUpdateMs: number;
    pendingGapMs: number;
    updateWorkMs: number[];
    renderWorkMs: number[];
    frameWorkMs: number[];
    wheelWorkMs: number[];
    gapsMs: number[];
    deltasMs: number[];
    overBudgetFrames: number;
    longTasks: number;
    longTaskTotalMs: number;
}

function createPerfCollectorState(): PerfCollectorState {
    return {
        webglContextLost: 0,
        updateFrames: 0,
        firstUpdateMs: null,
        lastUpdateMs: null,
        renderFrames: 0,
        firstRenderMs: null,
        lastRenderMs: null,
        renderStartMs: 0,
        pendingUpdateMs: 0,
        pendingGapMs: 0,
        updateWorkMs: [],
        renderWorkMs: [],
        frameWorkMs: [],
        wheelWorkMs: [],
        gapsMs: [],
        deltasMs: [],
        overBudgetFrames: 0,
        longTasks: 0,
        longTaskTotalMs: 0
    };
}

function summarizeValues(values: number[]): { avg: number; p50: number; p95: number; max: number } {
    if (values.length === 0) return { avg: 0, p50: 0, p95: 0, max: 0 };
    const sorted = values.slice().sort((left, right) => left - right);
    const sum = sorted.reduce((acc, value) => acc + value, 0);
    const pick = (ratio: number): number => {
        const index = Math.min(sorted.length - 1, Math.floor(ratio * (sorted.length - 1)));
        return sorted[index];
    };
    return {
        avg: sum / sorted.length,
        p50: pick(0.5),
        p95: pick(0.95),
        max: sorted[sorted.length - 1]
    };
}

declare global {
    interface Window {
        __arenaPressureCapture?: ArenaPressureCaptureControl;
        __arenaPressureInitState?: ArenaPressureInitState;
    }
}

type EngineMode = ArenaPressureMode;

export class ArenaPressureEngine {
    public readonly ready: Promise<void>;
    private readyResolve!: () => void;
    private readyReject!: (err: Error) => void;

    private readonly host: HTMLElement;
    private readonly options: ArenaPressureOptions;
    private readonly Phaser: typeof PhaserTypes;
    private readonly reducedMotion: boolean;
    private readonly preloadedWheelPack?: Promise<PreloadedWheelPack | null>;
    private progressiveFileHandler?: (key: string) => void;
    private loadErrorHandler?: (file: PhaserTypes.Loader.File) => void;

    private game?: PhaserTypes.Game;
    private scene?: PhaserTypes.Scene;
    private classicBg?: PhaserTypes.GameObjects.Image;

    // Subsystems
    private wheel?: WheelMechanism;
    private candles?: CandleTeamManager;
    private pressureArt?: PressureArt;
    private rope?: RopeRenderer;
    private logos?: TeamLogoRenderer;
    private hud?: ArenaPressureHud;
    private particles?: ArenaParticleSystem;
    private environment?: ArenaEnvironmentRenderer;

    // Pressure state
    private targetPressure: number = 50;
    private currentPressure: number = 50;
    private previousPressureSample: number = 50;
    private leftSymbol: string = 'LSK';
    private rightSymbol: string = 'BMT';
    private isFinished: boolean = false;
    private officialResult: ArenaPressureResult = null;
    private culture: string = 'en-US';
    private labels: Record<string, string> = { ...DEFAULT_LABELS };
    private timeline: ArenaPressureTimelineConfig = {};
    private timelineAnchorServerUtcMs: number | null = null;
    private timelineAnchorVisualMs: number = 0;
    private isDisposed: boolean = false;

    // Replay state (only used in 'replay' mode)
    private mode: EngineMode;
    private history: ArenaPressureHistoryPoint[];
    private historyDurationSeconds: number;
    private historySpanSeconds: number;
    private playheadSeconds: number = 0;
    private playing: boolean = true;
    private speed: number = 1;
    private captureStatus: CaptureStatus = 'ready';
    private captureCompletedAt: number | null = null;
    private captureClockStartedAt: number | null = null;
    private captureClockStartPlayhead: number = 0;
    private captureVisualBaseMs: number = 0;
    private capturePrepared: boolean = false;
    private captureControl?: ArenaPressureCaptureControl;

    // Layer-3 micro-motion state
    private microMotionSeed: number;
    private microMotionConfig: MicroMotionConfig;
    private environmentConfig: ArenaEnvironmentConfig;
    private readonly failedMemeAssets = new Set<string>();
    private memeFileCompleteHandler?: (key: string) => void;
    private liveVisualTimeMs: number = 0;

    private visibilityHandler?: () => void;
    private autoPaused: boolean = false;
    private perfCollector: PerfCollectorState = createPerfCollectorState();
    private preRenderHandler?: () => void;
    private postRenderHandler?: () => void;
    private contextLostTarget?: HTMLCanvasElement;
    private contextLostHandler?: () => void;
    private longTaskObserver?: PerformanceObserver;
    private resizeObserver?: ResizeObserver;
    private windowResizeHandler?: () => void;
    private fullscreenTarget?: HTMLElement;
    private fullscreenChangeHandler?: () => void;
    private fullscreenNotifyCallback?: { invokeMethodAsync(method: string, isFullscreen: boolean): Promise<unknown> };
    private resizeRafId: number | null = null;
    private currentResolution: StageResolutionTarget = {
        width: LOGICAL_STAGE_WIDTH,
        height: LOGICAL_STAGE_HEIGHT,
        zoom: 1,
        textResolution: 1,
        wheelCanvasScale: 0.65
    };

    constructor(
        host: HTMLElement,
        options: ArenaPressureOptions,
        Phaser: typeof PhaserTypes,
        preloadedWheelPack?: Promise<PreloadedWheelPack | null>
    ) {
        this.host = host;
        this.options = options;
        this.Phaser = Phaser;
        this.preloadedWheelPack = preloadedWheelPack;
        const prefersReducedMotion = typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.reducedMotion = Boolean(options.reducedMotion) || prefersReducedMotion;

        this.leftSymbol = options.leftSymbol || 'LSK';
        this.rightSymbol = options.rightSymbol || 'BMT';
        this.isFinished = Boolean(options.isFinished);
        this.officialResult = options.officialResult ?? null;
        this.culture = options.culture || 'en-US';
        this.labels = { ...DEFAULT_LABELS, ...(options.labels || {}) };
        if (options.timeline) {
            this.applyTimelineConfig(options.timeline);
        }
        this.microMotionSeed = deriveMicroMotionSeed(this.leftSymbol, this.rightSymbol, options.microMotionSeed);
        this.microMotionConfig = normalizeMicroMotionConfig(options.microMotion);
        const initialMood = options.marketSentiment !== undefined && options.marketSentiment !== null
            ? resolveFearGreedMood(options.marketSentiment)
            : options.environment?.fearGreedMood;
        this.environmentConfig = normalizeArenaEnvironmentConfig({
            ...options.environment,
            ...(initialMood ? { fearGreedMood: initialMood } : {})
        });

        this.mode = resolveEngineMode(options);
        if (this.mode === 'replay') {
            this.history = Array.isArray(options.history) ? options.history.slice() : [];
            this.historyDurationSeconds = resolveHistoryDuration(this.history, options.historyDurationSeconds);
            this.historySpanSeconds = this.history.length >= 2
                ? Math.max(0, this.history[this.history.length - 1].t)
                : 0;
        } else {
            this.history = [];
            this.historyDurationSeconds = 0;
            this.historySpanSeconds = 0;
        }

        const initial = normalizePressure(options.initialLeft, options.initialRight);
        if (this.mode === 'replay') {
            const sampled = sampleHistory(this.history, 0);
            this.playheadSeconds = 0;
            this.playing = !this.isFinished || this.historyDurationSeconds > 1;
            this.targetPressure = clampPercent(sampled ?? initial.left);
        } else {
            this.playheadSeconds = 0;
            this.playing = true;
            this.targetPressure = initial.left;
        }
        this.currentPressure = this.targetPressure;
        this.previousPressureSample = this.targetPressure;
        if (options.videoCapture) {
            this.playing = false;
            this.speed = 4;
        }

        this.ready = new Promise<void>((resolve, reject) => {
            this.readyResolve = resolve;
            this.readyReject = reject;
        });

        this.initPhaser();
    }

    private initPhaser(): void {
        const baseUrl = this.options.baseUrl || '/games/arena-pressure/assets/';
        const assetQuery = this.options.assetVersion
            ? `?v=${encodeURIComponent(this.options.assetVersion)}`
            : '';
        const self = this;
        let loadFailure: Error | null = null;
        const retriedLegacyPng = new Set<string>();
        const initialVisualState = resolvePressureVisualState(this.currentPressure, 100 - this.currentPressure);
        const criticalPressureKeys = this.options.videoCapture
            ? PRESSURE_SPRITE_KEYS
            : Array.from(new Set([initialVisualState.buy, initialVisualState.sell]));
        const deferredPressureKeys = this.options.videoCapture
            ? []
            : PRESSURE_SPRITE_KEYS.filter(key => !criticalPressureKeys.includes(key));

        const resolveLegacyPngFallback = (key: string): { kind: 'image' | 'spritesheet'; url: string } | null => {
            if (key === 'orange') return { kind: 'spritesheet', url: `${baseUrl}orange-pull-sheet.png${assetQuery}` };
            if (key === 'cyan') return { kind: 'spritesheet', url: `${baseUrl}cyan-pull-sheet.png${assetQuery}` };
            if (key === 'effect-sparks' || key === 'effect-smoke') return { kind: 'image', url: `${baseUrl}${key}.png${assetQuery}` };
            if (key.startsWith('buy_state_') || key.startsWith('sell_state_')) {
                return { kind: 'image', url: `${baseUrl}pressure-states/runtime/${key}.png${assetQuery}` };
            }
            return null;
        };

        const requestedRenderer = this.options.renderer ?? (this.options.videoCapture ? 'canvas' : 'auto');
        const phaserType = requestedRenderer === 'canvas'
            ? this.Phaser.CANVAS
            : requestedRenderer === 'webgl'
                ? this.Phaser.WEBGL
                : this.Phaser.AUTO;

        const initialTarget = this.measureTargetResolution();
        this.currentResolution = initialTarget;

        this.game = new this.Phaser.Game({
            type: phaserType,
            parent: this.host,
            width: initialTarget.width,
            height: initialTarget.height,
            transparent: false,
            backgroundColor: ARENA_COLORS.backgroundHex,
            scale: {
                mode: this.Phaser.Scale.FIT,
                autoCenter: this.Phaser.Scale.CENTER_BOTH
            },
            render: {
                pixelArt: false,
                roundPixels: false,
                antialias: true
            },
            scene: {
                preload(this: PhaserTypes.Scene) {
                    recordInitStage('phaser_preload_start');
                    self.loadErrorHandler = (file: PhaserTypes.Loader.File) => {
                        if (self.isDisposed) return;
                        const key = file?.key;
                        if (key && !retriedLegacyPng.has(key)) {
                            const fallback = resolveLegacyPngFallback(key);
                            if (fallback) {
                                retriedLegacyPng.add(key);
                                if (fallback.kind === 'spritesheet') {
                                    this.load.spritesheet(key, fallback.url, { frameWidth: 112, frameHeight: 160 });
                                } else {
                                    this.load.image(key, fallback.url);
                                }
                                if (!this.load.isLoading()) {
                                    this.load.start();
                                }
                                return;
                            }
                        }
                        if (key?.startsWith('meme-')) {
                            self.failedMemeAssets.add(key);
                            return;
                        }
                        if (!key?.startsWith('buy_state_') && !key?.startsWith('sell_state_')) {
                            loadFailure = new Error(`arena_pressure_asset_load_failed:${key ?? 'unknown'}`);
                        }
                    };
                    this.load.on('loaderror', self.loadErrorHandler);

                    this.load.image('arena-bg', `${baseUrl}arena-background.webp${assetQuery}`);
                    this.load.spritesheet('orange', `${baseUrl}orange-pull-sheet.webp${assetQuery}`, {
                        frameWidth: 112,
                        frameHeight: 160
                    });
                    this.load.spritesheet('cyan', `${baseUrl}cyan-pull-sheet.webp${assetQuery}`, {
                        frameWidth: 112,
                        frameHeight: 160
                    });
                    for (const key of criticalPressureKeys) {
                        this.load.image(key, `${baseUrl}pressure-states/runtime/${key}.webp${assetQuery}`);
                    }

                    // Only the Phaser layers the scene actually draws. The wheel loads
                    // its optimized WebP sprite atlases into a CanvasTexture so the
                    // pedestal, shell, LEDs, hub and rope caps move independently.
                    const images = [
                        'effect-sparks',
                        'effect-smoke'
                    ];
                    for (const img of images) {
                        this.load.image(img, `${baseUrl}${img}.webp${assetQuery}`);
                    }

                    if (self.environmentConfig.enabled
                        || self.environmentConfig.theme === 'meme-arena'
                        || self.options.diagnostics) {
                        const avail = self.environmentConfig.availableAssets;
                        if (avail?.bg ?? true) {
                            this.load.image(MEME_ARENA_ASSET_KEYS.bg, `${baseUrl}${MEME_ARENA_ASSET_PATHS.bg}${assetQuery}`);
                        }
                        if (avail?.bgSoft ?? true) {
                            this.load.image(MEME_ARENA_ASSET_KEYS.bgSoft, `${baseUrl}${MEME_ARENA_ASSET_PATHS.bgSoft}${assetQuery}`);
                        }
                        if (avail?.crowdAtlas ?? true) {
                            this.load.image(MEME_ARENA_ASSET_KEYS.crowdAtlas, `${baseUrl}${MEME_ARENA_ASSET_PATHS.crowdAtlas}${assetQuery}`);
                        }
                        if (avail?.flagCloth ?? true) {
                            this.load.image(MEME_ARENA_ASSET_KEYS.flagCloth, `${baseUrl}${MEME_ARENA_ASSET_PATHS.flagCloth}${assetQuery}`);
                        }
                    }
                },
                create(this: PhaserTypes.Scene) {
                    recordInitStage('phaser_scene_create');
                    if (loadFailure) {
                        recordInitStage('error', loadFailure.message);
                        self.readyReject(loadFailure);
                        return;
                    }

                    try {
                        self.scene = this;
                        self.syncCameraViewport(self.currentResolution);

                        // Background (classic depth 0; Dynamic Meme Arena layers sit strictly in 0.2..4.8)
                        self.classicBg = this.add.image(480, 270, 'arena-bg')
                            .setDisplaySize(960, 540)
                            .setDepth(0);
                        self.environment = new ArenaEnvironmentRenderer(
                            this,
                            self.classicBg,
                            self.leftSymbol,
                            self.rightSymbol,
                            self.microMotionSeed,
                            self.reducedMotion,
                            self.environmentConfig
                        );
                        self.memeFileCompleteHandler = (key: string) => {
                            if (!self.isDisposed && (key.startsWith('meme-') || key.startsWith('arena-coin-'))) {
                                self.environment?.notifyTextureLoaded(key);
                            }
                        };
                        this.load.on('filecomplete', self.memeFileCompleteHandler);

                        // Fixed mechanism + teams + ropes + effects + HUD.
                        // Display size on the 960x540 logical space is 410x410; wheelCanvasScale
                        // adapts between 0.65 (normal dashboard) and 1.0 (expanded/fullscreen 1254px).
                        const wheelCanvasScale = self.currentResolution.wheelCanvasScale;
                        self.wheel = new WheelMechanism(
                            this,
                            480,
                            277,
                            410,
                            self.options.spriteBaseUrl || '/games/arena-pressure/sprites/',
                            self.reducedMotion,
                            wheelCanvasScale,
                            self.options.spriteManifestUrl,
                            self.preloadedWheelPack
                        );
                        self.candles = new CandleTeamManager(this, self.reducedMotion);
                        self.pressureArt = new PressureArt(
                            this,
                            self.candles,
                            self.reducedMotion,
                            self.currentPressure,
                            self.microMotionSeed,
                            self.microMotionConfig
                        );
                        self.rope = new RopeRenderer(this, 9);
                        self.logos = new TeamLogoRenderer(
                            this,
                            self.leftSymbol,
                            self.rightSymbol,
                            self.currentResolution.textResolution
                        );
                        self.syncTeamLogoVisibility();
                        self.particles = new ArenaParticleSystem(this, self.reducedMotion);
                        self.hud = new ArenaPressureHud(
                            this,
                            self.labels,
                            self.leftSymbol,
                            self.rightSymbol,
                            self.currentResolution.textResolution
                        );
                        const initialVisualFinished = self.isVisualFinished();
                        self.hud.update(
                            self.currentPressure,
                            determineDominance(self.currentPressure, 100 - self.currentPressure),
                            self.leftSymbol,
                            self.rightSymbol,
                            initialVisualFinished,
                            self.officialResult,
                            self.resolveCurrentTopHudState(initialVisualFinished),
                            self.reducedMotion
                        );

                        self.installVisibilityGuard();
                        self.installResizeGuard();
                        void self.wheel.ready.then(
                            () => {
                                recordInitStage('wheel_ready');
                                self.readyResolve();
                                if (!self.isDisposed && deferredPressureKeys.length > 0) {
                                    self.progressiveFileHandler = (key: string) => {
                                        if (!self.isDisposed) {
                                            self.pressureArt?.notifyTextureLoaded(key);
                                        }
                                    };
                                    this.load.on('filecomplete', self.progressiveFileHandler);
                                    for (const key of deferredPressureKeys) {
                                        if (!this.textures.exists(key)) {
                                            this.load.image(key, `${baseUrl}pressure-states/runtime/${key}.webp${assetQuery}`);
                                        }
                                    }
                                    this.load.start();
                                }
                            },
                            error => self.readyReject(error instanceof Error ? error : new Error(String(error)))
                        );
                    } catch (err) {
                        self.readyReject(err instanceof Error ? err : new Error(String(err)));
                    }
                },
                update(this: PhaserTypes.Scene, time: number, delta: number) {
                    if (self.isDisposed || !self.wheel || !self.candles || !self.rope || !self.logos || !self.hud || !self.particles) {
                        return;
                    }

                    const collectPerf = Boolean(self.options.videoCapture && self.captureStatus === 'recording');
                    const updateStartedAt = collectPerf ? performance.now() : 0;
                    let gapMs = 0;
                    if (collectPerf) {
                        const perf = self.perfCollector;
                        if (perf.lastUpdateMs !== null) {
                            gapMs = Math.max(0, updateStartedAt - perf.lastUpdateMs);
                            perf.gapsMs.push(gapMs);
                        } else {
                            perf.firstUpdateMs = updateStartedAt;
                        }
                        perf.lastUpdateMs = updateStartedAt;
                        perf.updateFrames += 1;
                        perf.deltasMs.push(delta);
                    }

                    const safeDelta = Math.min(64, Math.max(0, delta));

                    // 1. Resolve the pressure for this frame.
                    if (self.mode === 'replay') {
                        self.advanceReplay(safeDelta);
                    }
                    const visualTime = self.resolveVisualTimeMs(time, safeDelta);
                    // Responsive easing towards the target, frame-rate independent.
                    const ease = 1 - Math.pow(0.84, safeDelta / 16.6);
                    self.currentPressure += (self.targetPressure - self.currentPressure) * ease;

                    const dominance = determineDominance(self.currentPressure, 100 - self.currentPressure);

                    // 1b. Dynamic Meme Arena environment (strictly behind wheel/characters/ropes/HUD)
                    const visualFinished = self.isVisualFinished();
                    self.environment?.update(
                        visualTime,
                        self.currentPressure,
                        100 - self.currentPressure,
                        visualFinished,
                        self.officialResult
                    );

                    // 2. Central mechanism stays fixed; only the inner disc and LEDs react.
                    // The wheel receives the change in the real pressure sample, not the
                    // current dominance. Stable 70/30 pressure therefore coasts to rest.
                    const pressureDelta = self.consumePressureSampleDelta();
                    const wheelStartedAt = collectPerf ? performance.now() : 0;
                    const wheelMotionActive = self.mode === 'live' ? true : self.playing;
                    self.wheel.update(
                        self.currentPressure,
                        self.targetPressure,
                        safeDelta,
                        pressureDelta,
                        wheelMotionActive
                    );
                    if (collectPerf) {
                        self.perfCollector.wheelWorkMs.push(Math.max(0, performance.now() - wheelStartedAt));
                    }

                    // 3. Character pull teams
                    self.candles.update(
                        visualTime,
                        self.currentPressure,
                        100 - self.currentPressure,
                        visualFinished,
                        self.officialResult
                    );
                    self.pressureArt?.update(visualTime, self.currentPressure, 100 - self.currentPressure);
                    if (self.options.diagnostics && Math.floor(time / 250) !== Math.floor((time - safeDelta) / 250)) {
                        const grips = self.pressureArt?.getRopeGripPoints('buy');
                        self.host.dataset.arenaCharacterScale = String(self.pressureArt?.getCharacterScale('buy') ?? 1);
                        self.host.dataset.arenaHandY = String(grips?.[0]?.y ?? 0);
                        self.host.dataset.arenaRopeY = '350';
                    }
                    self.logos.update(
                        visualTime,
                        self.candles.getTeamBadgeAnchor('left'),
                        self.candles.getTeamBadgeAnchor('right')
                    );

                    // 4. Ropes anchored to the fixed wheel cleats and to the moving hands
                    const leftAnchor = self.wheel.getLeftAnchor();
                    const rightAnchor = self.wheel.getRightAnchor();
                    const leftGrips = self.pressureArt?.getRopeGripPoints('buy') ?? self.candles.getRopeGripPoints('left');
                    const rightGrips = self.pressureArt?.getRopeGripPoints('sell') ?? self.candles.getRopeGripPoints('right');
                    self.rope.render(
                        visualTime,
                        leftAnchor,
                        rightAnchor,
                        leftGrips,
                        rightGrips,
                        self.currentPressure,
                        100 - self.currentPressure,
                        self.pressureArt?.getRopeMicroMotion()
                    );

                    // 5. HUD (values, dominance, proportion gauge, top timeline HUD)
                    self.hud.update(
                        visualFinished ? self.targetPressure : self.currentPressure,
                        dominance,
                        self.leftSymbol,
                        self.rightSymbol,
                        visualFinished,
                        self.officialResult,
                        self.resolveCurrentTopHudState(visualFinished),
                        self.reducedMotion
                    );

                    // 6. Pooled strain effects
                    self.particles.update(safeDelta);
                    if (self.currentPressure >= 68) {
                        self.particles.emitStrainSparks(visualTime, rightGrips, ARENA_COLORS.right);
                    } else if (self.currentPressure <= 32) {
                        self.particles.emitStrainSparks(visualTime, leftGrips, ARENA_COLORS.left);
                    }

                    if (Math.abs(self.currentPressure - 50) > 25 && Math.random() < 0.05) {
                        self.particles.emitWheelSmoke(self.wheel.x, self.wheel.y);
                    }

                    if (collectPerf) {
                        const updateWork = Math.max(0, performance.now() - updateStartedAt);
                        self.perfCollector.updateWorkMs.push(updateWork);
                        self.perfCollector.pendingUpdateMs = updateWork;
                        self.perfCollector.pendingGapMs = gapMs;
                    }
                }
            }
        });

        if (this.options.videoCapture) {
            this.installPerfCollector();
        }
    }

    /**
     * Replays the real pressure history on a clock. Sampling is stateless, so pausing,
     * resuming or seeking can never duplicate or skip pressure events.
     */
    private advanceReplay(deltaMs: number): void {
        if (!this.playing) {
            return;
        }

        if (this.captureStatus === 'recording' && this.captureClockStartedAt !== null) {
            this.playheadSeconds = resolveCapturePlayhead(
                this.captureClockStartPlayhead,
                this.captureClockStartedAt,
                performance.now(),
                this.speed,
                this.historyDurationSeconds
            );
        } else {
            this.playheadSeconds += (deltaMs / 1000) * this.speed;
        }
        if (this.playheadSeconds >= this.historyDurationSeconds) {
            this.playheadSeconds = this.historyDurationSeconds;
            this.playing = false;
            if (this.captureStatus === 'recording' && this.captureCompletedAt === null) {
                this.captureCompletedAt = performance.now();
            }
        }

        const sampled = sampleHistory(this.history, this.playheadSeconds);
        if (sampled !== null) {
            this.targetPressure = sampled;
        }
    }

    private consumePressureSampleDelta(): number {
        const current = this.targetPressure;
        const delta = Number.isFinite(current) && Number.isFinite(this.previousPressureSample)
            ? current - this.previousPressureSample
            : 0;
        this.previousPressureSample = current;
        return delta;
    }

    private isVisualFinished(): boolean {
        return shouldRevealResult(
            this.isFinished,
            this.mode === 'replay' && this.history.length > 0,
            this.playheadSeconds,
            this.historyDurationSeconds
        );
    }

    /**
     * Stops rendering when the tab is hidden and resumes afterwards. The browser
     * already throttles timers, but skipping scene work avoids background CPU use.
     */
    private installVisibilityGuard(): void {
        if (typeof document === 'undefined' || this.options.videoCapture) {
            return;
        }

        this.visibilityHandler = () => {
            if (this.isDisposed || !this.scene) {
                return;
            }

            if (document.hidden) {
                this.autoPaused = true;
                this.scene.scene.pause();
            } else if (this.autoPaused) {
                this.autoPaused = false;
                this.scene.scene.resume();
            }
        };

        document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    /**
     * Updates the target pressure from real Match Arena data. Never re-creates the game.
     * Once the match is finished the gauge freezes at its last valid state; late
     * updates can only refine the confirmed official result, never move the pressure
     * or replace a confirmed winner with an older state.
     */
    public updatePressure(leftPercent: number, isFinished: boolean = false, officialResult: ArenaPressureResult = null): void {
        if (this.isDisposed || this.mode === 'replay') {
            return;
        }
        if (this.isFinished) {
            if (isFinished && officialResult !== null) {
                this.officialResult = officialResult;
            }
            return;
        }
        const normalized = normalizePressure(leftPercent, 100 - leftPercent);
        this.targetPressure = normalized.left;
        this.isFinished = isFinished;
        this.officialResult = officialResult;
    }

    /**
     * Enables Replay mode after a live match finishes and its historical timeline is
     * ready. Unless `autoPlay` is requested, keeps the playhead parked at the final
     * result so the winner celebration is never interrupted.
     */
    public enableReplay(
        history: ArenaPressureHistoryPoint[],
        durationSeconds?: number,
        autoPlay: boolean = false
    ): boolean {
        if (this.isDisposed
            || !this.isFinished
            || this.officialResult === 'cancelled'
            || !hasValidReplayHistory(history)) {
            return false;
        }

        this.history = history.slice();
        this.historyDurationSeconds = resolveHistoryDuration(this.history, durationSeconds);
        this.historySpanSeconds = Math.max(0, this.history[this.history.length - 1].t);
        this.mode = 'replay';
        this.speed = 1;

        if (autoPlay) {
            this.playheadSeconds = 0;
            this.playing = true;
            this.liveVisualTimeMs = 0;
            const sampled = sampleHistory(this.history, 0);
            if (sampled !== null) {
                this.targetPressure = sampled;
                this.currentPressure = sampled;
                this.previousPressureSample = sampled;
                this.wheel?.resetMotion();
                this.pressureArt?.snapToPressure(sampled, 100 - sampled, 0);
                this.environment?.syncToState(0, sampled, 100 - sampled, this.isVisualFinished(), this.officialResult);
            }
        } else {
            this.playheadSeconds = this.historyDurationSeconds;
            this.playing = false;
        }

        return true;
    }

    /**
     * Sets dynamic team symbols.
     */
    public setSymbols(left: string, right: string): void {
        this.leftSymbol = left || 'LSK';
        this.rightSymbol = right || 'BMT';
        this.logos?.setSymbols(this.leftSymbol, this.rightSymbol);
        this.environment?.setSymbols(this.leftSymbol, this.rightSymbol);
    }

    /**
     * Updates localized labels.
     */
    public setLabels(labels: Record<string, string>, culture?: string): void {
        if (culture) {
            this.culture = culture;
        }
        this.labels = { ...this.labels, ...labels };
        this.hud?.setLabels(labels);
        this.refreshHudNow();
    }

    /**
     * Updates the authoritative match timeline metadata without recreating the engine.
     */
    public updateTimeline(timeline: ArenaPressureTimelineConfig, culture?: string): void {
        if (this.isDisposed || !timeline) {
            return;
        }
        if (culture) {
            this.culture = culture;
        }
        this.applyTimelineConfig(timeline);
        this.refreshHudNow();
    }

    private applyTimelineConfig(timeline: ArenaPressureTimelineConfig): void {
        this.timeline = { ...this.timeline, ...timeline };
        if (typeof timeline.serverNowUtcMs === 'number' && Number.isFinite(timeline.serverNowUtcMs)) {
            this.timelineAnchorServerUtcMs = timeline.serverNowUtcMs;
            this.timelineAnchorVisualMs = this.liveVisualTimeMs;
        }
    }

    private resolveCurrentTopHudState(visualFinished: boolean): ArenaPressureTopHudState {
        const liveNowUtcMs = this.mode === 'live'
            ? (this.timelineAnchorServerUtcMs !== null
                ? this.timelineAnchorServerUtcMs + Math.max(0, this.liveVisualTimeMs - this.timelineAnchorVisualMs)
                : (this.timeline.serverNowUtcMs ?? null))
            : null;
        return resolveTopHudState({
            mode: this.mode,
            visualFinished,
            officialResult: this.officialResult,
            leftSymbol: this.leftSymbol,
            rightSymbol: this.rightSymbol,
            playheadSeconds: this.playheadSeconds,
            historyDurationSeconds: this.historyDurationSeconds,
            liveNowUtcMs,
            timeline: this.timeline,
            culture: this.culture,
            labels: this.labels
        });
    }

    private refreshHudNow(): void {
        if (this.isDisposed || !this.hud) {
            return;
        }
        const visualFinished = this.isVisualFinished();
        this.hud.update(
            this.currentPressure,
            determineDominance(this.currentPressure, 100 - this.currentPressure),
            this.leftSymbol,
            this.rightSymbol,
            visualFinished,
            this.officialResult,
            this.resolveCurrentTopHudState(visualFinished),
            this.reducedMotion
        );
    }

    /**
     * Updates Layer-3 procedural micro-motion configuration (DEV sandbox calibration).
     */
    public setMicroMotionConfig(config: Partial<MicroMotionConfig>): void {
        this.microMotionConfig = normalizeMicroMotionConfig({ ...this.microMotionConfig, ...config });
        this.pressureArt?.setMicroMotionConfig(this.microMotionConfig);
    }

    public getMicroMotionConfig(): MicroMotionConfig {
        return { ...this.microMotionConfig };
    }

    public setMicroMotionSeed(seed: number): void {
        this.microMotionSeed = deriveMicroMotionSeed(this.leftSymbol, this.rightSymbol, seed);
        this.pressureArt?.setMicroMotionSeed(this.microMotionSeed);
    }

    /**
     * Updates Dynamic Meme Arena environment configuration (feature flag, theme,
     * Fear & Greed mood, crowd/flags/lighting/effects calibration).
     */
    public setEnvironmentConfig(config: Partial<ArenaEnvironmentConfig>): void {
        this.environmentConfig = normalizeArenaEnvironmentConfig({
            ...this.environmentConfig,
            ...config,
            availableAssets: config.availableAssets ?? this.environmentConfig.availableAssets
        });
        this.environment?.setConfig(this.environmentConfig);
        this.syncTeamLogoVisibility();
    }

    private syncTeamLogoVisibility(): void {
        const isMemeArenaActive = Boolean(this.environmentConfig.enabled && this.environmentConfig.theme === 'meme-arena');
        this.logos?.setVisible(!isMemeArenaActive);
    }

    public getEnvironmentConfig(): ArenaEnvironmentConfig {
        return this.environment?.getConfig() ?? { ...this.environmentConfig };
    }

    public setMarketSentiment(sentiment: FearGreedMood | number | string | null | undefined): void {
        const mood = resolveFearGreedMood(sentiment);
        this.environmentConfig = normalizeArenaEnvironmentConfig({
            ...this.environmentConfig,
            fearGreedMood: mood
        });
        this.environment?.setMarketSentiment(mood);
    }

    public getEnvironmentStatus(): ArenaEnvironmentStatus | null {
        return this.environment?.getStatus() ?? null;
    }

    /**
     * External control surface: live pressure, replay transport and scene pause.
     */
    public command(action: string, value?: number): void {
        if (this.isDisposed) {
            return;
        }

        switch (action) {
            case 'setPressure':
                if (typeof value === 'number') {
                    this.updatePressure(value, this.isFinished, this.officialResult);
                }
                break;
            case 'play':
                if (this.mode !== 'replay') {
                    break;
                }
                this.playing = true;
                if (this.playheadSeconds >= this.historyDurationSeconds) {
                    this.playheadSeconds = 0;
                    this.liveVisualTimeMs = 0;
                    const sampled = sampleHistory(this.history, 0);
                    if (sampled !== null) {
                        this.targetPressure = sampled;
                        this.currentPressure = sampled;
                        this.previousPressureSample = sampled;
                        this.wheel?.resetMotion();
                        this.pressureArt?.snapToPressure(sampled, 100 - sampled, 0);
                        this.environment?.syncToState(0, sampled, 100 - sampled, this.isVisualFinished(), this.officialResult);
                    }
                }
                if (this.scene && this.autoPaused) {
                    this.autoPaused = false;
                    this.scene.scene.resume();
                }
                break;
            case 'pause':
                if (this.mode !== 'replay') {
                    break;
                }
                this.playing = false;
                break;
            case 'seek':
                if (this.mode !== 'replay') {
                    break;
                }
                if (typeof value === 'number' && Number.isFinite(value)) {
                    this.playheadSeconds = Math.max(0, Math.min(this.historyDurationSeconds, value));
                    this.liveVisualTimeMs = this.playheadSeconds * 1000;
                    const sampled = sampleHistory(this.history, this.playheadSeconds);
                    if (sampled !== null) {
                        this.targetPressure = sampled;
                        this.currentPressure = sampled;
                        this.previousPressureSample = sampled;
                        this.wheel?.resetMotion();
                        this.pressureArt?.snapToPressure(sampled, 100 - sampled, this.playheadSeconds * 1000);
                        this.environment?.syncToState(
                            this.playheadSeconds * 1000,
                            sampled,
                            100 - sampled,
                            this.isVisualFinished(),
                            this.officialResult
                        );
                        this.refreshHudNow();
                    }
                }
                break;
            case 'speed':
                if (this.mode !== 'replay') {
                    break;
                }
                if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
                    this.speed = Math.max(0.1, Math.min(16, value));
                }
                break;
            case 'pauseScene':
                this.scene?.scene.pause();
                break;
            case 'resume':
                this.playing = true;
                this.scene?.scene.resume();
                break;
            case 'refreshScale':
                this.refreshResolution();
                break;
        }
    }

    private measureTargetResolution(): StageResolutionTarget {
        if (this.options.videoCapture) {
            return computeStageResolution(LOGICAL_STAGE_WIDTH, LOGICAL_STAGE_HEIGHT, 1, true);
        }
        const rect = typeof this.host?.getBoundingClientRect === 'function'
            ? this.host.getBoundingClientRect()
            : null;
        const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
            ? window.devicePixelRatio
            : 1;
        return computeStageResolution(
            rect?.width ?? LOGICAL_STAGE_WIDTH,
            rect?.height ?? LOGICAL_STAGE_HEIGHT,
            dpr,
            false
        );
    }

    private syncCameraViewport(target: StageResolutionTarget): void {
        const cam = this.scene?.cameras?.main;
        if (!cam) return;
        if (typeof cam.setViewport === 'function') {
            cam.setViewport(0, 0, target.width, target.height);
        }
        if (typeof cam.setZoom === 'function') {
            cam.setZoom(target.zoom);
        }
        if (typeof cam.centerOn === 'function') {
            cam.centerOn(LOGICAL_STAGE_WIDTH / 2, LOGICAL_STAGE_HEIGHT / 2);
        }
        if (this.host?.dataset) {
            this.host.dataset.arenaRenderWidth = String(target.width);
            this.host.dataset.arenaRenderHeight = String(target.height);
            this.host.dataset.arenaRenderZoom = target.zoom.toFixed(3);
        }
    }

    public refreshResolution(): StageResolutionTarget {
        if (this.isDisposed || this.options.videoCapture) {
            return this.currentResolution;
        }
        const next = this.measureTargetResolution();
        const sizeChanged = next.width !== this.currentResolution.width
            || next.height !== this.currentResolution.height;
        const textChanged = next.textResolution !== this.currentResolution.textResolution;
        const wheelChanged = Math.abs(next.wheelCanvasScale - this.currentResolution.wheelCanvasScale) > 1e-3;
        this.currentResolution = next;

        const scaleMgr = this.game?.scale as unknown as {
            setGameSize?: (w: number, h: number) => void;
            refresh?: () => void;
        } | undefined;

        if (sizeChanged && typeof scaleMgr?.setGameSize === 'function') {
            scaleMgr.setGameSize(next.width, next.height);
        } else {
            // Different CSS layouts can share one quantized backbuffer.
            scaleMgr?.refresh?.();
        }
        this.syncCameraViewport(next);

        if (textChanged) {
            this.hud?.setTextResolution(next.textResolution);
            this.logos?.setTextResolution(next.textResolution);
            this.refreshHudNow();
        }
        if (wheelChanged) {
            this.wheel?.setCanvasScale(next.wheelCanvasScale);
        }
        return next;
    }

    private scheduleResolutionRefresh(): void {
        if (this.isDisposed || this.options.videoCapture) {
            return;
        }
        if (typeof requestAnimationFrame === 'function') {
            if (this.resizeRafId !== null) {
                return;
            }
            this.resizeRafId = requestAnimationFrame(() => {
                this.resizeRafId = null;
                this.refreshResolution();
            });
        } else {
            this.refreshResolution();
        }
    }

    private installResizeGuard(): void {
        if (this.options.videoCapture) {
            return;
        }
        this.refreshResolution();
        if (typeof ResizeObserver !== 'undefined' && this.host && typeof this.host.getBoundingClientRect === 'function') {
            try {
                this.resizeObserver = new ResizeObserver(() => {
                    this.scheduleResolutionRefresh();
                });
                this.resizeObserver.observe(this.host);
            } catch {
                this.resizeObserver = undefined;
            }
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this.windowResizeHandler = () => {
                this.scheduleResolutionRefresh();
            };
            window.addEventListener('resize', this.windowResizeHandler, { passive: true });
            window.addEventListener('orientationchange', this.windowResizeHandler, { passive: true });
        }
    }

    /**
     * Registers a target container and .NET listener for native browser Fullscreen API
     * transitions (including ESC key exit and mobile orientation changes).
     */
    private fullscreenClickHandler?: (event: MouseEvent) => void;
    private fullscreenActivityHandler?: () => void;
    private fullscreenIdleTimer?: ReturnType<typeof setTimeout>;
    private fullscreenRequestPending = false;

    public attachFullscreenTarget(
        target: HTMLElement | null | undefined,
        dotNetObserver?: { invokeMethodAsync(method: string, isFullscreen: boolean): Promise<unknown> } | null
    ): boolean {
        if (this.isDisposed || typeof document === 'undefined' || !target) {
            return false;
        }
        this.detachFullscreenListener();
        this.fullscreenTarget = target;
        this.fullscreenNotifyCallback = dotNetObserver ?? undefined;

        this.fullscreenActivityHandler = () => {
            clearTimeout(this.fullscreenIdleTimer);
            target.removeAttribute?.('data-arena-controls-idle');
            if (this.getActiveFullscreenElement() === target) {
                this.fullscreenIdleTimer = setTimeout(() => {
                    target.setAttribute('data-arena-controls-idle', '');
                }, 3000);
            }
        };

        this.fullscreenChangeHandler = () => {
            if (this.isDisposed) return;
            const activeEl = this.getActiveFullscreenElement();
            const isFs = Boolean(activeEl && this.fullscreenTarget && activeEl === this.fullscreenTarget);
            this.fullscreenActivityHandler?.();
            this.scheduleResolutionRefresh();
            if (this.fullscreenNotifyCallback) {
                void this.fullscreenNotifyCallback
                    .invokeMethodAsync('NotifyFullscreenChanged', isFs)
                    .catch(() => {});
            }
        };

        // Request fullscreen within the browser click so it retains user activation.
        this.fullscreenClickHandler = (event) => {
            if (this.fullscreenRequestPending || !(event.target instanceof Element)
                || !event.target.closest('[data-arena-view-action="fullscreen"]')) return;
            this.fullscreenRequestPending = true;
            const change = this.getActiveFullscreenElement() === target
                ? this.exitFullscreen()
                : this.enterFullscreen(target).then((entered) => {
                    if (!entered)
                        return dotNetObserver?.invokeMethodAsync('NotifyFullscreenUnavailable', false);
                });
            void change.catch(() => {}).finally(() => {
                this.fullscreenRequestPending = false;
            });
        };
        target.addEventListener?.('click', this.fullscreenClickHandler);
        target.addEventListener?.('pointermove', this.fullscreenActivityHandler);
        target.addEventListener?.('pointerdown', this.fullscreenActivityHandler);
        target.addEventListener?.('focusin', this.fullscreenActivityHandler);
        document.addEventListener('fullscreenchange', this.fullscreenChangeHandler);
        document.addEventListener('webkitfullscreenchange', this.fullscreenChangeHandler);
        return this.isFullscreenSupported();
    }

    private detachFullscreenListener(): void {
        clearTimeout(this.fullscreenIdleTimer);
        this.fullscreenTarget?.removeAttribute?.('data-arena-controls-idle');
        if (this.fullscreenActivityHandler) {
            this.fullscreenTarget?.removeEventListener?.('pointermove', this.fullscreenActivityHandler);
            this.fullscreenTarget?.removeEventListener?.('pointerdown', this.fullscreenActivityHandler);
            this.fullscreenTarget?.removeEventListener?.('focusin', this.fullscreenActivityHandler);
            this.fullscreenActivityHandler = undefined;
        }
        if (this.fullscreenClickHandler && this.fullscreenTarget) {
            this.fullscreenTarget.removeEventListener?.('click', this.fullscreenClickHandler);
            this.fullscreenClickHandler = undefined;
        }
        if (this.fullscreenChangeHandler && typeof document !== 'undefined') {
            document.removeEventListener('fullscreenchange', this.fullscreenChangeHandler);
            document.removeEventListener('webkitfullscreenchange', this.fullscreenChangeHandler);
        }
        this.fullscreenChangeHandler = undefined;
    }

    private getActiveFullscreenElement(): Element | null {
        if (typeof document === 'undefined') return null;
        const doc = document as Document & { webkitFullscreenElement?: Element | null };
        return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    }

    public isFullscreenSupported(): boolean {
        if (typeof document === 'undefined') return false;
        const doc = document as Document & { webkitFullscreenEnabled?: boolean };
        const target = (this.fullscreenTarget ?? this.host) as (HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
        }) | undefined;
        const apiPresent = Boolean(target && (typeof target.requestFullscreen === 'function' || typeof target.webkitRequestFullscreen === 'function'));
        const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? apiPresent;
        return Boolean(apiPresent && enabled);
    }

    public async enterFullscreen(target?: HTMLElement | null): Promise<boolean> {
        if (this.isDisposed || typeof document === 'undefined') {
            return false;
        }
        const el = (target ?? this.fullscreenTarget ?? this.host) as (HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
        }) | null;
        if (!el) return false;
        this.fullscreenTarget = el;

        if (this.getActiveFullscreenElement() === el) {
            this.scheduleResolutionRefresh();
            return true;
        }

        try {
            if (typeof el.requestFullscreen === 'function') {
                await el.requestFullscreen();
            } else if (typeof el.webkitRequestFullscreen === 'function') {
                await el.webkitRequestFullscreen();
            } else {
                return false;
            }
            this.scheduleResolutionRefresh();
            return this.getActiveFullscreenElement() === el;
        } catch {
            return false;
        }
    }

    public async exitFullscreen(): Promise<boolean> {
        if (typeof document === 'undefined') {
            return false;
        }
        const doc = document as Document & {
            webkitExitFullscreen?: () => Promise<void> | void;
        };
        if (!this.getActiveFullscreenElement()) {
            this.scheduleResolutionRefresh();
            return true;
        }
        try {
            if (typeof doc.exitFullscreen === 'function') {
                await doc.exitFullscreen();
            } else if (typeof doc.webkitExitFullscreen === 'function') {
                await doc.webkitExitFullscreen();
            }
            this.scheduleResolutionRefresh();
            return true;
        } catch {
            return false;
        }
    }

    public setBodyExpandedLock(locked: boolean): void {
        if (typeof document === 'undefined' || !document.documentElement || !document.body) {
            return;
        }
        document.documentElement.classList.toggle('ap-viewport-locked', Boolean(locked));
        document.body.classList.toggle('ap-viewport-locked', Boolean(locked));
        this.scheduleResolutionRefresh();
    }

    /**
     * Engine state for the host controls (replay transport).
     */
    public getState(): {
        mode: EngineMode;
        playing: boolean;
        playheadSeconds: number;
        durationSeconds: number;
        speed: number;
        leftPercent: number;
    } {
        return {
            mode: this.mode,
            playing: this.playing,
            playheadSeconds: this.playheadSeconds,
            durationSeconds: this.historyDurationSeconds,
            speed: this.speed,
            leftPercent: Math.round(this.currentPressure)
        };
    }

    private installPerfCollector(): void {
        const game = this.game;
        if (!game) return;

        this.preRenderHandler = () => {
            if (this.captureStatus !== 'recording') return;
            this.perfCollector.renderStartMs = performance.now();
        };
        this.postRenderHandler = () => {
            if (this.captureStatus !== 'recording') return;
            const now = performance.now();
            const perf = this.perfCollector;
            const renderMs = perf.renderStartMs > 0 ? Math.max(0, now - perf.renderStartMs) : 0;
            perf.renderStartMs = 0;
            perf.renderFrames += 1;
            if (perf.firstRenderMs === null) {
                perf.firstRenderMs = now;
            }
            perf.lastRenderMs = now;
            perf.renderWorkMs.push(renderMs);
            const totalFrameMs = perf.pendingUpdateMs + renderMs;
            perf.frameWorkMs.push(totalFrameMs);
            if (perf.pendingGapMs > 33.33 || totalFrameMs > 33.33) {
                perf.overBudgetFrames += 1;
            }
            perf.pendingUpdateMs = 0;
            perf.pendingGapMs = 0;
        };

        game.events.on('prerender', this.preRenderHandler);
        game.events.on('postrender', this.postRenderHandler);

        if (game.canvas) {
            this.contextLostTarget = game.canvas;
            this.contextLostHandler = () => {
                this.perfCollector.webglContextLost += 1;
            };
            game.canvas.addEventListener('webglcontextlost', this.contextLostHandler);
        }

        if (typeof PerformanceObserver !== 'undefined') {
            try {
                const supported = PerformanceObserver.supportedEntryTypes ?? [];
                if (supported.includes('longtask')) {
                    this.longTaskObserver = new PerformanceObserver(list => {
                        if (this.captureStatus !== 'recording') return;
                        for (const entry of list.getEntries()) {
                            this.perfCollector.longTasks += 1;
                            this.perfCollector.longTaskTotalMs += Math.max(0, entry.duration);
                        }
                    });
                    this.longTaskObserver.observe({ entryTypes: ['longtask'] });
                }
            } catch {
                this.longTaskObserver = undefined;
            }
        }
    }

    private resolveRendererInfo(): { renderer: 'WEBGL' | 'CANVAS' | 'UNKNOWN'; glRenderer: string } {
        const rendererType = this.game?.renderer?.type;
        if (rendererType === this.Phaser.CANVAS) {
            return { renderer: 'CANVAS', glRenderer: 'canvas-2d' };
        }
        if (rendererType !== this.Phaser.WEBGL) {
            return { renderer: 'UNKNOWN', glRenderer: 'unknown' };
        }
        let glRenderer = 'webgl';
        try {
            const rendererObj = this.game?.renderer as { gl?: WebGLRenderingContext } | undefined;
            const gl = rendererObj?.gl
                ?? (this.game?.canvas?.getContext('webgl') as WebGLRenderingContext | null)
                ?? (this.game?.canvas?.getContext('webgl2') as WebGLRenderingContext | null);
            if (gl) {
                const ext = gl.getExtension('WEBGL_debug_renderer_info');
                const value = ext
                    ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
                    : gl.getParameter(gl.RENDERER);
                if (typeof value === 'string' && value.trim()) {
                    glRenderer = value.trim();
                }
            }
        } catch {
            // Keep generic webgl label if renderer debug info is blocked.
        }
        return { renderer: 'WEBGL', glRenderer };
    }

    public getPerfMetrics(): ArenaPressurePerfMetrics {
        const perf = this.perfCollector;
        const { renderer, glRenderer } = this.resolveRendererInfo();
        const updateSpanSeconds = perf.updateFrames > 1 && perf.firstUpdateMs !== null && perf.lastUpdateMs !== null
            ? Math.max(0, (perf.lastUpdateMs - perf.firstUpdateMs) / 1000)
            : 0;
        const renderSpanSeconds = perf.renderFrames > 1 && perf.firstRenderMs !== null && perf.lastRenderMs !== null
            ? Math.max(0, (perf.lastRenderMs - perf.firstRenderMs) / 1000)
            : 0;
        const frameWork = summarizeValues(perf.frameWorkMs);
        const updateWork = summarizeValues(perf.updateWorkMs);
        const renderWork = summarizeValues(perf.renderWorkMs);
        const wheelWork = summarizeValues(perf.wheelWorkMs);
        const gaps = summarizeValues(perf.gapsMs);
        const deltas = summarizeValues(perf.deltasMs);

        return {
            renderer,
            glRenderer,
            webglContextLost: perf.webglContextLost,
            updateFrames: perf.updateFrames,
            updateFps: updateSpanSeconds > 0 ? (perf.updateFrames - 1) / updateSpanSeconds : 0,
            renderFrames: perf.renderFrames,
            renderFps: renderSpanSeconds > 0 ? (perf.renderFrames - 1) / renderSpanSeconds : 0,
            avgFrameMs: frameWork.avg,
            p50FrameMs: frameWork.p50,
            p95FrameMs: frameWork.p95,
            maxFrameMs: frameWork.max,
            avgUpdateMs: updateWork.avg,
            p95UpdateMs: updateWork.p95,
            avgRenderMs: renderWork.avg,
            p95RenderMs: renderWork.p95,
            avgWheelMs: wheelWork.avg,
            avgGapMs: gaps.avg,
            p50GapMs: gaps.p50,
            p95GapMs: gaps.p95,
            maxGapMs: gaps.max,
            avgDeltaMs: deltas.avg,
            maxDeltaMs: deltas.max,
            overBudgetFrames: perf.overBudgetFrames,
            longTasks: perf.longTasks,
            longTaskTotalMs: perf.longTaskTotalMs
        };
    }

    private resolveVisualTimeMs(_phaserTime: number, safeDelta: number): number {
        if (this.options.videoCapture) {
            if (this.captureStatus === 'recording' && this.captureClockStartedAt !== null) {
                return this.captureVisualBaseMs + Math.max(0, performance.now() - this.captureClockStartedAt);
            }
            return this.captureVisualBaseMs;
        }
        if (this.mode === 'replay') {
            if (this.playing) {
                this.liveVisualTimeMs = this.playheadSeconds * 1000;
                return this.liveVisualTimeMs;
            }
            if (this.isVisualFinished()) {
                this.liveVisualTimeMs += safeDelta;
                return this.liveVisualTimeMs;
            }
            return this.playheadSeconds * 1000;
        }
        this.liveVisualTimeMs += safeDelta;
        return this.liveVisualTimeMs;
    }

    private applyCaptureSeekState(seconds: number, videoStartSeconds?: number): number {
        const clampedSeconds = Math.max(0, Math.min(this.historyDurationSeconds, seconds));
        const visualBaseMs = videoStartSeconds !== undefined && Number.isFinite(videoStartSeconds) && videoStartSeconds >= 0
            ? videoStartSeconds * 1000
            : 0;
        this.playheadSeconds = clampedSeconds;
        this.captureVisualBaseMs = visualBaseMs;

        const sampled = sampleHistory(this.history, clampedSeconds);
        const resolvedPressure = sampled !== null ? clampPercent(sampled) : this.currentPressure;
        this.targetPressure = resolvedPressure;
        this.currentPressure = resolvedPressure;
        this.previousPressureSample = resolvedPressure;

        this.particles?.clear();
        this.pressureArt?.snapToPressure(resolvedPressure, 100 - resolvedPressure, visualBaseMs);
        const visualFinished = this.isVisualFinished();
        this.environment?.syncToState(
            visualBaseMs,
            resolvedPressure,
            100 - resolvedPressure,
            visualFinished,
            this.officialResult
        );
        this.candles?.syncToPressure(
            resolvedPressure,
            100 - resolvedPressure,
            visualFinished,
            visualBaseMs,
            this.officialResult
        );
        this.hud?.update(
            resolvedPressure,
            determineDominance(resolvedPressure, 100 - resolvedPressure),
            this.leftSymbol,
            this.rightSymbol,
            visualFinished,
            this.officialResult,
            this.resolveCurrentTopHudState(visualFinished),
            this.reducedMotion
        );
        return resolvedPressure;
    }

    public installVideoCaptureControl(): void {
        if (typeof window === 'undefined' || !this.options.videoCapture || this.captureControl) {
            return;
        }

        const control: ArenaPressureCaptureControl = {
            version: 1,
            capabilities: ['seek', 'dynamicSpeed', 'prepareSegment'],
            seek: (seconds: number, videoStartSeconds: number = 0): boolean => {
                if (this.captureStatus !== 'ready' || this.mode !== 'replay' || this.history.length < 2) {
                    return false;
                }
                if (!Number.isFinite(seconds) || seconds < 0) {
                    return false;
                }
                if (!Number.isFinite(videoStartSeconds) || videoStartSeconds < 0) {
                    return false;
                }
                this.playing = false;
                const pressure = this.applyCaptureSeekState(seconds, videoStartSeconds);
                if (this.wheel) {
                    void this.wheel.syncToPressure(pressure, videoStartSeconds);
                }
                this.capturePrepared = true;
                return true;
            },
            prepareSegment: async (segmentOptions?: ArenaPressureCaptureStartOptions): Promise<ArenaPressureCapturePrepareResult> => {
                if (this.captureStatus !== 'ready' || this.mode !== 'replay' || this.history.length < 2) {
                    return {
                        ok: false,
                        playheadSeconds: this.playheadSeconds,
                        durationSeconds: this.historyDurationSeconds,
                        historySpanSeconds: this.historySpanSeconds,
                        speed: this.speed,
                        leftPercent: Math.round(this.currentPressure),
                        videoStartSeconds: this.captureVisualBaseMs / 1000
                    };
                }

                const requestedStart = segmentOptions?.startSeconds ?? 0;
                const requestedSpeed = segmentOptions?.speed ?? 4;
                const requestedVideoStart = segmentOptions?.videoStartSeconds ?? 0;
                if (!Number.isFinite(requestedStart) || requestedStart < 0) {
                    throw new Error('Invalid segment startSeconds.');
                }
                const clampedSpeed = clampCaptureSpeed(requestedSpeed);
                if (clampedSpeed === null) {
                    throw new Error('Invalid segment replay speed.');
                }
                if (!Number.isFinite(requestedVideoStart) || requestedVideoStart < 0) {
                    throw new Error('Invalid segment videoStartSeconds.');
                }

                this.playing = false;
                this.speed = clampedSpeed;
                const pressure = this.applyCaptureSeekState(requestedStart, requestedVideoStart);
                if (this.wheel) {
                    await this.wheel.syncToPressure(pressure, requestedVideoStart);
                }
                this.capturePrepared = true;

                return {
                    ok: true,
                    playheadSeconds: this.playheadSeconds,
                    durationSeconds: this.historyDurationSeconds,
                    historySpanSeconds: this.historySpanSeconds,
                    speed: this.speed,
                    leftPercent: Math.round(this.currentPressure),
                    videoStartSeconds: requestedVideoStart
                };
            },
            start: (segmentOptions?: ArenaPressureCaptureStartOptions): boolean => {
                if (this.captureStatus !== 'ready' || this.mode !== 'replay' || this.history.length === 0) {
                    return false;
                }

                this.playing = false;
                if (!segmentOptions) {
                    this.speed = 4;
                    this.applyCaptureSeekState(0, 0);
                    this.wheel?.resetMotion();
                    if (this.wheel) {
                        void this.wheel.syncToPressure(this.currentPressure, 0);
                    }
                } else {
                    const startSeconds = segmentOptions.startSeconds ?? this.playheadSeconds;
                    const requestedSpeed = segmentOptions.speed ?? this.speed;
                    const videoStartSeconds = segmentOptions.videoStartSeconds ?? (this.captureVisualBaseMs / 1000);
                    const clampedSpeed = clampCaptureSpeed(requestedSpeed);
                    if (!Number.isFinite(startSeconds) || startSeconds < 0
                        || clampedSpeed === null
                        || !Number.isFinite(videoStartSeconds) || videoStartSeconds < 0) {
                        return false;
                    }
                    const clampedStart = Math.max(0, Math.min(this.historyDurationSeconds, startSeconds));
                    this.speed = clampedSpeed;
                    const needsSnap = !this.capturePrepared
                        || Math.abs(this.playheadSeconds - clampedStart) > 1e-4
                        || Math.abs(this.captureVisualBaseMs - videoStartSeconds * 1000) > 1;
                    if (needsSnap) {
                        const pressure = this.applyCaptureSeekState(clampedStart, videoStartSeconds);
                        if (this.wheel) {
                            void this.wheel.syncToPressure(pressure, videoStartSeconds);
                        }
                    }
                }

                this.perfCollector = createPerfCollectorState();
                this.captureCompletedAt = null;
                this.captureClockStartPlayhead = this.playheadSeconds;
                this.captureClockStartedAt = performance.now();
                this.captureStatus = 'recording';
                this.playing = true;
                if (this.scene && this.autoPaused) {
                    this.autoPaused = false;
                    this.scene.scene.resume();
                }
                return true;
            },
            getState: () => this.getCaptureState(),
            getPerfMetrics: () => this.getPerfMetrics()
        };
        this.captureControl = control;
        window.__arenaPressureCapture = control;
        this.host.dataset.captureState = 'ready';
    }

    public getCaptureState(): {
        status: CaptureStatus;
        playheadSeconds: number;
        durationSeconds: number;
        historySpanSeconds: number;
        speed: number;
        historyPoints: number;
        isFinished: boolean;
        finalFrameStable: boolean;
        officialResult: ArenaPressureResult;
        leftSymbol: string;
        rightSymbol: string;
        leftPercent: number;
    } {
        const holdMs = Math.max(250, this.options.captureFinalHoldMs ?? 2000);
        const finalFrameStable = this.captureCompletedAt !== null
            && performance.now() - this.captureCompletedAt >= holdMs;
        if (this.captureStatus === 'recording' && finalFrameStable) {
            this.captureStatus = 'completed';
            this.host.dataset.captureState = 'completed';
        } else if (this.captureStatus === 'recording') {
            this.host.dataset.captureState = 'recording';
        }
        return {
            status: this.captureStatus,
            playheadSeconds: this.playheadSeconds,
            durationSeconds: this.historyDurationSeconds,
            historySpanSeconds: this.historySpanSeconds,
            speed: this.speed,
            historyPoints: this.history.length,
            isFinished: this.isFinished,
            finalFrameStable,
            officialResult: this.officialResult,
            leftSymbol: this.leftSymbol,
            rightSymbol: this.rightSymbol,
            leftPercent: Math.round(this.currentPressure)
        };
    }

    /**
     * Destroys the Phaser instance and releases every resource.
     */
    public dispose(): void {
        if (this.isDisposed) {
            return;
        }
        this.isDisposed = true;

        if (typeof window !== 'undefined' && window.__arenaPressureCapture === this.captureControl) {
            delete window.__arenaPressureCapture;
        }
        this.captureControl = undefined;


        if (this.visibilityHandler && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this.visibilityHandler);
        }
        this.visibilityHandler = undefined;

        this.detachFullscreenListener();
        this.fullscreenTarget = undefined;
        this.fullscreenNotifyCallback = undefined;
        this.setBodyExpandedLock(false);

        if (this.resizeRafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this.resizeRafId);
        }
        this.resizeRafId = null;

        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = undefined;
        }
        if (this.windowResizeHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', this.windowResizeHandler);
            window.removeEventListener('orientationchange', this.windowResizeHandler);
        }
        this.windowResizeHandler = undefined;

        if (this.scene && this.progressiveFileHandler) {
            this.scene.load.off('filecomplete', this.progressiveFileHandler);
        }
        this.progressiveFileHandler = undefined;

        if (this.scene && this.memeFileCompleteHandler) {
            this.scene.load.off('filecomplete', this.memeFileCompleteHandler);
        }
        this.memeFileCompleteHandler = undefined;

        if (this.scene && this.loadErrorHandler) {
            this.scene.load.off('loaderror', this.loadErrorHandler);
        }
        this.loadErrorHandler = undefined;

        if (this.game && this.preRenderHandler) {
            this.game.events.off('prerender', this.preRenderHandler);
        }
        if (this.game && this.postRenderHandler) {
            this.game.events.off('postrender', this.postRenderHandler);
        }
        this.preRenderHandler = undefined;
        this.postRenderHandler = undefined;

        if (this.contextLostTarget && this.contextLostHandler) {
            this.contextLostTarget.removeEventListener('webglcontextlost', this.contextLostHandler);
        }
        this.contextLostTarget = undefined;
        this.contextLostHandler = undefined;

        if (this.longTaskObserver) {
            this.longTaskObserver.disconnect();
            this.longTaskObserver = undefined;
        }

        this.particles?.destroy();
        this.hud?.destroy();
        this.logos?.destroy();
        this.rope?.destroy();
        this.candles?.destroy();
        this.pressureArt?.destroy();
        this.wheel?.destroy();
        this.environment?.destroy();
        this.classicBg?.destroy();
        this.particles = undefined;
        this.hud = undefined;
        this.logos = undefined;
        this.rope = undefined;
        this.candles = undefined;
        this.pressureArt = undefined;
        this.wheel = undefined;
        this.environment = undefined;
        this.classicBg = undefined;
        this.scene = undefined;

        if (this.game) {
            this.game.destroy(true);
            this.game = undefined;
        }
    }
}
