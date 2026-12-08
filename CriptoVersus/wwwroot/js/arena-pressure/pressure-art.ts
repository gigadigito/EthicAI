import type Phaser from 'phaser';
import { PressureVisualState, PressureVisualStateMachine, PRESSURE_SPRITE_KEYS } from './pressure-visual.js';
import { CandleTeamManager } from './candles.js';
import type { RopePoint } from './model.js';

type Side = 'buy' | 'sell';
type Trio = { key: string; images: Phaser.GameObjects.Image[] };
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

function characterScale(key: string): number {
    return key.endsWith('_collapsed') ? 1 : TRACTION_SCALE;
}

function memberCenter(side: Side, sourceIndex: number): number {
    return side === 'buy'
        ? LEFT_INNER_X - sourceIndex * TEAM_SPACING
        : RIGHT_INNER_X + (2 - sourceIndex) * TEAM_SPACING;
}

export class PressureArt {
    private readonly machine: PressureVisualStateMachine;
    private readonly active: Partial<Record<Side, Trio>> = {};
    private readonly pending: Partial<Record<Side, { key: string; duration: number }>> = {};
    private readonly slicedKeys = new Set<string>();
    private readonly fading = new Set<Phaser.GameObjects.Image>();
    private readonly gripScratch: Record<Side, RopePoint[]> = {
        buy: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
        sell: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
    };
    private readonly emptyGrips: RopePoint[] = [];
    private readonly available: boolean;
    private destroyed = false;

    constructor(private readonly scene: Phaser.Scene, private readonly candles: CandleTeamManager,
        private readonly reducedMotion: boolean, initialBuy: number) {
        this.machine = new PressureVisualStateMachine(initialBuy, 100 - initialBuy);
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

    /** Registers slices for a texture loaded progressively after scene start and applies any pending state. */
    public notifyTextureLoaded(key: string): void {
        if (this.destroyed || !this.available || !SECTIONS[key] || !this.scene.textures.exists(key)) return;
        this.ensureSliced(key);
        for (const side of ['buy', 'sell'] as const) {
            const waiting = this.pending[side];
            if (waiting && waiting.key === key) {
                this.requestShow(side, key, waiting.duration);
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
        if (trio.key === INTACT_PRESSED_KEY) {
            const y = trio.images[0].y - 69;
            out[0].x = 79; out[0].y = y;
            out[1].x = 165; out[1].y = y;
            out[2].x = 249; out[2].y = y;
            return out;
        }
        const direction = side === 'buy' ? 1 : -1;
        const handY = trio.images[0].y - HAND_HEIGHT_FROM_BOTTOM * trio.images[0].displayHeight;
        out[0].x = memberCenter(side, side === 'buy' ? 2 : 0) + direction * HAND_OFFSET_TOWARD_GAUGE;
        out[0].y = handY;
        out[1].x = memberCenter(side, 1) + direction * HAND_OFFSET_TOWARD_GAUGE;
        out[1].y = handY;
        out[2].x = memberCenter(side, side === 'buy' ? 0 : 2) + direction * HAND_OFFSET_TOWARD_GAUGE;
        out[2].y = handY;
        return out;
    }

    update(time: number, buy: number, sell: number): void {
        const previous = this.machine.state;
        const next = this.machine.update(buy, sell, time);
        if (!this.available) return;
        if (next.buy !== previous.buy) this.requestShow('buy', next.buy, 200);
        if (next.sell !== previous.sell) this.requestShow('sell', next.sell, 200);
        for (const side of ['buy', 'sell'] as const) {
            const trio = this.active[side];
            if (!trio) continue;
            const y = GROUND_Y + (this.reducedMotion ? 0 : Math.sin(time * 0.006 + (side === 'buy' ? 0 : 1.8)) * 1.2);
            for (const image of trio.images) image.y = y;
        }
    }

    /** Immediately positions characters at the target pressure state for deterministic seek. */
    public snapToPressure(buy: number, sell: number, time: number = 0): void {
        const state = this.machine.reset(buy, sell, time);
        if (!this.available) return;

        for (const image of this.fading) {
            this.scene.tweens.killTweensOf(image);
            image.destroy();
        }
        this.fading.clear();

        this.requestShow('buy', state.buy, 0);
        this.requestShow('sell', state.sell, 0);
        for (const side of ['buy', 'sell'] as const) {
            const trio = this.active[side];
            if (!trio) continue;
            const y = GROUND_Y + (this.reducedMotion ? 0 : Math.sin(time * 0.006 + (side === 'buy' ? 0 : 1.8)) * 1.2);
            for (const image of trio.images) image.y = y;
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
        let images: Phaser.GameObjects.Image[];
        if (key === INTACT_PRESSED_KEY) {
            // The first two silhouettes overlap in this source; splitting them cuts a face.
            const image = this.scene.add.image(143, GROUND_Y, key, '__BASE')
                .setOrigin(0.5, 1).setDisplaySize(335, 335 * SOURCE_HEIGHT / SOURCE_WIDTH)
                .setDepth(12).setAlpha(duration ? 0 : 1);
            image.setFlipX(true);
            images = [image];
        } else {
            const sections = SECTIONS[key];
            const width = BASE_WIDTH * characterScale(key);
            const height = BASE_HEIGHT * characterScale(key);
            const boundaries = [0, ...sections.cuts, SOURCE_WIDTH];
            images = [0, 1, 2].map(index => {
                const sectionWidth = boundaries[index + 1] - boundaries[index];
                const visibleCenterOffset = (sectionWidth / 2 - sections.centers[index] + boundaries[index])
                    * width / SOURCE_WIDTH;
                const image = this.scene.add.image(memberCenter(side, index) - visibleCenterOffset,
                    GROUND_Y, key, `member-${index}`)
                    .setOrigin(0.5, 1).setDisplaySize(sectionWidth * width / SOURCE_WIDTH, height)
                    .setDepth(12).setAlpha(duration ? 0 : 1);
                image.setFlipX(true);
                return image;
            });
        }
        this.active[side] = { key, images };
        if (duration && !this.reducedMotion) {
            for (const image of images)
                this.scene.tweens.add({ targets: image, alpha: 1, duration, ease: 'Sine.easeInOut' });
            if (old) for (const image of old.images) {
                this.fading.add(image);
                this.scene.tweens.killTweensOf(image);
                this.scene.tweens.add({ targets: image, alpha: 0, duration,
                    onComplete: () => { this.fading.delete(image); image.destroy(); } });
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
        this.slicedKeys.clear();
        for (const image of [...Object.values(this.active).flatMap(trio => trio?.images ?? []), ...this.fading]) {
            this.scene.tweens.killTweensOf(image);
            image.destroy();
        }
        this.fading.clear();
        this.active.buy = undefined;
        this.active.sell = undefined;
    }
}
