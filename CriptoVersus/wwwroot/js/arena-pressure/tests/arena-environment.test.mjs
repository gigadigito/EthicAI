import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
    ArenaEnvironmentRenderer,
    buildCrowdSlots,
    computeFlagColumnWave,
    createArenaEnvironmentFrame,
    CROWD_EXPRESSION_FRAMES,
    DEFAULT_ARENA_ENVIRONMENT_CONFIG,
    evaluateArenaEnvironment,
    evaluateStandRailY,
    FEAR_GREED_PROFILES,
    MEME_ARENA_ASSET_KEYS,
    MEME_ARENA_PALETTE,
    normalizeArenaEnvironmentConfig,
    resolveFearGreedMood,
    resolveSidePressureBand
} from '../../dist/arena-pressure/arena-environment.js';
import { TeamLogoRenderer } from '../../dist/arena-pressure/logos.js';

function createEnvSceneMock(options = {}) {
    const existingTextures = new Set(options.existingTextures ?? [
        MEME_ARENA_ASSET_KEYS.bg,
        MEME_ARENA_ASSET_KEYS.bgSoft,
        MEME_ARENA_ASSET_KEYS.crowdAtlas,
        MEME_ARENA_ASSET_KEYS.flagCloth
    ]);
    const images = [];
    const graphics = [];
    const removedTextures = [];
    const loadedRequests = [];
    const addedFrames = [];
    const loadListeners = new Map();

    const makeCanvasTex = (key, width, height) => {
        const calls = [];
        const ctx = {
            clearRect: (...a) => calls.push(['clearRect', ...a]),
            fillRect: (...a) => calls.push(['fillRect', ...a]),
            drawImage: (...a) => calls.push(['drawImage', ...a]),
            fillText: (...a) => calls.push(['fillText', ...a]),
            strokeText: (...a) => calls.push(['strokeText', ...a]),
            beginPath: () => {},
            arc: () => {},
            fill: () => {},
            stroke: () => {},
            save: () => {},
            restore: () => {},
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            globalAlpha: 1,
            font: '',
            textAlign: '',
            textBaseline: ''
        };
        return {
            key,
            width,
            height,
            calls,
            refreshed: 0,
            getContext: () => ctx,
            refresh() { this.refreshed++; }
        };
    };

    const scene = {
        textures: {
            exists: key => existingTextures.has(key),
            get(key) {
                return {
                    add(frame, source, x, y, w, h) {
                        addedFrames.push({ key, frame, source, x, y, w, h });
                    },
                    getSourceImage() {
                        return { width: 64, height: 64 };
                    }
                };
            },
            createCanvas(key, w, h) {
                existingTextures.add(key);
                return makeCanvasTex(key, w, h);
            },
            remove(key) {
                existingTextures.delete(key);
                removedTextures.push(key);
            }
        },
        add: {
            image(x, y, key, frame) {
                const img = {
                    x,
                    y,
                    key,
                    frame: { name: frame ?? '__BASE' },
                    depth: 0,
                    alpha: 1,
                    visible: true,
                    scaleX: 1,
                    scaleY: 1,
                    rotation: 0,
                    flipX: false,
                    destroyed: false,
                    setDisplaySize(w, h) { this.displayWidth = w; this.displayHeight = h; return this; },
                    setOrigin() { return this; },
                    setDepth(d) { this.depth = d; return this; },
                    setVisible(v) { this.visible = v; return this; },
                    setAlpha(a) { this.alpha = a; return this; },
                    setScale(sx, sy) { this.scaleX = sx; this.scaleY = sy ?? sx; return this; },
                    setFlipX(f) { this.flipX = f; return this; },
                    setPosition(nx, ny) { this.x = nx; this.y = ny; return this; },
                    setRotation(r) { this.rotation = r; return this; },
                    setFrame(f) { this.frame = { name: f }; return this; },
                    setTint(t) { this.tint = t; return this; },
                    destroy() { this.destroyed = true; }
                };
                images.push(img);
                return img;
            },
            graphics() {
                const g = {
                    depth: 0,
                    visible: true,
                    destroyed: false,
                    clears: 0,
                    drawCalls: 0,
                    setDepth(d) { this.depth = d; return this; },
                    setVisible(v) { this.visible = v; return this; },
                    clear() { this.clears++; return this; },
                    fillStyle() { return this; },
                    fillTriangle() { this.drawCalls++; return this; },
                    fillEllipse() { this.drawCalls++; return this; },
                    fillRect() { this.drawCalls++; return this; },
                    fillCircle() { this.drawCalls++; return this; },
                    fillPoints() { this.drawCalls++; return this; },
                    lineStyle() { return this; },
                    strokePoints() { this.drawCalls++; return this; },
                    destroy() { this.destroyed = true; }
                };
                graphics.push(g);
                return g;
            }
        },
        load: {
            isLoading: () => false,
            image(key, url) { loadedRequests.push({ key, url }); },
            start() {},
            once(ev, fn) { loadListeners.set(ev, fn); },
            on(ev, fn) { loadListeners.set(ev, fn); },
            off(ev) { loadListeners.delete(ev); }
        }
    };

    const classicBg = scene.add.image(480, 270, 'arena-bg').setDepth(0);
    return { scene, classicBg, existingTextures, images, graphics, removedTextures, loadedRequests, addedFrames };
}

