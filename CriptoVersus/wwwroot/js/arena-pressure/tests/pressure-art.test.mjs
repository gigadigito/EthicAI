import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { PressureArt } from '../../dist/arena-pressure/pressure-art.js';
import { PressureVisualStateMachine } from '../../dist/arena-pressure/pressure-visual.js';
import { transformGripPoint } from '../../dist/arena-pressure/micro-motion.js';

function harness(available = true) {
    const images = [];
    const killed = [];
    const tweens = [];
    const frames = [];
    let visible = true;
    const scene = {
        textures: { exists: () => available, get(key) { return { add(frame, source, x, y, width, height) { frames.push({ key, frame, x, y, width, height }); } }; } },
        add: { image(x, y, key, frame) {
            const image = { x, y, key, frame, texture: { key }, destroyed: false,
                setOrigin() { return this; }, setDisplaySize(width, height) { this.displayWidth = width; this.displayHeight = height; return this; },
                setFlipX(value) { this.flipX = value; return this; },
                setDepth() { return this; }, setAlpha() { return this; },
                destroy() { this.destroyed = true; } };
            images.push(image);
            return image;
        } },
        tweens: { add(config) { tweens.push(config); }, killTweensOf(image) { killed.push(image); } }
    };
    const candles = { setCharactersVisible(value) { visible = value; } };
    return { scene, candles, images, frames, killed, tweens, get visible() { return visible; } };
}

test('group art replaces animated characters and transitions without blank frames', () => {
    const h = harness();
    const art = new PressureArt(h.scene, h.candles, false, 50);
    assert.equal(h.visible, false);
    assert.equal(h.images.length, 6);
    assert.ok(h.images.every(image => image.flipX && image.displayWidth > 100 && image.displayHeight > 205));
    assert.equal(h.frames.length, 42);
    for (const key of new Set(h.frames.map(frame => frame.key))) {
        const sections = h.frames.filter(frame => frame.key === key);
        assert.equal(sections.length, 3);
        assert.equal(sections[0].x, 0);
        assert.equal(sections[0].width + sections[1].width + sections[2].width, 1200);
        assert.equal(sections[2].x + sections[2].width, 1200);
    }
    assert.deepEqual(art.getRopeGripPoints('buy').map(point => Math.round(point.x)), [106, 155, 204]);
    assert.deepEqual(art.getRopeGripPoints('sell').map(point => Math.round(point.x)), [854, 805, 756]);
    assert.equal(Math.round(art.getRopeGripPoints('buy')[0].y), 350);
    art.update(400, 80, 20);
    assert.equal(h.images.length, 12);
    assert.equal(h.images[6].key, 'buy_state_3_dominant');
    assert.equal(h.images[9].key, 'sell_state_3_struggling');
    assert.ok(h.images.every(image => image.flipX));
    assert.equal(h.images[0].destroyed, false);
    art.update(800, 95, 5);
    assert.equal(h.images[12].key, 'buy_state_4_extreme');
    assert.equal(h.images[15].key, 'sell_state_4_collapsed');
    art.destroy();
    assert.ok(h.images.every(image => image.destroyed));
    assert.ok(h.killed.length >= 18);
});

test('missing optional texture retains original animated characters', () => {
    const h = harness(false);
    const art = new PressureArt(h.scene, h.candles, false, 50);
    art.update(400, 95, 5);
    assert.equal(h.visible, true);
    assert.equal(h.images.length, 0);
    art.destroy();
});

