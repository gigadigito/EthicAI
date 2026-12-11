import { ARENA_COLORS } from './model.20261211c.js';
const SOURCE_SIZE = 1254;
const SOURCE_CENTER_X = 626;
const SOURCE_CENTER_Y = 599;
const SOURCE_IMAGE_CENTER = SOURCE_SIZE / 2;
const LEFT_ROPE_ANCHOR = { x: 70, y: 606 };
const RIGHT_ROPE_ANCHOR = { x: 1184, y: 606 };
const MAX_WOBBLE_DEGREES = 6;
const FULL_RING_SEGMENT_COUNT = 18;
const WHEEL_MANIFEST_TIMEOUT_MS = 5000;
const WHEEL_IMAGE_LOAD_TIMEOUT_MS = 8000;
const WHEEL_IMAGE_DECODE_TIMEOUT_MS = 1500;
function isDocumentHidden() {
    return typeof document !== 'undefined' && Boolean(document.hidden);
}
function decodeImageBounded(image, timeoutMs = WHEEL_IMAGE_DECODE_TIMEOUT_MS) {
    // Chromium suspends HTMLImageElement.decode() indefinitely on hidden tabs
    // (e.g. headless screencast sessions before startScreencast()). Since onload
    // has already completed, skip decode() while hidden and bound it otherwise.
    if (isDocumentHidden() || typeof image.decode !== 'function') {
        return Promise.resolve();
    }
    return new Promise(resolve => {
        let settled = false;
        const done = () => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(done, timeoutMs);
        try {
            void image.decode().then(done, done);
        }
        catch {
            done();
        }
    });
}
function loadAndDecodeImage(url, loadTimeoutMs = WHEEL_IMAGE_LOAD_TIMEOUT_MS, decodeTimeoutMs = WHEEL_IMAGE_DECODE_TIMEOUT_MS) {
    return new Promise(resolve => {
        let settled = false;
        const image = new Image();
        image.decoding = 'async';
        const finish = (result) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(loadTimer);
            image.onload = null;
            image.onerror = null;
            resolve(result);
        };
        const loadTimer = setTimeout(() => finish(null), loadTimeoutMs);
        image.onload = () => {
            clearTimeout(loadTimer);
            void decodeImageBounded(image, decodeTimeoutMs).then(() => finish(image));
        };
        image.onerror = () => finish(null);
        image.src = url;
    });
}
async function fetchJsonWithTimeout(url, timeoutMs = WHEEL_MANIFEST_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const response = await fetch(url, controller ? { cache: 'default', signal: controller.signal } : { cache: 'default' });
        if (!response.ok) {
            throw new Error(`arena_pressure_manifest_${response.status}`);
        }
        return await response.json();
    }
    catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            throw new Error('arena_pressure_manifest_timeout');
        }
        throw error;
    }
    finally {
        if (timer !== null)
            clearTimeout(timer);
    }
}
async function fetchWheelManifest(assetRoot, manifestUrl, timeoutMs = WHEEL_MANIFEST_TIMEOUT_MS) {
    const primaryUrl = manifestUrl || `${assetRoot}opt/manifest.v3.json`;
    const legacyUrl = `${assetRoot}manifest.json`;
    try {
        return await fetchJsonWithTimeout(primaryUrl, timeoutMs);
    }
    catch (primaryError) {
        if (primaryUrl === legacyUrl) {
            throw primaryError;
        }
        return await fetchJsonWithTimeout(legacyUrl, timeoutMs);
    }
}
/**
 * Starts downloading and decoding the optimized wheel manifest and WebP atlases
 * ahead of Phaser scene creation so network/decode overlap with JS/scene startup.
 */