test('resolveFearGreedMood maps numeric/string inputs cleanly and defaults missing to neutral', () => {
    assert.equal(resolveFearGreedMood(undefined), 'neutral');
    assert.equal(resolveFearGreedMood(null), 'neutral');
    assert.equal(resolveFearGreedMood(''), 'neutral');
    assert.equal(resolveFearGreedMood('InsufficientData'), 'neutral');
    assert.equal(resolveFearGreedMood(12), 'extreme-fear');
    assert.equal(resolveFearGreedMood(34), 'fear');
    assert.equal(resolveFearGreedMood(50), 'neutral');
    assert.equal(resolveFearGreedMood(68), 'greed');
    assert.equal(resolveFearGreedMood(88), 'extreme-greed');
    assert.equal(resolveFearGreedMood('ExtremeFear'), 'extreme-fear');
    assert.equal(resolveFearGreedMood('Medo Extremo'), 'extreme-fear');
    assert.equal(resolveFearGreedMood('Ganância Extrema'), 'extreme-greed');
});

test('normalizeArenaEnvironmentConfig clamps ranges and defaults feature flag to disabled/classic', () => {
    const def = normalizeArenaEnvironmentConfig();
    assert.equal(def.enabled, false);
    assert.equal(def.theme, 'classic');

    const clamped = normalizeArenaEnvironmentConfig({
        enabled: true,
        crowdMotionIntensity: 9,
        crowdDensity: -3,
        flagMotionIntensity: 5,
        lightingIntensity: -1,
        blurLevel: 4,
        effectsIntensity: 7,
        fearGreedMood: 'greed'
    });
    assert.equal(clamped.enabled, true);
    assert.equal(clamped.theme, 'meme-arena');
    assert.equal(clamped.crowdMotionIntensity, 2);
    assert.equal(clamped.crowdDensity, 0);
    assert.equal(clamped.flagMotionIntensity, 2);
    assert.equal(clamped.lightingIntensity, 0);
    assert.equal(clamped.blurLevel, 1);
    assert.equal(clamped.effectsIntensity, 2);
    assert.equal(clamped.fearGreedMood, 'greed');
});

