import test from 'node:test';
import assert from 'node:assert/strict';
import {
    WheelMechanism,
    buildFullRingCoverage,
    crownColorForPressure,
    hubAngleForPressure,
    hubColorForPressure,
    preloadWheelPack,
    stepWheelMechanicalTension,
    wheelWobbleAngleDegrees
} from '../../dist/arena-pressure/wheel.js';

test('full ring coverage assigns every sector to one of the two colors', () => {
    for (const [left, right] of [[0, 100], [37, 63], [50, 50], [65, 35], [100, 0]]) {
        const coverage = buildFullRingCoverage(left, right);
        assert.equal(coverage.length, 18);
        assert.ok(coverage.every(segment => segment.orangePortion + segment.cyanPortion > 0.999999));
        assert.ok(coverage.every(segment => segment.orangePortion + segment.cyanPortion <= 1.000001));
        assert.ok(Math.abs(coverage.reduce((sum, segment) => sum + segment.orangePortion, 0) - left / 100 * 18) < 1e-9);
        assert.ok(Math.abs(coverage.reduce((sum, segment) => sum + segment.cyanPortion, 0) - right / 100 * 18) < 1e-9);
    }
});

test('full ring clips a fractional boundary without leaving a dark sector', () => {
    const coverage = buildFullRingCoverage(37, 63);
    const partial = coverage.filter(segment => segment.orangePortion > 0 && segment.orangePortion < 1);
    assert.equal(partial.length, 1);
    assert.ok(Math.abs(partial[0].orangePortion - 0.66) < 1e-9);
    assert.ok(Math.abs(partial[0].cyanPortion - 0.34) < 1e-9);
});

test('hub angle and color follow the real pressure difference', () => {
    assert.equal(hubAngleForPressure(50), 0);
    assert.equal(hubAngleForPressure(65), -9);
    assert.equal(hubAngleForPressure(35), 9);
    assert.equal(hubAngleForPressure(0), 30);
    assert.equal(hubAngleForPressure(100), -30);
    assert.equal(hubColorForPressure(65), 'orange');
    assert.equal(hubColorForPressure(35), 'cyan');
    assert.equal(hubColorForPressure(50), 'neutral');
    assert.equal(crownColorForPressure(65), 0xff9100);
    assert.equal(crownColorForPressure(35), 0x18d8d2);
    assert.equal(crownColorForPressure(50), 0xfdc62e);
});

test('wheel wobble stays independent and bounded by the sprite atlas', () => {
    const samples = Array.from({ length: 180 }, (_, index) =>
        wheelWobbleAngleDegrees(index / 30, 80));
    assert.ok(samples.some(value => value < 0), 'dominant right pressure may still answer left');
    assert.ok(samples.some(value => value > 0), 'the wheel must oscillate in both directions');
    assert.ok(samples.every(value => Math.abs(value) <= 6));
    assert.ok(Math.abs(wheelWobbleAngleDegrees(3, 80, true)) < Math.abs(wheelWobbleAngleDegrees(3, 80)));
});

test('mechanical tension freezes while replay is paused', () => {
    let state = { clock: 0, offsetX: 0, offsetY: 0, angle: 0 };
    for (let i = 0; i < 120; i++) {
        state = stepWheelMechanicalTension(state, 65, 16.6);
    }
    assert.ok(state.offsetX < 0);
    assert.ok(Math.abs(state.offsetY) < 0.5);
    assert.ok(Math.abs(state.angle) < 0.04);
    assert.deepEqual(stepWheelMechanicalTension(state, 35, 64, false), state);
});

