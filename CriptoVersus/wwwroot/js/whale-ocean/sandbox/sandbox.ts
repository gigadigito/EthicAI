import * as bootstrap from "../whale-ocean-bootstrap.js";
import type { WhaleOceanAnimalKind, WhaleOceanBatch, WhaleOceanSide } from "../whale-ocean-model.js";

type SandboxMode = "all5" | "compare" | "inspector" | "activity" | "stress";
type ActivityLevel = "low" | "medium" | "high";
type Quality = "Low" | "Medium" | "High";

const PRIMARY_MATCH_ID = 900_001;
const COMPARE_MATCH_ID = 900_002;
const V5_BASE = "/games/whale-ocean/sprites";
const V4_BASE = "/sandbox-assets/v4";

const primaryStage = document.getElementById("stage-primary")!;
const compareStage = document.getElementById("stage-compare")!;
const stagesRoot = document.getElementById("sandbox-stages")!;
const primaryCanvas = document.getElementById("canvas-primary") as HTMLCanvasElement;
const compareCanvas = document.getElementById("canvas-compare") as HTMLCanvasElement;
const badgePrimary = document.getElementById("badge-primary")!;

const qualitySelect = document.getElementById("sandbox-quality") as HTMLSelectElement;
const timeScaleSelect = document.getElementById("sandbox-timescale") as HTMLSelectElement;
const assetVersionSelect = document.getElementById("sandbox-asset-version") as HTMLSelectElement;
const wrapAssetVersion = document.getElementById("wrap-asset-version")!;
const pauseButton = document.getElementById("btn-pause") as HTMLButtonElement;
const respawnButton = document.getElementById("btn-respawn") as HTMLButtonElement;

const inspectorSpecies = document.getElementById("inspector-species") as HTMLSelectElement;
const inspectorTerritory = document.getElementById("inspector-territory") as HTMLSelectElement;
const inspectorSide = document.getElementById("inspector-side") as HTMLSelectElement;
const inspectorZoom = document.getElementById("inspector-zoom") as HTMLSelectElement;

const telFps = document.getElementById("tel-fps")!;
const telP95 = document.getElementById("tel-p95")!;
const telCount = document.getElementById("tel-count")!;
const telMode = document.getElementById("tel-mode")!;

let currentMode: SandboxMode = "all5";
let currentQuality: Quality = "High";
let currentActivity: ActivityLevel = "medium";
let paused = false;
let currentAssetBase = V5_BASE;
let compareInitialized = false;
let activityTimer: number | null = null;
let sequenceCounter = 1;
let telemetryTimer: number | null = null;

function runtimeOptions(
    canvas: HTMLCanvasElement,
    matchId: number,
    spriteBaseUrl: string,
    quality: Quality
) {
    return {
        canvas,
        matchId,
        leftSymbol: "SOLUSDT",
        rightSymbol: "BTCUSDT",
        leftPrice: 185.42,
        rightPrice: 94210.5,
        leftChange: 3.15,
        rightChange: -1.08,
        leftColor: "#789A0C",
        rightColor: "#087F83",
        quality,
        diagnostic: "sandbox" as const,
        spriteBaseUrl,
        developmentDiagnostics: false,
        debugWhaleOcean: false,
        geometryProfile: "responsive" as const
    };
}

async function initPrimary(baseUrl: string): Promise<void> {
    currentAssetBase = baseUrl;
    await bootstrap.initialize(runtimeOptions(primaryCanvas, PRIMARY_MATCH_ID, baseUrl, currentQuality));
    bootstrap.setConnectionState(PRIMARY_MATCH_ID, true);
    bootstrap.setSandboxTimeScale(PRIMARY_MATCH_ID, Number(timeScaleSelect.value) || 1);
    badgePrimary.textContent = baseUrl === V5_BASE
        ? "NOVO · v5 Remasterizado (3D Baked + Nado Orgânico)"
        : "ANTES · v4 Original";
    badgePrimary.classList.toggle("sandbox-stage-badge--old", baseUrl === V4_BASE);
}

async function ensureCompareRuntime(): Promise<void> {
    if (compareInitialized) return;
    await bootstrap.initialize(runtimeOptions(compareCanvas, COMPARE_MATCH_ID, V4_BASE, currentQuality));
    bootstrap.setConnectionState(COMPARE_MATCH_ID, true);
    bootstrap.setSandboxTimeScale(COMPARE_MATCH_ID, Number(timeScaleSelect.value) || 1);
    compareInitialized = true;
}