test('all fourteen pressure states face their opponent at the enlarged size', () => {
    const seen = new Set();
    for (const left of [50, 65, 80, 95, 35, 20, 5]) {
        const h = harness();
        const art = new PressureArt(h.scene, h.candles, true, left);
        assert.equal(art.getRopeGripPoints('buy').length, 3);
        assert.equal(art.getRopeGripPoints('sell').length, 3);
        for (const image of h.images) {
            seen.add(image.key);
            assert.equal(image.flipX, true, image.key);
            if (image.key === 'buy_state_2_pressed') {
                assert.equal(image.frame, '__BASE');
                assert.equal(image.displayWidth, 335);
                assert.deepEqual(art.getRopeGripPoints('buy').map(point => point.x), [79, 165, 249]);
            } else if (image.key.endsWith('_collapsed')) {
                assert.match(image.frame, /^member-[0-2]$/);
                assert.equal(image.displayHeight, 181.25);
            } else {
                assert.match(image.frame, /^member-[0-2]$/);
                assert.ok(image.displayHeight > 205);
            }
        }
        art.destroy();
    }
    assert.equal(seen.size, 14);
});

test('versioned runtime includes pressure modules across rollback and current revisions', () => {
    for (const module of ['pressure-art', 'pressure-visual']) {
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208a.js`, import.meta.url)));
    }
    for (const module of ['micro-motion', 'pressure-art', 'pressure-visual', 'rope', 'engine']) {
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208b.js`, import.meta.url)));
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208c.js`, import.meta.url)));
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208d.js`, import.meta.url)));
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208e.js`, import.meta.url)));
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208f.js`, import.meta.url)));
        assert.ok(existsSync(new URL(`../../dist/arena-pressure/${module}.20261208g.js`, import.meta.url)));
    }
});

test('PressureVisualStateMachine.reset and PressureArt.snapToPressure seek instantly without dwell or tweening', () => {
    const machine = new PressureVisualStateMachine(50, 50, 0, 300, 2);
    // Normal update inside dwell window stays balanced
    const held = machine.update(80, 20, 100);
    assert.equal(held.buy, 'buy_state_1_balanced');
    // Reset bypasses dwell and hysteresis immediately
    const snapped = machine.reset(80, 20, 10000);
    assert.equal(snapped.buy, 'buy_state_3_dominant');
    assert.equal(snapped.sell, 'sell_state_3_struggling');

    const h = harness();
    const art = new PressureArt(h.scene, h.candles, false, 50);
    const tweensBeforeSnap = h.tweens.length;
    art.snapToPressure(92, 8, 20000);
    assert.equal(art.state.buy, 'buy_state_4_extreme');
    assert.equal(art.state.sell, 'sell_state_4_collapsed');
    assert.equal(h.tweens.length, tweensBeforeSnap, 'snapToPressure must swap sprites without crossfade tweens');
    assert.ok(h.images.slice(0, 6).every(img => img.destroyed), 'previous balanced sprites must be destroyed immediately');
    art.destroy();
});

test('PressureArt keeps active sprites visible while deferred textures load progressively', () => {
    const loaded = new Set(['buy_state_1_balanced', 'sell_state_1_balanced']);
    const images = [];
    const frames = [];
    let visible = true;
    const scene = {
        textures: {
            exists: key => loaded.has(key),
            get: key => ({ add(frame, source, x, y, width, height) { frames.push({ key, frame, x, y, width, height }); } })
        },
        add: {
            image(x, y, key, frame) {
                const image = {
                    x, y, key, frame, texture: { key }, destroyed: false,
                    setOrigin() { return this; },
                    setDisplaySize(width, height) { this.displayWidth = width; this.displayHeight = height; return this; },
                    setFlipX(value) { this.flipX = value; return this; },
                    setDepth() { return this; },
                    setAlpha() { return this; },
                    destroy() { this.destroyed = true; }
                };
                images.push(image);
                return image;
            }
        },
        tweens: { add() {}, killTweensOf() {} }
    };
    const candles = { setCharactersVisible(value) { visible = value; } };

    const art = new PressureArt(scene, candles, true, 50);
    assert.equal(visible, false);
    assert.equal(images.length, 6);
    assert.equal(frames.length, 6);

    // Transition requested before deferred textures arrive keeps balanced sprites visible without blanks.
    art.update(400, 80, 20);
    assert.equal(images.length, 6);
    assert.ok(images.every(img => !img.destroyed));

    // When deferred textures finish loading, pending transitions apply immediately.
    loaded.add('buy_state_3_dominant');
    art.notifyTextureLoaded('buy_state_3_dominant');
    assert.equal(images.length, 9);
    assert.equal(images[6].key, 'buy_state_3_dominant');

    loaded.add('sell_state_3_struggling');
    art.notifyTextureLoaded('sell_state_3_struggling');
    assert.equal(images.length, 12);
    assert.equal(images[9].key, 'sell_state_3_struggling');
    art.destroy();
});