test('buildCrowdSlots matches real stand perspective taper, downward rail slope, and avoids wheel/HUD', () => {
    const a = buildCrowdSlots(20261208);
    const b = buildCrowdSlots(20261208);
    assert.deepEqual(a, b);
    assert.equal(a.length, 36);

    assert.ok(evaluateStandRailY(0) < evaluateStandRailY(0.5));
    assert.ok(evaluateStandRailY(0.5) < evaluateStandRailY(1));

    const leftFront = a.filter(s => s.side === 'left' && s.tier === 1);
    const leftSecond = a.filter(s => s.side === 'left' && s.tier === 0);
    assert.equal(leftFront.length, 10);
    assert.equal(leftSecond.length, 8);

    // Outer edge seats are closer (larger scale, higher Y position along perspective slope) than inner seats
    assert.ok(leftFront[0].baseScale > leftFront[leftFront.length - 1].baseScale);
    assert.ok(leftFront[0].y < leftFront[leftFront.length - 1].y);
    assert.ok(leftFront[0].baseScale > leftSecond[0].baseScale);
    assert.ok(leftFront[0].y > leftSecond[0].y);

    for (const slot of a) {
        assert.ok(slot.y >= 176 && slot.y <= 246, `seat y=${slot.y} outside stands`);
        if (slot.side === 'left') {
            assert.ok(slot.x >= 24 && slot.x <= 262, `left x=${slot.x} overlaps wheel`);
        } else {
            assert.ok(slot.x >= 698 && slot.x <= 936, `right x=${slot.x} overlaps wheel`);
        }
    }
});

test('evaluateArenaEnvironment is strictly deterministic across seek/rewind and keeps frozen 50/50 alive', () => {
    const slots = buildCrowdSlots(20261120);
    const cfg = normalizeArenaEnvironmentConfig({ enabled: true, theme: 'meme-arena', fearGreedMood: 'neutral' });
    const scratch = createArenaEnvironmentFrame(slots.length);

    const f1 = evaluateArenaEnvironment(6.25, 50, 50, false, null, cfg, slots, 20261120, false);
    evaluateArenaEnvironment(42.5, 88, 12, true, 'left', cfg, slots, 20261120, false, scratch);
    evaluateArenaEnvironment(6.25, 50, 50, false, null, cfg, slots, 20261120, false, scratch);
    assert.deepEqual(scratch, f1);

    // Frozen 50/50 still animates between timestamps and fans do not move identically in lockstep
    const f2 = evaluateArenaEnvironment(7.45, 50, 50, false, null, cfg, slots, 20261120, false);
    assert.notEqual(f1.fans[0].offsetY, f2.fans[0].offsetY);
    assert.notEqual(f1.fans[0].offsetY, f1.fans[1].offsetY);
});

test('pressure states and official match outcomes drive independent left/right reactions without pressure inference', () => {
    assert.equal(resolveSidePressureBand(50), 'balanced');
    assert.equal(resolveSidePressureBand(65), 'advantage');
    assert.equal(resolveSidePressureBand(80), 'dominant');
    assert.equal(resolveSidePressureBand(92), 'extreme');

    const slots = buildCrowdSlots(42);
    const cfg = normalizeArenaEnvironmentConfig({ enabled: true, theme: 'meme-arena' });

    // Dominant left live match: left crowd energetic, right subdued, no victory confetti yet
    const liveDominant = evaluateArenaEnvironment(5.0, 82, 18, false, null, cfg, slots, 42, false);
    assert.equal(liveDominant.left.band, 'dominant');
    assert.ok(liveDominant.left.energy > liveDominant.right.energy);
    assert.ok(liveDominant.confetti.every(c => !c.active));

    const liveExtreme = evaluateArenaEnvironment(5.0, 92, 8, false, null, cfg, slots, 42, false);
    assert.equal(liveExtreme.left.band, 'extreme');

    // Official right victory overrides instantaneous 82/18 pressure
    const rightOfficialWin = evaluateArenaEnvironment(5.0, 82, 18, true, 'right', cfg, slots, 42, false);
    assert.ok(rightOfficialWin.right.energy > rightOfficialWin.left.energy);
    assert.ok(rightOfficialWin.confetti.some(c => c.active && c.x > 500));
});