async function disposeCompareRuntime(): Promise<void> {
    if (!compareInitialized) return;
    compareInitialized = false;
    await bootstrap.dispose(COMPARE_MATCH_ID);
}

function stopActivityFeed(): void {
    if (activityTimer !== null) {
        window.clearInterval(activityTimer);
        activityTimer = null;
    }
}

function clearBothActors(): void {
    bootstrap.clearSandboxActors(PRIMARY_MATCH_ID);
    if (compareInitialized) bootstrap.clearSandboxActors(COMPARE_MATCH_ID);
}

function spawnOnActive(options: Parameters<typeof bootstrap.spawnSandboxActor>[1]): void {
    bootstrap.spawnSandboxActor(PRIMARY_MATCH_ID, options);
    if (compareInitialized) bootstrap.spawnSandboxActor(COMPARE_MATCH_ID, options);
}

function seedAllFiveShowcase(): void {
    clearBothActors();
    const layout: Array<{
        kind: WhaleOceanAnimalKind;
        territory: "left" | "right";
        side: WhaleOceanSide;
        band: number;
        progress: number;
        qty: number;
    }> = [
        // Small school
        { kind: "sardine", territory: "left", side: "buy", band: 0, progress: 0.14, qty: 2 },
        { kind: "bluefish", territory: "left", side: "sell", band: 0, progress: 0.38, qty: 1 },
        { kind: "mackerel", territory: "right", side: "buy", band: 0, progress: 0.24, qty: 2 },
        // Medium
        { kind: "snook", territory: "left", side: "buy", band: 1, progress: 0.22, qty: 1 },
        { kind: "grouper", territory: "left", side: "sell", band: 1, progress: 0.56, qty: 1 },
        { kind: "barracuda", territory: "right", side: "sell", band: 1, progress: 0.30, qty: 1 },
        // Large
        { kind: "tuna", territory: "left", side: "buy", band: 2, progress: 0.28, qty: 1 },
        { kind: "swordfish", territory: "right", side: "sell", band: 2, progress: 0.34, qty: 1 },
        // Shark
        { kind: "shark", territory: "left", side: "buy", band: 3, progress: 0.22, qty: 1 },
        { kind: "shark", territory: "right", side: "sell", band: 3, progress: 0.42, qty: 1 },
        // Whale
        { kind: "whale", territory: "left", side: "buy", band: 4, progress: 0.20, qty: 1 },
        { kind: "whale", territory: "right", side: "sell", band: 4, progress: 0.36, qty: 1 }
    ];

    for (const item of layout) {
        spawnOnActive({
            kind: item.kind,
            territory: item.territory,
            side: item.side,
            bandIndex: item.band,
            speed: 0.9,
            quantity: item.qty,
            initialProgress: item.progress,
            showLabel: true
        });
    }
}

function seedInspector(): void {
    clearBothActors();
    const kind = inspectorSpecies.value as WhaleOceanAnimalKind;
    const territory = inspectorTerritory.value as "left" | "right";
    const side = inspectorSide.value as WhaleOceanSide;
    const zoom = Number(inspectorZoom.value) || 1.45;
    spawnOnActive({
        kind,
        territory,
        side,
        bandIndex: 2,
        speed: 0.72,
        quantity: 1,
        sizeMultiplier: zoom,
        initialProgress: 0.25,
        showLabel: true
    });
}