test('WheelMechanism.syncToPressure preloads target hub frame and continues mechanical clock cleanly', async () => {
    const prevDocument = globalThis.document;
    const prevImage = globalThis.Image;
    const prevFetch = globalThis.fetch;

    const requestedImages = [];
    let refreshed = 0;
    const mockCtx = {
        imageSmoothingEnabled: false,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage() {}
    };
    globalThis.document = {
        createElement() {
            return { width: 0, height: 0, getContext: () => mockCtx };
        }
    };
    globalThis.Image = class FakeImage {
        constructor() { this.onload = null; this.onerror = null; }
        set src(value) {
            requestedImages.push(value);
            queueMicrotask(() => this.onload?.());
        }
    };
    const segments = Array.from({ length: 18 }, (_, index) => ({
        index,
        orange: `lights/segments/left/s${index}.png`,
        cyan: `lights/segments/right/s${index}.png`
    }));
    const spriteEntries = {
        'base/suporte_fixo.png': { x: 0, y: 0, width: 100, height: 100 },
        'base/cordas_extremidades.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'hub/frames/neutral/angulo_+00.png': { x: 0, y: 0, width: 100, height: 100 },
        'hub/frames/orange/angulo_-15.png': { x: 0, y: 0, width: 100, height: 100 },
        'hub/frames/cyan/angulo_+12.png': { x: 0, y: 0, width: 100, height: 100 }
    };
    for (let angle = -6; angle <= 6; angle++) {
        const name = `${angle >= 0 ? '+' : '-'}${String(Math.abs(angle)).padStart(2, '0')}`;
        spriteEntries[`wheel/wobble/inclinacao_${name}.png`] = { x: 0, y: 0, width: 100, height: 100 };
    }
    for (const seg of segments) {
        spriteEntries[seg.orange] = { x: 0, y: 0, width: 100, height: 100 };
        spriteEntries[seg.cyan] = { x: 0, y: 0, width: 100, height: 100 };
    }
    globalThis.fetch = async () => ({
        ok: true,
        async json() {
            return {
                source_size: [1254, 1254],
                center_pivot_px: [626, 599],
                sprites: spriteEntries,
                full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments }
            };
        }
    });

    const scene = {
        sys: {
            textures: {
                addCanvas() { return { refresh() { refreshed += 1; } }; },
                remove() {}
            }
        },
        add: {
            image() {
                return { setDisplaySize() { return this; }, setDepth() { return this; }, destroy() {} };
            }
        }
    };

    try {
        const wheel = new WheelMechanism(scene);
        await wheel.ready;

        await wheel.syncToPressure(75, 20);
        assert.ok(requestedImages.some(url => url.endsWith('hub/frames/orange/angulo_-15.png')));
        assert.equal(wheel.mechanicalState.clock, 20);
        assert.equal(wheel.currentHubAngle, -15);
        assert.equal(wheel.hubColor, 'orange');
        assert.ok(Math.abs(wheel.currentRingOrangeShare - 0.75) < 1e-9);
        assert.ok(refreshed >= 2);

        await wheel.syncToPressure(30, 50);
        assert.ok(requestedImages.some(url => url.endsWith('hub/frames/cyan/angulo_+12.png')));
        assert.equal(wheel.mechanicalState.clock, 50);
        assert.equal(wheel.currentHubAngle, 12);
        assert.equal(wheel.hubColor, 'cyan');
        assert.ok(Math.abs(wheel.currentRingOrangeShare - 0.30) < 1e-9);
        wheel.destroy();
    } finally {
        globalThis.document = prevDocument;
        globalThis.Image = prevImage;
        globalThis.fetch = prevFetch;
    }
});

