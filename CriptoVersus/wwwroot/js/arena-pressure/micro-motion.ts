import type { RopePoint } from './model.js';

export type MicroMotionProfileName =
    | 'collapsed'
    | 'struggling'
    | 'pressed'
    | 'balanced'
    | 'advantage'
    | 'dominant'
    | 'extreme';

export interface MicroMotionConfig {
    enabled: boolean;
    globalIntensity: number;
    breathing: number;
    bodySway: number;
    tremor: number;
    tractionImpulses: number;
    frequency: number;
    bodyDeform: number;
    opponentReaction: number;
    ropeTension: number;
}

export const DEFAULT_MICRO_MOTION_CONFIG: MicroMotionConfig = {
    enabled: true,
    globalIntensity: 1.0,
    breathing: 1.0,
    bodySway: 1.0,
    tremor: 1.0,
    tractionImpulses: 1.0,
    frequency: 1.0,
    bodyDeform: 1.0,
    opponentReaction: 1.0,
    ropeTension: 1.0
};

export interface MicroMotionProfile {
    breathY: number;
    breathX: number;
    slowBreathWeight: number;
    swayX: number;
    swayY: number;
    leanAmp: number;
    leanBias: number;
    impulsePeriod: number;
    impulseAmpX: number;
    impulseAmpY: number;
    impulseLean: number;
    impulseDecay: number;
    tremorAmpX: number;
    tremorAmpY: number;
    highTremorWeight: number;
    deformSquash: number;
    deformChest: number;
    irregularity: number;
    reactionSensitivity: number;
    ropeTension: number;
    ropeVibration: number;
}

