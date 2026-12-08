import type Phaser from 'phaser';
import { PressureVisualState, PressureVisualStateMachine, PRESSURE_SPRITE_KEYS } from './pressure-visual.js';
import { CandleTeamManager } from './candles.js';
import type { RopePoint } from './model.js';
import {
    ArenaMicroMotionFrame,
    createArenaMicroMotionFrame,
    evaluateArenaMicroMotion,
    MicroMotionConfig,
    normalizeMicroMotionConfig,
    RopeMicroMotion,
    SideMicroMotion,
    transformGripPoint
} from './micro-motion.js';

type Side = 'buy' | 'sell';

interface MemberLayout {
    image: Phaser.GameObjects.Image;
    sourceIndex: number;
    slotIndex: number;
    baseX: number;
    baseY: number;
    baseDisplayWidth: number;
    baseDisplayHeight: number;
    localGripX: number;
    localGripY: number;
}

interface Trio {
    key: string;
    intact: boolean;
    members: MemberLayout[];
    images: Phaser.GameObjects.Image[];
}

interface FadingTrio {
    side: Side;
    trio: Trio;
}

type SpriteSections = { cuts: [number, number]; centers: [number, number, number] };

// Sections follow transparent gaps where possible. Centers come from visible alpha.
const SECTIONS: Record<string, SpriteSections> = {
    buy_state_1_balanced: { cuts: [450, 722], centers: [300, 586, 912] },
    buy_state_2_advantage: { cuts: [434, 726], centers: [262, 580, 896] },
    buy_state_2_pressed: { cuts: [400, 738], centers: [286, 569, 890] },
    buy_state_3_dominant: { cuts: [396, 736], centers: [230, 566, 926] },
    buy_state_3_struggling: { cuts: [432, 776], centers: [288, 604, 926] },
    buy_state_4_collapsed: { cuts: [378, 672], centers: [254, 525, 870] },
    buy_state_4_extreme: { cuts: [448, 772], centers: [255, 610, 950] },
    sell_state_1_balanced: { cuts: [402, 700], centers: [258, 551, 908] },
    sell_state_2_advantage: { cuts: [404, 722], centers: [240, 563, 914] },
    sell_state_2_pressed: { cuts: [458, 732], centers: [278, 595, 890] },
    sell_state_3_dominant: { cuts: [404, 816], centers: [240, 610, 971] },
    sell_state_3_struggling: { cuts: [410, 726], centers: [264, 568, 898] },
    sell_state_4_collapsed: { cuts: [466, 744], centers: [276, 605, 932] },
    sell_state_4_extreme: { cuts: [436, 682], centers: [322, 559, 841] }
};

const SOURCE_WIDTH = 1200;
const SOURCE_HEIGHT = 528;
const BASE_WIDTH = 412.5;
const BASE_HEIGHT = 181.25;
const GROUND_Y = 434;
const ROPE_Y = 350;
const TRACTION_SCALE = (GROUND_Y - ROPE_Y) / (GROUND_Y - 361);
const HAND_HEIGHT_FROM_BOTTOM = (GROUND_Y - 361) / BASE_HEIGHT;

// Inner member stays outside the wheel's x=275..685 sprite bounds.
const LEFT_INNER_X = 174;
const RIGHT_INNER_X = 786;
const TEAM_SPACING = 49;
const HAND_OFFSET_TOWARD_GAUGE = 30;
const INTACT_PRESSED_KEY = 'buy_state_2_pressed';
const INTACT_PRESSED_X = 143;
const INTACT_PRESSED_WIDTH = 335;
const INTACT_PRESSED_HEIGHT = 335 * SOURCE_HEIGHT / SOURCE_WIDTH;
const INTACT_LOCAL_GRIPS: readonly [number, number][] = [
    [79 - INTACT_PRESSED_X, -69],
    [165 - INTACT_PRESSED_X, -69],
    [249 - INTACT_PRESSED_X, -69]
];