test('WheelMechanism optimized_v3 loads 3 WebP sheets once with zero runtime requests and rotates hub/wobble smoothly', async () => {
    const prevDocument = globalThis.document;
    const prevImage = globalThis.Image;
    const prevFetch = globalThis.fetch;

    const requestedImages = [];
    let refreshed = 0;
    let rotations = [];
    const drawnRegions = [];
    const mockCtx = {
        imageSmoothingEnabled: false,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate(rad) { rotations.push(rad); },
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage(_sheet, sx, sy) { drawnRegions.push({ sx, sy }); }
    };
    globalThis.document = {
        createElement() {
            return { width: 0, height: 0, getContext: () => mockCtx };
        }
    };
    globalThis.Image = class FakeImage {
        constructor() { this.onload = null; this.onerror = null; }
        decode() { return Promise.resolve(); }
        set src(value) {
            requestedImages.push(value);
            queueMicrotask(() => this.onload?.());
        }
    };

    const segments = Array.from({ length: 18 }, (_, index) => ({
        index,
        orange: `lights/fullring/glass_${index}_orange.png`,
        cyan: `lights/fullring/glass_${index}_cyan.png`
    }));
    const frames = {
        'base/suporte_fixo.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'base/cordas_extremidades.png': { sheet: 'parts', sx: 777, sy: 777, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/left_raios_internos.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/right_raios_internos.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/left_suporte.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/right_suporte.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'wheel/shell': { sheet: 'shell', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/neutral': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/orange': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/cyan': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 }
    };
    for (const seg of segments) {
        frames[seg.orange] = { sheet: 'fullring', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 };
        frames[seg.cyan] = { sheet: 'fullring', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 };
    }
    globalThis.fetch = async () => ({
        ok: true,
        async json() {
            return {
                source_size: [1254, 1254],
                center_pivot_px: [626, 599],
                full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments },
                optimized_v3: {
                    version: 'test-v3',
                    wheel_pivot: [626, 599],
                    sheets: {
                        shell: 'opt/wheel-shell.aaaaaaaa.webp',
                        parts: 'opt/wheel-parts-atlas.bbbbbbbb.webp',
                        fullring: 'opt/fullring-atlas.cccccccc.webp'
                    },
                    frames
                }
            };
        }
    });

    const scene = {
        sys: {
            textures: {
                addCanvas() { return { refresh() { refreshed += 1; } }; },
                remove() {}
            }
        },
        add: {
            image() {
                return { setDisplaySize() { return this; }, setDepth() { return this; }, destroy() {} };
            }
        }
    };

    try {
        const wheel = new WheelMechanism(scene, 480, 277, 410, '/games/arena-pressure/sprites/', false, 0.65);
        await wheel.ready;
        assert.equal(requestedImages.length, 3, 'optimized_v3 must load only the 3 WebP sheets');
        assert.equal(refreshed, 1, 'initial batch must paint exactly once without partial-load flicker');
        assert.equal(
            drawnRegions.some(r => r.sx === 777 && r.sy === 777),
            false,
            'wheel must not paint pre-baked cordas_extremidades rope stub'
        );

        rotations = [];
        await wheel.syncToPressure(80, 10);
        assert.equal(requestedImages.length, 3, 'syncToPressure must trigger zero additional network requests');
        assert.equal(wheel.hubColor, 'orange');
        assert.equal(wheel.currentHubAngle, -18);
        assert.ok(rotations.some(rad => Math.abs(rad - (-18 * Math.PI / 180)) < 1e-6));

        await wheel.syncToPressure(20, 20);
        assert.equal(requestedImages.length, 3, 'switching to cyan must trigger zero additional network requests');
        assert.equal(wheel.hubColor, 'cyan');
        assert.equal(wheel.currentHubAngle, 18);
        wheel.destroy();
    } finally {
        globalThis.document = prevDocument;
        globalThis.Image = prevImage;
        globalThis.fetch = prevFetch;
    }
});