export const MICRO_MOTION_PROFILES: Record<MicroMotionProfileName, MicroMotionProfile> = {
    collapsed: {
        breathY: 0.028,
        breathX: 0.022,
        slowBreathWeight: 0.88,
        swayX: 1.6,
        swayY: 1.35,
        leanAmp: 0.028,
        leanBias: 0.018,
        impulsePeriod: 3.4,
        impulseAmpX: 1.4,
        impulseAmpY: 0.85,
        impulseLean: 0.014,
        impulseDecay: 2.2,
        tremorAmpX: 0.45,
        tremorAmpY: 0.35,
        highTremorWeight: 0.32,
        deformSquash: 0.024,
        deformChest: 0.022,
        irregularity: 0.85,
        reactionSensitivity: 0.85,
        ropeTension: 0.25,
        ropeVibration: 0.72
    },
    struggling: {
        breathY: 0.022,
        breathX: 0.017,
        slowBreathWeight: 0.55,
        swayX: 2.4,
        swayY: 1.45,
        leanAmp: 0.029,
        leanBias: 0.011,
        impulsePeriod: 2.15,
        impulseAmpX: 2.35,
        impulseAmpY: 1.15,
        impulseLean: 0.021,
        impulseDecay: 3.2,
        tremorAmpX: 0.95,
        tremorAmpY: 0.70,
        highTremorWeight: 0.82,
        deformSquash: 0.026,
        deformChest: 0.018,
        irregularity: 0.78,
        reactionSensitivity: 0.95,
        ropeTension: 0.68,
        ropeVibration: 1.28
    },
    pressed: {
        breathY: 0.017,
        breathX: 0.013,
        slowBreathWeight: 0.48,
        swayX: 2.0,
        swayY: 1.1,
        leanAmp: 0.022,
        leanBias: 0.005,
        impulsePeriod: 2.45,
        impulseAmpX: 2.2,
        impulseAmpY: 0.95,
        impulseLean: 0.018,
        impulseDecay: 3.4,
        tremorAmpX: 0.55,
        tremorAmpY: 0.40,
        highTremorWeight: 0.55,
        deformSquash: 0.020,
        deformChest: 0.014,
        irregularity: 0.52,
        reactionSensitivity: 0.78,
        ropeTension: 0.58,
        ropeVibration: 1.05
    },
    balanced: {
        breathY: 0.016,
        breathX: 0.012,
        slowBreathWeight: 0.45,
        swayX: 2.1,
        swayY: 1.15,
        leanAmp: 0.020,
        leanBias: 0,
        impulsePeriod: 2.35,
        impulseAmpX: 2.6,
        impulseAmpY: 1.0,
        impulseLean: 0.020,
        impulseDecay: 3.5,
        tremorAmpX: 0.22,
        tremorAmpY: 0.16,
        highTremorWeight: 0.35,
        deformSquash: 0.018,
        deformChest: 0.014,
        irregularity: 0.34,
        reactionSensitivity: 0.62,
        ropeTension: 0.50,
        ropeVibration: 0.90
    },
    advantage: {
        breathY: 0.017,
        breathX: 0.013,
        slowBreathWeight: 0.40,
        swayX: 2.5,
        swayY: 1.2,
        leanAmp: 0.022,
        leanBias: -0.008,
        impulsePeriod: 2.05,
        impulseAmpX: 3.2,
        impulseAmpY: 1.15,
        impulseLean: 0.024,
        impulseDecay: 3.8,
        tremorAmpX: 0.26,
        tremorAmpY: 0.18,
        highTremorWeight: 0.45,
        deformSquash: 0.022,
        deformChest: 0.016,
        irregularity: 0.28,
        reactionSensitivity: 0.48,
        ropeTension: 0.70,
        ropeVibration: 1.02
    },
    dominant: {
        breathY: 0.019,
        breathX: 0.014,
        slowBreathWeight: 0.38,
        swayX: 2.75,
        swayY: 1.25,
        leanAmp: 0.024,
        leanBias: -0.014,
        impulsePeriod: 1.85,
        impulseAmpX: 3.9,
        impulseAmpY: 1.35,
        impulseLean: 0.029,
        impulseDecay: 4.4,
        tremorAmpX: 0.36,
        tremorAmpY: 0.24,
        highTremorWeight: 0.62,
        deformSquash: 0.027,
        deformChest: 0.018,
        irregularity: 0.24,
        reactionSensitivity: 0.35,
        ropeTension: 0.85,
        ropeVibration: 1.16
    },
    extreme: {
        breathY: 0.023,
        breathX: 0.017,
        slowBreathWeight: 0.35,
        swayX: 3.1,
        swayY: 1.45,
        leanAmp: 0.029,
        leanBias: -0.018,
        impulsePeriod: 1.50,
        impulseAmpX: 4.6,
        impulseAmpY: 1.55,
        impulseLean: 0.035,
        impulseDecay: 4.8,
        tremorAmpX: 0.68,
        tremorAmpY: 0.46,
        highTremorWeight: 0.90,
        deformSquash: 0.034,
        deformChest: 0.022,
        irregularity: 0.38,
        reactionSensitivity: 0.25,
        ropeTension: 1.0,
        ropeVibration: 1.38
    }
};

export interface MemberMicroTransform {
    offsetX: number;
    offsetY: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
}

export interface SideMicroMotion {
    members: [MemberMicroTransform, MemberMicroTransform, MemberMicroTransform];
    intact: MemberMicroTransform;
    impulse: number;
    reaction: number;
    effort: number;
}

export interface RopeMicroMotion {
    leftTensionBoost: number;
    rightTensionBoost: number;
    leftVibrationScale: number;
    rightVibrationScale: number;
    leftImpulseWave: number;
    rightImpulseWave: number;
    tensionMultiplier: number;
}

export interface ArenaMicroMotionFrame {
    buy: SideMicroMotion;
    sell: SideMicroMotion;
    rope: RopeMicroMotion;
}

const PROFILE_ANCHORS: ReadonlyArray<{ pressure: number; name: MicroMotionProfileName }> = [
    { pressure: 5, name: 'collapsed' },
    { pressure: 22.5, name: 'struggling' },
    { pressure: 37.5, name: 'pressed' },
    { pressure: 50, name: 'balanced' },
    { pressure: 62.5, name: 'advantage' },
    { pressure: 77.5, name: 'dominant' },
    { pressure: 95, name: 'extreme' }
];

