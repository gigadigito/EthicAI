import type { WhaleOceanSizeCategory } from "./whale-ocean-model.js";

export type WhaleOceanQuality = "Low" | "Medium" | "High";

export interface SwimPersonalityProfile {
    category: WhaleOceanSizeCategory;
    /** Base speed multiplier range around species swimSpeed. */
    speedVarianceMin: number;
    speedVarianceMax: number;
    /** Surge-and-glide amplitude (fraction of base speed). */
    surgeAmplitude: number;
    /** Number of tail-thrust surge cycles per full transit. */
    surgeCycles: number;
    /** Primary vertical wave amplitude as fraction of available band variation. */
    verticalAmplitudeFactor: number;
    /** Secondary gentle harmonic amplitude as fraction of available band variation. */
    secondaryAmplitudeFactor: number;
    /** Gentle parabolic arc depth over the transit as fraction of band variation. */
    arcAmplitudeFactor: number;
    /** Temporal oscillation speed (rad/sec) added to progress-based wave. */
    oscillationSpeedRad: number;
    /** Maximum visual body tilt (radians) during ascents/descents. */
    maxPitchRadians: number;
    /** Pitch responsiveness to vertical slope. */
    pitchSensitivity: number;
    /** Subtle Z-depth modulation amplitude in world units. */
    depthWeaveWorld: number;
    /** Whether small school members exhibit loose visual formation cohesion. */
    schoolingCohesion: boolean;
}

export const SWIM_PERSONALITY_PROFILES: Readonly<Record<WhaleOceanSizeCategory, SwimPersonalityProfile>> = {
    small: {
        category: "small",
        speedVarianceMin: 0.92,
        speedVarianceMax: 1.18,
        surgeAmplitude: 0.13,
        surgeCycles: 4.5,
        verticalAmplitudeFactor: 0.28,
        secondaryAmplitudeFactor: 0.08,
        arcAmplitudeFactor: 0.14,
        oscillationSpeedRad: 1.65,
        maxPitchRadians: 0.15,
        pitchSensitivity: 0.0022,
        depthWeaveWorld: 0.18,
        schoolingCohesion: true
    },
    medium: {
        category: "medium",
        speedVarianceMin: 0.90,
        speedVarianceMax: 1.12,
        surgeAmplitude: 0.085,
        surgeCycles: 3.2,
        verticalAmplitudeFactor: 0.24,
        secondaryAmplitudeFactor: 0.05,
        arcAmplitudeFactor: 0.16,
        oscillationSpeedRad: 1.15,
        maxPitchRadians: 0.11,
        pitchSensitivity: 0.0019,
        depthWeaveWorld: 0.24,
        schoolingCohesion: false
    },
    large: {
        category: "large",
        speedVarianceMin: 0.92,
        speedVarianceMax: 1.08,
        surgeAmplitude: 0.055,
        surgeCycles: 2.3,
        verticalAmplitudeFactor: 0.19,
        secondaryAmplitudeFactor: 0.03,
        arcAmplitudeFactor: 0.15,
        oscillationSpeedRad: 0.78,
        maxPitchRadians: 0.075,
        pitchSensitivity: 0.0015,
        depthWeaveWorld: 0.30,
        schoolingCohesion: false
    },
    shark: {
        category: "shark",
        speedVarianceMin: 0.94,
        speedVarianceMax: 1.06,
        surgeAmplitude: 0.045,
        surgeCycles: 2.0,
        verticalAmplitudeFactor: 0.14,
        secondaryAmplitudeFactor: 0.02,
        arcAmplitudeFactor: 0.12,
        oscillationSpeedRad: 0.65,
        maxPitchRadians: 0.06,
        pitchSensitivity: 0.0013,
        depthWeaveWorld: 0.22,
        schoolingCohesion: false
    },
    whale: {
        category: "whale",
        speedVarianceMin: 0.95,
        speedVarianceMax: 1.05,
        surgeAmplitude: 0.03,
        surgeCycles: 1.4,
        verticalAmplitudeFactor: 0.16,
        secondaryAmplitudeFactor: 0.025,
        arcAmplitudeFactor: 0.14,
        oscillationSpeedRad: 0.42,
        maxPitchRadians: 0.055,
        pitchSensitivity: 0.0012,
        depthWeaveWorld: 0.34,
        schoolingCohesion: false
    }
};

export function swimProfileForCategory(category: WhaleOceanSizeCategory): SwimPersonalityProfile {
    return SWIM_PERSONALITY_PROFILES[category];
}

export function individualSpeedVariance(seed: number, profile: SwimPersonalityProfile): number {
    const t = Math.max(0, Math.min(1, Number.isFinite(seed) ? seed : 0.5));
    return profile.speedVarianceMin + (profile.speedVarianceMax - profile.speedVarianceMin) * t;
}

/**
 * Progressive entry acceleration, organic tail-stroke surge-and-glide during
 * cruise, and smooth exit glide. Strictly positive so transits never stall.
 */
export function easeTransitSpeedMultiplier(
    progress: number,
    profile: SwimPersonalityProfile,
    phase: number,
    seed: number,
    quality: WhaleOceanQuality
): number {
    const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    const qualityScale = quality === "Low" ? 0.35 : quality === "Medium" ? 0.8 : 1;

    // Smooth entry acceleration (0..0.12) and gentle exit deceleration (0.88..1.0)
    let envelope = 1;
    if (p < 0.12) {
        const t = p / 0.12;
        envelope = 0.68 + 0.32 * (t * t * (3 - 2 * t));
    } else if (p > 0.88) {
        const t = (p - 0.88) / 0.12;
        envelope = 1 - 0.18 * (t * t * (3 - 2 * t));
    }

    const cycleAngle = p * Math.PI * 2 * profile.surgeCycles + phase + seed * Math.PI * 1.3;
    // Asymmetric thrust: slightly sharper push, smoother glide
    const surge = Math.sin(cycleAngle) * 0.82 + Math.sin(cycleAngle * 2 - 0.5) * 0.18;
    const thrust = 1 + surge * profile.surgeAmplitude * qualityScale;
    return Math.max(0.45, Math.min(1.45, envelope * thrust));
}