test('PressureArt ignores stale deferred textures after rapid BUY/SELL reversals', () => {
    const loaded = new Set(['buy_state_1_balanced', 'sell_state_1_balanced']);
    const images = [];
    const scene = {
        textures: {
            exists: key => loaded.has(key),
            get: () => ({ add() {} })
        },
        add: {
            image(x, y, key, frame) {
                const image = {
                    x, y, key, frame, texture: { key }, destroyed: false,
                    setOrigin() { return this; },
                    setDisplaySize(width, height) { this.displayWidth = width; this.displayHeight = height; return this; },
                    setFlipX(value) { this.flipX = value; return this; },
                    setDepth() { return this; },
                    setAlpha() { return this; },
                    destroy() { this.destroyed = true; }
                };
                images.push(image);
                return image;
            }
        },
        tweens: { add() {}, killTweensOf() {} }
    };
    const candles = { setCharactersVisible() {} };

    const art = new PressureArt(scene, candles, false, 50);
    assert.equal(images.length, 6);

    // Jump to extreme BUY (deferred), then quickly reverse to extreme SELL (deferred), then back to balanced (loaded).
    art.update(400, 95, 5);
    art.update(450, 5, 95);
    art.update(900, 50, 50);

    // Returning to already-active balanced must not create duplicate self-crossfade sprites.
    assert.equal(images.length, 6);

    // Late arrival of previously requested extreme textures must NOT overwrite the current balanced state.
    loaded.add('buy_state_4_extreme');
    art.notifyTextureLoaded('buy_state_4_extreme');
    loaded.add('buy_state_4_collapsed');
    art.notifyTextureLoaded('buy_state_4_collapsed');
    assert.equal(images.length, 6);

    // Now swing again to SELL extreme (pending sell_state_4_extreme) and deliver only the latest state.
    art.update(1300, 5, 95);
    // buy_state_4_collapsed is already loaded, so buy updates immediately (3 sprites); sell waits for sell_state_4_extreme.
    assert.equal(images.length, 9);
    assert.equal(images[6].key, 'buy_state_4_collapsed');
    loaded.add('sell_state_4_extreme');
    art.notifyTextureLoaded('sell_state_4_extreme');
    assert.equal(images.length, 12);
    assert.equal(images[9].key, 'sell_state_4_extreme');
    art.destroy();
});