const PROFILE_KEYS: ReadonlyArray<keyof MicroMotionProfile> = [
    'breathY',
    'breathX',
    'slowBreathWeight',
    'swayX',
    'swayY',
    'leanAmp',
    'leanBias',
    'impulsePeriod',
    'impulseAmpX',
    'impulseAmpY',
    'impulseLean',
    'impulseDecay',
    'tremorAmpX',
    'tremorAmpY',
    'highTremorWeight',
    'deformSquash',
    'deformChest',
    'irregularity',
    'reactionSensitivity',
    'ropeTension',
    'ropeVibration'
];

const TRACK_PERIOD_SLOW = 3.35;
const TRACK_PERIOD_MED = 2.35;
const TRACK_PERIOD_FAST = 1.50;
const OPPONENT_REACTION_DELAY_SEC = 0.09;

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
    const span = edge1 - edge0;
    if (span <= 0) return x >= edge1 ? 1 : 0;
    const t = clamp((x - edge0) / span, 0, 1);
    return t * t * (3 - 2 * t);
}

function quintic(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10);
}

function hashUint32(a: number, b: number, c: number): number {
    let h = (a | 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (b | 0), 0x85ebca6b);
    h = Math.imul(h ^ (c | 0), 0xc2b2ae35);
    h ^= h >>> 16;
    h = Math.imul(h, 0x27d4eb2d);
    h ^= h >>> 15;
    return h >>> 0;
}

function hashFloat(a: number, b: number, c: number): number {
    return hashUint32(a, b, c) / 4294967295;
}

function valueNoise1D(x: number, seed: number, channel: number): number {
    const i = Math.floor(x);
    const f = x - i;
    const u = quintic(f);
    const v0 = hashFloat(seed, channel, i) * 2 - 1;
    const v1 = hashFloat(seed, channel, i + 1) * 2 - 1;
    return v0 + (v1 - v0) * u;
}

function fbmNoise1D(x: number, seed: number, channel: number): number {
    return valueNoise1D(x, seed, channel) * 0.62
        + valueNoise1D(x * 2.13 + 7.31, seed, channel + 31) * 0.28
        + valueNoise1D(x * 4.41 + 19.7, seed, channel + 67) * 0.10;
}

function createMemberTransform(): MemberMicroTransform {
    return { offsetX: 0, offsetY: 0, rotation: 0, scaleX: 1, scaleY: 1 };
}

function createEmptyProfile(): MicroMotionProfile {
    return { ...MICRO_MOTION_PROFILES.balanced };
}

function createSideMotion(): SideMicroMotion {
    return {
        members: [createMemberTransform(), createMemberTransform(), createMemberTransform()],
        intact: createMemberTransform(),
        impulse: 0,
        reaction: 0,
        effort: 0
    };
}

export function createArenaMicroMotionFrame(): ArenaMicroMotionFrame {
    return {
        buy: createSideMotion(),
        sell: createSideMotion(),
        rope: {
            leftTensionBoost: 0,
            rightTensionBoost: 0,
            leftVibrationScale: 1,
            rightVibrationScale: 1,
            leftImpulseWave: 0,
            rightImpulseWave: 0,
            tensionMultiplier: 1
        }
    };
}

export function normalizeMicroMotionConfig(partial?: Partial<MicroMotionConfig>): MicroMotionConfig {
    const src = partial ?? DEFAULT_MICRO_MOTION_CONFIG;
    const pick = (value: number | undefined, fallback: number, min = 0, max = 2): number =>
        value !== undefined && Number.isFinite(value) ? clamp(value, min, max) : fallback;

    return {
        enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_MICRO_MOTION_CONFIG.enabled,
        globalIntensity: pick(src.globalIntensity, DEFAULT_MICRO_MOTION_CONFIG.globalIntensity),
        breathing: pick(src.breathing, DEFAULT_MICRO_MOTION_CONFIG.breathing),
        bodySway: pick(src.bodySway, DEFAULT_MICRO_MOTION_CONFIG.bodySway),
        tremor: pick(src.tremor, DEFAULT_MICRO_MOTION_CONFIG.tremor),
        tractionImpulses: pick(src.tractionImpulses, DEFAULT_MICRO_MOTION_CONFIG.tractionImpulses),
        frequency: pick(src.frequency, DEFAULT_MICRO_MOTION_CONFIG.frequency, 0.25, 2.5),
        bodyDeform: pick(src.bodyDeform, DEFAULT_MICRO_MOTION_CONFIG.bodyDeform),
        opponentReaction: pick(src.opponentReaction, DEFAULT_MICRO_MOTION_CONFIG.opponentReaction),
        ropeTension: pick(src.ropeTension, DEFAULT_MICRO_MOTION_CONFIG.ropeTension)
    };
}

