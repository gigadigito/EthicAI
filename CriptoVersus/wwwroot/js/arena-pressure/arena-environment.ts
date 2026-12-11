import type Phaser from 'phaser';
import {
    ArenaPressureResult,
    formatDisplaySymbol
} from './model.js';

export type FearGreedMood =
    | 'extreme-fear'
    | 'fear'
    | 'neutral'
    | 'greed'
    | 'extreme-greed';

export type ArenaBackgroundTheme = 'classic' | 'meme-arena';

export type PressureBand = 'balanced' | 'advantage' | 'dominant' | 'extreme';

export interface ArenaEnvironmentAssetsAvailability {
    bg?: boolean;
    bgSoft?: boolean;
    crowdAtlas?: boolean;
    flagCloth?: boolean;
}

export interface ArenaEnvironmentConfig {
    enabled: boolean;
    theme: ArenaBackgroundTheme;
    crowdEnabled: boolean;
    crowdMotionIntensity: number;
    crowdDensity: number;
    flagsEnabled: boolean;
    flagMotionIntensity: number;
    lightingIntensity: number;
    blurLevel: number;
    effectsIntensity: number;
    fearGreedMood: FearGreedMood;
    leftFlagSymbol?: string;
    rightFlagSymbol?: string;
    availableAssets?: ArenaEnvironmentAssetsAvailability;
}

export const DEFAULT_ARENA_ENVIRONMENT_CONFIG: ArenaEnvironmentConfig = {
    enabled: false,
    theme: 'classic',
    crowdEnabled: true,
    crowdMotionIntensity: 1.0,
    crowdDensity: 0.75,
    flagsEnabled: true,
    flagMotionIntensity: 1.0,
    lightingIntensity: 1.0,
    blurLevel: 0.28,
    effectsIntensity: 1.0,
    fearGreedMood: 'neutral'
};

export const MEME_ARENA_ASSET_KEYS = {
    bg: 'meme-arena-bg',
    bgSoft: 'meme-arena-bg-soft',
    crowdAtlas: 'meme-crowd-atlas',
    flagCloth: 'meme-flag-cloth'
} as const;

export const MEME_ARENA_ASSET_PATHS = {
    bg: 'meme-arena/meme-arena-bg.webp',
    bgSoft: 'meme-arena/meme-arena-bg-soft.webp',
    crowdAtlas: 'meme-arena/meme-crowd-atlas.webp',
    flagCloth: 'meme-arena/meme-flag-cloth.webp'
} as const;

export const MEME_ARENA_PALETTE = {
    leftLime: 0x84cc16,
    leftLimeBright: 0xa3e635,
    leftLimeHex: '#84cc16',
    leftLimeBrightHex: '#a3e635',
    leftLimeDarkHex: '#365314',
    rightPetrol: 0x0d9488,
    rightPetrolBright: 0x14b8a6,
    rightPetrolHex: '#0d9488',
    rightPetrolBrightHex: '#14b8a6',
    rightPetrolDarkHex: '#134e4a'
} as const;

export interface FearGreedAtmosphereProfile {
    mood: FearGreedMood;
    brightness: number;
    spotlightScale: number;
    crowdEnergyScale: number;
    flagEnergyScale: number;
    vignetteAlpha: number;
    moodTintColor: number;
    moodTintAlpha: number;
    confettiRate: number;
    expressionBias: number;
}

export const FEAR_GREED_PROFILES: Record<FearGreedMood, FearGreedAtmosphereProfile> = {
    'extreme-fear': {
        mood: 'extreme-fear',
        brightness: 0.64,
        spotlightScale: 0.62,
        crowdEnergyScale: 0.52,
        flagEnergyScale: 0.68,
        vignetteAlpha: 0.54,
        moodTintColor: 0x06101c,
        moodTintAlpha: 0.30,
        confettiRate: 0,
        expressionBias: -2
    },
    'fear': {
        mood: 'fear',
        brightness: 0.80,
        spotlightScale: 0.78,
        crowdEnergyScale: 0.76,
        flagEnergyScale: 0.84,
        vignetteAlpha: 0.40,
        moodTintColor: 0x0b1626,
        moodTintAlpha: 0.16,
        confettiRate: 0,
        expressionBias: -1
    },
    'neutral': {
        mood: 'neutral',
        brightness: 1.0,
        spotlightScale: 1.0,
        crowdEnergyScale: 1.0,
        flagEnergyScale: 1.0,
        vignetteAlpha: 0.28,
        moodTintColor: 0x09111f,
        moodTintAlpha: 0.04,
        confettiRate: 0,
        expressionBias: 0
    },
    'greed': {
        mood: 'greed',
        brightness: 1.14,
        spotlightScale: 1.18,
        crowdEnergyScale: 1.24,
        flagEnergyScale: 1.20,
        vignetteAlpha: 0.22,
        moodTintColor: 0x1e2b12,
        moodTintAlpha: 0.08,
        confettiRate: 0,
        expressionBias: 1
    },
    'extreme-greed': {
        mood: 'extreme-greed',
        brightness: 1.28,
        spotlightScale: 1.36,
        crowdEnergyScale: 1.48,
        flagEnergyScale: 1.42,
        vignetteAlpha: 0.18,
        moodTintColor: 0x3f2e08,
        moodTintAlpha: 0.11,
        confettiRate: 0.38,
        expressionBias: 2
    }
};

export interface CrowdSeatSlot {
    index: number;
    side: 'left' | 'right';
    tier: 0 | 1;
    waveGroup: number;
    x: number;
    y: number;
    baseScale: number;
    baseRotation: number;
    depthFactor: number;
    flipX: boolean;
    phase: number;
    freqScale: number;
    archetypeBias: number;
}

export interface CrowdFanFrameState {
    visible: boolean;
    offsetX: number;
    offsetY: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
    alpha: number;
    spriteFrame: number;
}

export interface SideEnvironmentSummary {
    band: PressureBand;
    advantageRatio: number;
    energy: number;
    flagIntensity: number;
}

export interface ArenaEnvironmentLightingFrame {
    leftBeamAlpha: number;
    rightBeamAlpha: number;
    leftFloorAlpha: number;
    rightFloorAlpha: number;
    beamSwingLeft: number;
    beamSwingRight: number;
    scrimAlpha: number;
    vignetteAlpha: number;
    moodTintColor: number;
    moodTintAlpha: number;
    softBgAlpha: number;
}

export interface ArenaConfettiParticleState {
    active: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    color: number;
    alpha: number;
}

export interface ArenaLightMoteState {
    active: boolean;
    x: number;
    y: number;
    radius: number;
    color: number;
    alpha: number;
}

export interface ArenaEnvironmentFrame {
    left: SideEnvironmentSummary;
    right: SideEnvironmentSummary;
    mood: FearGreedMood;
    fans: CrowdFanFrameState[];
    lighting: ArenaEnvironmentLightingFrame;
    confetti: ArenaConfettiParticleState[];
    motes: ArenaLightMoteState[];
}

export interface ArenaEnvironmentStatus {
    activeTheme: ArenaBackgroundTheme;
    memeActive: boolean;
    bgReady: boolean;
    bgSoftReady: boolean;
    crowdReady: boolean;
    flagClothReady: boolean;
    crowdSpritesActive: number;
}

const TOTAL_SEATS = 36;
const SEATS_PER_SIDE = 18;
const MAX_CONFETTI = 20;
const MAX_MOTES = 16;

const FLAG_TEX_WIDTH = 152;
const FLAG_TEX_HEIGHT = 96;
const FLAG_TEX_SUPERSAMPLE = 2;
const FLAG_DISPLAY_WIDTH = 122;
const FLAG_DISPLAY_HEIGHT = 76;
const LEFT_FLAG_POS = { x: 165, y: 78, rotation: 0.13 };
const RIGHT_FLAG_POS = { x: 795, y: 78, rotation: -0.13 };

const CROWD_FRAME_COLS = 4;
const CROWD_FRAME_ROWS = 2;
const CROWD_FRAME_SIZE = 256;

// Frame indices inside meme-crowd-atlas (4x2):
// Row 1: 0=cheerful, 1=cool sunglasses, 2=scared/panic, 3=disappointed/sad
// Row 2: 4=euphoric arms-up, 5=angry/outraged, 6=3D glasses & popcorn, 7=crowned champion
const FRAME_CHEER = 0;
const FRAME_COOL = 1;
const FRAME_SCARED = 2;
const FRAME_DISAPPOINTED = 3;
const FRAME_EUPHORIC = 4;
const FRAME_ANGRY = 5;
const FRAME_POPCORN = 6;
const FRAME_CHAMPION = 7;