export async function preloadWheelPack(assetRoot = '/games/arena-pressure/sprites/', manifestUrl) {
    try {
        const root = assetRoot.replace(/\/?$/, '/');
        const manifest = await fetchWheelManifest(root, manifestUrl);
        const opt = manifest.optimized_v3;
        if (!opt) {
            return { manifest, sheets: new Map(), optimizedFailed: false };
        }
        const entries = Object.entries(opt.sheets);
        const loaded = await Promise.all(entries.map(async ([name, rel]) => [name, await loadAndDecodeImage(`${root}${rel}`)]));
        const sheets = new Map();
        for (const [name, img] of loaded) {
            if (!img) {
                return { manifest, sheets: new Map(), optimizedFailed: true };
            }
            sheets.set(name, img);
        }
        return { manifest, sheets, optimizedFailed: false };
    }
    catch {
        return null;
    }
}
function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
export function crownColorForPressure(leftPressure) {
    if (leftPressure > 50)
        return ARENA_COLORS.left;
    if (leftPressure < 50)
        return ARENA_COLORS.right;
    return ARENA_COLORS.gold;
}
export function hubColorForPressure(leftPressure) {
    if (leftPressure > 50)
        return 'orange';
    if (leftPressure < 50)
        return 'cyan';
    return 'neutral';
}
/** The atlas uses negative angles for the left/orange side and positive for cyan. */
export function hubAngleForPressure(leftPressure) {
    return Math.round(clamp((50 - clamp(leftPressure, 0, 100)) * 0.6, -30, 30));
}
/**
 * Maps the normalized pressure pair to a complete 18-sector ring. The sum of the
 * orange and cyan portions is exactly 18, so no sector is lost when the boundary is
 * fractional (37/63 produces 6.66/11.34 sectors).
 */
export function buildFullRingCoverage(leftPressure, rightPressure) {
    const left = Math.max(0, Number.isFinite(leftPressure) ? leftPressure : 0);
    const right = Math.max(0, Number.isFinite(rightPressure) ? rightPressure : 0);
    const total = left + right;
    const orangeBoundary = (total > 0 ? left / total : 0.5) * FULL_RING_SEGMENT_COUNT;
    return Array.from({ length: FULL_RING_SEGMENT_COUNT }, (_, index) => ({
        index,
        orangePortion: clamp(orangeBoundary - index, 0, 1),
        cyanPortion: clamp(index + 1 - orangeBoundary, 0, 1)
    }));
}
/**
 * Wobble is a small mechanical oscillation, not a winner pointer. The pressure bias
 * is deliberately tiny; the two incommensurate waves let the wheel briefly answer
 * in either direction even when one side dominates.
 */