test('WheelMechanism falls back to legacy manifest.json and PNGs when an optimized WebP sheet fails', async () => {
    const prevDocument = globalThis.document;
    const prevImage = globalThis.Image;
    const prevFetch = globalThis.fetch;

    const fetchedUrls = [];
    const requestedImages = [];
    let drawCalls = 0;
    let refreshed = 0;
    const mockCtx = {
        imageSmoothingEnabled: false,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage() { drawCalls += 1; }
    };
    globalThis.document = {
        createElement() {
            return { width: 0, height: 0, getContext: () => mockCtx };
        }
    };
    globalThis.Image = class FakeImage {
        constructor() { this.onload = null; this.onerror = null; }
        decode() { return Promise.resolve(); }
        set src(value) {
            requestedImages.push(value);
            if (value.endsWith('.webp')) {
                queueMicrotask(() => this.onerror?.());
            } else {
                queueMicrotask(() => this.onload?.());
            }
        }
    };

    const segments = Array.from({ length: 18 }, (_, index) => ({
        index,
        orange: `lights/fullring/glass_${index}_orange.png`,
        cyan: `lights/fullring/glass_${index}_cyan.png`
    }));
    const legacySprites = {
        'base/suporte_fixo.png': { x: 0, y: 0, width: 100, height: 100 },
        'base/cordas_extremidades.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'hub/frames/neutral/angulo_+00.png': { x: 0, y: 0, width: 100, height: 100 }
    };
    for (let angle = -6; angle <= 6; angle++) {
        const name = `${angle >= 0 ? '+' : '-'}${String(Math.abs(angle)).padStart(2, '0')}`;
        legacySprites[`wheel/wobble/inclinacao_${name}.png`] = { x: 0, y: 0, width: 100, height: 100 };
    }
    for (const seg of segments) {
        legacySprites[seg.orange] = { x: 0, y: 0, width: 100, height: 100 };
        legacySprites[seg.cyan] = { x: 0, y: 0, width: 100, height: 100 };
    }

    globalThis.fetch = async (url) => {
        fetchedUrls.push(String(url));
        if (String(url).includes('opt/manifest.v3.json')) {
            return {
                ok: true,
                async json() {
                    return {
                        source_size: [1254, 1254],
                        center_pivot_px: [626, 599],
                        full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments },
                        optimized_v3: {
                            version: 'v3-fail-test',
                            wheel_pivot: [626, 599],
                            sheets: {
                                shell: 'opt/wheel-shell.aaaaaaaa.webp',
                                parts: 'opt/wheel-parts-atlas.bbbbbbbb.webp',
                                fullring: 'opt/fullring-atlas.cccccccc.webp'
                            },
                            frames: {}
                        }
                    };
                }
            };
        }
        return {
            ok: true,
            async json() {
                return {
                    source_size: [1254, 1254],
                    center_pivot_px: [626, 599],
                    sprites: legacySprites,
                    full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments }
                };
            }
        };
    };

    const scene = {
        sys: {
            textures: {
                addCanvas() { return { refresh() { refreshed += 1; } }; },
                remove() {}
            }
        },
        add: {
            image() {
                return { setDisplaySize() { return this; }, setDepth() { return this; }, destroy() {} };
            }
        }
    };

    try {
        const wheel = new WheelMechanism(scene, 480, 277, 410, '/games/arena-pressure/sprites/', false, 0.65);
        await wheel.ready;
        assert.ok(fetchedUrls.some(u => u.endsWith('opt/manifest.v3.json')));
        assert.ok(fetchedUrls.some(u => u.endsWith('/manifest.json')), 'must fetch legacy manifest.json containing sprites table');
        assert.ok(requestedImages.some(u => u.endsWith('base/suporte_fixo.png')), 'must fall back to legacy PNGs');
        assert.ok(drawCalls > 10, 'legacy fallback must actually paint sprites rather than a blank canvas');
        assert.equal(refreshed, 1);
        wheel.destroy();
    } finally {
        globalThis.document = prevDocument;
        globalThis.Image = prevImage;
        globalThis.fetch = prevFetch;
    }
});