export const CROWD_EXPRESSION_FRAMES = {
    cheer: FRAME_CHEER,
    cool: FRAME_COOL,
    scared: FRAME_SCARED,
    disappointed: FRAME_DISAPPOINTED,
    euphoric: FRAME_EUPHORIC,
    angry: FRAME_ANGRY,
    popcorn: FRAME_POPCORN,
    champion: FRAME_CHAMPION
} as const;

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return value < min ? min : value > max ? max : value;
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

/**
 * Resolves any Fear & Greed input (0..100 score or classification label) into one of
 * the five supported environmental moods. Missing/invalid values safely fall back to 'neutral'.
 */
export function resolveFearGreedMood(input?: FearGreedMood | number | string | null): FearGreedMood {
    if (input === null || input === undefined) return 'neutral';
    if (typeof input === 'number') {
        if (!Number.isFinite(input)) return 'neutral';
        const score = clamp(input, 0, 100);
        if (score <= 24) return 'extreme-fear';
        if (score <= 44) return 'fear';
        if (score <= 55) return 'neutral';
        if (score <= 74) return 'greed';
        return 'extreme-greed';
    }
    const raw = String(input).trim().toLowerCase();
    if (!raw) return 'neutral';
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && /^[+-]?\d+(\.\d+)?$/.test(raw)) {
        return resolveFearGreedMood(numeric);
    }
    const compact = raw.replace(/[\s_-]+/g, '');
    if (compact === 'extremefear' || compact === 'medoextremo') return 'extreme-fear';
    if (compact === 'fear' || compact === 'medo') return 'fear';
    if (compact === 'neutral' || compact === 'neutro' || compact === 'insufficientdata') return 'neutral';
    if (compact === 'greed' || compact === 'ganancia' || compact === 'ganância') return 'greed';
    if (compact === 'extremegreed' || compact === 'gananciaextrema' || compact === 'ganânciaextrema') return 'extreme-greed';
    return 'neutral';
}

export function normalizeArenaEnvironmentConfig(
    partial?: Partial<ArenaEnvironmentConfig> | null
): ArenaEnvironmentConfig {
    const enabled = Boolean(partial?.enabled);
    const requestedTheme = partial?.theme;
    const theme: ArenaBackgroundTheme = requestedTheme === 'meme-arena' || requestedTheme === 'classic'
        ? requestedTheme
        : (enabled ? 'meme-arena' : 'classic');

    return {
        enabled,
        theme,
        crowdEnabled: partial?.crowdEnabled ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.crowdEnabled,
        crowdMotionIntensity: clamp(
            partial?.crowdMotionIntensity ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.crowdMotionIntensity,
            0,
            2
        ),
        crowdDensity: clamp(
            partial?.crowdDensity ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.crowdDensity,
            0,
            1
        ),
        flagsEnabled: partial?.flagsEnabled ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.flagsEnabled,
        flagMotionIntensity: clamp(
            partial?.flagMotionIntensity ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.flagMotionIntensity,
            0,
            2
        ),
        lightingIntensity: clamp(
            partial?.lightingIntensity ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.lightingIntensity,
            0,
            2
        ),
        blurLevel: clamp(
            partial?.blurLevel ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.blurLevel,
            0,
            1
        ),
        effectsIntensity: clamp(
            partial?.effectsIntensity ?? DEFAULT_ARENA_ENVIRONMENT_CONFIG.effectsIntensity,
            0,
            2
        ),
        fearGreedMood: resolveFearGreedMood(partial?.fearGreedMood),
        leftFlagSymbol: typeof partial?.leftFlagSymbol === 'string' && partial.leftFlagSymbol.trim()
            ? partial.leftFlagSymbol.trim()
            : undefined,
        rightFlagSymbol: typeof partial?.rightFlagSymbol === 'string' && partial.rightFlagSymbol.trim()
            ? partial.rightFlagSymbol.trim()
            : undefined,
        availableAssets: partial?.availableAssets
            ? {
                bg: partial.availableAssets.bg ?? true,
                bgSoft: partial.availableAssets.bgSoft ?? true,
                crowdAtlas: partial.availableAssets.crowdAtlas ?? true,
                flagCloth: partial.availableAssets.flagCloth ?? true
            }
            : undefined
    };
}

export function resolveSidePressureBand(percent: number): PressureBand {
    const p = clamp(percent, 0, 100);
    const diff = Math.abs(p - 50);
    if (diff <= 5) return 'balanced';
    if (diff <= 20) return 'advantage';
    if (diff <= 35) return 'dominant';
    return 'extreme';
}

/**
 * Evaluates the balcony railing top Y coordinate on the 960x540 stage for normalized
 * stand position u in [0, 1] (0 = outer screen edge x=20/940, 1 = inner stand edge x=264/696).
 */
export function evaluateStandRailY(u: number): number {
    const cu = clamp(u, 0, 1);
    return 200 + 41 * cu - 3 * cu * (1 - cu);
}

/**
 * Generates deterministic spectator seats aligned to the real stadium stands on the left
 * and right, strictly avoiding the central wheel (x=275..685), top HUD (y<=72), bottom HUD
 * (y>=456), and the upper fascia banner mount zones.
 */
export function buildCrowdSlots(seed: number): CrowdSeatSlot[] {
    const safeSeed = (Math.trunc(seed) >>> 0) || 20261208;
    const slots: CrowdSeatSlot[] = [];

    const buildSide = (side: 'left' | 'right'): void => {
        // Front row (tier 1: 10 seats) populates first, followed by second row (tier 0: 8 seats)
        for (let local = 0; local < SEATS_PER_SIDE; local++) {
            const isFront = local < 10;
            const tier: 0 | 1 = isFront ? 1 : 0;
            const col = isFront ? local : local - 10;
            const u = isFront
                ? 0.04 + (col / 9) * 0.90
                : 0.09 + (col / 7) * 0.80;

            const rawX = side === 'left' ? 20 + u * 244 : 940 - u * 244;
            const jitterX = (hashFloat(safeSeed, local + (side === 'left' ? 10 : 90), 1) - 0.5) * (isFront ? 8 : 7);
            const x = side === 'left'
                ? clamp(rawX + jitterX, 24, 262)
                : clamp(rawX + jitterX, 698, 936);

            const railY = evaluateStandRailY(u);
            const jitterY = (hashFloat(safeSeed, local + (side === 'left' ? 10 : 90), 2) - 0.5) * 2.4;
            const y = isFront
                ? railY + 2 + jitterY
                : railY - (16 - 5 * u) + jitterY;

            const perspectiveScale = 0.195 * (1 - 0.38 * u);
            const tierScale = isFront ? 1.0 : 0.78;
            const baseScale = tierScale * perspectiveScale * (0.96 + hashFloat(safeSeed, local, 3) * 0.08);
            const baseRotation = (side === 'left' ? 1 : -1) * 0.055 * (1 - 0.5 * u);
            const depthFactor = (isFront ? 1.0 : 0.72) * (1 - 0.42 * u);

            const flipX = side === 'right'
                ? hashFloat(safeSeed, local, 4) > 0.25
                : hashFloat(safeSeed, local, 4) < 0.25;

            slots.push({
                index: slots.length,
                side,
                tier,
                waveGroup: col % 3,
                x,
                y,
                baseScale,
                baseRotation,
                depthFactor,
                flipX,
                phase: hashFloat(safeSeed, local + (side === 'left' ? 100 : 200), 5) * Math.PI * 2,
                freqScale: 0.82 + hashFloat(safeSeed, local + (side === 'left' ? 100 : 200), 6) * 0.36,
                archetypeBias: Math.floor(hashFloat(safeSeed, local + (side === 'left' ? 100 : 200), 7) * 4)
            });
        }
    };

    buildSide('left');
    buildSide('right');
    return slots;
}

export function createArenaEnvironmentFrame(seatCount: number = TOTAL_SEATS): ArenaEnvironmentFrame {
    const fans: CrowdFanFrameState[] = [];
    for (let i = 0; i < seatCount; i++) {
        fans.push({
            visible: false,
            offsetX: 0,
            offsetY: 0,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
            alpha: 0.85,
            spriteFrame: FRAME_CHEER
        });
    }

    const confetti: ArenaConfettiParticleState[] = [];
    for (let i = 0; i < MAX_CONFETTI; i++) {
        confetti.push({
            active: false,
            x: 0,
            y: 0,
            width: 5,
            height: 3,
            rotation: 0,
            color: MEME_ARENA_PALETTE.leftLimeBright,
            alpha: 0
        });
    }

    const motes: ArenaLightMoteState[] = [];
    for (let i = 0; i < MAX_MOTES; i++) {
        motes.push({
            active: false,
            x: 0,
            y: 0,
            radius: 2,
            color: MEME_ARENA_PALETTE.leftLimeBright,
            alpha: 0
        });
    }

    return {
        left: { band: 'balanced', advantageRatio: 0, energy: 0.5, flagIntensity: 0.5 },
        right: { band: 'balanced', advantageRatio: 0, energy: 0.5, flagIntensity: 0.5 },
        mood: 'neutral',
        fans,
        lighting: {
            leftBeamAlpha: 0.2,
            rightBeamAlpha: 0.2,
            leftFloorAlpha: 0.18,
            rightFloorAlpha: 0.18,
            beamSwingLeft: 0,
            beamSwingRight: 0,
            scrimAlpha: 0.22,
            vignetteAlpha: 0.28,
            moodTintColor: 0x09111f,
            moodTintAlpha: 0.04,
            softBgAlpha: 0.55
        },
        confetti,
        motes
    };
}