export function deriveMicroMotionSeed(leftSymbol: string, rightSymbol: string, explicitSeed?: number): number {
    if (explicitSeed !== undefined && Number.isFinite(explicitSeed)) {
        return (Math.trunc(explicitSeed) >>> 0) || 20261120;
    }
    const text = `${leftSymbol || 'LSK'}|${rightSymbol || 'BMT'}`;
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) || 20261120;
}

export function interpolateMicroMotionProfile(
    sidePressure: number,
    out: MicroMotionProfile = createEmptyProfile()
): MicroMotionProfile {
    const p = clamp(Number.isFinite(sidePressure) ? sidePressure : 50, 0, 100);

    // Gentle edge continuation below 5 and above 95 preserves intra-state variation near 0% / 100%
    // without introducing any step discontinuity at 5 or 95.
    if (p <= PROFILE_ANCHORS[0].pressure) {
        const base = MICRO_MOTION_PROFILES.collapsed;
        const next = MICRO_MOTION_PROFILES.struggling;
        const edgeMix = ((5 - p) / 5) * 0.12;
        for (const key of PROFILE_KEYS) {
            out[key] = base[key] + (base[key] - next[key]) * edgeMix;
        }
        out.breathY = clamp(out.breathY, 0.01, 0.036);
        out.breathX = clamp(out.breathX, 0.008, 0.028);
        out.slowBreathWeight = clamp(out.slowBreathWeight, 0, 1);
        out.highTremorWeight = clamp(out.highTremorWeight, 0, 1);
        out.irregularity = clamp(out.irregularity, 0, 1);
        out.reactionSensitivity = clamp(out.reactionSensitivity, 0, 1);
        out.ropeTension = clamp(out.ropeTension, 0, 1.2);
        return out;
    }

    const lastIdx = PROFILE_ANCHORS.length - 1;
    if (p >= PROFILE_ANCHORS[lastIdx].pressure) {
        const base = MICRO_MOTION_PROFILES.extreme;
        const prev = MICRO_MOTION_PROFILES.dominant;
        const edgeMix = ((p - 95) / 5) * 0.14;
        for (const key of PROFILE_KEYS) {
            out[key] = base[key] + (base[key] - prev[key]) * edgeMix;
        }
        out.breathY = clamp(out.breathY, 0.01, 0.036);
        out.breathX = clamp(out.breathX, 0.008, 0.028);
        out.slowBreathWeight = clamp(out.slowBreathWeight, 0, 1);
        out.highTremorWeight = clamp(out.highTremorWeight, 0, 1);
        out.irregularity = clamp(out.irregularity, 0, 1);
        out.reactionSensitivity = clamp(out.reactionSensitivity, 0, 1);
        out.ropeTension = clamp(out.ropeTension, 0, 1.2);
        return out;
    }

    let leftAnchor = PROFILE_ANCHORS[0];
    let rightAnchor = PROFILE_ANCHORS[1];
    for (let i = 0; i < lastIdx; i++) {
        const a = PROFILE_ANCHORS[i];
        const b = PROFILE_ANCHORS[i + 1];
        if (p >= a.pressure && p <= b.pressure) {
            leftAnchor = a;
            rightAnchor = b;
            break;
        }
    }

    const mix = smoothstep(leftAnchor.pressure, rightAnchor.pressure, p);
    const aProf = MICRO_MOTION_PROFILES[leftAnchor.name];
    const bProf = MICRO_MOTION_PROFILES[rightAnchor.name];
    for (const key of PROFILE_KEYS) {
        out[key] = aProf[key] + (bProf[key] - aProf[key]) * mix;
    }
    return out;
}