test('preloadWheelPack and WheelMechanism do not deadlock when document.hidden is true and Image.decode() never resolves', async () => {
    const prevDocument = globalThis.document;
    const prevImage = globalThis.Image;
    const prevFetch = globalThis.fetch;

    let decodeCalled = 0;
    let refreshed = 0;
    const mockCtx = {
        imageSmoothingEnabled: false,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage() {}
    };
    globalThis.document = {
        hidden: true,
        createElement() {
            return { width: 0, height: 0, getContext: () => mockCtx };
        }
    };
    globalThis.Image = class HiddenTabImage {
        constructor() { this.onload = null; this.onerror = null; }
        decode() {
            decodeCalled += 1;
            return new Promise(() => {}); // Never resolves on hidden Chromium tab
        }
        set src(_value) {
            queueMicrotask(() => this.onload?.());
        }
    };

    const segments = Array.from({ length: 18 }, (_, index) => ({
        index,
        orange: `lights/fullring/glass_${index}_orange.png`,
        cyan: `lights/fullring/glass_${index}_cyan.png`
    }));
    const frames = {
        'base/suporte_fixo.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/left_raios_internos.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/right_raios_internos.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/left_suporte.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'lights/special/right_suporte.png': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'wheel/shell': { sheet: 'shell', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/neutral': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/orange': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 },
        'hub/cyan': { sheet: 'parts', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 }
    };
    for (const seg of segments) {
        frames[seg.orange] = { sheet: 'fullring', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 };
        frames[seg.cyan] = { sheet: 'fullring', sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 };
    }
    globalThis.fetch = async () => ({
        ok: true,
        async json() {
            return {
                source_size: [1254, 1254],
                center_pivot_px: [626, 599],
                full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments },
                optimized_v3: {
                    version: 'hidden-tab-v3',
                    wheel_pivot: [626, 599],
                    sheets: {
                        shell: 'opt/wheel-shell.aaaaaaaa.webp',
                        parts: 'opt/wheel-parts-atlas.bbbbbbbb.webp',
                        fullring: 'opt/fullring-atlas.cccccccc.webp'
                    },
                    frames
                }
            };
        }
    });

    const scene = {
        sys: {
            textures: {
                addCanvas() { return { refresh() { refreshed += 1; } }; },
                remove() {}
            }
        },
        add: {
            image() {
                return { setDisplaySize() { return this; }, setDepth() { return this; }, destroy() {} };
            }
        }
    };

    try {
        const preloaded = preloadWheelPack('/games/arena-pressure/sprites/');
        const wheel = new WheelMechanism(scene, 480, 277, 410, '/games/arena-pressure/sprites/', false, 0.5, undefined, preloaded);
        await wheel.ready;
        assert.equal(decodeCalled, 0, 'must skip Image.decode() while document.hidden is true');
        assert.equal(refreshed, 1);
        wheel.destroy();
    } finally {
        globalThis.document = prevDocument;
        globalThis.Image = prevImage;
        globalThis.fetch = prevFetch;
    }
});