function selectCrowdFrame(
    side: 'left' | 'right',
    sidePercent: number,
    band: PressureBand,
    moodProfile: FearGreedAtmosphereProfile,
    isFinished: boolean,
    officialResult: ArenaPressureResult,
    slot: CrowdSeatSlot,
    timeSec: number,
    seed: number
): number {
    // Slow staggered per-seat tick so individual fans transition gradually without synchronized blinking
    const slotTick = Math.floor(timeSec * 0.28 + slot.phase * 0.65);
    const selector = hashFloat(seed, slot.index, slotTick);

    if (isFinished) {
        if (officialResult === side) {
            return selector < 0.45
                ? FRAME_CHAMPION
                : selector < 0.80
                    ? FRAME_EUPHORIC
                    : selector < 0.92
                        ? FRAME_CHEER
                        : FRAME_COOL;
        }
        if ((officialResult === 'left' || officialResult === 'right') && officialResult !== side) {
            return selector < 0.52
                ? FRAME_DISAPPOINTED
                : selector < 0.88
                    ? FRAME_ANGRY
                    : FRAME_SCARED;
        }
        if (officialResult === 'draw') {
            return selector < 0.40 ? FRAME_COOL : selector < 0.76 ? FRAME_POPCORN : FRAME_CHEER;
        }
    }

    // Extreme market sentiment shapes ambient expressions while still respecting side pressure
    if (moodProfile.mood === 'extreme-fear' && sidePercent <= 62) {
        if (sidePercent < 42) {
            return selector < 0.48 ? FRAME_SCARED : selector < 0.80 ? FRAME_DISAPPOINTED : FRAME_ANGRY;
        }
        return selector < 0.44 ? FRAME_SCARED : selector < 0.78 ? FRAME_DISAPPOINTED : FRAME_ANGRY;
    }

    if (moodProfile.mood === 'extreme-greed' && sidePercent >= 38) {
        if (sidePercent >= 65) {
            return selector < 0.48
                ? FRAME_EUPHORIC
                : selector < 0.74
                    ? FRAME_CHAMPION
                    : selector < 0.90
                        ? FRAME_CHEER
                        : FRAME_COOL;
        }
        return selector < 0.42
            ? FRAME_EUPHORIC
            : selector < 0.68
                ? FRAME_CHEER
                : selector < 0.84
                    ? FRAME_CHAMPION
                    : FRAME_COOL;
    }

    if (band === 'balanced') {
        if (moodProfile.mood === 'fear') {
            return selector < 0.42 ? FRAME_DISAPPOINTED : selector < 0.74 ? FRAME_SCARED : FRAME_POPCORN;
        }
        if (moodProfile.mood === 'greed') {
            return selector < 0.40 ? FRAME_CHEER : selector < 0.72 ? FRAME_COOL : FRAME_EUPHORIC;
        }
        const pool = [FRAME_CHEER, FRAME_COOL, FRAME_POPCORN, FRAME_CHEER];
        return pool[(slot.archetypeBias + Math.floor(selector * 4)) % pool.length];
    }

    const winning = sidePercent >= 50;
    if (winning) {
        if (band === 'extreme') {
            return selector < 0.46
                ? FRAME_EUPHORIC
                : selector < 0.68
                    ? FRAME_CHAMPION
                    : selector < 0.86
                        ? FRAME_CHEER
                        : FRAME_COOL;
        }
        if (band === 'dominant') {
            return selector < 0.46
                ? FRAME_EUPHORIC
                : selector < 0.74
                    ? FRAME_CHEER
                    : selector < 0.90
                        ? FRAME_COOL
                        : FRAME_CHAMPION;
        }
        // Advantage
        return selector < 0.40
            ? FRAME_COOL
            : selector < 0.74
                ? FRAME_CHEER
                : selector < 0.90
                    ? FRAME_EUPHORIC
                    : FRAME_POPCORN;
    } else {
        if (band === 'extreme') {
            return selector < 0.44
                ? FRAME_SCARED
                : selector < 0.76
                    ? FRAME_ANGRY
                    : FRAME_DISAPPOINTED;
        }
        if (band === 'dominant') {
            return selector < 0.38
                ? FRAME_SCARED
                : selector < 0.72
                    ? FRAME_ANGRY
                    : FRAME_DISAPPOINTED;
        }
        // Pressed (disadvantage in Advantage state)
        return selector < 0.42
            ? FRAME_DISAPPOINTED
            : selector < 0.68
                ? FRAME_SCARED
                : selector < 0.86
                    ? FRAME_ANGRY
                    : FRAME_POPCORN;
    }
}

/**
 * Pure deterministic evaluator for all Dynamic Meme Arena layers (crowd, flags, lighting,
 * Fear & Greed mood, official outcomes, and pooled effects). Safe for seek/replay/capture.
 */