function characterScale(key: string): number {
    return key.endsWith('_collapsed') ? 1 : TRACTION_SCALE;
}

function memberCenter(side: Side, sourceIndex: number): number {
    return side === 'buy'
        ? LEFT_INNER_X - sourceIndex * TEAM_SPACING
        : RIGHT_INNER_X + (2 - sourceIndex) * TEAM_SPACING;
}

function smoothstepRatio(elapsed: number, duration: number): number {
    if (duration <= 0) return 1;
    const t = Math.max(0, Math.min(1, elapsed / duration));
    return t * t * (3 - 2 * t);
}

export class PressureArt {
    private readonly machine: PressureVisualStateMachine;
    private readonly active: Partial<Record<Side, Trio>> = {};
    private readonly pending: Partial<Record<Side, { key: string; duration: number }>> = {};
    private readonly slicedKeys = new Set<string>();
    private readonly fading = new Set<FadingTrio>();
    private readonly gripScratch: Record<Side, RopePoint[]> = {
        buy: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
        sell: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
    };
    private readonly transitionFromGrips: Record<Side, RopePoint[]> = {
        buy: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
        sell: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
    };
    private readonly transitionActive: Record<Side, boolean> = { buy: false, sell: false };
    private readonly transitionStartedAt: Record<Side, number> = { buy: 0, sell: 0 };
    private readonly transitionDuration: Record<Side, number> = { buy: 0, sell: 0 };
    private readonly emptyGrips: RopePoint[] = [];
    private readonly available: boolean;
    private readonly motionFrame: ArenaMicroMotionFrame = createArenaMicroMotionFrame();
    private microMotionSeed: number;
    private microMotionConfig: MicroMotionConfig;
    private lastTime = 0;
    private lastBuy: number;
    private lastSell: number;
    private hasUpdated = false;
    private destroyed = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly candles: CandleTeamManager,
        private readonly reducedMotion: boolean,
        initialBuy: number,
        microMotionSeed: number = 20261120,
        microMotionConfig?: Partial<MicroMotionConfig>
    ) {
        this.machine = new PressureVisualStateMachine(initialBuy, 100 - initialBuy);
        this.microMotionSeed = Number.isFinite(microMotionSeed) ? (Math.trunc(microMotionSeed) >>> 0) || 20261120 : 20261120;
        this.microMotionConfig = normalizeMicroMotionConfig(microMotionConfig);
        this.lastBuy = initialBuy;
        this.lastSell = 100 - initialBuy;

        const initial = this.machine.state;
        this.available = this.scene.textures.exists(initial.buy) && this.scene.textures.exists(initial.sell);
        if (this.available) {
            for (const key of PRESSURE_SPRITE_KEYS) {
                if (this.scene.textures.exists(key)) {
                    this.ensureSliced(key);
                }
            }
            this.candles.setCharactersVisible(false);
            this.show('buy', initial.buy, 0);
            this.show('sell', initial.sell, 0);
        }
    }

    get state(): PressureVisualState { return this.machine.state; }

    public setMicroMotionConfig(config: Partial<MicroMotionConfig>): void {
        this.microMotionConfig = normalizeMicroMotionConfig({ ...this.microMotionConfig, ...config });
        if (this.available && this.hasUpdated && !this.destroyed) {
            this.evaluateAndApplyMicroMotion(this.lastTime, this.lastBuy, this.lastSell);
        }
    }

    public getMicroMotionConfig(): MicroMotionConfig {
        return { ...this.microMotionConfig };
    }

    public setMicroMotionSeed(seed: number): void {
        this.microMotionSeed = Number.isFinite(seed) ? (Math.trunc(seed) >>> 0) || 20261120 : 20261120;
        if (this.available && this.hasUpdated && !this.destroyed) {
            this.evaluateAndApplyMicroMotion(this.lastTime, this.lastBuy, this.lastSell);
        }
    }

    public getRopeMicroMotion(): RopeMicroMotion {
        return this.motionFrame.rope;
    }

    /** Registers slices for a texture loaded progressively after scene start and applies any pending state. */
    public notifyTextureLoaded(key: string): void {
        if (this.destroyed || !this.available || !SECTIONS[key] || !this.scene.textures.exists(key)) return;
        this.ensureSliced(key);
        for (const side of ['buy', 'sell'] as const) {
            const waiting = this.pending[side];
            if (waiting && waiting.key === key) {
                this.requestShow(side, key, waiting.duration);
                const trio = this.active[side];
                if (trio && this.hasUpdated) {
                    this.applyMicroMotionToTrio(trio, this.motionFrame[side]);
                }
            }
        }
    }

    private ensureSliced(key: string): void {
        if (this.slicedKeys.has(key) || !SECTIONS[key] || !this.scene.textures.exists(key)) return;
        const texture = this.scene.textures.get(key);
        const boundaries = [0, ...SECTIONS[key].cuts, SOURCE_WIDTH];
        for (let index = 0; index < 3; index++) {
            texture.add(`member-${index}`, 0, boundaries[index], 0,
                boundaries[index + 1] - boundaries[index], SOURCE_HEIGHT);
        }
        this.slicedKeys.add(key);
    }

    getCharacterScale(side: Side): number | undefined {
        const trio = this.active[side];
        return trio ? trio.images[0].displayHeight / BASE_HEIGHT : undefined;
    }

    getRopeGripPoints(side: Side): RopePoint[] | undefined {
        const trio = this.active[side];
        if (!trio) return undefined;
        if (trio.key === 'sell_state_4_extreme') return this.emptyGrips;
        const out = this.gripScratch[side];
        this.computeTrioGrips(side, trio, out);

        if (this.transitionActive[side]) {
            const elapsed = this.lastTime - this.transitionStartedAt[side];
            const duration = this.transitionDuration[side];
            if (elapsed >= 0 && elapsed < duration) {
                const mix = smoothstepRatio(elapsed, duration);
                const from = this.transitionFromGrips[side];
                for (let i = 0; i < 3; i++) {
                    out[i].x = from[i].x + (out[i].x - from[i].x) * mix;
                    out[i].y = from[i].y + (out[i].y - from[i].y) * mix;
                }
            } else {
                this.transitionActive[side] = false;
            }
        }
        return out;
    }

    private computeTrioGrips(side: Side, trio: Trio, out: RopePoint[]): void {
        const sideMotion = this.motionFrame[side];
        if (trio.intact) {
            const member = trio.members[0];
            const tx = sideMotion.intact;
            for (let i = 0; i < 3; i++) {
                const local = INTACT_LOCAL_GRIPS[i];
                transformGripPoint(member.baseX, member.baseY, local[0], local[1], tx, out[i]);
            }
            return;
        }

        // Order: out[0] = outer (slot 0), out[1] = middle (slot 1), out[2] = inner (slot 2)
        for (let i = 0; i < trio.members.length; i++) {
            const member = trio.members[i];
            const tx = sideMotion.members[member.slotIndex];
            transformGripPoint(
                member.baseX,
                member.baseY,
                member.localGripX,
                member.localGripY,
                tx,
                out[member.slotIndex]
            );
        }
    }

    update(time: number, buy: number, sell: number): void {
        this.lastTime = time;
        this.lastBuy = buy;
        this.lastSell = sell;
        this.hasUpdated = true;

        const previous = this.machine.state;
        const next = this.machine.update(buy, sell, time);
        if (!this.available) return;
        if (next.buy !== previous.buy) this.requestShow('buy', next.buy, 200);
        if (next.sell !== previous.sell) this.requestShow('sell', next.sell, 200);

        this.evaluateAndApplyMicroMotion(time, buy, sell);
    }

    /** Immediately positions characters at the target pressure state for deterministic seek. */
    public snapToPressure(buy: number, sell: number, time: number = 0): void {
        this.lastTime = time;
        this.lastBuy = buy;
        this.lastSell = sell;
        this.hasUpdated = true;
        this.transitionActive.buy = false;
        this.transitionActive.sell = false;

        const state = this.machine.reset(buy, sell, time);
        if (!this.available) return;

        for (const entry of this.fading) {
            for (const image of entry.trio.images) {
                this.scene.tweens.killTweensOf(image);
                image.destroy();
            }
        }
        this.fading.clear();

        this.requestShow('buy', state.buy, 0);
        this.requestShow('sell', state.sell, 0);
        this.evaluateAndApplyMicroMotion(time, buy, sell);
    }

    private evaluateAndApplyMicroMotion(time: number, buy: number, sell: number): void {
        evaluateArenaMicroMotion(
            time / 1000,
            buy,
            sell,
            this.microMotionSeed,
            this.microMotionConfig,
            this.reducedMotion,
            this.motionFrame
        );

        for (const side of ['buy', 'sell'] as const) {
            const trio = this.active[side];
            if (trio) {
                this.applyMicroMotionToTrio(trio, this.motionFrame[side]);
            }
        }
        for (const entry of this.fading) {
            this.applyMicroMotionToTrio(entry.trio, this.motionFrame[entry.side]);
        }
    }

    private applyMicroMotionToTrio(trio: Trio, sideMotion: SideMicroMotion): void {
        if (trio.intact) {
            const member = trio.members[0];
            const tx = sideMotion.intact;
            member.image.x = member.baseX + tx.offsetX;
            member.image.y = member.baseY + tx.offsetY;
            member.image.rotation = tx.rotation;
            member.image.displayWidth = member.baseDisplayWidth * tx.scaleX;
            member.image.displayHeight = member.baseDisplayHeight * tx.scaleY;
            return;
        }

        for (let i = 0; i < trio.members.length; i++) {
            const member = trio.members[i];
            const tx = sideMotion.members[member.slotIndex];
            member.image.x = member.baseX + tx.offsetX;
            member.image.y = member.baseY + tx.offsetY;
            member.image.rotation = tx.rotation;
            member.image.displayWidth = member.baseDisplayWidth * tx.scaleX;
            member.image.displayHeight = member.baseDisplayHeight * tx.scaleY;
        }
    }

    private requestShow(side: Side, key: string, duration: number): void {
        if (!this.scene.textures.exists(key)) {
            this.pending[side] = { key, duration };
            return;
        }
        this.pending[side] = undefined;
        const current = this.active[side];
        if (current && current.key === key) {
            if (duration === 0) {
                for (const image of current.images) {
                    this.scene.tweens.killTweensOf(image);
                    image.setAlpha(1);
                }
            }
            return;
        }
        this.ensureSliced(key);
        this.show(side, key, duration);
    }

    private show(side: Side, key: string, duration: number): void {
        const old = this.active[side];
        if (duration > 0 && !this.reducedMotion && old && old.key !== 'sell_state_4_extreme' && key !== 'sell_state_4_extreme') {
            const currentGrips = this.getRopeGripPoints(side);
            if (currentGrips && currentGrips.length === 3) {
                for (let i = 0; i < 3; i++) {
                    this.transitionFromGrips[side][i].x = currentGrips[i].x;
                    this.transitionFromGrips[side][i].y = currentGrips[i].y;
                }
                this.transitionActive[side] = true;
                this.transitionStartedAt[side] = this.lastTime;
                this.transitionDuration[side] = duration;
            } else {
                this.transitionActive[side] = false;
            }
        } else {
            this.transitionActive[side] = false;
        }

        let members: MemberLayout[];
        let intact = false;
        if (key === INTACT_PRESSED_KEY) {
            // The first two silhouettes overlap in this source; splitting them cuts a face.
            intact = true;
            const image = this.scene.add.image(INTACT_PRESSED_X, GROUND_Y, key, '__BASE')
                .setOrigin(0.5, 1).setDisplaySize(INTACT_PRESSED_WIDTH, INTACT_PRESSED_HEIGHT)
                .setDepth(12).setAlpha(duration ? 0 : 1);
            image.setFlipX(true);
            members = [{
                image,
                sourceIndex: 0,
                slotIndex: 1,
                baseX: INTACT_PRESSED_X,
                baseY: GROUND_Y,
                baseDisplayWidth: INTACT_PRESSED_WIDTH,
                baseDisplayHeight: INTACT_PRESSED_HEIGHT,
                localGripX: INTACT_LOCAL_GRIPS[1][0],
                localGripY: INTACT_LOCAL_GRIPS[1][1]
            }];
        } else {
            const sections = SECTIONS[key];
            const width = BASE_WIDTH * characterScale(key);
            const height = BASE_HEIGHT * characterScale(key);
            const boundaries = [0, ...sections.cuts, SOURCE_WIDTH];
            const direction = side === 'buy' ? 1 : -1;
            const localGripY = -HAND_HEIGHT_FROM_BOTTOM * height;
            members = [0, 1, 2].map(index => {
                const sectionWidth = boundaries[index + 1] - boundaries[index];
                const visibleCenterOffset = (sectionWidth / 2 - sections.centers[index] + boundaries[index])
                    * width / SOURCE_WIDTH;
                const centerX = memberCenter(side, index);
                const baseX = centerX - visibleCenterOffset;
                const displayWidth = sectionWidth * width / SOURCE_WIDTH;
                const image = this.scene.add.image(baseX, GROUND_Y, key, `member-${index}`)
                    .setOrigin(0.5, 1).setDisplaySize(displayWidth, height)
                    .setDepth(12).setAlpha(duration ? 0 : 1);
                image.setFlipX(true);
                return {
                    image,
                    sourceIndex: index,
                    slotIndex: side === 'buy' ? 2 - index : index,
                    baseX,
                    baseY: GROUND_Y,
                    baseDisplayWidth: displayWidth,
                    baseDisplayHeight: height,
                    localGripX: visibleCenterOffset + direction * HAND_OFFSET_TOWARD_GAUGE,
                    localGripY
                };
            });
        }

        const images = members.map(m => m.image);
        const nextTrio: Trio = { key, intact, members, images };
        this.active[side] = nextTrio;

        if (duration && !this.reducedMotion) {
            for (const image of images)
                this.scene.tweens.add({ targets: image, alpha: 1, duration, ease: 'Sine.easeInOut' });
            if (old) {
                const fadingEntry: FadingTrio = { side, trio: old };
                this.fading.add(fadingEntry);
                for (const image of old.images) {
                    this.scene.tweens.killTweensOf(image);
                    this.scene.tweens.add({
                        targets: image,
                        alpha: 0,
                        duration,
                        onComplete: () => {
                            image.destroy();
                            if (old.images.every(img => (img as { destroyed?: boolean }).destroyed)) {
                                this.fading.delete(fadingEntry);
                            }
                        }
                    });
                }
            }
        } else {
            for (const image of images) image.setAlpha(1);
            for (const image of old?.images ?? []) image.destroy();
        }
    }

    destroy(): void {
        this.destroyed = true;
        this.pending.buy = undefined;
        this.pending.sell = undefined;
        this.transitionActive.buy = false;
        this.transitionActive.sell = false;
        this.slicedKeys.clear();
        const fadingImages: Phaser.GameObjects.Image[] = [];
        for (const entry of this.fading) {
            for (const image of entry.trio.images) fadingImages.push(image);
        }
        for (const image of [...Object.values(this.active).flatMap(trio => trio?.images ?? []), ...fadingImages]) {
            this.scene.tweens.killTweensOf(image);
            image.destroy();
        }
        this.fading.clear();
        this.active.buy = undefined;
        this.active.sell = undefined;
    }
}
