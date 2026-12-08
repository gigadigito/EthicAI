import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createArenaMicroMotionFrame,
    DEFAULT_MICRO_MOTION_CONFIG,
    deriveMicroMotionSeed,
    evaluateArenaMicroMotion,
    interpolateMicroMotionProfile,
    MICRO_MOTION_PROFILES,
    normalizeMicroMotionConfig,
    transformGripPoint
} from '../../dist/arena-pressure/micro-motion.js';

test('evaluateArenaMicroMotion is strictly deterministic for identical inputs and seek timestamps', () => {
    const seed = deriveMicroMotionSeed('BTC/USDT', 'ETH/USDT', 20261120);
    const cfg = normalizeMicroMotionConfig();
    const a = evaluateArenaMicroMotion(4.321, 50, 50, seed, cfg, false);
    const b = evaluateArenaMicroMotion(4.321, 50, 50, seed, cfg, false);
    assert.deepEqual(a, b);

    // Simulating a forward jump and seeking back to 4.321s reuses the same pre-allocated frame cleanly.
    const scratch = createArenaMicroMotionFrame();
    evaluateArenaMicroMotion(19.8, 82, 18, seed, cfg, false, scratch);
    evaluateArenaMicroMotion(4.321, 50, 50, seed, cfg, false, scratch);
    assert.deepEqual(scratch, a);
});

test('characters remain continuously active with frozen 50/50 pressure and BUY/SELL stay independent', () => {
    const seed = deriveMicroMotionSeed('LSK', 'BMT', 20261120);
    const cfg = normalizeMicroMotionConfig();
    const t1 = evaluateArenaMicroMotion(1.2, 50, 50, seed, cfg, false);
    const t2 = evaluateArenaMicroMotion(2.7, 50, 50, seed, cfg, false);
    const t3 = evaluateArenaMicroMotion(4.1, 50, 50, seed, cfg, false);

    assert.notDeepEqual(t1.buy.members, t2.buy.members);
    assert.notDeepEqual(t2.buy.members, t3.buy.members);
    assert.notDeepEqual(t1.sell.members, t2.sell.members);

    // At 50/50, BUY and SELL do not mirror identically due to distinct seeds and 1.17x cadence.
    assert.ok(
        Math.abs(t1.buy.members[1].offsetX + t1.sell.members[1].offsetX) > 0.001
        || Math.abs(t1.buy.impulse - t1.sell.impulse) > 0.001
        || Math.abs(t1.buy.members[1].scaleY - t1.sell.members[1].scaleY) > 0.0001
    );
});

test('all 7 pressure profiles preserve distinct behavioral signatures', () => {
    assert.ok(MICRO_MOTION_PROFILES.collapsed.slowBreathWeight > MICRO_MOTION_PROFILES.extreme.slowBreathWeight);
    assert.ok(MICRO_MOTION_PROFILES.collapsed.breathY > MICRO_MOTION_PROFILES.balanced.breathY);
    assert.ok(MICRO_MOTION_PROFILES.collapsed.impulsePeriod > MICRO_MOTION_PROFILES.extreme.impulsePeriod);
    assert.ok(MICRO_MOTION_PROFILES.struggling.tremorAmpX > MICRO_MOTION_PROFILES.balanced.tremorAmpX);
    assert.ok(MICRO_MOTION_PROFILES.struggling.tremorAmpX > MICRO_MOTION_PROFILES.dominant.tremorAmpX);
    assert.ok(MICRO_MOTION_PROFILES.extreme.impulseAmpX > MICRO_MOTION_PROFILES.dominant.impulseAmpX);
    assert.ok(MICRO_MOTION_PROFILES.dominant.impulseAmpX > MICRO_MOTION_PROFILES.advantage.impulseAmpX);
    assert.ok(MICRO_MOTION_PROFILES.advantage.impulseAmpX > MICRO_MOTION_PROFILES.balanced.impulseAmpX);
    assert.equal(MICRO_MOTION_PROFILES.balanced.leanBias, 0);
});

test('pressure interpolation varies continuously within a sprite band and across state boundaries', () => {
    // Same visual state band (advantage: 55..70) still scales effort smoothly.
    const lowAdv = interpolateMicroMotionProfile(58);
    const highAdv = interpolateMicroMotionProfile(68);
    assert.ok(highAdv.impulseAmpX > lowAdv.impulseAmpX);
    assert.ok(highAdv.ropeTension > lowAdv.ropeTension);

    // Continuity across 55%, 70%, 85% boundaries (no sudden step jump).
    for (const boundary of [55, 70, 85]) {
        const before = interpolateMicroMotionProfile(boundary - 0.01);
        const after = interpolateMicroMotionProfile(boundary + 0.01);
        assert.ok(Math.abs(before.impulseAmpX - after.impulseAmpX) < 0.02, `boundary ${boundary}`);
        assert.ok(Math.abs(before.tremorAmpX - after.tremorAmpX) < 0.02, `boundary ${boundary}`);
        assert.ok(Math.abs(before.breathY - after.breathY) < 0.01, `boundary ${boundary}`);
    }
});