export function evaluateArenaEnvironment(
    timeSec: number,
    leftPercent: number,
    rightPercent: number,
    isFinished: boolean,
    officialResult: ArenaPressureResult,
    config: ArenaEnvironmentConfig,
    slots: readonly CrowdSeatSlot[],
    seed: number,
    reducedMotion: boolean,
    out?: ArenaEnvironmentFrame
): ArenaEnvironmentFrame {
    const frame = out ?? createArenaEnvironmentFrame(slots.length);
    const t = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : 0;
    const safeLeft = clamp(leftPercent, 0, 100);
    const safeRight = clamp(rightPercent, 0, 100);
    const moodProfile = FEAR_GREED_PROFILES[config.fearGreedMood] ?? FEAR_GREED_PROFILES.neutral;
    frame.mood = moodProfile.mood;

    const motionScale = reducedMotion ? 0 : 1;
    const leftBand = resolveSidePressureBand(safeLeft);
    const rightBand = resolveSidePressureBand(safeRight);
    const leftRatio = clamp((safeLeft - 50) / 50, -1, 1);
    const rightRatio = clamp((safeRight - 50) / 50, -1, 1);

    let leftEnergy = clamp(0.55 + leftRatio * 0.42, 0.22, 1.35) * moodProfile.crowdEnergyScale;
    let rightEnergy = clamp(0.55 + rightRatio * 0.42, 0.22, 1.35) * moodProfile.crowdEnergyScale;
    let leftFlagEnergy = clamp(0.62 + leftRatio * 0.35, 0.32, 1.35) * moodProfile.flagEnergyScale;
    let rightFlagEnergy = clamp(0.62 + rightRatio * 0.35, 0.32, 1.35) * moodProfile.flagEnergyScale;

    if (isFinished) {
        if (officialResult === 'left') {
            leftEnergy *= 1.35;
            rightEnergy *= 0.42;
            leftFlagEnergy *= 1.45;
            rightFlagEnergy *= 0.55;
        } else if (officialResult === 'right') {
            rightEnergy *= 1.35;
            leftEnergy *= 0.42;
            rightFlagEnergy *= 1.45;
            leftFlagEnergy *= 0.55;
        } else if (officialResult === 'draw') {
            leftEnergy = 0.85 * moodProfile.crowdEnergyScale;
            rightEnergy = 0.85 * moodProfile.crowdEnergyScale;
        }
    }

    frame.left.band = leftBand;
    frame.left.advantageRatio = leftRatio;
    frame.left.energy = leftEnergy;
    frame.left.flagIntensity = leftFlagEnergy * config.flagMotionIntensity;

    frame.right.band = rightBand;
    frame.right.advantageRatio = rightRatio;
    frame.right.energy = rightEnergy;
    frame.right.flagIntensity = rightFlagEnergy * config.flagMotionIntensity;

    // Layer B — Crowd fans (each side has SEATS_PER_SIDE seats; density scales symmetrically per side)
    const activePerSide = config.crowdEnabled
        ? Math.round(clamp(config.crowdDensity, 0, 1) * SEATS_PER_SIDE)
        : 0;
    const crowdIntensity = config.crowdMotionIntensity * motionScale;

    for (let i = 0; i < slots.length && i < frame.fans.length; i++) {
        const slot = slots[i];
        const fan = frame.fans[i];
        const sideLocalIndex = i % SEATS_PER_SIDE;
        if (!config.crowdEnabled || sideLocalIndex >= activePerSide) {
            fan.visible = false;
            fan.offsetX = 0;
            fan.offsetY = 0;
            fan.rotation = 0;
            fan.scaleX = 1;
            fan.scaleY = 1;
            fan.alpha = 0;
            continue;
        }

        fan.visible = true;
        const sidePercent = slot.side === 'left' ? safeLeft : safeRight;
        const sideBand = slot.side === 'left' ? leftBand : rightBand;
        const sideEnergy = (slot.side === 'left' ? leftEnergy : rightEnergy) * crowdIntensity;

        fan.spriteFrame = selectCrowdFrame(
            slot.side,
            sidePercent,
            sideBand,
            moodProfile,
            isFinished,
            officialResult,
            slot,
            t,
            seed
        );

        const waveOffset = slot.waveGroup * 0.72;
        const omega = (2.2 + sideEnergy * 1.65) * slot.freqScale;
        const breath = Math.sin(t * omega + slot.phase);
        const sway = Math.sin(t * omega * 0.63 + slot.phase * 1.3 + waveOffset);

        // Hopping wave impulse when side is ahead, in greed mood, or celebrating victory
        const isWinningSide = (isFinished && officialResult === slot.side) || (!isFinished && sidePercent >= 56);
        const isDefeatedSide = isFinished && (officialResult === 'left' || officialResult === 'right') && officialResult !== slot.side;
        const hopGate = isWinningSide
            ? Math.max(0, Math.sin(t * (3.1 * slot.freqScale) + slot.phase + waveOffset))
            : Math.max(0, Math.sin(t * 1.45 + slot.phase + waveOffset) - 0.55) * 1.4;
        const hopAmp = (isWinningSide ? 4.2 : isDefeatedSide ? 0.5 : 1.5) * Math.min(1.5, sideEnergy) * slot.depthFactor;

        const waveRipple = Math.sin(t * 1.5 - slot.waveGroup * 0.9 + (slot.side === 'left' ? 0 : 1.4));
        const rippleLift = Math.max(0, waveRipple) * (isWinningSide ? 1.8 : 0.7) * Math.min(1.4, sideEnergy) * slot.depthFactor;

        fan.offsetX = sway * (1.0 + sideEnergy * 0.72) * slot.depthFactor;
        fan.offsetY = (isDefeatedSide ? 2.0 : 0) - hopGate * hopAmp - rippleLift + breath * 0.72 * crowdIntensity * slot.depthFactor;
        fan.rotation = slot.baseRotation + sway * (isDefeatedSide ? 0.03 : 0.048 + Math.min(0.04, sideEnergy * 0.025));

        const squash = (breath * 0.028 + hopGate * 0.035) * Math.min(1.4, sideEnergy);
        fan.scaleX = slot.baseScale * (1 - squash * 0.42);
        fan.scaleY = slot.baseScale * (1 + squash);
        fan.alpha = (slot.tier === 0 ? 0.66 : 0.84)
            * (0.76 + 0.24 * clamp(moodProfile.brightness, 0.5, 1.2))
            * (1 - config.blurLevel * 0.08);
    }

    // Layer D — Dynamic atmospheric lighting & contrast hierarchy
    const lightPower = clamp(config.lightingIntensity, 0, 2) * moodProfile.spotlightScale;
    const pulseLeft = motionScale > 0 ? 0.90 + 0.10 * Math.sin(t * 1.45 + 0.4) : 1;
    const pulseRight = motionScale > 0 ? 0.90 + 0.10 * Math.sin(t * 1.45 + 2.1) : 1;
    const leftSideBoost = clamp(0.82 + leftRatio * 0.35 + (isFinished && officialResult === 'left' ? 0.28 : 0), 0.45, 1.45);
    const rightSideBoost = clamp(0.82 + rightRatio * 0.35 + (isFinished && officialResult === 'right' ? 0.28 : 0), 0.45, 1.45);

    frame.lighting.leftBeamAlpha = clamp(0.10 * lightPower * leftSideBoost * pulseLeft, 0.015, 0.28);
    frame.lighting.rightBeamAlpha = clamp(0.10 * lightPower * rightSideBoost * pulseRight, 0.015, 0.28);
    frame.lighting.leftFloorAlpha = clamp(0.11 * lightPower * leftSideBoost * pulseLeft, 0.015, 0.26);
    frame.lighting.rightFloorAlpha = clamp(0.11 * lightPower * rightSideBoost * pulseRight, 0.015, 0.26);
    frame.lighting.beamSwingLeft = motionScale * Math.sin(t * 0.58 + 0.2) * 18;
    frame.lighting.beamSwingRight = motionScale * Math.sin(t * 0.52 + 1.9) * 18;
    frame.lighting.scrimAlpha = clamp(0.09 + config.blurLevel * 0.11 + (1 - clamp(moodProfile.brightness, 0.55, 1.25)) * 0.18, 0.05, 0.44);
    frame.lighting.vignetteAlpha = clamp(moodProfile.vignetteAlpha + config.blurLevel * 0.08, 0.14, 0.62);
    frame.lighting.moodTintColor = moodProfile.moodTintColor;
    frame.lighting.moodTintAlpha = moodProfile.moodTintAlpha;
    frame.lighting.softBgAlpha = clamp(config.blurLevel * 0.72, 0, 0.78);

    // Layer E — Pooled stateless environmental particles (motes + occasional/victory confetti)
    const fxPower = clamp(config.effectsIntensity, 0, 2);
    const moteCount = fxPower <= 0.02 ? 0 : Math.min(MAX_MOTES, Math.round(8 * clamp(fxPower, 0.25, 2)));
    for (let i = 0; i < MAX_MOTES; i++) {
        const mote = frame.motes[i];
        if (i >= moteCount) {
            mote.active = false;
            mote.x = 0;
            mote.y = 0;
            mote.radius = 2;
            mote.color = MEME_ARENA_PALETTE.leftLimeBright;
            mote.alpha = 0;
            continue;
        }
        const sideLeft = i % 2 === 0;
        const speed = 10 + hashFloat(seed, i, 20) * 14;
        const phase = hashFloat(seed, i, 21) * 100;
        const cycle = (t * motionScale * speed + phase) % 320;
        mote.active = true;
        mote.x = (sideLeft ? 45 : 680) + hashFloat(seed, i, 22) * 235 + Math.sin(t * 0.9 + i) * 10 * motionScale;
        mote.y = 435 - cycle;
        mote.radius = 1.3 + hashFloat(seed, i, 23) * 1.9;
        mote.color = sideLeft ? MEME_ARENA_PALETTE.leftLimeBright : MEME_ARENA_PALETTE.rightPetrolBright;
        const life = clamp(Math.sin((cycle / 320) * Math.PI), 0, 1);
        mote.alpha = clamp(life * 0.34 * Math.min(1.4, fxPower) * moodProfile.spotlightScale, 0, 0.55);
    }

    // Confetti appears ONLY on confirmed match victory (brief side burst) or occasional Extreme Greed bursts
    const hasOfficialWinner = isFinished && (officialResult === 'left' || officialResult === 'right');
    const burstWindow = hasOfficialWinner
        ? true
        : (moodProfile.confettiRate > 0 && ((t % 9) < 3.2));
    const showConfetti = fxPower > 0.05 && burstWindow;

    for (let i = 0; i < MAX_CONFETTI; i++) {
        const c = frame.confetti[i];
        if (!showConfetti) {
            c.active = false;
            c.x = 0;
            c.y = 0;
            c.width = 5;
            c.height = 3;
            c.rotation = 0;
            c.color = MEME_ARENA_PALETTE.leftLimeBright;
            c.alpha = 0;
            continue;
        }

        const confettiSide: 'left' | 'right' = hasOfficialWinner
            ? (officialResult as 'left' | 'right')
            : (i % 2 === 0 ? 'left' : 'right');

        const period = hasOfficialWinner ? 3.8 : 3.2;
        const offsetPhase = hashFloat(seed, i, 30) * period;
        const age = ((t * motionScale + offsetPhase) % period) / period;
        // Brief celebration: keep density soft and finite
        if (hasOfficialWinner && age > 0.92) {
            c.active = false;
            c.x = 0;
            c.y = 0;
            c.width = 5;
            c.height = 3;
            c.rotation = 0;
            c.color = MEME_ARENA_PALETTE.leftLimeBright;
            c.alpha = 0;
            continue;
        }

        const xOrigin = confettiSide === 'left' ? 40 + hashFloat(seed, i, 31) * 260 : 660 + hashFloat(seed, i, 31) * 260;
        const drift = Math.sin(age * 9 + i) * 24 * motionScale;
        c.active = true;
        c.x = xOrigin + drift;
        c.y = 75 + age * 330;
        c.width = 4.5 + hashFloat(seed, i, 32) * 3;
        c.height = 2.5 + hashFloat(seed, i, 33) * 2.5;
        c.rotation = age * 7 * (i % 2 === 0 ? 1 : -1) + i;
        c.color = i % 3 === 0
            ? 0xfacc15
            : confettiSide === 'left'
                ? MEME_ARENA_PALETTE.leftLimeBright
                : MEME_ARENA_PALETTE.rightPetrolBright;
        const fade = age < 0.15 ? age / 0.15 : age > 0.72 ? (1 - age) / 0.28 : 1;
        c.alpha = clamp(fade * 0.78 * Math.min(1.3, fxPower), 0, 0.9);
    }

    return frame;
}

