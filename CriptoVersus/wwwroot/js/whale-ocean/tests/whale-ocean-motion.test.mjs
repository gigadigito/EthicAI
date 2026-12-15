import assert from "node:assert/strict";
import test from "node:test";
import {
    SWIM_PERSONALITY_PROFILES,
    computeDepthWeaveOffset,
    computeOrganicVerticalSample,
    computeSchoolingCohesionOffsetPx,
    computeSwimPitchAngle,
    easeTransitSpeedMultiplier,
    individualSpeedVariance,
    swimProfileForCategory
} from "../../dist/whale-ocean/whale-ocean-motion.js";

test("all five categories define distinct swimming personality profiles", () => {
    const categories = ["small", "medium", "large", "shark", "whale"];
    for (const category of categories) {
        const profile = swimProfileForCategory(category);
        assert.equal(profile.category, category);
        assert.ok(profile.speedVarianceMin > 0 && profile.speedVarianceMax >= profile.speedVarianceMin);
        assert.ok(profile.surgeAmplitude > 0 && profile.surgeCycles > 0);
        assert.ok(profile.maxPitchRadians > 0 && profile.maxPitchRadians < 0.4);
    }
    assert.ok(SWIM_PERSONALITY_PROFILES.small.surgeCycles > SWIM_PERSONALITY_PROFILES.whale.surgeCycles);
    assert.ok(SWIM_PERSONALITY_PROFILES.small.oscillationSpeedRad > SWIM_PERSONALITY_PROFILES.whale.oscillationSpeedRad);
    assert.equal(SWIM_PERSONALITY_PROFILES.small.schoolingCohesion, true);
    assert.equal(SWIM_PERSONALITY_PROFILES.whale.schoolingCohesion, false);
});

test("speed easing stays strictly positive and varies smoothly across transit", () => {
    for (const category of ["small", "medium", "large", "shark", "whale"]) {
        const profile = swimProfileForCategory(category);
        for (const quality of ["Low", "Medium", "High"]) {
            const samples = [];
            for (let p = 0; p <= 1.0001; p += 0.05) {
                const factor = easeTransitSpeedMultiplier(p, profile, 1.2, 0.4, quality);
                assert.ok(Number.isFinite(factor));
                assert.ok(factor >= 0.45 && factor <= 1.45, `${category}/${quality} factor ${factor} out of bounds`);
                samples.push(factor);
            }
            assert.ok(samples[0] < 1.0, `${category} enters gently`);
            assert.ok(individualSpeedVariance(0.1, profile) < individualSpeedVariance(0.9, profile));
        }
    }
});

test("vertical swim motion and pitch angle remain bounded and mirror for SELL direction", () => {
    const profile = swimProfileForCategory("medium");
    const sample = computeOrganicVerticalSample(0.35, 4.2, 0.8, 0.65, 24, profile, "High", 3);
    assert.ok(Number.isFinite(sample.offsetPx));
    assert.ok(Number.isFinite(sample.slopePx));

    const pitchRight = computeSwimPitchAngle(-18, 1, profile, "High");
    const pitchLeft = computeSwimPitchAngle(-18, -1, profile, "High");
    assert.ok(pitchRight > 0 && pitchRight <= profile.maxPitchRadians);
    assert.equal(pitchLeft, -pitchRight, "SELL swim mirrors pitch so upward swim keeps head tilted up");
    assert.equal(computeSwimPitchAngle(-18, 1, profile, "Low"), 0);
});

test("depth weave scales with quality and disables on Low", () => {
    const profile = swimProfileForCategory("whale");
    assert.equal(computeDepthWeaveOffset(0.4, 2.0, 1.1, 0.3, profile, "Low"), 0);
    const high = Math.abs(computeDepthWeaveOffset(0.4, 2.0, 1.1, 0.3, profile, "High"));
    const med = Math.abs(computeDepthWeaveOffset(0.4, 2.0, 1.1, 0.3, profile, "Medium"));
    assert.ok(high >= med);
    assert.ok(high <= profile.depthWeaveWorld + 1e-9);
});

test("schooling cohesion activates only for 2+ small fish", () => {
    assert.equal(computeSchoolingCohesionOffsetPx(0, 1, 0.5, 0.2, 3.0), 0);
    const first = computeSchoolingCohesionOffsetPx(0, 4, 0.5, 0.2, 3.0);
    const last = computeSchoolingCohesionOffsetPx(3, 4, 1.5, 0.2, 3.0);
    assert.notEqual(first, last);
    assert.ok(Number.isFinite(first) && Number.isFinite(last));
});