function evaluateSingleTrackImpulse(
    scaledTimeSec: number,
    periodSec: number,
    decayRate: number,
    seed: number,
    trackId: number
): number {
    if (scaledTimeSec < 0 || periodSec <= 0) return 0;
    const u = scaledTimeSec / periodSec;
    const cell = Math.floor(u);
    let total = 0;

    for (let c = cell - 1; c <= cell; c++) {
        if (c < 0) continue;
        const hOffset = hashFloat(seed, trackId, c);
        const hStrength = hashFloat(seed, trackId + 41, c);
        // Keep triggers deterministic and non-uniform in amplitude.
        const strength = 0.65 + 0.35 * hStrength;
        const triggerOffset = 0.08 + 0.54 * hOffset;
        const ageSec = (u - (c + triggerOffset)) * periodSec;
        if (ageSec <= 0) continue;

        const attack = smoothstep(0, 0.085, ageSec);
        const recovery = Math.exp(-decayRate * Math.max(0, ageSec - 0.05));
        const settle = 1 - 0.14 * Math.sin(ageSec * 7.8) * Math.exp(-decayRate * 1.35 * ageSec);
        total += attack * recovery * settle * strength;
    }

    return clamp(total, 0, 1.15);
}

/**
 * Evaluates a phase-continuous, stateless traction impulse envelope by blending
 * fixed-period deterministic tracks according to the profile's target cadence.
 */
function evaluateImpulseEnvelope(
    scaledTimeSec: number,
    periodMultiplier: number,
    profile: MicroMotionProfile,
    seed: number
): number {
    const p = clamp(profile.impulsePeriod, TRACK_PERIOD_FAST, TRACK_PERIOD_SLOW);
    let slowW = 0;
    let medW = 0;
    let fastW = 0;

    if (p >= TRACK_PERIOD_MED) {
        slowW = smoothstep(TRACK_PERIOD_MED, TRACK_PERIOD_SLOW, p);
        medW = 1 - slowW;
    } else {
        medW = smoothstep(TRACK_PERIOD_FAST, TRACK_PERIOD_MED, p);
        fastW = 1 - medW;
    }

    let value = 0;
    if (slowW > 0.001) {
        value += slowW * evaluateSingleTrackImpulse(
            scaledTimeSec, TRACK_PERIOD_SLOW * periodMultiplier, profile.impulseDecay, seed, 101);
    }
    if (medW > 0.001) {
        value += medW * evaluateSingleTrackImpulse(
            scaledTimeSec, TRACK_PERIOD_MED * periodMultiplier, profile.impulseDecay, seed, 202);
    }
    if (fastW > 0.001) {
        value += fastW * evaluateSingleTrackImpulse(
            scaledTimeSec, TRACK_PERIOD_FAST * periodMultiplier, profile.impulseDecay, seed, 303);
    }
    return clamp(value, 0, 1.15);
}

function resetSideMotion(side: SideMicroMotion): void {
    for (let i = 0; i < 3; i++) {
        const m = side.members[i];
        m.offsetX = 0;
        m.offsetY = 0;
        m.rotation = 0;
        m.scaleX = 1;
        m.scaleY = 1;
    }
    side.intact.offsetX = 0;
    side.intact.offsetY = 0;
    side.intact.rotation = 0;
    side.intact.scaleX = 1;
    side.intact.scaleY = 1;
    side.impulse = 0;
    side.reaction = 0;
    side.effort = 0;
}

const SCRATCH_BUY_PROFILE = createEmptyProfile();
const SCRATCH_SELL_PROFILE = createEmptyProfile();

