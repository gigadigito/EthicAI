import test from 'node:test';
import assert from 'node:assert/strict';
import {
    paintBraidedRopeTexture,
    ROPE_DISPLAY_HEIGHT,
    ROPE_FRAME_COUNT,
    ROPE_FRAME_WIDTH,
    ROPE_TEX_HEIGHT,
    ROPE_TEX_WIDTH,
    ROPE_TILE_PERIOD,
    RopeRenderer,
    sampleRopeSpan
} from '../../dist/arena-pressure/rope.js';

test('paintBraidedRopeTexture is deterministic, wraps seamlessly, and produces scalloped braided shading', () => {
    const a = new Uint8ClampedArray(ROPE_TEX_WIDTH * ROPE_TEX_HEIGHT * 4);
    const b = new Uint8ClampedArray(ROPE_TEX_WIDTH * ROPE_TEX_HEIGHT * 4);
    paintBraidedRopeTexture(a, ROPE_TEX_WIDTH, ROPE_TEX_HEIGHT, ROPE_TILE_PERIOD);
    paintBraidedRopeTexture(b, ROPE_TEX_WIDTH, ROPE_TEX_HEIGHT, ROPE_TILE_PERIOD);
    assert.deepEqual(a, b);

    // Margin columns [ROPE_TILE_PERIOD, ROPE_TEX_WIDTH) must wrap byte-for-byte from [0, ROPE_FRAME_WIDTH).
    const wrapCols = ROPE_TEX_WIDTH - ROPE_TILE_PERIOD;
    assert.equal(wrapCols, ROPE_FRAME_WIDTH);
    for (let y = 0; y < ROPE_TEX_HEIGHT; y++) {
        for (let dx = 0; dx < wrapCols; dx++) {
            const src = (y * ROPE_TEX_WIDTH + dx) * 4;
            const dst = (y * ROPE_TEX_WIDTH + ROPE_TILE_PERIOD + dx) * 4;
            assert.equal(a[dst], a[src]);
            assert.equal(a[dst + 1], a[src + 1]);
            assert.equal(a[dst + 2], a[src + 2]);
            assert.equal(a[dst + 3], a[src + 3]);
        }
    }

    // Center row is fully opaque with warm golden-hemp contrast; outer rows are transparent.
    const midY = Math.floor(ROPE_TEX_HEIGHT / 2);
    let minLum = 255;
    let maxLum = 0;
    for (let x = 0; x < ROPE_TILE_PERIOD; x++) {
        const idx = (midY * ROPE_TEX_WIDTH + x) * 4;
        assert.equal(a[idx + 3], 255);
        const lum = a[idx] * 0.3 + a[idx + 1] * 0.6 + a[idx + 2] * 0.1;
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
    }
    assert.ok(maxLum - minLum > 55, `Expected crisp braided highlight/crevice contrast, got ${maxLum - minLum}`);
    assert.equal(a[3], 0);
    assert.equal(a[((ROPE_TEX_HEIGHT - 1) * ROPE_TEX_WIDTH) * 4 + 3], 0);
});

test('sampleRopeSpan pins endpoints cleanly under sag, vibration, and surge harmonics', () => {
    const p1 = { x: 106, y: 350 };
    const p2 = { x: 298, y: 279 };
    const out = [];
    const length = sampleRopeSpan(p1, p2, 3.2, 1.5, 0.85, 0.9, 10, out);
    assert.equal(out[0].x, p1.x);
    assert.equal(out[0].y, p1.y);
    assert.equal(out[10].x, p2.x);
    assert.equal(out[10].y, p2.y);
    assert.ok(length >= Math.hypot(p2.x - p1.x, p2.y - p1.y));
});

function createRopeHarness() {
    const prevDocument = globalThis.document;
    let putImageCalls = 0;
    const addedTextures = new Map();
    const removedTextures = [];
    const graphicsObjects = [];
    const images = [];

    globalThis.document = {
        createElement(tag) {
            assert.equal(tag, 'canvas');
            return {
                width: 0,
                height: 0,
                getContext() {
                    return {
                        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                        putImageData: () => { putImageCalls += 1; }
                    };
                }
            };
        }
    };

    const scene = {
        sys: {
            textures: {
                addCanvas(key, canvas) {
                    const frames = new Map();
                    const tex = {
                        key,
                        canvas,
                        frames,
                        add(name, source, x, y, width, height) {
                            frames.set(name, { x, y, width, height });
                        }
                    };
                    addedTextures.set(key, tex);
                    return tex;
                },
                remove(key) {
                    removedTextures.push(key);
                    addedTextures.delete(key);
                }
            }
        },
        add: {
            graphics() {
                const g = {
                    depth: 0,
                    destroyed: false,
                    calls: [],
                    setDepth(d) { this.depth = d; return this; },
                    clear() { this.calls.push('clear'); return this; },
                    fillStyle() { return this; },
                    fillCircle() { this.calls.push('fillCircle'); return this; },
                    lineStyle() { return this; },
                    strokeCircle() { this.calls.push('strokeCircle'); return this; },
                    beginPath() { return this; },
                    moveTo() { return this; },
                    lineTo() { return this; },
                    strokePath() { return this; },
                    destroy() { this.destroyed = true; }
                };
                graphicsObjects.push(g);
                return g;
            },
            image(x, y, key, frame) {
                const img = {
                    x, y, key, frame,
                    visible: true,
                    rotation: 0,
                    depth: 0,
                    displayWidth: 0,
                    displayHeight: 0,
                    destroyed: false,
                    setOrigin() { return this; },
                    setDepth(d) { this.depth = d; return this; },
                    setVisible(v) { this.visible = v; return this; },
                    setFrame(f) { this.frame = f; return this; },
                    setPosition(nx, ny) { this.x = nx; this.y = ny; return this; },
                    setRotation(r) { this.rotation = r; return this; },
                    setDisplaySize(w, h) { this.displayWidth = w; this.displayHeight = h; return this; },
                    destroy() { this.destroyed = true; }
                };
                images.push(img);
                return img;
            }
        }
    };

    return {
        scene,
        images,
        graphicsObjects,
        addedTextures,
        removedTextures,
        getPutImageCalls: () => putImageCalls,
        restore: () => { globalThis.document = prevDocument; }
    };
}