test('all 5 Fear & Greed profiles alter atmosphere while preserving lime-green left and petrol-blue right palette', () => {
    const slots = buildCrowdSlots(99);
    assert.equal(MEME_ARENA_PALETTE.leftLime, 0x84cc16);
    assert.equal(MEME_ARENA_PALETTE.rightPetrol, 0x0d9488);

    const energies = {};
    for (const mood of Object.keys(FEAR_GREED_PROFILES)) {
        const cfg = normalizeArenaEnvironmentConfig({ enabled: true, theme: 'meme-arena', fearGreedMood: mood });
        const frame = evaluateArenaEnvironment(1.5, 50, 50, false, null, cfg, slots, 99, false);
        energies[mood] = frame.left.energy;
        assert.equal(frame.mood, mood);
    }

    assert.ok(energies['extreme-fear'] < energies['fear']);
    assert.ok(energies['fear'] < energies['neutral']);
    assert.ok(energies['neutral'] < energies['greed']);
    assert.ok(energies['greed'] < energies['extreme-greed']);
});

test('computeFlagColumnWave produces continuous bounded displacement and fold shading', () => {
    const a = computeFlagColumnWave(0.25, 1.0, 1.0, 0);
    const b = computeFlagColumnWave(0.75, 1.5, 1.0, 0);
    assert.ok(Number.isFinite(a.dy) && Math.abs(a.dy) <= 15);
    assert.ok(a.shade >= 0.72 && a.shade <= 1.24);
    assert.notEqual(a.dy, b.dy);
});

test('ArenaEnvironmentRenderer stays behind hero depths, supports classic toggle, logo fallback, and clean disposal', () => {
    const m = createEnvSceneMock();
    const renderer = new ArenaEnvironmentRenderer(
        m.scene,
        m.classicBg,
        'BTC/USDT',
        'NOICON',
        20261208,
        false,
        { enabled: true, theme: 'meme-arena', crowdDensity: 0.5 }
    );

    assert.equal(m.addedFrames.length, 8);
    assert.equal(m.classicBg.visible, false);
    assert.ok(m.images.filter(i => i !== m.classicBg).every(i => i.depth >= 0.2 && i.depth <= 4.8));
    assert.ok(m.graphics.every(g => g.depth >= 0.2 && g.depth <= 4.8));

    // Flags sit in open upper fascia below top HUD (y>=78) and above the crowd (y<152)
    const flagImgs = m.images.filter(i => i.key === 'meme-flag-left' || i.key === 'meme-flag-right');
    assert.equal(flagImgs.length, 2);
    for (const f of flagImgs) {
        assert.ok(f.y > 72 && f.y + f.displayHeight < 160, `flag y=${f.y} overlaps HUD or crowd`);
    }

    // Only BTC should trigger a team-logo fetch; NOICON stays on text fallback
    assert.deepEqual(m.loadedRequests.map(r => r.key), ['meme-flag-coin-BTC']);

    renderer.update(1000, 72, 28, false, null);
    const status = renderer.getStatus();
    assert.equal(status.activeTheme, 'meme-arena');
    assert.equal(status.crowdSpritesActive, 18); // 0.5 density of 36 seats

    // Toggle back to classic hides meme layers and restores classicBg
    renderer.setConfig({ enabled: false, theme: 'classic' });
    assert.equal(m.classicBg.visible, true);
    assert.equal(renderer.getStatus().activeTheme, 'classic');

    renderer.destroy();
    assert.ok(m.removedTextures.includes('meme-flag-left'));
    assert.ok(m.removedTextures.includes('meme-flag-right'));
});