function computeMemberTransform(
    out: MemberMicroTransform,
    awayDir: number,
    slotIndex: number,
    scaledTime: number,
    sideSeed: number,
    profile: MicroMotionProfile,
    cfg: MicroMotionConfig,
    ampScale: number,
    tremorScale: number,
    impulseScale: number,
    periodMult: number,
    opponentImpulseDelayed: number,
    isIntact: boolean
): void {
    // Staggered kinetic wave propagation from inner anchor member (slot 2) out to anchor (slot 0)
    // or vice-versa, ensuring team members feel connected yet distinctly alive.
    const slotOrder = 2 - slotIndex; // 0 for inner, 1 for middle, 2 for outer
    const memberDelay = slotOrder * 0.035;
    const t = Math.max(0, scaledTime - memberDelay);
    const phase = hashFloat(sideSeed, 11, slotIndex) * Math.PI * 2;
    const memberSeed = (sideSeed ^ Math.imul(slotIndex + 1, 0x45d9f3b)) >>> 0;

    // 1. Breathing (fixed basis frequencies blended by slowBreathWeight -> zero phase jump)
    const slowBreath = Math.sin(t * 1.45 + phase) * 0.72 + Math.sin(t * 0.79 + phase * 1.4) * 0.28;
    const activeBreath = Math.sin(t * 2.55 + phase) * 0.70 + Math.sin(t * 3.85 + phase * 0.7) * 0.30;
    const breathWave = slowBreath * profile.slowBreathWeight + activeBreath * (1 - profile.slowBreathWeight);

    // 2. Organic irregularity via 1D fBm value noise
    const irregSway = fbmNoise1D(t * 0.85, memberSeed, 3) * profile.irregularity;
    const irregVert = fbmNoise1D(t * 1.12 + 4.5, memberSeed, 7) * profile.irregularity;

    // 3. Body sway & grounded weight shift
    const swayWaveX = Math.sin(t * 1.83 + phase) * 0.62
        + Math.sin(t * 2.97 + phase * 1.7) * 0.38
        + irregSway * 0.75;
    const swayWaveY = Math.sin(t * 2.41 + phase * 1.2) * 0.58
        + Math.cos(t * 1.37 + phase * 0.6) * 0.42
        + irregVert * 0.65;

    // 4. Muscular tremor (fixed basis bands blended by highTremorWeight)
    const lowTremorX = Math.sin(t * 13.7 + phase * 2.1) * 0.55 + valueNoise1D(t * 11.3, memberSeed, 13) * 0.45;
    const highTremorX = Math.sin(t * 23.9 + phase * 1.3) * 0.58 + valueNoise1D(t * 19.7, memberSeed, 17) * 0.42;
    const tremorWaveX = lowTremorX * (1 - profile.highTremorWeight) + highTremorX * profile.highTremorWeight;

    const lowTremorY = Math.cos(t * 12.1 + phase * 1.9) * 0.55 + valueNoise1D(t * 10.7, memberSeed, 23) * 0.45;
    const highTremorY = Math.cos(t * 21.3 + phase * 2.7) * 0.58 + valueNoise1D(t * 17.9, memberSeed, 29) * 0.42;
    const tremorWaveY = lowTremorY * (1 - profile.highTremorWeight) + highTremorY * profile.highTremorWeight;

    // 5. Traction impulse & delayed opponent cosmetic reaction
    const localImpulse = evaluateImpulseEnvelope(t, periodMult, profile, sideSeed) * impulseScale * cfg.tractionImpulses;
    const reactionRaw = opponentImpulseDelayed * profile.reactionSensitivity * cfg.opponentReaction * impulseScale;

    // Combine forces
    const breathAmp = ampScale * cfg.breathing;
    const swayAmp = ampScale * cfg.bodySway;
    const deformAmp = ampScale * cfg.bodyDeform;
    const tremorBurst = 1 + localImpulse * 0.55 + reactionRaw * 0.85;
    const tremorAmp = tremorScale * cfg.tremor * tremorBurst;

    const towardWheel = -awayDir;
    const rawOffsetX =
        swayWaveX * profile.swayX * swayAmp
        + awayDir * localImpulse * profile.impulseAmpX * ampScale
        + towardWheel * reactionRaw * 2.4 * ampScale
        + tremorWaveX * profile.tremorAmpX * tremorAmp;

    const rawOffsetY =
        swayWaveY * profile.swayY * swayAmp
        + localImpulse * profile.impulseAmpY * ampScale * 0.65
        + reactionRaw * 0.9 * ampScale
        + tremorWaveY * profile.tremorAmpY * tremorAmp;

    // Rotation around grounded feet: negative leanBias pulls away from wheel (`awayDir`).
    const pullBiasRot = (-awayDir) * profile.leanBias * ampScale * cfg.bodySway;
    const swayRot = Math.sin(t * 1.67 + phase * 1.1) * profile.leanAmp * swayAmp
        + irregSway * profile.leanAmp * 0.45 * swayAmp;
    const impulseRot = awayDir * localImpulse * profile.impulseLean * ampScale;
    const reactionRot = towardWheel * reactionRaw * 0.021 * ampScale;
    const rawRotation = pullBiasRot + swayRot + impulseRot + reactionRot;

    // Volume-preserving chest expansion & brace compression
    const chestExpand = breathWave * profile.breathX * breathAmp + localImpulse * profile.deformChest * deformAmp;
    const verticalExpand = breathWave * profile.breathY * breathAmp - localImpulse * profile.deformSquash * deformAmp - reactionRaw * 0.016 * deformAmp;

    const rawScaleX = 1 + chestExpand - verticalExpand * 0.25;
    const rawScaleY = 1 + verticalExpand - chestExpand * 0.18;

    if (isIntact) {
        out.offsetX = clamp(rawOffsetX * 0.65, -6, 6);
        out.offsetY = clamp(rawOffsetY * 0.65, -4, 4);
        out.rotation = clamp(rawRotation * 0.48, -0.028, 0.028);
        out.scaleX = clamp(1 + (rawScaleX - 1) * 0.65, 0.96, 1.04);
        out.scaleY = clamp(1 + (rawScaleY - 1) * 0.65, 0.96, 1.04);
    } else {
        out.offsetX = clamp(rawOffsetX, -12, 12);
        out.offsetY = clamp(rawOffsetY, -6, 6);
        out.rotation = clamp(rawRotation, -0.075, 0.075);
        out.scaleX = clamp(rawScaleX, 0.93, 1.07);
        out.scaleY = clamp(rawScaleY, 0.93, 1.07);
    }
}