function sendSyntheticBatch(level: ActivityLevel): void {
    const scales = {
        low: { buy: 1200, sell: 900, sharkChance: 0.05, whaleChance: 0.0 },
        medium: { buy: 8500, sell: 7200, sharkChance: 0.22, whaleChance: 0.08 },
        high: { buy: 28000, sell: 24500, sharkChance: 0.45, whaleChance: 0.22 }
    }[level];

    for (const symbol of ["SOLUSDT", "BTCUSDT"]) {
        const seq = sequenceCounter++;
        const buyRatio = 0.6 + ((seq * 37) % 100) / 100;
        const sellRatio = 0.6 + ((seq * 53) % 100) / 100;
        const hasShark = ((seq * 17) % 100) / 100 < scales.sharkChance;
        const hasWhale = ((seq * 29) % 100) / 100 < scales.whaleChance;
        const buySide = seq % 2 === 0;
        const batch: WhaleOceanBatch = {
            matchId: PRIMARY_MATCH_ID,
            symbol,
            sourceId: "sandbox",
            sequence: seq,
            eventTimeUtc: new Date().toISOString(),
            tradeCount: level === "low" ? 3 : level === "medium" ? 11 : 28,
            takerBuyQuote: (scales.buy * buyRatio).toFixed(2),
            takerSellQuote: (scales.sell * sellRatio).toFixed(2),
            lastPrice: symbol === "SOLUSDT" ? "185.42" : "94210.50",
            isPartial: false,
            isReplay: false,
            creatureCounts: {
                buy: {
                    small: level === "high" ? 12 : 4,
                    medium: level === "low" ? 0 : 2,
                    large: level === "high" ? 2 : 0,
                    shark: hasShark && buySide ? 1 : 0,
                    whale: hasWhale && buySide ? 1 : 0
                },
                sell: {
                    small: level === "high" ? 10 : 3,
                    medium: level === "low" ? 0 : 2,
                    large: level === "high" ? 1 : 0,
                    shark: hasShark && !buySide ? 1 : 0,
                    whale: hasWhale && !buySide ? 1 : 0
                }
            }
        };
        bootstrap.receive(PRIMARY_MATCH_ID, batch);
    }
}

function seedActivity(): void {
    clearBothActors();
    stopActivityFeed();
    sendSyntheticBatch(currentActivity);
    const intervalMs = currentActivity === "low" ? 2400 : currentActivity === "medium" ? 1400 : 800;
    activityTimer = window.setInterval(() => {
        if (!paused) sendSyntheticBatch(currentActivity);
    }, intervalMs);
}

function seedStress(): void {
    clearBothActors();
    stopActivityFeed();
    const kinds: WhaleOceanAnimalKind[] = [
        "sardine", "bluefish", "mackerel", "snook", "grouper",
        "barracuda", "tuna", "swordfish", "shark", "whale"
    ];
    for (let i = 0; i < 20; i++) {
        const kind = kinds[i % kinds.length];
        const territory = i % 2 === 0 ? "left" : "right";
        const side: WhaleOceanSide = i % 3 === 0 ? "sell" : "buy";
        spawnOnActive({
            kind,
            territory,
            side,
            bandIndex: i % 5,
            speed: 0.85 + (i % 4) * 0.15,
            quantity: 1,
            initialProgress: (i * 0.09) % 0.85,
            showLabel: i % 2 === 0
        });
    }
}

function updatePanelsForMode(mode: SandboxMode): void {
    const modeNames: Record<SandboxMode, string> = {
        all5: "5 Categorias",
        compare: "Antes vs Depois",
        inspector: "Inspeção Individual",
        activity: "Fluxo de Atividade",
        stress: "Stress Test"
    };
    telMode.textContent = modeNames[mode];

    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
        btn.classList.toggle("is-active", btn.dataset.mode === mode);
    }
    const inspectorPanel = document.querySelector<HTMLElement>('[data-panel="inspector"]')!;
    const activityPanel = document.querySelector<HTMLElement>('[data-panel="activity"]')!;
    inspectorPanel.hidden = mode !== "inspector";
    activityPanel.hidden = mode !== "activity";
    wrapAssetVersion.hidden = mode === "compare";
    compareStage.hidden = mode !== "compare";
    stagesRoot.classList.toggle("is-compare", mode === "compare");
}

async function applyMode(mode: SandboxMode): Promise<void> {
    const previousMode = currentMode;
    currentMode = mode;
    stopActivityFeed();
    updatePanelsForMode(mode);

    if (previousMode === "activity" && mode !== "activity") {
        await initPrimary(currentAssetBase);
    }

    if (mode === "compare") {
        await ensureCompareRuntime();
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        await initPrimary(V5_BASE);
        assetVersionSelect.value = "v5";
        window.dispatchEvent(new Event("resize"));
        seedAllFiveShowcase();
        return;
    }

    await disposeCompareRuntime();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    window.dispatchEvent(new Event("resize"));

    if (mode === "all5") seedAllFiveShowcase();
    else if (mode === "inspector") seedInspector();
    else if (mode === "activity") seedActivity();
    else if (mode === "stress") seedStress();
}

function refreshTelemetry(): void {
    const metrics = bootstrap.getPerformanceMetrics(PRIMARY_MATCH_ID);
    if (!metrics) return;
    telFps.textContent = `${metrics.fpsAverage}`;
    telP95.textContent = `${metrics.frameTimeP95Ms} ms`;
    const total = metrics.activeFish + metrics.activeTransientAnimals + metrics.activeSandboxActors;
    telCount.textContent = `${total}`;
}