test('ArenaEnvironmentRenderer degrades gracefully when illustrated assets are absent without throwing', () => {
    const m = createEnvSceneMock({ existingTextures: [MEME_ARENA_ASSET_KEYS.flagCloth] });
    const renderer = new ArenaEnvironmentRenderer(
        m.scene,
        m.classicBg,
        'BTC',
        'ETH',
        20261208,
        false,
        { enabled: true, theme: 'meme-arena' }
    );

    // Classic backdrop remains visible when meme-arena-bg is absent; flags/lighting/fx still operate safely
    assert.equal(m.classicBg.visible, true);
    renderer.update(500, 50, 50, false, null);
    const status = renderer.getStatus();
    assert.equal(status.bgReady, false);
    assert.equal(status.crowdReady, false);
    assert.equal(status.flagClothReady, true);
    assert.equal(status.crowdSpritesActive, 0);
    renderer.destroy();
});

test('crowd expression mapping matches 8-sprite atlas across balanced, victory, and defeat with variety', () => {
    assert.deepEqual(CROWD_EXPRESSION_FRAMES, {
        cheer: 0,
        cool: 1,
        scared: 2,
        disappointed: 3,
        euphoric: 4,
        angry: 5,
        popcorn: 6,
        champion: 7
    });

    const slots = buildCrowdSlots(20261120);
    const cfg = normalizeArenaEnvironmentConfig({ enabled: true, theme: 'meme-arena', crowdDensity: 1.0 });

    // Balanced 50/50 uses cheerful, sunglasses, and 3D popcorn spectators with variety
    const balanced = evaluateArenaEnvironment(3.5, 50, 50, false, null, cfg, slots, 20261120, false);
    const balancedFrames = new Set(balanced.fans.map(f => f.spriteFrame));
    assert.ok(balancedFrames.size >= 2);
    for (const frameId of balancedFrames) {
        assert.ok([0, 1, 6].includes(frameId), `Unexpected balanced frame ${frameId}`);
    }

    // Official victory uses crowned champion (7) and euphoric (4) on winner, disappointed/angry/scared on loser
    const finishedLeft = evaluateArenaEnvironment(8.0, 78, 22, true, 'left', cfg, slots, 20261120, false);
    const winnerFrames = new Set(finishedLeft.fans.slice(0, 18).map(f => f.spriteFrame));
    const loserFrames = new Set(finishedLeft.fans.slice(18, 36).map(f => f.spriteFrame));
    assert.ok(winnerFrames.has(7) && winnerFrames.has(4), 'Expected crowned champion and euphoric fans on winner');
    assert.ok(loserFrames.has(3) && loserFrames.has(5), 'Expected disappointed and angry fans on loser');
});

test('compiled 20261208g runtime bundle exists alongside 20261208c..f rollback revisions', () => {
    assert.equal(DEFAULT_ARENA_ENVIRONMENT_CONFIG.blurLevel, 0.28);

    const envBundle = new URL('../../dist/arena-pressure/arena-environment.20261208g.js', import.meta.url);
    const engineBundleG = new URL('../../dist/arena-pressure/engine.20261208g.js', import.meta.url);
    const engineBundleF = new URL('../../dist/arena-pressure/engine.20261208f.js', import.meta.url);
    const engineBundleE = new URL('../../dist/arena-pressure/engine.20261208e.js', import.meta.url);
    const engineBundleD = new URL('../../dist/arena-pressure/engine.20261208d.js', import.meta.url);
    const engineBundleC = new URL('../../dist/arena-pressure/engine.20261208c.js', import.meta.url);

    assert.ok(existsSync(envBundle), 'Missing arena-environment.20261208g.js');
    assert.ok(existsSync(engineBundleG), 'Missing engine.20261208g.js');
    assert.ok(existsSync(engineBundleF), 'Missing rollback engine.20261208f.js');
    assert.ok(existsSync(engineBundleE), 'Missing rollback engine.20261208e.js');
    assert.ok(existsSync(engineBundleD), 'Missing rollback engine.20261208d.js');
    assert.ok(existsSync(engineBundleC), 'Missing rollback engine.20261208c.js');

    const engineSource = readFileSync(engineBundleG, 'utf8');
    assert.ok(engineSource.includes('./arena-environment.20261208g.js'));

    const envBundleH = new URL('../../dist/arena-pressure/arena-environment.20261208h.js', import.meta.url);
    const engineBundleH = new URL('../../dist/arena-pressure/engine.20261208h.js', import.meta.url);
    assert.ok(existsSync(envBundleH), 'Missing arena-environment.20261208h.js');
    assert.ok(existsSync(engineBundleH), 'Missing engine.20261208h.js');
    const engineSourceH = readFileSync(engineBundleH, 'utf8');
    assert.ok(engineSourceH.includes('./arena-environment.20261208h.js'));
});