export function wheelWobbleAngleDegrees(clockSeconds, leftPressure, reducedMotion = false) {
    const bias = clamp((leftPressure - 50) / 50, -1, 1) * 0.35;
    const wave = Math.sin(clockSeconds * 0.78) * 4.2
        + Math.sin(clockSeconds * 2.17 + 0.9) * 1.15
        + bias;
    return clamp(wave * (reducedMotion ? 0.35 : 1), -MAX_WOBBLE_DEGREES, MAX_WOBBLE_DEGREES);
}
/** Keeps restrained mechanical state independent from central hub orientation. */
export function stepWheelMechanicalTension(state, leftPressure, deltaMs, motionActive = true) {
    const deltaSeconds = Math.min(64, Math.max(0, deltaMs)) / 1000;
    if (!motionActive || deltaSeconds <= 0)
        return state;
    const pressureBias = clamp((leftPressure - 50) / 50, -1, 1);
    const effort = 0.58 + Math.abs(pressureBias) * 0.42;
    const clock = state.clock + deltaSeconds;
    const pullSway = Math.sin(clock * 2.15) * 0.52 * effort;
    const compression = Math.sin(clock * 3.7 + 1.1) * 0.18 * effort;
    const targetOffsetX = -pressureBias * 1.9 + pullSway + compression;
    const targetOffsetY = Math.sin(clock * 2.8 + 0.6) * 0.28 * effort;
    const targetAngle = -pressureBias * 0.012 + Math.sin(clock * 2.0) * 0.0025 * effort;
    const response = 1 - Math.exp(-deltaSeconds * 8);
    return {
        clock,
        offsetX: state.offsetX + (targetOffsetX - state.offsetX) * response,
        offsetY: state.offsetY + (targetOffsetY - state.offsetY) * response,
        angle: state.angle + (targetAngle - state.angle) * response
    };
}
function signedAngleName(angle) {
    const rounded = Math.round(clamp(angle, -30, 30));
    return `${rounded >= 0 ? '+' : '-'}${String(Math.abs(rounded)).padStart(2, '0')}`;
}
function wobbleName(angle) {
    const rounded = Math.round(clamp(angle, -MAX_WOBBLE_DEGREES, MAX_WOBBLE_DEGREES));
    return `${rounded >= 0 ? '+' : '-'}${String(Math.abs(rounded)).padStart(2, '0')}`;
}
export class WheelMechanism {
    constructor(scene, x = 480, y = 277, size = 410, assetRoot = '/games/arena-pressure/sprites/', reducedMotion = false, canvasScale = 1, manifestUrl, preloadedPack) {
        this.images = new Map();
        this.imageLoads = new Map();
        this.failedImages = new Set();
        this.sheets = new Map();
        this.useOptimizedV3 = false;
        this.destroyed = false;
        this.currentHubAngle = 0;
        this.hubColor = 'neutral';
        this.lastReadyHubPath = 'hub/frames/neutral/angulo_+00.png';
        this.lastRenderKey = '';
        this.lastRingCacheKey = '';
        this.lastPressure = 50;
        this.currentRingOrangeShare = 0.5;
        this.mechanicalState = {
            clock: 0,
            offsetX: 0,
            offsetY: 0,
            angle: 0
        };
        this.scene = scene;
        this.x = x;
        this.y = y;
        this.size = size;
        this.assetRoot = assetRoot.replace(/\/?$/, '/');
        this.manifestUrl = manifestUrl;
        this.preloadedPack = preloadedPack;
        this.reducedMotion = reducedMotion;
        this.canvasScale = clamp(Number.isFinite(canvasScale) ? canvasScale : 1, 0.25, 1);
        const bufferSize = Math.max(1, Math.round(SOURCE_SIZE * this.canvasScale));
        this.canvas = document.createElement('canvas');
        this.canvas.width = bufferSize;
        this.canvas.height = bufferSize;
        const context = this.canvas.getContext('2d');
        if (!context)
            throw new Error('arena_pressure_canvas_context_unavailable');
        this.context = context;
        this.context.imageSmoothingEnabled = true;
        this.ringCacheCanvas = document.createElement('canvas');
        this.ringCacheCanvas.width = bufferSize;
        this.ringCacheCanvas.height = bufferSize;
        const ringCtx = this.ringCacheCanvas.getContext('2d');
        if (!ringCtx)
            throw new Error('arena_pressure_ring_cache_context_unavailable');
        this.ringCacheContext = ringCtx;
        this.ringCacheContext.imageSmoothingEnabled = true;
        this.textureKey = `arena-pressure-sprite-wheel-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        this.texture = scene.sys.textures.addCanvas(this.textureKey, this.canvas) ?? undefined;
        if (!this.texture)
            throw new Error('arena_pressure_canvas_texture_unavailable');
        const imageY = y + (SOURCE_IMAGE_CENTER - SOURCE_CENTER_Y) * (size / SOURCE_SIZE);
        this.sprite = scene.add.image(x, imageY, this.textureKey)
            .setDisplaySize(size, size)
            .setDepth(6);
        this.ready = this.initialize();
    }
    async initialize() {
        const preloaded = this.preloadedPack ? await this.preloadedPack : null;
        if (this.destroyed)
            return;
        this.manifest = preloaded?.manifest ?? await fetchWheelManifest(this.assetRoot, this.manifestUrl);
        if (this.destroyed)
            return;
        if (this.manifest.source_size[0] !== SOURCE_SIZE || this.manifest.source_size[1] !== SOURCE_SIZE) {
            throw new Error('arena_pressure_manifest_source_size_mismatch');
        }
        const fullRing = this.manifest.full_ring_v2;
        if (!fullRing || fullRing.segments.length !== FULL_RING_SEGMENT_COUNT) {
            throw new Error('arena_pressure_full_ring_manifest_unavailable');
        }
        const opt = this.manifest.optimized_v3;
        if (opt && opt.sheets && opt.frames && !preloaded?.optimizedFailed) {
            let sheetsLoaded = true;
            if (preloaded && preloaded.sheets.size >= 3) {
                for (const [name, img] of preloaded.sheets.entries()) {
                    this.sheets.set(name, img);
                    this.images.set(opt.sheets[name] ?? name, img);
                }
            }
            else {
                const entries = Object.entries(opt.sheets);
                const loaded = await Promise.all(entries.map(async ([name, rel]) => [name, rel, await loadAndDecodeImage(`${this.assetRoot}${rel}`)]));
                if (this.destroyed)
                    return;
                for (const [name, rel, img] of loaded) {
                    if (!img) {
                        sheetsLoaded = false;
                        break;
                    }
                    this.sheets.set(name, img);
                    this.images.set(rel, img);
                }
            }
            if (sheetsLoaded) {
                this.useOptimizedV3 = true;
                this.render(this.lastPressure);
                return;
            }
            this.sheets.clear();
            this.images.clear();
        }
        // Legacy fallback when manifest has no optimized_v3 section or when WebP sheets fail to load.
        if (!this.manifest.sprites) {
            this.manifest = await fetchJsonWithTimeout(`${this.assetRoot}manifest.json`, WHEEL_MANIFEST_TIMEOUT_MS);
            if (this.destroyed)
                return;
            if (this.manifest.source_size[0] !== SOURCE_SIZE || this.manifest.source_size[1] !== SOURCE_SIZE) {
                throw new Error('arena_pressure_manifest_source_size_mismatch');
            }
        }
        const legacyFullRing = this.manifest.full_ring_v2;
        if (!legacyFullRing || legacyFullRing.segments.length !== FULL_RING_SEGMENT_COUNT || !this.manifest.sprites) {
            throw new Error('arena_pressure_legacy_manifest_unavailable');
        }
        const wobblePaths = Array.from({ length: 13 }, (_, index) => {
            const angle = index - MAX_WOBBLE_DEGREES;
            return `wheel/wobble/inclinacao_${wobbleName(angle)}.png`;
        });
        const staticPaths = [
            'base/suporte_fixo.png',
            'lights/special/left_raios_internos.png',
            'lights/special/right_raios_internos.png',
            'lights/special/left_suporte.png',
            'lights/special/right_suporte.png',
            'hub/frames/neutral/angulo_+00.png',
            ...wobblePaths,
            ...legacyFullRing.segments.flatMap(segment => [segment.orange, segment.cyan])
        ];
        const loaded = await Promise.all(staticPaths.map(path => this.loadImage(path, false)));
        if (this.destroyed)
            return;
        if (loaded.some(image => image === null)) {
            throw new Error('arena_pressure_required_sprite_load_failed');
        }
        this.render(this.lastPressure);
    }
    loadImage(path, renderOnLoad = true) {
        const existing = this.imageLoads.get(path);
        if (existing)
            return existing;
        if (this.images.has(path))
            return Promise.resolve(this.images.get(path) ?? null);
        if (this.failedImages.has(path))
            return Promise.resolve(null);
        const promise = new Promise(resolve => {
            let settled = false;
            const image = new Image();
            image.decoding = 'async';
            const done = (result) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(loadTimer);
                image.onload = null;
                image.onerror = null;
                if (result === null) {
                    this.failedImages.add(path);
                }
                else if (!this.destroyed) {
                    this.images.set(path, result);
                    if (renderOnLoad) {
                        this.lastRenderKey = '';
                        this.render(this.lastPressure);
                    }
                }
                resolve(result);
            };
            const loadTimer = setTimeout(() => done(null), WHEEL_IMAGE_LOAD_TIMEOUT_MS);
            image.onload = () => {
                clearTimeout(loadTimer);
                void decodeImageBounded(image, WHEEL_IMAGE_DECODE_TIMEOUT_MS).then(() => done(image));
            };
            image.onerror = () => done(null);
            image.src = `${this.assetRoot}${path}`;
        });
        this.imageLoads.set(path, promise);
        return promise;
    }
    ensureHubFrame(path) {
        if (this.useOptimizedV3 || this.images.has(path) || this.failedImages.has(path))
            return;
        void this.loadImage(path, true);
    }
    drawOptimizedFrame(ctx, frameKey, alpha = 1) {
        if (alpha <= 0 || !this.manifest?.optimized_v3)
            return;
        const frame = this.manifest.optimized_v3.frames[frameKey];
        if (!frame)
            return;
        const sheet = this.sheets.get(frame.sheet);
        if (!sheet)
            return;
        if (alpha < 1) {
            ctx.save();
            ctx.globalAlpha = clamp(alpha, 0, 1);
            ctx.drawImage(sheet, frame.sx, frame.sy, frame.sw, frame.sh, frame.dx, frame.dy, frame.dw, frame.dh);
            ctx.restore();
            return;
        }
        ctx.drawImage(sheet, frame.sx, frame.sy, frame.sw, frame.sh, frame.dx, frame.dy, frame.dw, frame.dh);
    }
    drawOptimizedFullRingSegment(ctx, frameKey, sectorStart, sectorEnd, sectorIndex, pivot) {
        if (sectorEnd <= sectorStart || !this.manifest?.optimized_v3)
            return;
        const frame = this.manifest.optimized_v3.frames[frameKey];
        if (!frame)
            return;
        const sheet = this.sheets.get(frame.sheet);
        if (!sheet)
            return;
        const needsClip = sectorStart > sectorIndex + 0.0001 || sectorEnd < sectorIndex + 1 - 0.0001;
        if (needsClip) {
            const startAngle = Math.PI / 2 + (sectorStart / FULL_RING_SEGMENT_COUNT) * Math.PI * 2;
            const endAngle = Math.PI / 2 + (sectorEnd / FULL_RING_SEGMENT_COUNT) * Math.PI * 2;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(pivot[0], pivot[1]);
            ctx.arc(pivot[0], pivot[1], 1600, startAngle, endAngle, false);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(sheet, frame.sx, frame.sy, frame.sw, frame.sh, frame.dx, frame.dy, frame.dw, frame.dh);
            ctx.restore();
            return;
        }
        ctx.drawImage(sheet, frame.sx, frame.sy, frame.sw, frame.sh, frame.dx, frame.dy, frame.dw, frame.dh);
    }
    ensureOptimizedRingCache(leftPressure) {
        const fullRing = this.manifest?.full_ring_v2;
        if (!fullRing)
            return;
        const cacheKey = `${Math.round(this.currentRingOrangeShare * 360)}|${Math.round(leftPressure * 2)}`;
        if (cacheKey === this.lastRingCacheKey)
            return;
        this.lastRingCacheKey = cacheKey;
        const ctx = this.ringCacheContext;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.ringCacheCanvas.width, this.ringCacheCanvas.height);
        ctx.setTransform(this.canvasScale, 0, 0, this.canvasScale, 0, 0);
        this.drawOptimizedFrame(ctx, 'wheel/shell');
        const boundary = clamp(this.currentRingOrangeShare, 0, 1) * FULL_RING_SEGMENT_COUNT;
        const pivot = this.manifest?.optimized_v3?.wheel_pivot ?? fullRing.wheel_pivot;
        for (let index = 0; index < fullRing.segments.length; index++) {
            const segment = fullRing.segments[index];
            this.drawOptimizedFullRingSegment(ctx, segment.orange, index, Math.min(index + 1, boundary), index, pivot);
            this.drawOptimizedFullRingSegment(ctx, segment.cyan, Math.max(index, boundary), index + 1, index, pivot);
        }
        this.drawOptimizedFrame(ctx, 'lights/special/left_raios_internos.png', 0.08 + leftPressure / 100 * 0.84);
        this.drawOptimizedFrame(ctx, 'lights/special/right_raios_internos.png', 0.08 + (100 - leftPressure) / 100 * 0.84);
    }
    drawSprite(path, alpha = 1) {
        if (alpha <= 0 || !this.manifest?.sprites)
            return;
        const image = this.images.get(path);
        const sprite = this.manifest.sprites[path];
        if (!image || !sprite)
            return;
        if (alpha < 1) {
            this.context.save();
            this.context.globalAlpha = clamp(alpha, 0, 1);
            this.context.drawImage(image, sprite.x, sprite.y, sprite.width, sprite.height);
            this.context.restore();
            return;
        }
        this.context.drawImage(image, sprite.x, sprite.y, sprite.width, sprite.height);
    }
    drawFullRingSprite(path, sectorStart, sectorEnd, sectorIndex) {
        if (!this.manifest?.sprites || sectorEnd <= sectorStart)
            return;
        const image = this.images.get(path);
        const sprite = this.manifest.sprites[path];
        if (!image || !sprite)
            return;
        // Full-sector sprites retain their hand-cut silhouette. Only the sector that
        // contains the pressure boundary receives an angular clip.
        const needsClip = sectorStart > sectorIndex + 0.0001 || sectorEnd < sectorIndex + 1 - 0.0001;
        if (needsClip) {
            const pivot = this.manifest.full_ring_v2?.wheel_pivot ?? [SOURCE_CENTER_X, SOURCE_CENTER_Y];
            const startAngle = Math.PI / 2 + (sectorStart / FULL_RING_SEGMENT_COUNT) * Math.PI * 2;
            const endAngle = Math.PI / 2 + (sectorEnd / FULL_RING_SEGMENT_COUNT) * Math.PI * 2;
            this.context.save();
            this.context.beginPath();
            this.context.moveTo(pivot[0], pivot[1]);
            this.context.arc(pivot[0], pivot[1], 1600, startAngle, endAngle, false);
            this.context.closePath();
            this.context.clip();
            this.context.drawImage(image, sprite.x, sprite.y, sprite.width, sprite.height);
            this.context.restore();
            return;
        }
        this.context.drawImage(image, sprite.x, sprite.y, sprite.width, sprite.height);
    }
    drawFullRingLights(wobbleDegrees) {
        const fullRing = this.manifest?.full_ring_v2;
        if (!fullRing)
            return;
        const boundary = clamp(this.currentRingOrangeShare, 0, 1) * FULL_RING_SEGMENT_COUNT;
        const pivot = fullRing.wheel_pivot;
        this.context.save();
        this.context.translate(pivot[0], pivot[1]);
        this.context.rotate(wobbleDegrees * Math.PI / 180);
        this.context.translate(-pivot[0], -pivot[1]);
        fullRing.segments.forEach((segment, index) => {
            this.drawFullRingSprite(segment.orange, index, Math.min(index + 1, boundary), index);
            this.drawFullRingSprite(segment.cyan, Math.max(index, boundary), index + 1, index);
        });
        this.context.restore();
    }
    updateHubColor(targetColor) {
        if (targetColor === 'neutral') {
            this.hubColor = 'neutral';
            return;
        }
        if (this.hubColor === targetColor)
            return;
        if (this.hubColor === 'neutral') {
            if (Math.abs(this.currentHubAngle) >= 2) {
                this.hubColor = this.currentHubAngle < 0 ? 'orange' : 'cyan';
            }
            return;
        }
        // Leadership changes cross the neutral atlas instead of recolouring a frame
        // while it is still visibly leaning toward the previous side.
        const crossing = this.hubColor === 'orange'
            ? this.currentHubAngle >= -1
            : this.currentHubAngle <= 1;
        if (crossing)
            this.hubColor = 'neutral';
    }
    render(leftPressure) {
        if (this.destroyed || !this.manifest || !this.texture)
            return;
        const wobble = wheelWobbleAngleDegrees(this.mechanicalState.clock, leftPressure, this.reducedMotion);
        if (this.useOptimizedV3 && this.manifest.optimized_v3) {
            const renderKey = `${Math.round(wobble * 20)}|${Math.round(this.currentRingOrangeShare * 360)}|${Math.round(leftPressure * 2)}|${this.hubColor}|${Math.round(this.currentHubAngle * 10)}`;
            if (renderKey === this.lastRenderKey)
                return;
            this.lastRenderKey = renderKey;
            this.ensureOptimizedRingCache(leftPressure);
            const pivot = this.manifest.optimized_v3.wheel_pivot ?? this.manifest.center_pivot_px;
            this.context.setTransform(1, 0, 0, 1, 0, 0);
            this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
            this.context.setTransform(this.canvasScale, 0, 0, this.canvasScale, 0, 0);
            this.drawOptimizedFrame(this.context, 'base/suporte_fixo.png');
            this.context.save();
            this.context.translate(pivot[0], pivot[1]);
            this.context.rotate(wobble * Math.PI / 180);
            this.context.translate(-pivot[0], -pivot[1]);
            this.context.drawImage(this.ringCacheCanvas, 0, 0, this.ringCacheCanvas.width, this.ringCacheCanvas.height, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
            this.context.restore();
            this.drawOptimizedFrame(this.context, 'lights/special/left_suporte.png', leftPressure / 100);
            this.drawOptimizedFrame(this.context, 'lights/special/right_suporte.png', (100 - leftPressure) / 100);
            this.context.save();
            this.context.translate(pivot[0], pivot[1]);
            this.context.rotate(this.currentHubAngle * Math.PI / 180);
            this.context.translate(-pivot[0], -pivot[1]);
            this.drawOptimizedFrame(this.context, `hub/${this.hubColor}`);
            this.context.restore();
            this.texture.refresh();
            return;
        }
        const wobbleKey = wobbleName(wobble);
        const wobblePath = `wheel/wobble/inclinacao_${wobbleKey}.png`;
        const targetHubPath = `hub/frames/${this.hubColor}/angulo_${signedAngleName(this.currentHubAngle)}.png`;
        this.ensureHubFrame(targetHubPath);
        const readyHubPath = this.images.has(targetHubPath) ? targetHubPath : this.lastReadyHubPath;
        const renderKey = `${wobbleKey}|${Math.round(wobble * 10)}|${Math.round(this.currentRingOrangeShare * 360)}|${Math.round(leftPressure * 2)}|${readyHubPath}`;
        if (renderKey === this.lastRenderKey)
            return;
        this.lastRenderKey = renderKey;
        this.lastReadyHubPath = readyHubPath;
        this.context.setTransform(1, 0, 0, 1, 0, 0);
        this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.context.setTransform(this.canvasScale, 0, 0, this.canvasScale, 0, 0);
        this.drawSprite('base/suporte_fixo.png');
        this.drawSprite(wobblePath);
        // Full-ring vitral layers use the same manifest pivot as the shell wobble.
        // Only the exact orange/cyan boundary is clipped; complete sectors keep the
        // supplied hand-cut silhouette and metallic reflections intact.
        this.drawFullRingLights(wobble);
        // Internal rays follow the same external wobble; support LEDs remain fixed.
        const pivot = this.manifest.full_ring_v2?.wheel_pivot ?? this.manifest.center_pivot_px;
        this.context.save();
        this.context.translate(pivot[0], pivot[1]);
        this.context.rotate(wobble * Math.PI / 180);
        this.context.translate(-pivot[0], -pivot[1]);
        this.drawSprite('lights/special/left_raios_internos.png', 0.08 + leftPressure / 100 * 0.84);
        this.drawSprite('lights/special/right_raios_internos.png', 0.08 + (100 - leftPressure) / 100 * 0.84);
        this.context.restore();
        // Support LEDs stay fixed with the pedestal, unlike ring lights.
        this.drawSprite('lights/special/left_suporte.png', leftPressure / 100);
        this.drawSprite('lights/special/right_suporte.png', (100 - leftPressure) / 100);
        // Each hub frame already contains its crown. Never layer a second crown.
        this.drawSprite(readyHubPath);
        this.texture.refresh();
    }
    update(currentPressure, _targetPressure, delta, _pressureDelta = 0, motionActive = true) {
        const left = clamp(currentPressure, 0, 100);
        this.lastPressure = left;
        this.mechanicalState = stepWheelMechanicalTension(this.mechanicalState, left, delta, motionActive);
        const targetHubAngle = hubAngleForPressure(left);
        const hubResponse = 1 - Math.exp(-Math.min(64, Math.max(0, delta)) / 1000 * 7);
        this.currentHubAngle += (targetHubAngle - this.currentHubAngle) * hubResponse;
        this.updateHubColor(hubColorForPressure(left));
        const targetRingOrangeShare = clamp(left / 100, 0, 1);
        const lightResponse = 1 - Math.exp(-Math.min(64, Math.max(0, delta)) / 1000 * 8);
        this.currentRingOrangeShare += (targetRingOrangeShare - this.currentRingOrangeShare) * lightResponse;
        this.render(left);
    }
    setCanvasScale(scale) {
        if (this.destroyed || !this.texture)
            return;
        const nextScale = clamp(Number.isFinite(scale) ? scale : 1, 0.25, 1);
        const nextBufferSize = Math.max(1, Math.round(SOURCE_SIZE * nextScale));
        if (nextBufferSize === this.canvas.width && Math.abs(nextScale - this.canvasScale) < 1e-4) {
            return;
        }
        this.canvasScale = nextScale;
        this.ringCacheCanvas.width = nextBufferSize;
        this.ringCacheCanvas.height = nextBufferSize;
        this.ringCacheContext.imageSmoothingEnabled = true;
        const setTexSize = this.texture.setSize;
        if (typeof setTexSize === 'function') {
            setTexSize.call(this.texture, nextBufferSize, nextBufferSize);
        }
        else {
            this.canvas.width = nextBufferSize;
            this.canvas.height = nextBufferSize;
        }
        this.context.imageSmoothingEnabled = true;
        // CanvasTexture resizes the frame, but Image still caches its old pixel origin.
        this.sprite.setSizeToFrame().updateDisplayOrigin();
        this.sprite.setDisplaySize(this.size, this.size);
        this.lastRenderKey = '';
        this.lastRingCacheKey = '';
        this.render(this.lastPressure);
    }
    /** Clears the mechanical clock response after a replay seek. */
    resetMotion() {
        this.mechanicalState = {
            ...this.mechanicalState,
            offsetX: 0,
            offsetY: 0,
            angle: 0
        };
    }
    /**
     * Deterministically snaps the wheel hub, ring lights, and optional wobble clock
     * to a target pressure and ensures the target hub sprite is loaded before painting.
     */
    async syncToPressure(leftPressure, clockSeconds) {
        const left = clamp(leftPressure, 0, 100);
        this.lastPressure = left;
        this.currentHubAngle = hubAngleForPressure(left);
        this.hubColor = hubColorForPressure(left);
        this.currentRingOrangeShare = clamp(left / 100, 0, 1);
        this.mechanicalState = {
            clock: clockSeconds !== undefined && Number.isFinite(clockSeconds) && clockSeconds >= 0
                ? clockSeconds
                : this.mechanicalState.clock,
            offsetX: 0,
            offsetY: 0,
            angle: 0
        };
        if (!this.useOptimizedV3) {
            const targetHubPath = `hub/frames/${this.hubColor}/angulo_${signedAngleName(this.currentHubAngle)}.png`;
            const loaded = await this.loadImage(targetHubPath, false);
            if (loaded && !this.destroyed) {
                this.lastReadyHubPath = targetHubPath;
            }
        }
        this.lastRenderKey = '';
        this.lastRingCacheKey = '';
        this.render(left);
    }
    getLeftAnchor() {
        const scale = this.size / SOURCE_SIZE;
        const imageY = this.y + (SOURCE_IMAGE_CENTER - SOURCE_CENTER_Y) * scale;
        return {
            x: this.x + (LEFT_ROPE_ANCHOR.x - SOURCE_IMAGE_CENTER) * scale,
            y: imageY + (LEFT_ROPE_ANCHOR.y - SOURCE_IMAGE_CENTER) * scale
        };
    }
    getRightAnchor() {
        const scale = this.size / SOURCE_SIZE;
        const imageY = this.y + (SOURCE_IMAGE_CENTER - SOURCE_CENTER_Y) * scale;
        return {
            x: this.x + (RIGHT_ROPE_ANCHOR.x - SOURCE_IMAGE_CENTER) * scale,
            y: imageY + (RIGHT_ROPE_ANCHOR.y - SOURCE_IMAGE_CENTER) * scale
        };
    }
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        this.sprite.destroy();
        this.scene.sys.textures.remove(this.textureKey);
        this.texture = undefined;
        this.images.clear();
        this.imageLoads.clear();
        this.failedImages.clear();
        this.sheets.clear();
        this.canvas.width = 0;
        this.canvas.height = 0;
        this.ringCacheCanvas.width = 0;
        this.ringCacheCanvas.height = 0;
    }
}