function bindEvents(): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
        btn.addEventListener("click", () => void applyMode(btn.dataset.mode as SandboxMode));
    }
    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-activity]")) {
        btn.addEventListener("click", () => {
            currentActivity = btn.dataset.activity as ActivityLevel;
            for (const other of document.querySelectorAll<HTMLButtonElement>("[data-activity]")) {
                other.classList.toggle("is-active", other === btn);
            }
            if (currentMode === "activity") seedActivity();
        });
    }
    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-spawn]")) {
        btn.addEventListener("click", () => {
            const action = btn.dataset.spawn;
            if (action === "buy") {
                spawnOnActive({ kind: "grouper", territory: "left", side: "buy", bandIndex: 1, speed: 1, quantity: 1 });
            } else if (action === "sell") {
                spawnOnActive({ kind: "tuna", territory: "right", side: "sell", bandIndex: 2, speed: 1, quantity: 1 });
            } else if (action === "shark") {
                spawnOnActive({ kind: "shark", territory: "left", side: "buy", bandIndex: 3, speed: 1, quantity: 1 });
            } else if (action === "whale") {
                spawnOnActive({ kind: "whale", territory: "right", side: "sell", bandIndex: 4, speed: 0.9, quantity: 1 });
            }
        });
    }

    qualitySelect.addEventListener("change", () => {
        currentQuality = qualitySelect.value as Quality;
        void bootstrap.setQuality(PRIMARY_MATCH_ID, currentQuality);
        if (compareInitialized) void bootstrap.setQuality(COMPARE_MATCH_ID, currentQuality);
    });

    timeScaleSelect.addEventListener("change", () => {
        const scale = Number(timeScaleSelect.value) || 1;
        bootstrap.setSandboxTimeScale(PRIMARY_MATCH_ID, scale);
        if (compareInitialized) bootstrap.setSandboxTimeScale(COMPARE_MATCH_ID, scale);
    });

    assetVersionSelect.addEventListener("change", async () => {
        const target = assetVersionSelect.value === "v4" ? V4_BASE : V5_BASE;
        await initPrimary(target);
        await applyMode(currentMode);
    });

    pauseButton.addEventListener("click", () => {
        paused = !paused;
        bootstrap.setPaused(PRIMARY_MATCH_ID, paused);
        if (compareInitialized) bootstrap.setPaused(COMPARE_MATCH_ID, paused);
        pauseButton.textContent = paused ? "Retomar" : "Pausar";
    });

    respawnButton.addEventListener("click", () => void applyMode(currentMode));

    for (const el of [inspectorSpecies, inspectorTerritory, inspectorSide, inspectorZoom]) {
        el.addEventListener("change", () => {
            if (currentMode === "inspector") seedInspector();
        });
    }
}

// Expose automation hook for local Playwright verification & video capture
(window as unknown as Record<string, unknown>).woSandbox = {
    setMode: (mode: SandboxMode) => applyMode(mode),
    setQuality: async (quality: Quality) => {
        qualitySelect.value = quality;
        currentQuality = quality;
        await bootstrap.setQuality(PRIMARY_MATCH_ID, quality);
        if (compareInitialized) await bootstrap.setQuality(COMPARE_MATCH_ID, quality);
    },
    setAssetVersion: async (version: "v4" | "v5") => {
        assetVersionSelect.value = version;
        await initPrimary(version === "v4" ? V4_BASE : V5_BASE);
        await applyMode(currentMode);
    },
    inspectSpecies: (kind: WhaleOceanAnimalKind, territory: "left" | "right" = "left", side: WhaleOceanSide = "buy", zoom = 1.6) => {
        inspectorSpecies.value = kind;
        inspectorTerritory.value = territory;
        inspectorSide.value = side;
        inspectorZoom.value = String(zoom);
        return applyMode("inspector");
    },
    getMetrics: () => ({
        primary: bootstrap.getPerformanceMetrics(PRIMARY_MATCH_ID),
        compare: compareInitialized ? bootstrap.getPerformanceMetrics(COMPARE_MATCH_ID) : null
    })
};

void (async () => {
    await initPrimary(V5_BASE);
    bindEvents();
    await applyMode("all5");
    telemetryTimer = window.setInterval(refreshTelemetry, 500);
    refreshTelemetry();
    (window as unknown as Record<string, unknown>).woSandboxReady = true;
})();
void primaryStage;
void telemetryTimer;