test('TeamLogoRenderer.setVisible hides and restores floating side badges cleanly for Dynamic Meme Arena', () => {
    const graphicsObjs = [];
    const textObjs = [];
    const scene = {
        textures: { exists: () => false, remove() {} },
        add: {
            graphics() {
                const g = {
                    visible: true,
                    setDepth() { return this; },
                    setVisible(v) { this.visible = v; return this; },
                    setPosition() { return this; },
                    clear() { return this; },
                    fillStyle() { return this; },
                    fillCircle() { return this; },
                    lineStyle() { return this; },
                    strokeCircle() { return this; },
                    destroy() {}
                };
                graphicsObjs.push(g);
                return g;
            },
            text(_x, _y, content) {
                const t = {
                    content,
                    visible: true,
                    setOrigin() { return this; },
                    setDepth() { return this; },
                    setVisible(v) { this.visible = v; return this; },
                    setPosition() { return this; },
                    destroy() {}
                };
                textObjs.push(t);
                return t;
            }
        },
        load: { once() {}, on() {}, off() {}, image() {}, start() {} }
    };

    const logos = new TeamLogoRenderer(scene, 'BTC', 'ETH');
    assert.ok(graphicsObjs.every(g => g.visible === true));
    assert.ok(textObjs.every(t => t.visible === true));

    logos.setVisible(false);
    assert.ok(graphicsObjs.every(g => g.visible === false));
    assert.ok(textObjs.every(t => t.visible === false));

    // Symbol change while hidden keeps new fallback badges hidden
    logos.setSymbols('DOGE', 'PEPE');
    assert.ok(textObjs.every(t => t.visible === false));

    // Restoring classic theme brings badges back
    logos.setVisible(true);
    assert.ok(graphicsObjs.every(g => g.visible === true));
    assert.ok(textObjs.filter(t => t.content === 'DOGE' || t.content === 'PEPE').every(t => t.visible === true));
    logos.destroy();
});

test('installed meme-arena WebP assets include all 4 files and stay well below the 500 KB budget', () => {
    const assetDir = new URL('../../../games/arena-pressure/assets/meme-arena/', import.meta.url);
    const bgUrl = new URL('meme-arena-bg.webp', assetDir);
    const bgSoftUrl = new URL('meme-arena-bg-soft.webp', assetDir);
    const crowdUrl = new URL('meme-crowd-atlas.webp', assetDir);
    const clothUrl = new URL('meme-flag-cloth.webp', assetDir);

    assert.ok(existsSync(bgUrl), 'Missing meme-arena-bg.webp');
    assert.ok(existsSync(bgSoftUrl), 'Missing meme-arena-bg-soft.webp');
    assert.ok(existsSync(crowdUrl), 'Missing meme-crowd-atlas.webp');
    assert.ok(existsSync(clothUrl), 'Missing meme-flag-cloth.webp');

    const totalBytes = statSync(bgUrl).size + statSync(bgSoftUrl).size + statSync(crowdUrl).size + statSync(clothUrl).size;
    assert.ok(totalBytes > 0 && totalBytes <= 500 * 1024, `Unexpected asset byte total: ${totalBytes}`);
});