test('RopeRenderer creates one shared braided texture, renders upright segments, hides empty sides, and disposes cleanly', () => {
    const h = createRopeHarness();
    try {
        const rope = new RopeRenderer(h.scene, 9);
        assert.equal(h.getPutImageCalls(), 1);
        assert.equal(h.addedTextures.size, 1);
        const tex = [...h.addedTextures.values()][0];
        assert.equal(tex.frames.size, ROPE_FRAME_COUNT);

        const leftAnchor = { x: 298, y: 279 };
        const rightAnchor = { x: 662, y: 279 };
        const leftHands = [{ x: 106, y: 350 }, { x: 155, y: 350 }, { x: 204, y: 350 }];
        const rightHands = [{ x: 854, y: 350 }, { x: 805, y: 350 }, { x: 756, y: 350 }];

        rope.render(1200, leftAnchor, rightAnchor, leftHands, rightHands, 50, 50, {
            leftTensionBoost: 0.4,
            rightTensionBoost: 0.4,
            leftVibrationScale: 1.0,
            rightVibrationScale: 1.0,
            leftImpulseWave: 0.25,
            rightImpulseWave: 0.15,
            tensionMultiplier: 1.0
        });

        const visibleBoth = h.images.filter(img => img.visible);
        assert.ok(visibleBoth.length >= 20);
        // Every segment stays upright (rotation in (-PI/2, PI/2)) so top highlights match on BUY and SELL.
        assert.ok(visibleBoth.every(img => Math.abs(img.rotation) < Math.PI / 2));
        assert.ok(visibleBoth.every(img => img.displayHeight === ROPE_DISPLAY_HEIGHT));

        // When SELL reaches collapsed extreme (empty grips), pooled right-side segments are hidden cleanly.
        rope.render(1400, leftAnchor, rightAnchor, leftHands, [], 95, 5);
        const visibleLeftOnly = h.images.filter(img => img.visible);
        assert.ok(visibleLeftOnly.length < visibleBoth.length);
        assert.ok(visibleLeftOnly.length >= 10);

        rope.destroy();
        assert.ok(h.graphicsObjects.every(g => g.destroyed));
        assert.ok(h.images.every(img => img.destroyed));
        assert.equal(h.removedTextures.length, 1);
        assert.equal(h.addedTextures.size, 0);
    } finally {
        h.restore();
    }
});

test('RopeRenderer keeps both BUY and SELL braided rope segments visible and anchored at 0/100 and 100/0 extremes', () => {
    const h = createRopeHarness();
    try {
        const rope = new RopeRenderer(h.scene, 9);
        const wheelCenterX = 480;
        const leftAnchor = { x: 298, y: 279 };
        const rightAnchor = { x: 662, y: 279 };
        const leftHands = [{ x: 106, y: 350 }, { x: 155, y: 350 }, { x: 204, y: 350 }];
        const rightHands = [{ x: 841, y: 350 }, { x: 790, y: 350 }, { x: 740, y: 350 }];

        for (const [left, right] of [[0, 100], [100, 0]]) {
            rope.render(2000 + left, leftAnchor, rightAnchor, leftHands, rightHands, left, right);
            const visible = h.images.filter(img => img.visible);
            const leftSegments = visible.filter(img => img.x < wheelCenterX);
            const rightSegments = visible.filter(img => img.x > wheelCenterX);

            assert.ok(leftSegments.length >= 10, `Expected >= 10 visible left segments at ${left}/${right}`);
            assert.ok(rightSegments.length >= 10, `Expected >= 10 visible right segments at ${left}/${right}`);
            assert.ok(rightSegments.some(img => img.x > 640 && img.x <= rightHands[0].x));
            assert.ok(leftSegments.some(img => img.x < 320 && img.x >= leftHands[0].x));
        }

        rope.destroy();
    } finally {
        h.restore();
    }
});