test('opponent impulses induce a delayed cosmetic reaction that obeys opponentReaction=0', () => {
    const seed = 987654;
    const withReaction = normalizeMicroMotionConfig({ opponentReaction: 1.0, tractionImpulses: 1.0 });
    const withoutReaction = normalizeMicroMotionConfig({ opponentReaction: 0, tractionImpulses: 1.0 });

    let foundReactionSample = false;
    for (let step = 1; step <= 60; step++) {
        const t = step * 0.1;
        const a = evaluateArenaMicroMotion(t, 20, 80, seed, withReaction, false);
        const b = evaluateArenaMicroMotion(t, 20, 80, seed, withoutReaction, false);
        if (a.buy.reaction > 0.05) {
            foundReactionSample = true;
            assert.equal(b.buy.reaction, 0);
            assert.notEqual(a.buy.members[1].offsetX, b.buy.members[1].offsetX);
            break;
        }
    }
    assert.ok(foundReactionSample, 'Expected at least one timestamp with measurable opponent reaction');
});

test('disabled, reducedMotion, and extreme calibration values remain safely clamped', () => {
    const disabled = normalizeMicroMotionConfig({ enabled: false });
    const offFrame = evaluateArenaMicroMotion(3.5, 92, 8, 12345, disabled, false);
    for (const side of [offFrame.buy, offFrame.sell]) {
        for (const m of [...side.members, side.intact]) {
            assert.equal(m.offsetX, 0);
            assert.equal(m.offsetY, 0);
            assert.equal(m.rotation, 0);
            assert.equal(m.scaleX, 1);
            assert.equal(m.scaleY, 1);
        }
    }
    assert.equal(offFrame.rope.tensionMultiplier, 0);

    const boosted = normalizeMicroMotionConfig({
        ...DEFAULT_MICRO_MOTION_CONFIG,
        globalIntensity: 2,
        breathing: 2,
        bodySway: 2,
        tremor: 2,
        tractionImpulses: 2,
        bodyDeform: 2,
        opponentReaction: 2
    });
    const full = evaluateArenaMicroMotion(5.25, 95, 5, 42, boosted, false);
    const reduced = evaluateArenaMicroMotion(5.25, 95, 5, 42, boosted, true);

    for (const m of [...full.buy.members, ...full.sell.members]) {
        assert.ok(m.offsetX >= -12 && m.offsetX <= 12);
        assert.ok(m.offsetY >= -6 && m.offsetY <= 6);
        assert.ok(m.rotation >= -0.075 && m.rotation <= 0.075);
        assert.ok(m.scaleX >= 0.93 && m.scaleX <= 1.07);
        assert.ok(m.scaleY >= 0.93 && m.scaleY <= 1.07);
    }
    assert.ok(full.buy.intact.offsetX >= -6 && full.buy.intact.offsetX <= 6);
    assert.ok(full.buy.intact.rotation >= -0.028 && full.buy.intact.rotation <= 0.028);

    const fullMag = full.buy.members.reduce((sum, m) => sum + Math.abs(m.offsetX) + Math.abs(m.rotation), 0);
    const reducedMag = reduced.buy.members.reduce((sum, m) => sum + Math.abs(m.offsetX) + Math.abs(m.rotation), 0);
    assert.ok(reducedMag < fullMag * 0.6);
});

test('transformGripPoint computes exact 2D affine hand position around foot pivot', () => {
    const out = { x: 0, y: 0 };
    const tx = { offsetX: 3.5, offsetY: -1.5, rotation: 0.05, scaleX: 1.02, scaleY: 0.97 };
    transformGripPoint(150, 434, 30, -84, tx, out);

    const sx = 30 * 1.02;
    const sy = -84 * 0.97;
    const expectedX = 150 + 3.5 + (sx * Math.cos(0.05) - sy * Math.sin(0.05));
    const expectedY = 434 - 1.5 + (sx * Math.sin(0.05) + sy * Math.cos(0.05));
    assert.ok(Math.abs(out.x - expectedX) < 1e-9);
    assert.ok(Math.abs(out.y - expectedY) < 1e-9);
});