test('PressureArt Layer-3 micro-motions keep grips locked, respond to calibration, and match snapToPressure deterministically', () => {
    const h = harness();
    const art = new PressureArt(h.scene, h.candles, false, 50, 20261120);

    art.update(1400, 50, 50);
    const buyGripsA = art.getRopeGripPoints('buy').map(p => ({ ...p }));
    const sellGripsA = art.getRopeGripPoints('sell').map(p => ({ ...p }));
    const buyImgX = h.images[0].x;
    const buyImgY = h.images[0].y;

    art.update(2900, 50, 50);
    const buyGripsB = art.getRopeGripPoints('buy').map(p => ({ ...p }));
    assert.notDeepEqual(buyGripsA, buyGripsB);
    assert.ok(h.images[0].x !== buyImgX || h.images[0].y !== buyImgY);

    // Determinism: snapping back to t=1400 reproduces the exact same grip points & sprite transforms.
    art.snapToPressure(50, 50, 1400);
    assert.deepEqual(art.getRopeGripPoints('buy'), buyGripsA);
    assert.deepEqual(art.getRopeGripPoints('sell'), sellGripsA);
    assert.equal(h.images[0].x, buyImgX);
    assert.equal(h.images[0].y, buyImgY);

    // Disabling micro-motion via calibration restores exact rest grip points.
    art.setMicroMotionConfig({ enabled: false });
    assert.deepEqual(art.getRopeGripPoints('buy').map(p => Math.round(p.x)), [106, 155, 204]);
    assert.deepEqual(art.getRopeGripPoints('sell').map(p => Math.round(p.x)), [854, 805, 756]);
    assert.equal(Math.round(art.getRopeGripPoints('buy')[0].y), 350);

    // Re-enabling and checking intact buy_state_2_pressed sprite keeps all 3 hand grips locked to its affine transform.
    art.setMicroMotionConfig({ enabled: true });
    art.snapToPressure(37, 63, 3500);
    const intactImg = h.images.find(img => img.key === 'buy_state_2_pressed' && !img.destroyed);
    assert.ok(intactImg);
    const intactGrips = art.getRopeGripPoints('buy');
    assert.equal(intactGrips.length, 3);
    const expectedMid = { x: 0, y: 0 };
    transformGripPoint(
        143,
        434,
        165 - 143,
        -69,
        {
            offsetX: intactImg.x - 143,
            offsetY: intactImg.y - 434,
            rotation: intactImg.rotation,
            scaleX: intactImg.displayWidth / 335,
            scaleY: intactImg.displayHeight / (335 * 528 / 1200)
        },
        expectedMid
    );
    assert.ok(Math.abs(intactGrips[1].x - expectedMid.x) < 1e-6);
    assert.ok(Math.abs(intactGrips[1].y - expectedMid.y) < 1e-6);

    art.destroy();
});

test('extreme BUY and SELL states both expose 3 finite grip points across 0..100 pressure and transitions', () => {
    const h = harness();
    const art = new PressureArt(h.scene, h.candles, true, 50);

    const pressurePairs = [
        [0, 100],
        [1, 99],
        [5, 95],
        [10, 90],
        [50, 50],
        [90, 10],
        [95, 5],
        [99, 1],
        [100, 0]
    ];

    for (let i = 0; i < pressurePairs.length; i++) {
        const [left, right] = pressurePairs[i];
        art.snapToPressure(left, right, 1000 + i * 250);

        const buyGrips = art.getRopeGripPoints('buy');
        const sellGrips = art.getRopeGripPoints('sell');

        assert.equal(buyGrips?.length, 3, `Expected 3 BUY grip points at ${left}/${right}`);
        assert.equal(sellGrips?.length, 3, `Expected 3 SELL grip points at ${left}/${right}`);
        assert.ok(buyGrips.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), `Invalid BUY grip at ${left}/${right}`);
        assert.ok(sellGrips.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), `Invalid SELL grip at ${left}/${right}`);
    }

    // Continuous transition updates into and out of extreme SELL (0/100) keep valid grips during tweening
    art.snapToPressure(50, 50, 5000);
    for (let t = 5050; t <= 5800; t += 75) {
        art.update(t, 0, 100);
        const buyGrips = art.getRopeGripPoints('buy');
        const sellGrips = art.getRopeGripPoints('sell');
        assert.equal(buyGrips?.length, 3);
        assert.equal(sellGrips?.length, 3);
        assert.ok(sellGrips.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
    }
    for (let t = 5875; t <= 6600; t += 75) {
        art.update(t, 100, 0);
        const buyGrips = art.getRopeGripPoints('buy');
        const sellGrips = art.getRopeGripPoints('sell');
        assert.equal(buyGrips?.length, 3);
        assert.equal(sellGrips?.length, 3);
        assert.ok(buyGrips.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
    }

    art.destroy();
});