/**
 * Pure cloth wave helper for dynamic team flags: returns vertical displacement (px) and
 * surface normal lighting factor for normalized horizontal coordinate u in [0, 1].
 */
export function computeFlagColumnWave(
    u: number,
    timeSec: number,
    intensity: number,
    phaseOffset: number
): { dy: number; shade: number } {
    const clampedU = clamp(u, 0, 1);
    const power = clamp(intensity, 0, 2);
    // Anchor top edge near pole/mount (u=0 or top bar) so amplitude grows slightly away from mount
    const envelope = 0.35 + 0.65 * Math.sin(clampedU * Math.PI * 0.85);
    const wave1 = Math.sin(clampedU * 6.4 - timeSec * 3.1 + phaseOffset);
    const wave2 = Math.sin(clampedU * 11.2 - timeSec * 4.6 + phaseOffset * 1.7) * 0.35;
    const dy = (wave1 + wave2) * 4.6 * envelope * power;
    const slope = Math.cos(clampedU * 6.4 - timeSec * 3.1 + phaseOffset);
    const shade = clamp(1 + slope * 0.16 * power, 0.72, 1.24);
    return { dy, shade };
}

interface FlagBannerState {
    side: 'left' | 'right';
    textureKey: string;
    canvasTex?: Phaser.Textures.CanvasTexture;
    image?: Phaser.GameObjects.Image;
    symbol: string;
    displaySymbol: string;
    lastDrawBucket: number;
    dirty: boolean;
}

/**
 * Modular Phaser environment renderer for Arena Pressure's Dynamic Meme Arena.
 * All layers live strictly in depths 0.2..4.8 behind the central wheel (6), ropes (9),
 * characters (10..13), badges (16..17), and HUD (20..22).
 */
export class ArenaEnvironmentRenderer {
    private readonly scene: Phaser.Scene;
    private readonly classicBg?: Phaser.GameObjects.Image;
    private readonly reducedMotion: boolean;
    private readonly seed: number;
    private readonly slots: CrowdSeatSlot[];
    private readonly frame: ArenaEnvironmentFrame;

    private config: ArenaEnvironmentConfig;
    private matchLeftSymbol: string;
    private matchRightSymbol: string;

    private memeBg?: Phaser.GameObjects.Image;
    private memeBgSoft?: Phaser.GameObjects.Image;
    private lightingG?: Phaser.GameObjects.Graphics;
    private railMaskG?: Phaser.GameObjects.Graphics;
    private scrimG?: Phaser.GameObjects.Graphics;
    private effectsG?: Phaser.GameObjects.Graphics;
    private crowdSprites: Phaser.GameObjects.Image[] = [];
    private crowdAtlasSliced = false;

    private readonly flags: Record<'left' | 'right', FlagBannerState>;
    private readonly loadingFlagLogos = new Set<string>();
    private readonly ownedFlagLogoTextures = new Set<string>();

    private lastLightBucket = -1;
    private lastEffectsBucket = -1;
    private disposed = false;

    constructor(
        scene: Phaser.Scene,
        classicBg: Phaser.GameObjects.Image | undefined,
        leftSymbol: string,
        rightSymbol: string,
        seed: number,
        reducedMotion: boolean,
        config?: Partial<ArenaEnvironmentConfig> | null
    ) {
        this.scene = scene;
        this.classicBg = classicBg;
        this.matchLeftSymbol = leftSymbol || 'LSK';
        this.matchRightSymbol = rightSymbol || 'BMT';
        this.seed = (Math.trunc(seed) >>> 0) || 20261208;
        this.reducedMotion = reducedMotion;
        this.config = normalizeArenaEnvironmentConfig(config);
        this.slots = buildCrowdSlots(this.seed);
        this.frame = createArenaEnvironmentFrame(this.slots.length);

        this.flags = {
            left: {
                side: 'left',
                textureKey: 'meme-flag-left',
                symbol: '',
                displaySymbol: '--',
                lastDrawBucket: -1,
                dirty: true
            },
            right: {
                side: 'right',
                textureKey: 'meme-flag-right',
                symbol: '',
                displaySymbol: '--',
                lastDrawBucket: -1,
                dirty: true
            }
        };

        this.initializeSceneObjects();
        this.refreshFlagSymbols();
        this.applyThemeVisibility();
    }

    private isMemeThemeActive(): boolean {
        return this.config.enabled && this.config.theme === 'meme-arena';
    }