export function evaluateArenaMicroMotion(
    timeSec: number,
    buyPressure: number,
    sellPressure: number,
    seed: number,
    config: MicroMotionConfig,
    reducedMotion: boolean,
    out: ArenaMicroMotionFrame = createArenaMicroMotionFrame()
): ArenaMicroMotionFrame {
    if (!config.enabled || config.globalIntensity <= 0) {
        resetSideMotion(out.buy);
        resetSideMotion(out.sell);
        out.rope.leftTensionBoost = 0;
        out.rope.rightTensionBoost = 0;
        out.rope.leftVibrationScale = 1;
        out.rope.rightVibrationScale = 1;
        out.rope.leftImpulseWave = 0;
        out.rope.rightImpulseWave = 0;
        out.rope.tensionMultiplier = 0;
        return out;
    }

    const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    const safeBuy = clamp(Number.isFinite(buyPressure) ? buyPressure : 50, 0, 100);
    const safeSell = clamp(Number.isFinite(sellPressure) ? sellPressure : 100 - safeBuy, 0, 100);

    const buyProfile = interpolateMicroMotionProfile(safeBuy, SCRATCH_BUY_PROFILE);
    const sellProfile = interpolateMicroMotionProfile(safeSell, SCRATCH_SELL_PROFILE);

    const buySeed = ((seed ^ 0xA53C9E11) >>> 0) || 1;
    const sellSeed = ((seed ^ 0x5C91A37D) >>> 0) || 2;

    const scaledTime = safeTime * config.frequency;
    const delayedTime = Math.max(0, safeTime - OPPONENT_REACTION_DELAY_SEC) * config.frequency;

    const ampScale = config.globalIntensity * (reducedMotion ? 0.35 : 1.0);
    const tremorScale = config.globalIntensity * (reducedMotion ? 0.2 : 1.0);
    const impulseScale = config.globalIntensity * (reducedMotion ? 0.4 : 1.0);

    // Independent primary impulse states (SELL uses 1.17x incommensurate cadence)
    const buyPeriodMult = 1.0;
    const sellPeriodMult = 1.17;

    const buyImpulseNow = evaluateImpulseEnvelope(scaledTime, buyPeriodMult, buyProfile, buySeed) * impulseScale * config.tractionImpulses;
    const sellImpulseNow = evaluateImpulseEnvelope(scaledTime, sellPeriodMult, sellProfile, sellSeed) * impulseScale * config.tractionImpulses;

    const buyImpulseDelayed = evaluateImpulseEnvelope(delayedTime, buyPeriodMult, buyProfile, buySeed);
    const sellImpulseDelayed = evaluateImpulseEnvelope(delayedTime, sellPeriodMult, sellProfile, sellSeed);

    out.buy.impulse = buyImpulseNow;
    out.buy.reaction = sellImpulseDelayed * buyProfile.reactionSensitivity * config.opponentReaction * impulseScale;
    out.buy.effort = clamp(Math.abs(safeBuy - 50) / 50 + buyImpulseNow * 0.4, 0, 1.5);

    out.sell.impulse = sellImpulseNow;
    out.sell.reaction = buyImpulseDelayed * sellProfile.reactionSensitivity * config.opponentReaction * impulseScale;
    out.sell.effort = clamp(Math.abs(safeSell - 50) / 50 + sellImpulseNow * 0.4, 0, 1.5);

    for (let slot = 0; slot < 3; slot++) {
        computeMemberTransform(
            out.buy.members[slot],
            -1,
            slot,
            scaledTime,
            buySeed,
            buyProfile,
            config,
            ampScale,
            tremorScale,
            impulseScale,
            buyPeriodMult,
            sellImpulseDelayed,
            false
        );
        computeMemberTransform(
            out.sell.members[slot],
            1,
            slot,
            scaledTime,
            sellSeed,
            sellProfile,
            config,
            ampScale,
            tremorScale,
            impulseScale,
            sellPeriodMult,
            buyImpulseDelayed,
            false
        );
    }

    computeMemberTransform(
        out.buy.intact,
        -1,
        1,
        scaledTime,
        buySeed,
        buyProfile,
        config,
        ampScale,
        tremorScale,
        impulseScale,
        buyPeriodMult,
        sellImpulseDelayed,
        true
    );
    computeMemberTransform(
        out.sell.intact,
        1,
        1,
        scaledTime,
        sellSeed,
        sellProfile,
        config,
        ampScale,
        tremorScale,
        impulseScale,
        sellPeriodMult,
        buyImpulseDelayed,
        true
    );

    const ropeMult = config.ropeTension * config.globalIntensity * (reducedMotion ? 0.35 : 1.0);
    out.rope.leftTensionBoost = clamp(buyProfile.ropeTension * 0.45 + buyImpulseNow * 0.55, 0, 1.25);
    out.rope.rightTensionBoost = clamp(sellProfile.ropeTension * 0.45 + sellImpulseNow * 0.55, 0, 1.25);
    out.rope.leftVibrationScale = clamp(buyProfile.ropeVibration + buyImpulseNow * 0.45 + out.buy.reaction * 0.35, 0.5, 2.2);
    out.rope.rightVibrationScale = clamp(sellProfile.ropeVibration + sellImpulseNow * 0.45 + out.sell.reaction * 0.35, 0.5, 2.2);
    out.rope.leftImpulseWave = clamp(buyImpulseNow + out.buy.reaction * 0.5, 0, 1.4);
    out.rope.rightImpulseWave = clamp(sellImpulseNow + out.sell.reaction * 0.5, 0, 1.4);
    out.rope.tensionMultiplier = ropeMult;

    return out;
}

export function transformGripPoint(
    baseX: number,
    baseY: number,
    localX: number,
    localY: number,
    tx: MemberMicroTransform,
    out: RopePoint
): RopePoint {
    const sx = localX * tx.scaleX;
    const sy = localY * tx.scaleY;
    const cos = Math.cos(tx.rotation);
    const sin = Math.sin(tx.rotation);
    out.x = baseX + tx.offsetX + (sx * cos - sy * sin);
    out.y = baseY + tx.offsetY + (sx * sin + sy * cos);
    return out;
}