test('WheelMechanism falls back directly to legacy manifest without re-fetching failed WebP sheets after preloadWheelPack', async () => {
    const prevDocument = globalThis.document;
    const prevImage = globalThis.Image;
    const prevFetch = globalThis.fetch;

    const fetchedUrls = [];
    const requestedImages = [];
    const mockCtx = {
        imageSmoothingEnabled: false,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage() {}
    };
    globalThis.document = {
        hidden: false,
        createElement() {
            return { width: 0, height: 0, getContext: () => mockCtx };
        }
    };
    globalThis.Image = class FallbackImage {
        constructor() { this.onload = null; this.onerror = null; }
        decode() { return Promise.resolve(); }
        set src(value) {
            requestedImages.push(value);
            if (value.endsWith('.webp')) {
                queueMicrotask(() => this.onerror?.());
            } else {
                queueMicrotask(() => this.onload?.());
            }
        }
    };

    const segments = Array.from({ length: 18 }, (_, index) => ({
        index,
        orange: `lights/fullring/glass_${index}_orange.png`,
        cyan: `lights/fullring/glass_${index}_cyan.png`
    }));
    const legacySprites = {
        'base/suporte_fixo.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_raios_internos.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/left_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'lights/special/right_suporte.png': { x: 0, y: 0, width: 100, height: 100 },
        'hub/frames/neutral/angulo_+00.png': { x: 0, y: 0, width: 100, height: 100 }
    };
    for (let angle = -6; angle <= 6; angle++) {
        const name = `${angle >= 0 ? '+' : '-'}${String(Math.abs(angle)).padStart(2, '0')}`;
        legacySprites[`wheel/wobble/inclinacao_${name}.png`] = { x: 0, y: 0, width: 100, height: 100 };
    }
    for (const seg of segments) {
        legacySprites[seg.orange] = { x: 0, y: 0, width: 100, height: 100 };
        legacySprites[seg.cyan] = { x: 0, y: 0, width: 100, height: 100 };
    }

    globalThis.fetch = async url => {
        fetchedUrls.push(String(url));
        if (String(url).includes('manifest.v3.json')) {
            return {
                ok: true,
                async json() {
                    return {
                        source_size: [1254, 1254],
                        center_pivot_px: [626, 599],
                        full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments },
                        optimized_v3: {
                            version: 'v3-no-double-fetch',
                            wheel_pivot: [626, 599],
                            sheets: {
                                shell: 'opt/wheel-shell.aaaaaaaa.webp',
                                parts: 'opt/wheel-parts-atlas.bbbbbbbb.webp',
                                fullring: 'opt/fullring-atlas.cccccccc.webp'
                            },
                            frames: {}
                        }
                    };
                }
            };
        }
        return {
            ok: true,
            async json() {
                return {
                    source_size: [1254, 1254],
                    center_pivot_px: [626, 599],
                    sprites: legacySprites,
                    full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments }
                };
            }
        };
    };

    const scene = {
        sys: {
            textures: {
                addCanvas() { return { refresh() {} }; },
                remove() {}
            }
        },
        add: {
            image() {
                return { setDisplaySize() { return this; }, setDepth() { return this; }, destroy() {} };
            }
        }
    };

    try {
        const preloaded = preloadWheelPack('/games/arena-pressure/sprites/');
        const wheel = new WheelMechanism(scene, 480, 277, 410, '/games/arena-pressure/sprites/', false, 0.65, undefined, preloaded);
        await wheel.ready;
        assert.equal(fetchedUrls.filter(u => u.includes('manifest.v3.json')).length, 1, 'must not re-fetch opt/manifest.v3.json');
        assert.equal(requestedImages.filter(u => u.endsWith('.webp')).length, 3, 'must not re-fetch failed WebP sheets a second time');
        assert.ok(fetchedUrls.some(u => u.endsWith('/manifest.json')), 'must fall back to legacy manifest.json');
        wheel.destroy();
    } finally {
        globalThis.document = prevDocument;
        globalThis.Image = prevImage;
        globalThis.fetch = prevFetch;
    }
});

test('resizing the wheel texture updates the image origin without moving its logical anchors', () => {
    const width = 1254;
    const size = 410;
    const canvas = { width, height: width };
    const sprite = {
        frameWidth: width,
        width,
        displayOriginX: width / 2,
        setSizeToFrame() {
            this.width = this.frameWidth;
            return this;
        },
        updateDisplayOrigin() {
            this.displayOriginX = this.width / 2;
        },
        setDisplaySize(displayWidth) {
            this.scaleX = displayWidth / this.frameWidth;
        }
    };
    const wheel = Object.assign(Object.create(WheelMechanism.prototype), {
        canvas,
        canvasScale: 1,
        context: {},
        ringCacheCanvas: {},
        ringCacheContext: {},
        texture: {
            setSize(nextWidth, nextHeight) {
                canvas.width = nextWidth;
                canvas.height = nextHeight;
                sprite.frameWidth = nextWidth;
            }
        },
        sprite,
        x: 480,
        y: 277,
        size,
        render() {}
    });
    const anchors = [wheel.getLeftAnchor(), wheel.getRightAnchor()];

    for (const scale of [0.5, 0.75, 1, 0.5, 1]) {
        wheel.setCanvasScale(scale);
        assert.equal(sprite.displayOriginX / sprite.frameWidth, 0.5);
        assert.equal(sprite.scaleX * sprite.frameWidth, size);
        assert.deepEqual([wheel.getLeftAnchor(), wheel.getRightAnchor()], anchors);
    }
});