    private initializeSceneObjects(): void {
        if (this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bg)) {
            this.ensureBgImage();
        }
        if (this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bgSoft)) {
            this.ensureSoftBgImage();
        }
        if (this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.crowdAtlas)) {
            this.ensureCrowdSprites();
        }

        if (typeof this.scene.add?.graphics === 'function') {
            this.lightingG = this.scene.add.graphics().setDepth(0.8);
            this.railMaskG = this.scene.add.graphics().setDepth(1.45);
            this.scrimG = this.scene.add.graphics().setDepth(4.2);
            this.effectsG = this.scene.add.graphics().setDepth(4.6);
            this.drawRailMask();
        }

        this.createFlagObjects(this.flags.left, LEFT_FLAG_POS.x, LEFT_FLAG_POS.y, LEFT_FLAG_POS.rotation);
        this.createFlagObjects(this.flags.right, RIGHT_FLAG_POS.x, RIGHT_FLAG_POS.y, RIGHT_FLAG_POS.rotation);
    }

    private ensureBgImage(): void {
        if (this.memeBg || !this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bg)) return;
        this.memeBg = this.scene.add.image(480, 270, MEME_ARENA_ASSET_KEYS.bg)
            .setDisplaySize(960, 540)
            .setDepth(0.2)
            .setVisible(this.isMemeThemeActive());
    }

    private ensureSoftBgImage(): void {
        if (this.memeBgSoft || !this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bgSoft)) return;
        this.memeBgSoft = this.scene.add.image(480, 270, MEME_ARENA_ASSET_KEYS.bgSoft)
            .setDisplaySize(960, 540)
            .setDepth(0.35)
            .setAlpha(this.config.blurLevel)
            .setVisible(this.isMemeThemeActive());
    }

    private ensureCrowdSprites(): void {
        if (this.crowdSprites.length > 0 || !this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.crowdAtlas)) {
            return;
        }
        const tex = this.scene.textures.get(MEME_ARENA_ASSET_KEYS.crowdAtlas);
        if (!this.crowdAtlasSliced && tex && typeof tex.add === 'function') {
            for (let row = 0; row < CROWD_FRAME_ROWS; row++) {
                for (let col = 0; col < CROWD_FRAME_COLS; col++) {
                    const idx = row * CROWD_FRAME_COLS + col;
                    tex.add(`fan-${idx}`, 0, col * CROWD_FRAME_SIZE, row * CROWD_FRAME_SIZE, CROWD_FRAME_SIZE, CROWD_FRAME_SIZE);
                }
            }
            this.crowdAtlasSliced = true;
        }

        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            const sprite = this.scene.add.image(slot.x, slot.y, MEME_ARENA_ASSET_KEYS.crowdAtlas, 'fan-0')
                .setOrigin(0.5, 0.89)
                .setScale(slot.baseScale)
                .setRotation(slot.baseRotation)
                .setFlipX(slot.flipX)
                .setDepth(slot.tier === 0 ? 1.15 : 1.32)
                .setVisible(false);
            const tint = slot.side === 'left'
                ? (slot.tier === 1 ? 0xd4e6b5 : 0xacc494)
                : (slot.tier === 1 ? 0xace0e4 : 0x87bec6);
            (sprite as { setTint?: (color: number) => void }).setTint?.(tint);
            this.crowdSprites.push(sprite);
        }
    }

    private drawRailMask(): void {
        const g = this.railMaskG;
        if (!g) return;
        g.clear();
        const drawSideRail = (side: 'left' | 'right'): void => {
            const steps = 14;
            const pts: Array<{ x: number; y: number }> = [];
            for (let s = 0; s <= steps; s++) {
                const u = s / steps;
                const x = side === 'left' ? u * 272 : 960 - u * 272;
                const y = evaluateStandRailY(u);
                pts.push({ x, y });
            }
            // Dark metallic balcony rail cap hiding bottom edge of front-row dynamic fans
            g.fillStyle(0x0b121b, 0.94);
            const poly: Array<{ x: number; y: number }> = [...pts];
            for (let s = steps; s >= 0; s--) {
                poly.push({ x: pts[s].x, y: pts[s].y + 12 });
            }
            if (typeof (g as { fillPoints?: (points: Array<{ x: number; y: number }>, close?: boolean) => void }).fillPoints === 'function') {
                g.fillPoints(poly, true);
            }
            // Subtle side-colored upper rim highlight along the balcony lip
            const rimColor = side === 'left' ? MEME_ARENA_PALETTE.leftLime : MEME_ARENA_PALETTE.rightPetrol;
            if (typeof (g as { lineStyle?: (w: number, c: number, a?: number) => void }).lineStyle === 'function'
                && typeof (g as { strokePoints?: (points: Array<{ x: number; y: number }>) => void }).strokePoints === 'function') {
                (g as unknown as { lineStyle: (w: number, c: number, a: number) => void }).lineStyle(2, rimColor, 0.36);
                (g as unknown as { strokePoints: (points: Array<{ x: number; y: number }>) => void }).strokePoints(pts);
            }
        };
        drawSideRail('left');
        drawSideRail('right');
    }

    private createFlagObjects(flag: FlagBannerState, x: number, y: number, rotation: number): void {
        if (typeof this.scene.textures?.createCanvas !== 'function') {
            return;
        }
        if (this.scene.textures.exists(flag.textureKey)) {
            this.scene.textures.remove(flag.textureKey);
        }
        const canvasTex = this.scene.textures.createCanvas(
            flag.textureKey,
            FLAG_TEX_WIDTH * FLAG_TEX_SUPERSAMPLE,
            FLAG_TEX_HEIGHT * FLAG_TEX_SUPERSAMPLE
        );
        if (!canvasTex) return;
        flag.canvasTex = canvasTex;
        flag.image = this.scene.add.image(x, y, flag.textureKey)
            .setOrigin(0.5, 0)
            .setDisplaySize(FLAG_DISPLAY_WIDTH, FLAG_DISPLAY_HEIGHT)
            .setRotation(rotation)
            .setDepth(1.6)
            .setVisible(false);
    }

    public notifyTextureLoaded(key: string): void {
        if (this.disposed) return;
        if (key === MEME_ARENA_ASSET_KEYS.bg) {
            this.ensureBgImage();
            this.applyThemeVisibility();
        } else if (key === MEME_ARENA_ASSET_KEYS.bgSoft) {
            this.ensureSoftBgImage();
            this.applyThemeVisibility();
        } else if (key === MEME_ARENA_ASSET_KEYS.crowdAtlas) {
            this.ensureCrowdSprites();
            this.applyThemeVisibility();
        } else if (key === MEME_ARENA_ASSET_KEYS.flagCloth) {
            this.flags.left.dirty = true;
            this.flags.right.dirty = true;
        } else if (key.startsWith('arena-coin-') || key.startsWith('meme-flag-coin-')) {
            this.flags.left.dirty = true;
            this.flags.right.dirty = true;
        }
    }

    public setConfig(config: Partial<ArenaEnvironmentConfig>): void {
        if (this.disposed) return;
        this.config = normalizeArenaEnvironmentConfig({
            ...this.config,
            ...config,
            availableAssets: config.availableAssets ?? this.config.availableAssets
        });
        this.refreshFlagSymbols();
        this.lastLightBucket = -1;
        this.lastEffectsBucket = -1;
        this.flags.left.dirty = true;
        this.flags.right.dirty = true;
        this.applyThemeVisibility();
    }

    public getConfig(): ArenaEnvironmentConfig {
        return { ...this.config };
    }

    public setMarketSentiment(sentiment?: FearGreedMood | number | string | null): void {
        this.setConfig({ fearGreedMood: resolveFearGreedMood(sentiment) });
    }

    public setSymbols(leftSymbol: string, rightSymbol: string): void {
        this.matchLeftSymbol = leftSymbol || 'LSK';
        this.matchRightSymbol = rightSymbol || 'BMT';
        this.refreshFlagSymbols();
    }

    public getStatus(): ArenaEnvironmentStatus {
        const memeActive = this.isMemeThemeActive();
        let activeCrowd = 0;
        for (const sprite of this.crowdSprites) {
            if (sprite.visible) activeCrowd++;
        }
        return {
            activeTheme: memeActive ? 'meme-arena' : 'classic',
            memeActive,
            bgReady: Boolean(this.memeBg && this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bg)),
            bgSoftReady: Boolean(this.memeBgSoft && this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.bgSoft)),
            crowdReady: this.crowdSprites.length > 0,
            flagClothReady: Boolean(this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.flagCloth)),
            crowdSpritesActive: activeCrowd
        };
    }

    private refreshFlagSymbols(): void {
        const leftRaw = this.config.leftFlagSymbol || this.matchLeftSymbol;
        const rightRaw = this.config.rightFlagSymbol || this.matchRightSymbol;
        this.updateFlagSymbol(this.flags.left, leftRaw);
        this.updateFlagSymbol(this.flags.right, rightRaw);
    }

    private updateFlagSymbol(flag: FlagBannerState, rawSymbol: string): void {
        const display = formatDisplaySymbol(rawSymbol).slice(0, 8) || '--';
        const normalized = /^[A-Z0-9]{1,20}$/.test(display) && display !== 'NOICON' ? display : '';
        if (flag.symbol === normalized && flag.displaySymbol === display) {
            return;
        }
        flag.symbol = normalized;
        flag.displaySymbol = display;
        flag.dirty = true;

        if (!normalized || !this.scene.textures || !this.scene.load) {
            return;
        }

        const sharedKey = `arena-coin-${normalized}`;
        const ownedKey = `meme-flag-coin-${normalized}`;
        if (this.scene.textures.exists(sharedKey) || this.scene.textures.exists(ownedKey)) {
            return;
        }

        if (this.loadingFlagLogos.has(ownedKey)) {
            return;
        }

        this.loadingFlagLogos.add(ownedKey);
        const onComplete = (): void => {
            this.scene.load.off(`filecomplete-image-${ownedKey}`, onComplete);
            this.scene.load.off('loaderror', onError);
            this.loadingFlagLogos.delete(ownedKey);
            this.ownedFlagLogoTextures.add(ownedKey);
            if (!this.disposed) {
                this.flags.left.dirty = true;
                this.flags.right.dirty = true;
            }
        };
        const onError = (file: Phaser.Loader.File): void => {
            if (file?.key !== ownedKey) return;
            this.scene.load.off(`filecomplete-image-${ownedKey}`, onComplete);
            this.scene.load.off('loaderror', onError);
            this.loadingFlagLogos.delete(ownedKey);
        };

        this.scene.load.once(`filecomplete-image-${ownedKey}`, onComplete);
        this.scene.load.on('loaderror', onError);
        this.scene.load.image(ownedKey, `/futurebol/team-logo/${encodeURIComponent(normalized)}`);
        if (!this.scene.load.isLoading()) {
            this.scene.load.start();
        }
    }

    private resolveLogoTextureKey(symbol: string): string | null {
        if (!symbol || !this.scene.textures) return null;
        const shared = `arena-coin-${symbol}`;
        if (this.scene.textures.exists(shared)) return shared;
        const owned = `meme-flag-coin-${symbol}`;
        if (this.scene.textures.exists(owned)) return owned;
        return null;
    }

    private applyThemeVisibility(): void {
        const memeActive = this.isMemeThemeActive();
        const hasMemeBg = Boolean(this.memeBg);
        const hasSoftBg = Boolean(this.memeBgSoft);

        if (this.classicBg) {
            this.classicBg.setVisible(!memeActive || !hasMemeBg);
        }
        if (this.memeBg) {
            this.memeBg.setVisible(memeActive);
        }
        if (this.memeBgSoft) {
            this.memeBgSoft.setVisible(memeActive && hasSoftBg && this.config.blurLevel > 0.02);
            this.memeBgSoft.setAlpha(this.config.blurLevel);
        }

        this.lightingG?.setVisible(memeActive);
        this.railMaskG?.setVisible(memeActive);
        this.scrimG?.setVisible(memeActive);
        this.effectsG?.setVisible(memeActive);

        const flagsVisible = memeActive && this.config.flagsEnabled;
        this.flags.left.image?.setVisible(flagsVisible);
        this.flags.right.image?.setVisible(flagsVisible);

        if (!memeActive || !this.config.crowdEnabled) {
            for (const sprite of this.crowdSprites) {
                sprite.setVisible(false);
            }
        }
    }

    public update(
        visualTimeMs: number,
        leftPercent: number,
        rightPercent: number,
        isFinished: boolean,
        officialResult: ArenaPressureResult
    ): void {
        if (this.disposed) return;

        if (!this.isMemeThemeActive()) {
            this.applyThemeVisibility();
            return;
        }

        const timeSec = Math.max(0, visualTimeMs) / 1000;
        evaluateArenaEnvironment(
            timeSec,
            leftPercent,
            rightPercent,
            isFinished,
            officialResult,
            this.config,
            this.slots,
            this.seed,
            this.reducedMotion,
            this.frame
        );

        // Background DoF cross-fade
        if (this.memeBgSoft) {
            const softAlpha = this.frame.lighting.softBgAlpha;
            this.memeBgSoft.setVisible(softAlpha > 0.02);
            this.memeBgSoft.setAlpha(softAlpha);
        }

        // Layer B — Crowd sprites
        if (this.config.crowdEnabled && this.crowdSprites.length > 0) {
            for (let i = 0; i < this.crowdSprites.length && i < this.frame.fans.length; i++) {
                const sprite = this.crowdSprites[i];
                const slot = this.slots[i];
                const fan = this.frame.fans[i];
                if (!fan.visible) {
                    sprite.setVisible(false);
                    continue;
                }
                sprite.setVisible(true);
                const frameName = `fan-${fan.spriteFrame}`;
                if (sprite.frame?.name !== frameName) {
                    sprite.setFrame(frameName);
                }
                sprite.setPosition(slot.x + fan.offsetX, slot.y + fan.offsetY);
                sprite.setRotation(fan.rotation);
                sprite.setScale(fan.scaleX, fan.scaleY);
                sprite.setAlpha(fan.alpha);
            }
        } else {
            for (const sprite of this.crowdSprites) {
                sprite.setVisible(false);
            }
        }

        // Layer D — Lighting & Contrast Scrim (quantized at 24 FPS)
        const lightBucket = Math.floor(visualTimeMs / 42);
        if (lightBucket !== this.lastLightBucket) {
            this.lastLightBucket = lightBucket;
            this.renderLightingAndScrim();
        }

        // Layer C — Dynamic Flags (quantized at 20 FPS)
        const flagBucket = Math.floor(visualTimeMs / 50);
        if (this.config.flagsEnabled) {
            this.renderFlagIfDue(this.flags.left, flagBucket, timeSec, this.frame.left.flagIntensity, 0.0);
            this.renderFlagIfDue(this.flags.right, flagBucket, timeSec, this.frame.right.flagIntensity, 1.45);
        } else {
            this.flags.left.image?.setVisible(false);
            this.flags.right.image?.setVisible(false);
        }

        // Layer E — Pooled Environmental Effects (quantized at 24 FPS)
        const fxBucket = Math.floor(visualTimeMs / 42);
        if (fxBucket !== this.lastEffectsBucket) {
            this.lastEffectsBucket = fxBucket;
            this.renderEffects();
        }
    }

    public syncToState(
        visualTimeMs: number,
        leftPercent: number,
        rightPercent: number,
        isFinished: boolean,
        officialResult: ArenaPressureResult
    ): void {
        this.lastLightBucket = -1;
        this.lastEffectsBucket = -1;
        this.flags.left.lastDrawBucket = -1;
        this.flags.right.lastDrawBucket = -1;
        this.flags.left.dirty = true;
        this.flags.right.dirty = true;
        this.update(visualTimeMs, leftPercent, rightPercent, isFinished, officialResult);
    }

    private renderLightingAndScrim(): void {
        const lg = this.lightingG;
        const sg = this.scrimG;
        const l = this.frame.lighting;

        if (lg) {
            lg.clear();
            // Left lime-green volumetric spotlight beams aligned to real ceiling fixtures (55,8) & (315,48)
            lg.fillStyle(MEME_ARENA_PALETTE.leftLime, l.leftBeamAlpha);
            lg.fillTriangle(55, 8, 12 + l.beamSwingLeft, 360, 275 + l.beamSwingLeft * 0.55, 360);
            lg.fillStyle(MEME_ARENA_PALETTE.leftLimeBright, l.leftBeamAlpha * 0.52);
            lg.fillTriangle(315, 48, 220 + l.beamSwingLeft * 0.4, 345, 345 + l.beamSwingLeft * 0.45, 345);

            // Real reflective floor pool (horizon is at y=368)
            lg.fillStyle(MEME_ARENA_PALETTE.leftLime, l.leftFloorAlpha);
            lg.fillEllipse(185, 438, 285, 56);

            // Right petrol-blue volumetric spotlight beams aligned to real ceiling fixtures (905,8) & (645,48)
            lg.fillStyle(MEME_ARENA_PALETTE.rightPetrol, l.rightBeamAlpha);
            lg.fillTriangle(905, 8, 685 + l.beamSwingRight * 0.55, 360, 948 + l.beamSwingRight, 360);
            lg.fillStyle(MEME_ARENA_PALETTE.rightPetrolBright, l.rightBeamAlpha * 0.52);
            lg.fillTriangle(645, 48, 615 + l.beamSwingRight * 0.45, 345, 740 + l.beamSwingRight * 0.4, 345);

            lg.fillStyle(MEME_ARENA_PALETTE.rightPetrol, l.rightFloorAlpha);
            lg.fillEllipse(775, 438, 285, 56);
        }

        if (sg) {
            sg.clear();
            // Subtle atmospheric contrast control over stands (y>=152) without darkening upper flags
            sg.fillStyle(0x060b14, l.scrimAlpha);
            sg.fillRect(0, 152, 300, 108);
            sg.fillRect(660, 152, 300, 108);

            // Center dark depth cushion behind the wheel
            sg.fillStyle(0x070e1a, l.scrimAlpha * 0.85);
            sg.fillEllipse(480, 275, 440, 320);

            // Fear & Greed global atmosphere grade
            if (l.moodTintAlpha > 0.005) {
                sg.fillStyle(l.moodTintColor, l.moodTintAlpha);
                sg.fillRect(0, 0, 960, 540);
            }

            // Perimeter vignette frame (stays away from center stage)
            sg.fillStyle(0x03070f, l.vignetteAlpha);
            sg.fillRect(0, 0, 52, 540);
            sg.fillRect(908, 0, 52, 540);
            sg.fillRect(52, 0, 856, 72);
            sg.fillRect(52, 464, 856, 76);
        }
    }

    private renderFlagIfDue(
        flag: FlagBannerState,
        bucket: number,
        timeSec: number,
        intensity: number,
        phaseOffset: number
    ): void {
        if (!flag.image || !flag.canvasTex) return;
        flag.image.setVisible(true);
        flag.image.setAlpha(clamp(0.92 - this.config.blurLevel * 0.14, 0.74, 0.94));

        if (!flag.dirty && bucket === flag.lastDrawBucket) {
            return;
        }
        flag.lastDrawBucket = bucket;
        flag.dirty = false;

        const ctx = flag.canvasTex.getContext();
        if (!ctx) return;

        ctx.save();
        if (typeof (ctx as { setTransform?: (a: number, b: number, c: number, d: number, e: number, f: number) => void }).setTransform === 'function') {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
        ctx.clearRect(0, 0, FLAG_TEX_WIDTH * FLAG_TEX_SUPERSAMPLE, FLAG_TEX_HEIGHT * FLAG_TEX_SUPERSAMPLE);
        if (typeof (ctx as { scale?: (x: number, y: number) => void }).scale === 'function') {
            ctx.scale(FLAG_TEX_SUPERSAMPLE, FLAG_TEX_SUPERSAMPLE);
        }

        const bannerLeft = 16;
        const bannerWidth = 120;
        const bannerTop = 10;
        const bannerHeight = 72;

        if ('filter' in ctx && this.config.blurLevel > 0.20) {
            const pxBlur = (0.20 + this.config.blurLevel * 0.28).toFixed(2);
            (ctx as CanvasRenderingContext2D).filter = `blur(${pxBlur}px)`;
        }

        // Steel suspension struts & mounting brackets anchoring banner to the upper stadium truss
        const leftStrutX = bannerLeft + 16;
        const rightStrutX = bannerLeft + bannerWidth - 19;
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(leftStrutX, 0, 4, bannerTop - 2);
        ctx.fillRect(rightStrutX, 0, 4, bannerTop - 2);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(leftStrutX + 1, 0, 1, bannerTop - 2);
        ctx.fillRect(rightStrutX + 1, 0, 1, bannerTop - 2);
        ctx.fillStyle = '#475569';
        ctx.fillRect(leftStrutX - 2, bannerTop - 5, 8, 3);
        ctx.fillRect(rightStrutX - 2, bannerTop - 5, 8, 3);

        // Horizontal stadium banner crossbar + subtle underside shadow
        ctx.fillStyle = '#090f18';
        ctx.fillRect(bannerLeft - 4, bannerTop - 1, bannerWidth + 8, 3);
        ctx.fillStyle = '#334155';
        ctx.fillRect(bannerLeft - 5, bannerTop - 4, bannerWidth + 10, 4);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(bannerLeft - 5, bannerTop - 4, bannerWidth + 10, 2);

        const clothTexExists = this.scene.textures?.exists(MEME_ARENA_ASSET_KEYS.flagCloth);
        const clothImg = clothTexExists
            ? (this.scene.textures.get(MEME_ARENA_ASSET_KEYS.flagCloth).getSourceImage() as CanvasImageSource | undefined)
            : undefined;
        const logoKey = this.resolveLogoTextureKey(flag.symbol);
        const logoImg = logoKey
            ? (this.scene.textures.get(logoKey).getSourceImage() as CanvasImageSource & { width?: number; height?: number } | undefined)
            : undefined;

        const baseFill = flag.side === 'left' ? '#1e320f' : '#092d2e';
        const rimFill = flag.side === 'left' ? MEME_ARENA_PALETTE.leftLimeHex : MEME_ARENA_PALETTE.rightPetrolHex;
        const brightHex = flag.side === 'left' ? MEME_ARENA_PALETTE.leftLimeBrightHex : MEME_ARENA_PALETTE.rightPetrolBrightHex;

        // Render vertical fabric strips with wave displacement and fold shading
        const stripW = 3;
        for (let sx = 0; sx < bannerWidth; sx += stripW) {
            const u = sx / bannerWidth;
            const wave = computeFlagColumnWave(u, timeSec, this.reducedMotion ? 0 : intensity, phaseOffset);
            const dx = bannerLeft + sx;
            const dy = bannerTop + wave.dy;

            ctx.save();
            ctx.fillStyle = baseFill;
            ctx.fillRect(dx, dy, stripW, bannerHeight);

            if (clothImg) {
                try {
                    ctx.globalAlpha = 0.28;
                    ctx.drawImage(
                        clothImg,
                        Math.floor(u * 250),
                        0,
                        Math.max(2, Math.floor((stripW / bannerWidth) * 256)),
                        160,
                        dx,
                        dy,
                        stripW,
                        bannerHeight
                    );
                } catch {
                    // Ignore non-drawable mock textures in headless tests
                }
            }

            // Side accent borders
            ctx.globalAlpha = 0.65;
            ctx.fillStyle = rimFill;
            ctx.fillRect(dx, dy, stripW, 3);
            ctx.fillRect(dx, dy + bannerHeight - 3, stripW, 3);

            // Fold shadow / highlight
            if (wave.shade < 1) {
                ctx.globalAlpha = (1 - wave.shade) * 0.78;
                ctx.fillStyle = '#040810';
                ctx.fillRect(dx, dy, stripW, bannerHeight);
            } else if (wave.shade > 1) {
                ctx.globalAlpha = (wave.shade - 1) * 0.45;
                ctx.fillStyle = brightHex;
                ctx.fillRect(dx, dy, stripW, bannerHeight);
            }
            ctx.restore();
        }

        // Atmospheric fabric glaze over cloth BEFORE drawing emblem so icon stays legible
        ctx.save();
        ctx.fillStyle = 'rgba(6, 12, 22, 0.14)';
        ctx.fillRect(bannerLeft, bannerTop, bannerWidth, bannerHeight);
        ctx.restore();

        // Center emblem (real participant logo sliced by column with dampened wave to preserve readability)
        const emblemSize = 46;
        const emblemLeft = bannerLeft + (bannerWidth - emblemSize) / 2;
        const emblemTop = bannerTop + (bannerHeight - emblemSize) / 2;
        const centerWave = computeFlagColumnWave(0.5, timeSec, this.reducedMotion ? 0 : intensity, phaseOffset);
        const centerX = bannerLeft + bannerWidth / 2;
        const centerY = bannerTop + bannerHeight / 2 + centerWave.dy * 0.55;

        // Soft medallion shadow + high-contrast backing disc for instant coin recognition
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = '#020610';
        ctx.beginPath();
        ctx.arc(centerX, centerY + 2, 28, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.90;
        ctx.fillStyle = '#0c1726';
        ctx.beginPath();
        ctx.arc(centerX, centerY, 27, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = brightHex;
        ctx.stroke();

        ctx.globalAlpha = 0.30;
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(centerX, centerY, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        let drewLogo = false;
        if (logoImg && Number(logoImg.width) > 0 && Number(logoImg.height) > 0) {
            const srcW = Number(logoImg.width);
            const srcH = Number(logoImg.height);
            try {
                for (let lx = 0; lx < emblemSize; lx += 2) {
                    const u = (emblemLeft - bannerLeft + lx) / bannerWidth;
                    const wave = computeFlagColumnWave(u, timeSec, this.reducedMotion ? 0 : intensity, phaseOffset);
                    const dampedDy = centerWave.dy * 0.55 + (wave.dy - centerWave.dy) * 0.45;
                    const sSliceX = (lx / emblemSize) * srcW;
                    const sSliceW = Math.max(1, (2 / emblemSize) * srcW);
                    ctx.drawImage(
                        logoImg,
                        sSliceX,
                        0,
                        sSliceW,
                        srcH,
                        emblemLeft + lx,
                        emblemTop + dampedDy,
                        2,
                        emblemSize
                    );
                }
                drewLogo = true;
            } catch {
                drewLogo = false;
            }
        }

        if (!drewLogo) {
            ctx.save();
            ctx.font = '900 15px Inter, Montserrat, "Segoe UI", Arial, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#020610';
            ctx.strokeText(flag.displaySymbol, centerX, centerY, emblemSize + 4);
            ctx.fillStyle = '#f8fafc';
            ctx.fillText(flag.displaySymbol, centerX, centerY, emblemSize + 4);
            ctx.restore();
        }

        // Subtle cohesion glaze (only 5% so icon contrast stays crisp while matching scene depth)
        ctx.save();
        ctx.fillStyle = 'rgba(6, 12, 22, 0.05)';
        ctx.fillRect(bannerLeft, bannerTop - 4, bannerWidth, bannerHeight + 10);
        ctx.restore();

        ctx.restore();
        flag.canvasTex.refresh();
    }

    private renderEffects(): void {
        const g = this.effectsG;
        if (!g) return;
        g.clear();

        for (let i = 0; i < this.frame.motes.length; i++) {
            const m = this.frame.motes[i];
            if (!m.active || m.alpha <= 0.01) continue;
            g.fillStyle(m.color, m.alpha);
            g.fillCircle(m.x, m.y, m.radius);
        }

        for (let i = 0; i < this.frame.confetti.length; i++) {
            const c = this.frame.confetti[i];
            if (!c.active || c.alpha <= 0.01) continue;
            g.fillStyle(c.color, c.alpha);
            const cos = Math.cos(c.rotation);
            const sin = Math.sin(c.rotation);
            const hw = c.width * 0.5;
            const hh = c.height * 0.5;
            g.fillPoints([
                { x: c.x + (-hw * cos - -hh * sin), y: c.y + (-hw * sin + -hh * cos) },
                { x: c.x + (hw * cos - -hh * sin), y: c.y + (hw * sin + -hh * cos) },
                { x: c.x + (hw * cos - hh * sin), y: c.y + (hw * sin + hh * cos) },
                { x: c.x + (-hw * cos - hh * sin), y: c.y + (-hw * sin + hh * cos) }
            ], true);
        }
    }

    public destroy(): void {
        if (this.disposed) return;
        this.disposed = true;

        this.memeBg?.destroy();
        this.memeBg = undefined;
        this.memeBgSoft?.destroy();
        this.memeBgSoft = undefined;

        this.lightingG?.destroy();
        this.lightingG = undefined;
        this.railMaskG?.destroy();
        this.railMaskG = undefined;
        this.scrimG?.destroy();
        this.scrimG = undefined;
        this.effectsG?.destroy();
        this.effectsG = undefined;

        for (const sprite of this.crowdSprites) {
            sprite.destroy();
        }
        this.crowdSprites = [];

        for (const flag of [this.flags.left, this.flags.right]) {
            flag.image?.destroy();
            flag.image = undefined;
            flag.canvasTex = undefined;
            if (this.scene.textures?.exists(flag.textureKey)) {
                this.scene.textures.remove(flag.textureKey);
            }
        }

        for (const key of this.ownedFlagLogoTextures) {
            if (this.scene.textures?.exists(key)) {
                this.scene.textures.remove(key);
            }
        }
        this.ownedFlagLogoTextures.clear();
        this.loadingFlagLogos.clear();
    }
}