export interface VerticalSwimSample {
    offsetPx: number;
    /** Rate of vertical change in CSS px per unit progress, used to compute natural pitch tilt. */
    slopePx: number;
}

/**
 * Computes organic curved trajectory + desynchronized oscillation + optional
 * visual schooling cohesion offset inside the animal's depth lane.
 */
export function computeOrganicVerticalSample(
    progress: number,
    seconds: number,
    phase: number,
    seed: number,
    maxVariationPx: number,
    profile: SwimPersonalityProfile,
    quality: WhaleOceanQuality,
    schoolOffsetPx = 0
): VerticalSwimSample {
    const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    const safeVar = Number.isFinite(maxVariationPx) && maxVariationPx > 0 ? maxVariationPx : 0;
    const safeSeconds = Number.isFinite(seconds) ? seconds : 0;
    const qualityScale = quality === "Low" ? 0.65 : quality === "Medium" ? 0.9 : 1;

    // Arc direction alternates per seed so not every fish curves the same way
    const arcSign = seed >= 0.5 ? 1 : -1;
    const arcPhase = p * Math.PI;
    const arc = Math.sin(arcPhase) * safeVar * profile.arcAmplitudeFactor * arcSign;
    const arcSlope = Math.cos(arcPhase) * Math.PI * safeVar * profile.arcAmplitudeFactor * arcSign;

    const primaryFreq = Math.PI * 2 * (1.15 + seed * 0.45);
    const primaryArg = phase + p * primaryFreq + safeSeconds * profile.oscillationSpeedRad * qualityScale;
    const primaryAmp = safeVar * profile.verticalAmplitudeFactor * qualityScale;
    const primary = Math.sin(primaryArg) * primaryAmp;
    const primarySlope = Math.cos(primaryArg) * primaryFreq * primaryAmp;

    let secondary = 0;
    let secondarySlope = 0;
    if (quality !== "Low") {
        const secFreq = Math.PI * 2 * (2.3 + seed * 0.7);
        const secArg = phase * 1.7 - p * secFreq + safeSeconds * profile.oscillationSpeedRad * 1.45;
        const secAmp = safeVar * profile.secondaryAmplitudeFactor * qualityScale;
        secondary = Math.sin(secArg) * secAmp;
        secondarySlope = -Math.cos(secArg) * secFreq * secAmp;
    }

    const boundedSchool = Number.isFinite(schoolOffsetPx) ? schoolOffsetPx : 0;
    return {
        offsetPx: arc + primary + secondary + boundedSchool,
        slopePx: arcSlope + primarySlope + secondarySlope
    };
}

/**
 * Computes subtle nose-up / nose-down inclination during vertical trajectory shifts.
 * Respects Babylon sprite orientation (`invertU` mirrors sprite horizontally when swimming left).
 */
export function computeSwimPitchAngle(
    slopePx: number,
    direction: 1 | -1,
    profile: SwimPersonalityProfile,
    quality: WhaleOceanQuality
): number {
    if (quality === "Low" || !Number.isFinite(slopePx)) return 0;
    const qualityScale = quality === "Medium" ? 0.8 : 1;
    // Screen Y increases downward: negative slopePx means swimming upward (+Y in world -> positive angle when facing right).
    const raw = -slopePx * profile.pitchSensitivity * qualityScale;
    const clamped = Math.max(-profile.maxPitchRadians, Math.min(profile.maxPitchRadians, raw));
    // When invertU is true (swimming left), Babylon sprite rotation flips horizontally as well;
    // negate angle so upward swim still tilts the head upward on screen.
    return direction < 0 ? -clamped : clamped;
}

/**
 * Subtle 3D depth weave inside the animal's depth corridor.
 * Disabled on Low quality to minimize depth-projection overhead.
 */
export function computeDepthWeaveOffset(
    progress: number,
    seconds: number,
    phase: number,
    seed: number,
    profile: SwimPersonalityProfile,
    quality: WhaleOceanQuality
): number {
    if (quality === "Low") return 0;
    const scale = quality === "Medium" ? 0.65 : 1;
    const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    const safeSeconds = Number.isFinite(seconds) ? seconds : 0;
    return Math.sin(phase * 0.8 + p * Math.PI * 2 + safeSeconds * profile.oscillationSpeedRad * 0.6 + seed * 2.1)
        * profile.depthWeaveWorld
        * scale;
}

/**
 * Purely visual schooling cohesion offset for small fish when multiple real
 * trades are active simultaneously in the same group.
 */
export function computeSchoolingCohesionOffsetPx(
    agentIndex: number,
    activeCount: number,
    agentPhase: number,
    groupLeadPhase: number,
    seconds: number
): number {
    if (activeCount < 2) return 0;
    const safeSeconds = Number.isFinite(seconds) ? seconds : 0;
    const formationSlot = (agentIndex - (activeCount - 1) / 2);
    const wave = Math.sin(groupLeadPhase + safeSeconds * 1.35 + agentIndex * 0.35) * 4.5;
    const microDrift = Math.sin(agentPhase + safeSeconds * 2.1) * 2.0;
    return formationSlot * 5.5 + wave + microDrift;
}
