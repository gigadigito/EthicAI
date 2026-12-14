import type Phaser from 'phaser';
import { Candle, CombatMotion, FighterAnimation, FinisherAnimation, FinalRole, Geometry, Phase, ResolvedFinalePose, Side, TEAM, OUTLINE, candleDirection, fighterAnimationForPhase, project, interpolate, resolveRoundResultPose, ROUND_RESULT_RETURN_MS } from './model.js';
import { CombatStateName, CombatStatePlan, ImpactFxKind, combatPose, combatStateKind, strikePhase, transformAt } from './combat-animations.js';
import { buildMoneyFlowAnchors } from './money-flow-collectors.js';
import type { MoneyFlowAnchors } from './money-flow-collectors.js';
import type { LocomotionState } from './character-behavior-controller.js';

type FighterDirection = keyof typeof OUTLINE;
export type FinalFighterState = 'none' | FinalRole;
const CANDLE_LIFT = 60;

const ACTION_FRAME_COUNTS: Record<Exclude<FighterAnimation, 'idle'>, number> = {
    // Hold the damage pose while its alpha fades; cycling the source montage
    // would reveal neighbouring colour variants.
    run: 8,
    punch: 4,
    break: 1,
    recover: 3,
};

const fighterFrame = (side: Side, direction: FighterDirection, action: FighterAnimation, frame: number): string =>
    `fighter-${side}-${direction}-${action}-${Math.max(1, frame)}`;

const poseFrames = ['idle-1', 'punch-4', 'punch-1', 'punch-2', 'punch-3', 'punch-6', 'recover-1'] as const;
const poseFrame = (side: Side, plan: CombatStatePlan, age: number, frozen: boolean) =>
    'fighter-' + side + '-neutral-' + poseFrames[combatPose(plan, age, frozen)];

const animationKey = (side: Side, direction: FighterDirection, action: FighterAnimation): string =>
    `candle-${side}-${direction}-${action}`;

/** Optional second atlas. Its absence only selects the modular.png fallback. */
export const FINISHER_ATLAS = 'candle-finishers';

export const FINISHER_FRAME_COUNTS: Record<FinisherAnimation, number> = {
    charge: 3,
    attack: 4,
    'hurt-stagger': 3,
    knockout: 4,
    'defeated-idle': 2,
    'victory-loop': 3,
    dizzy: 3,
};

export const FINISHER_FRAME_RATES: Record<FinisherAnimation, number> = {
    charge: 8,
    attack: 14,
    'hurt-stagger': 10,
    knockout: 8,
    'defeated-idle': 4,
    'victory-loop': 6,
    dizzy: 6,
};

/** Stable atlas frames used when a poster capture freezes an animated pose. */
export const FINISHER_CAPTURE_FRAMES: Record<FinisherAnimation, number> = {
    charge: 3,
    attack: 4,
    'hurt-stagger': 3,
    knockout: 4,
    'defeated-idle': 2,
    'victory-loop': 2,
    dizzy: 2,
};

export const finisherFrameName = (side: Side, action: FinisherAnimation, frame: number): string =>
    `finisher-${side}-${action}-${Math.max(1, frame)}`;

export const finisherAnimationKey = (side: Side, action: FinisherAnimation): string =>
    `finisher-${side}-${action}`;

export const OVERLAY_KINDS = ['bandage', 'bruise', 'star'] as const;
export type OverlayKind = typeof OVERLAY_KINDS[number];

/** Overlay frames are team-neutral; the anchor carries the body position. */
export const OVERLAY_FRAMES: Record<OverlayKind, readonly string[]> = {
    bandage: ['overlay-bandage-1', 'overlay-bandage-2'],
    bruise: ['overlay-bruise-1', 'overlay-bruise-2'],
    star: ['overlay-star-1', 'overlay-star-2', 'overlay-star-3'],
};

/**
 * Anchors in sprite-local units, where (0,0) is the bottom-centre of the
 * 200x200 cell. Derived from the measured ink boxes: feet at cell y=197, head
 * top at y in [82,115], face centre near (104,150), speech anchor at y=32.
 */
export const OVERLAY_ANCHORS: Record<OverlayKind, { x: number; y: number }> = {
    bandage: { x: 0, y: -82 },
    bruise: { x: 10, y: -50 },
    star: { x: 0, y: -130 },
};

/** Overlay art occupies only the centre of a 200px atlas cell. */
export const OVERLAY_SCALES: Record<OverlayKind, number> = {
    bandage: .42,
    bruise: .36,
    star: .48,
};

export const overlayAnchor = (kind: OverlayKind): { x: number; y: number } => OVERLAY_ANCHORS[kind];

/**
 * Impact particle frames. They already ship in candle-finishers.png but were
 * never registered: they are arena VFX, not body decals, so they keep their own
 * anchor and scale instead of joining OVERLAY_KINDS.
 */
export const IMPACT_FX_KINDS = ['spark', 'dust', 'ring', 'trail'] as const;

export const IMPACT_FX_FRAMES: Record<ImpactFxKind, readonly string[]> = {
    spark: ['overlay-spark'],
    dust: ['overlay-dust'],
    ring: ['overlay-ring'],
    trail: ['overlay-trail'],
};

/** Impact point between the fighters, in sprite-local units. */
export const IMPACT_FX_ANCHORS: Record<ImpactFxKind, { x: number; y: number }> = {
    spark: { x: 26, y: -96 },
    dust: { x: 0, y: -22 },
    ring: { x: 20, y: -88 },
    trail: { x: 34, y: -104 },
};

export const IMPACT_FX_SCALES: Record<ImpactFxKind, number> = {
    spark: .55, dust: .7, ring: .62, trail: .5,
};

export const IMPACT_FX_LIFETIME_MS: Record<ImpactFxKind, number> = {
    spark: 260, dust: 420, ring: 340, trail: 300,
};

export const impactFxAnchor = (kind: ImpactFxKind): { x: number; y: number } => IMPACT_FX_ANCHORS[kind];

const hasFrame = (scene: Phaser.Scene, textureKey: string, frame: string): boolean => {
    if (!scene.textures?.exists?.(textureKey)) return false;
    const texture = scene.textures.get(textureKey) as unknown as { has?: (name: string) => boolean };
    return typeof texture?.has === 'function' ? texture.has(frame) : true;
};

const sceneHasAnimation = (scene: Phaser.Scene, key: string): boolean =>
    typeof scene.anims?.exists === 'function' ? scene.anims.exists(key) : false;

export const finishersAvailable = (scene: Phaser.Scene, side: Side): boolean =>
    scene.textures?.exists?.(FINISHER_ATLAS) === true && hasFrame(scene, FINISHER_ATLAS, finisherFrameName(side, 'charge', 1));

/** Register optional candle-finishers sequences when the atlas is present. */
export function registerFinisherAnimations(scene: Phaser.Scene, side: Side): void {
    if (!finishersAvailable(scene, side)) return;
    for (const action of Object.keys(FINISHER_FRAME_COUNTS) as FinisherAnimation[]) {
        const key = finisherAnimationKey(side, action);
        if (scene.anims.exists(key)) continue;
        const count = FINISHER_FRAME_COUNTS[action];
        const frames = Array.from({ length: count }, (_, i) => finisherFrameName(side, action, i + 1))
            .filter(frame => hasFrame(scene, FINISHER_ATLAS, frame));
        if (!frames.length) continue;
        scene.anims.create({
            key,
            frames: frames.map(frame => ({ key: FINISHER_ATLAS, frame })),
            frameRate: FINISHER_FRAME_RATES[action],
            repeat: action === 'defeated-idle' || action === 'victory-loop' || action === 'dizzy' || action === 'charge' ? -1 : 0,
        });
    }
}

/** Register real sprite-sheet sequences once the atlas has loaded. */
export function registerFighterAnimations(scene: Phaser.Scene): void {
    for (const side of ['left', 'right'] as const) for (const direction of ['neutral', 'up', 'down'] as const) {
        for (const action of ['idle', 'run', 'punch', 'break', 'recover'] as const) {
            const key = animationKey(side, direction, action);
            if (scene.anims.exists(key)) continue;
            const count = action === 'idle' ? 1 : ACTION_FRAME_COUNTS[action];
            scene.anims.create({
                key,
                frames: Array.from({ length: count }, (_, i) => ({ key: 'modular', frame: fighterFrame(side, direction, action, i + 1) })),
                frameRate: action === 'run' ? 8 : action === 'punch' ? 12 : action === 'break' ? 14 : 8,
                repeat: action === 'idle' || action === 'run' ? -1 : 0,
            });
        }
    }
}

// Mouth centres in the unmirrored 200px cells, with the local face tilt.
// Resolve once per frame name, outside the render loop.
const lips: Record<string, readonly [number, number, number]> = {};
const faces = [
    [108,146,0], [108,146,0], [114,160,.28], [108,148,0], [109,149,0],
    [103,137,-.32], [94,135,-.32], [109,141,0], [107,171,.22]
] as const;
for (const side of ['left','right'] as const) {
    const register = (action: string, poses: number[]) => poses.forEach((pose, i) => {
        lips[action + '-' + (i + 1)] = faces[pose];
    });
    const base = 'fighter-' + side + '-neutral-';
    register(base + 'idle', [0]);
    register(base + 'punch', [2,3,4,1,3,5]);
    register(base + 'recover', [6,7,0]);
    register(base + 'break', [6]);
    for (let i = 0; i < 8; i++)
        lips[base + 'run-' + (i + 1)] = [108, 146 - Math.round(3 * Math.sin(i * Math.PI / 4) ** 2), 0];
    const end = 'finisher-' + side + '-';
    register(end + 'attack', [2,3,4,3]);
    register(end + 'charge', [1,2,1]);
    register(end + 'hurt-stagger', [6,6,2]);
    register(end + 'dizzy', [6,2,6]);
    register(end + 'knockout', [6,6,2,8]);
    register(end + 'defeated-idle', [8,8]);
    register(end + 'victory-loop', [7,7,7]);
}

export class CandleRenderer {
    readonly root: Phaser.GameObjects.Container;
    private readonly body: Phaser.GameObjects.Graphics;
    private readonly aura: Phaser.GameObjects.Graphics;
    private readonly sprite: Phaser.GameObjects.Sprite;
    private readonly mouth: Phaser.GameObjects.Graphics;
    private aperture = 0;
    private readonly blinkLayer: Phaser.GameObjects.Graphics;
    private from?: Geometry;
    private target?: Geometry;
    private visibleGeometry?: Geometry;
    private elapsed = 0;
    private direction: FighterDirection = 'neutral';
    private last?: Candle;
    private range = 0;
    private frozen = false;
    private phase: Phase = 'FORMING_CANDLE';
    private win = true;
    private draw = false;
    private outline = OUTLINE.neutral;
    private animation: FighterAnimation = 'idle';
    private strideFrame = 0;
    private strideLean = 0;
    private locomotion: LocomotionState = 'idle';
    private blinking = false;
    private combat: CombatMotion = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
    private preparation = 0;
    private finalState: FinalFighterState = 'none';
    /** Round-result beat role, held from the destroying hit until the next battle. */
    private resultRole?: FinalRole;
    private presentationScale = .8;
    private celebration = 0;
    private defeat = 0;
    private heldFrame?: string;
    private finisher?: FinisherAnimation;
    private overlays: { kind: OverlayKind; frame: number; image: Phaser.GameObjects.Sprite; star: boolean }[] = [];
    /** Active in-round combat beat. Presentation only; it never owns a result. */
    private combatPlan?: CombatStatePlan;
    private combatStartedAt = 0;
    private impactFx: { kind: ImpactFxKind; age: number; image: Phaser.GameObjects.Sprite }[] = [];
    /** Latest simulation-clock reading; drives the round-result reaction window. */
    private clockNow = 0;
    /** Simulation time at which the round-result beat started holding at home. */
    private resultHeldSince?: number;
    private readonly deterministicFrames: boolean;
    private animStateAge = 0;

    constructor(
        private scene: Phaser.Scene,
        readonly side: Side,
        x: number,
        y: number,
        options?: { deterministicFrames?: boolean },
    ) {
        this.deterministicFrames = options?.deterministicFrames === true;
        registerFighterAnimations(scene);
        registerFinisherAnimations(scene, side);
        this.aura = scene.add.graphics();
        this.body = scene.add.graphics();
        this.blinkLayer = scene.add.graphics();
        this.mouth = scene.add.graphics().setVisible(false);
        this.aura.setY(-CANDLE_LIFT);
        this.body.setY(-CANDLE_LIFT);
        this.sprite = scene.add.sprite(0, 0, 'modular', fighterFrame(side, 'neutral', 'idle', 1));
        this.sprite.setOrigin(.5, 1);
        this.root = scene.add.container(x, y, [this.aura, this.body, this.sprite, this.blinkLayer, this.mouth]);
        // Keep a neutral fighter visible while LIVE is waiting for the first
        // OHLC snapshot.  The direction remains neutral until setCandle()
        // receives real data, so this is only a visual idle placeholder.
        this.root.setVisible(true);
        this.sprite.setPosition(0, 185).setScale(.8);
        this.playAnimation(true);
    }

    setCandle(candle: Candle, range: number, immediate = false): void {
        if (!immediate && this.last && candle.open === this.last.open && candle.close === this.last.close && candle.high === this.last.high && candle.low === this.last.low && candle.openTime === this.last.openTime && candle.updatedAt === this.last.updatedAt && this.range === range) return;
        this.from = this.visibleGeometry ?? project(candle, range, 90);
        this.target = project(candle, range, 90);
        this.elapsed = immediate ? 240 : 0;
        this.last = { ...candle };
        this.range = range;
        const nextDirection = candleDirection(candle);
        this.direction = nextDirection;
        this.root.setVisible(true);
        if (immediate) this.visibleGeometry = { ...this.target };
        if (!this.sprite.anims.isPlaying && !this.finisher && !this.heldFrame && !this.ownsSpriteFrame) this.playAnimation(false);
    }

    setPose(phase: Phase, winner: boolean, draw = false): void {
        const hadFinisher = this.finisher != null;
        // A new round is a hard presentation boundary. Phaser retains the
        // current texture, frame and transform when an animation is stopped,
        // including frames sourced from candle-finishers. Restore the shared
        // 200px-cell baseline before selecting the next modular animation so a
        // knockout/fall can never leak its pose into the next candle.
        if (phase === 'SPAWNING' || phase === 'WAITING_MARKET') this.resetRoundVisualState();
        this.finalState = 'none';
        this.celebration = 0;
        this.defeat = 0;
        this.heldFrame = undefined;
        this.finisher = undefined;
        this.phase = phase;
        this.locomotion = 'idle';
        this.blinking = false;
        if (phase !== 'FORMING_CANDLE') this.preparation = 0;
        this.win = winner;
        this.draw = draw;
        if (phase === 'SPAWNING' || phase === 'WAITING_MARKET') { this.resultRole = undefined; this.resultHeldSince = undefined; }
        if (phase === 'DESTROYING' || phase === 'VICTORY') this.resultRole = draw ? 'draw' : winner ? 'winner' : 'loser';
        if (this.resultRole) {
            const pose = resolveRoundResultPose(phase, this.resultRole, finishersAvailable(this.scene, this.side));
            if (pose) {
                // The reaction keeps holding briefly once the fighter is back in
                // its corner, then it must stand up again: the candle-forming
                // wait can last minutes and a looping reaction would leave the
                // character flat on the floor for all of it.
                if (phase === 'FORMING_CANDLE' && this.resultHeldSince == null) this.resultHeldSince = this.clockNow;
                this.applyPose(pose);
                return;
            }
        }
        let next = fighterAnimationForPhase(phase);
        if (next === 'recover') next = 'idle';
        if (!draw && winner && ['BLOCK_FALLING', 'BLOCK_LOCKING'].includes(phase)) next = 'idle';
        if (next !== this.animation || hadFinisher) {
            this.animation = next;
            this.playAnimation(true);
        }
    }

    setFinalState(state: FinalFighterState): void {
        this.finalState = state;
        this.resultRole = undefined;
        this.resultHeldSince = undefined;
        this.combatPlan = undefined;
        this.clearImpactFx();
        this.phase = 'FORMING_CANDLE';
        this.preparation = 0;
        this.heldFrame = undefined;
        this.finisher = undefined;
        this.celebration = state === 'winner' ? 1 : 0;
        this.defeat = state === 'loser' ? 1 : 0;
        this.combat = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        const next: FighterAnimation = state === 'winner' ? 'recover' : state === 'loser' ? 'break' : 'idle';
        if (next !== this.animation) { this.animation = next; this.playAnimation(true); }
    }

    /**
     * Applies one closing-cinematic pose. The resolved pose always names frames
     * that exist in modular.png, so the sequence stays visible when the optional
     * candle-finishers atlas is absent.
     */
    applyFinalePose(pose: ResolvedFinalePose): void {
        this.finalState = pose.role;
        this.resultRole = undefined;
        this.resultHeldSince = undefined;
        this.applyPose(pose);
    }

    /** Shared pose application for the closing cinematic and round-result beats. */
    private applyPose(pose: ResolvedFinalePose): void {
        // A round-result or closing beat owns the sprite frame outright.
        this.combatPlan = undefined;
        this.clearImpactFx();
        this.celebration = pose.celebration;
        this.defeat = pose.defeat;
        this.combat = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        this.preparation = 0;
        const preferred = pose.finisher;
        const useFinisher = !!preferred && finishersAvailable(this.scene, this.side)
            && (this.deterministicFrames || sceneHasAnimation(this.scene, finisherAnimationKey(this.side, preferred)));
        if (useFinisher && preferred) {
            const finisherChanged = this.finisher !== preferred;
            this.animation = 'idle';
            this.finisher = preferred;
            this.heldFrame = finisherFrameName(this.side, preferred, FINISHER_CAPTURE_FRAMES[preferred]);
            if (finisherChanged) this.animStateAge = 0;
            if (this.deterministicFrames) {
                this.sprite.anims.stop();
                this.syncFighterDeterministicFrame(0);
            } else {
                this.sprite.anims.play(finisherAnimationKey(this.side, preferred), !finisherChanged);
                if (this.frozen) this.sprite.anims.pause();
            }
            return;
        }
        this.finisher = undefined;
        this.animation = pose.animation;
        if (pose.holdFrame == null) {
            this.heldFrame = undefined;
            this.playAnimation(true);
            return;
        }
        this.heldFrame = fighterFrame(this.side, 'neutral', pose.animation, pose.holdFrame);
        this.sprite.anims.stop();
        this.sprite.setTexture('modular', this.heldFrame);
    }

    /**
     * Attaches a damage/celebration decal. Returns false when the optional
     * overlay frames are not present, so nothing generic is drawn instead.
     */
    attachOverlay(kind: OverlayKind, frame = 1): boolean {
        const names = OVERLAY_FRAMES[kind];
        const name = names[Math.max(0, Math.min(names.length - 1, frame - 1))];
        if (!hasFrame(this.scene, FINISHER_ATLAS, name)) return false;
        if (this.overlays.some(entry => entry.kind === kind)) return true;
        const image = this.scene.add.sprite(0, 0, FINISHER_ATLAS, name);
        image.setOrigin(.5, .5).setDepth(1);
        this.root.add(image);
        this.overlays.push({ kind, frame: Math.max(1, frame), image, star: kind === 'star' });
        this.positionOverlays(0);
        return true;
    }

    clearOverlays(): void {
        for (const entry of this.overlays) entry.image.destroy();
        this.overlays = [];
    }

    get finishersAvailable(): boolean { return finishersAvailable(this.scene, this.side); }
    /** Round-result/finale sequence currently played from the optional atlas. */
    get finisherAnimation(): FinisherAnimation | undefined { return this.finisher; }
    get overlaysAvailable(): boolean { return this.overlays.length > 0; }
    get overlayKinds(): OverlayKind[] { return this.overlays.map(entry => entry.kind); }

    resetPresentation(): void {
        this.strideFrame = this.strideLean = 0;
        this.resultRole = undefined;
        this.resultHeldSince = undefined;
        this.combatPlan = undefined;
        this.combatStartedAt = 0;
        this.clearImpactFx();
        this.resetRoundVisualState();
        this.setPose('FORMING_CANDLE', true);
        this.clearOverlays();
        this.combat = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        this.sprite.setPosition(0, 185).setScale(this.presentationScale).setRotation(0).setAlpha(1);
        this.body.setAlpha(1);
        this.aura.clear().setAlpha(1);
        this.root.setVisible(true);
    }

    /**
     * Clears only transient presentation ownership at a battle boundary. The
     * OHLC geometry deliberately remains separate, preserving candle-size
     * proportions while the fighter returns to its canonical atlas cell.
     */
    private resetRoundVisualState(): void {
        this.combatPlan = undefined;
        this.combatStartedAt = 0;
        this.clearImpactFx();
        this.clearOverlays();
        this.finalState = 'none';
        this.resultRole = undefined;
        this.resultHeldSince = undefined;
        this.finisher = undefined;
        this.heldFrame = undefined;
        this.celebration = 0;
        this.defeat = 0;
        this.combat = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        // The idle animation must be re-entered explicitly: a bare anims.stop()
        // leaves currentAnim pointing at the stale finisher sequence after a
        // replay or a new confrontation.
        this.animation = 'idle';
        this.sprite.anims.stop();
        this.sprite.setTexture('modular', fighterFrame(this.side, 'neutral', 'idle', 1))
            .setOrigin(.5, 1)
            .setPosition(0, 185)
            .setScale(this.presentationScale)
            .setFlipX(this.side === 'right')
            .setRotation(0)
            .setAlpha(1);
        this.playAnimation(true);
        this.body.setAlpha(1);
        this.aura.setAlpha(1);
    }

    setCombatMotion(motion: CombatMotion): void { this.combat = { ...motion }; }

    /** Sample the gait in floor pixels. Backpedalling reverses the same steps. */
    moveTo(target: number, elapsed: number, intensity: number): void {
        const facing = this.side === 'left' ? 1 : -1;
        const limit = (.21 + .24 * intensity) * elapsed;
        const dx = Math.max(-limit, Math.min(limit, target - this.root.x));
        const wasWalking = this.strideFrame !== 0;
        this.strideFrame = this.strideLean = 0;
        if (this.frozen || this.finalState !== 'none') this.root.x = target;
        else if (!this.resultRole && elapsed > 0) {
            this.root.x += dx;
            const speed = facing * dx / elapsed;
            const striking = this.combatPlan && combatStateKind(this.combatPlan.state) === 'attack'
                && this.phase !== 'APPROACHING' && this.phase !== 'SPAWNING';
            if (Math.abs(speed) > .025 && !striking && !this.finisher) {
                const distance = (this.root.x - (facing > 0 ? 330 : 950)) * facing;
                const step = Math.round(distance / (5 * this.presentationScale));
                this.strideFrame = ((step % 8) + 8) % 8 + 1;
                this.strideLean = facing * speed * .18;
                if (this.sprite.anims.isPlaying) this.sprite.anims.stop();
            }
        }
        if (wasWalking && !this.strideFrame && !this.ownsSpriteFrame && !this.finisher && !this.heldFrame && !this.resultRole)
            this.playAnimation(true);
    }

    /** Applies the deterministic secondary movement layer when combat is idle. */
    setLocomotion(state: LocomotionState, blink = false): void {
        this.locomotion = state;
        this.blinking = blink;
        if (this.finalState !== 'none' || this.resultRole || this.combatPlan) {
            this.blinking = false;
            return;
        }
        const phaseAnimation = fighterAnimationForPhase(this.phase);
        const next: FighterAnimation = state === 'idle'
            ? phaseAnimation === 'run' ? 'idle' : phaseAnimation
            : 'run';
        if (next !== this.animation) {
            this.animation = next;
            this.playAnimation(true);
        }
    }

    /**
     * True while a combat beat owns the sprite frame. The closing cinematic and
     * the round-result beats always take precedence, so their frames cannot be
     * stolen by an in-round idle or attack.
     */
    private get ownsSpriteFrame(): boolean {
        return this.combatPlan != null && this.finalState === 'none' && this.resultRole == null && this.finisher == null;
    }

    /**
     * Applies one in-round combat beat. Refused while a result or closing pose
     * is on screen so the cinematic keeps playing untouched.
     */
    setCombatPlan(plan: CombatStatePlan | null, elapsedMs = 0): boolean {
        if (!plan) { this.clearCombatPlan(); return false; }
        if (this.finalState !== 'none' || this.resultRole || this.finisher != null) return false;
        const restart = this.combatPlan?.state !== plan.state;
        this.combatPlan = plan;
        if (restart) {
            this.combatStartedAt = Number.isFinite(elapsedMs) ? elapsedMs : 0;
            // The combat beat owns the texture frame from here on.
            this.sprite.anims.stop();
            this.spawnImpactFx(plan);
        }
        return true;
    }

    /** Releases the sprite frame back to the phase-driven sequences. */
    clearCombatPlan(): void {
        if (!this.combatPlan) return;
        this.combatPlan = undefined;
        this.combatStartedAt = 0;
        this.clearImpactFx();
        this.playAnimation(true);
    }

    /**
     * Ends the round-result reaction and puts the fighter back in a combat
     * stance. The closing cinematic is the only pose that holds indefinitely.
     */
    private releaseResultBeat(): void {
        this.resultRole = undefined;
        this.resultHeldSince = undefined;
        this.finisher = undefined;
        this.heldFrame = undefined;
        this.celebration = 0;
        this.defeat = 0;
        this.combat = { attack: 0, block: 0, dodge: 0, hit: 0, counter: 0, taunt: 0 };
        this.animation = 'idle';
        this.playAnimation(true);
    }

    /**
     * Drops an overdue round-result reaction. The candle-forming wait lasts until
     * the next five-minute close, so a looping reaction would otherwise leave the
     * character on the floor for the whole gap.
     */
    private expireResultBeat(time: number): void {
        if (this.resultHeldSince == null || this.resultRole == null) return;
        if (this.phase !== 'FORMING_CANDLE') return;
        const now = Number.isFinite(time) ? time : this.clockNow;
        if (now - this.resultHeldSince < ROUND_RESULT_RETURN_MS) return;
        this.releaseResultBeat();
    }

    get combatState(): CombatStateName | 'none' { return this.ownsSpriteFrame && this.combatPlan ? this.combatPlan.state : 'none'; }
    get combatPlanSnapshot(): CombatStatePlan | undefined { return this.combatPlan && { ...this.combatPlan }; }
    get impactFxCount(): number { return this.impactFx.length; }

    /** Instantiates the plan's impact frame from the optional finisher atlas. */
    private spawnImpactFx(plan: CombatStatePlan): void {
        const kind = plan.fx.overlay;
        if (!kind || this.frozen) return;
        const names = IMPACT_FX_FRAMES[kind];
        const name = names[0];
        if (!hasFrame(this.scene, FINISHER_ATLAS, name)) return;
        const anchor = IMPACT_FX_ANCHORS[kind];
        const facing = this.side === 'left' ? 1 : -1;
        const image = this.scene.add.sprite(0, 0, FINISHER_ATLAS, name);
        image.setOrigin(.5, .5).setDepth(2);
        this.root.add(image);
        image.setPosition(anchor.x * facing, anchor.y);
        this.impactFx.push({ kind, age: 0, image });
    }

    private clearImpactFx(): void {
        for (const entry of this.impactFx) entry.image.destroy();
        this.impactFx = [];
    }

    setPresentationScale(scale: number): void {
        this.presentationScale = scale;
        // Reserve the entire wick above the tallest pose in the enlarged shell.
        this.body.setY(-Math.max(CANDLE_LIFT, 90 + 127 * scale + 8 - 185));
        // Keep the sprite on the presentation baseline immediately; otherwise
        // the fighter visibly resizes only at the first geometry update.
        this.sprite.setScale(scale);
    }
    setPreparation(tension: number, time: number): void {
        this.expireResultBeat(time);
        // The closing cinematic owns the fighter pose; idle tension must not
        // steal the held victory/defeat frame every tick. Round-result beats
        // own the pose the same way until the next battle starts.
        if (this.finalState !== 'none' || this.resultRole) return;
        this.preparation = Math.max(0, Math.min(1, tension));
        // An active combat beat owns the pose and the transform.
        if (this.ownsSpriteFrame) return;
        this.combat = { attack: 0, block: .2 + this.preparation * .35, dodge: .12 * Math.abs(Math.sin(time / 1700)), hit: 0, counter: 0,
            taunt: this.preparation > .8 ? .18 : .08 * Math.abs(Math.sin(time / 2100)) };
        // Forming candle is an inter-round state.  Its old intermittent `run`
        // selection exposed side-profile source frames while fighters were
        // stationary, making them look vertically sliced.  Keep the canonical
        // idle cell on screen; tension still drives the financial body and the
        // subtle stance motion above.
        const next: FighterAnimation = this.locomotion === 'idle' ? 'idle' : 'run';
        if (this.phase === 'FORMING_CANDLE' && next !== this.animation) { this.animation = next; this.playAnimation(true); }
        if (!this.target && !this.frozen) {
            this.sprite.setPosition(Math.sin(time/900)*(.8+this.preparation*1.5),185);
            this.sprite.setRotation(Math.sin(time/1150)*(0.012+this.preparation*.015));
        }
    }
    setReducedMotion(reduced: boolean): void {
        this.frozen = reduced;
        if (reduced) this.sprite.anims.pause();
        else this.sprite.anims.resume();
    }
    /** Hold the last illustrated frame so social captures stay still. */
    freezePose(): void {
        this.frozen = true;
        this.sprite.anims.stop();
        if (this.finisher && this.heldFrame) {
            this.sprite.setTexture(FINISHER_ATLAS, this.heldFrame);
            return;
        }
        if (this.combatPlan) {
            // The combat beat already put a real frame on screen; hold it.
            this.sprite.setTexture('modular', poseFrame(this.side, this.combatPlan, 0, true));
            return;
        }
        const frames = this.animation === 'idle' ? 1 : ACTION_FRAME_COUNTS[this.animation as Exclude<FighterAnimation, 'idle'>];
        this.sprite.setTexture('modular', this.heldFrame ?? fighterFrame(this.side, 'neutral', this.animation, frames));
    }
    /** Resume animated playback after <see cref="freezePose"/> (dev inspection). */
    releaseFrame(): void {
        this.frozen = false;
        if (this.finisher) {
            this.sprite.anims.play(finisherAnimationKey(this.side, this.finisher), false);
            return;
        }
        this.playAnimation(false);
    }
    /** Drop every candle/pose residue so a seeked timeline starts visually clean. */
    clearCandle(): void {
        this.from = undefined;
        this.target = undefined;
        this.visibleGeometry = undefined;
        this.last = undefined;
        this.range = 0;
        this.body.clear();
        this.aura.clear();
    }
    get poseAction(): FighterAnimation { return this.animation; }
    get poseDirection(): FighterDirection { return this.direction; }
    get posePhase(): Phase { return this.phase; }
    get isFrozen(): boolean { return this.frozen; }
    get frameName(): string {
        // The displayed texture frame is authoritative: a held finale pose stops
        // the animation, which leaves anims.currentFrame pointing at the stale
        // sequence frame instead of the frame actually on screen.
        const frame = (this.sprite as unknown as { frame?: { name?: string } }).frame;
        const anim = this.sprite.anims.currentFrame as unknown as { textureFrame?: { name?: string }; name?: string } | null | undefined;
        return String(frame?.name ?? anim?.textureFrame?.name ?? anim?.name ?? '');
    }
    get geometry(): Geometry | undefined { return this.visibleGeometry && { ...this.visibleGeometry }; }
    get financialSnapshot(): Candle | undefined { return this.last && { ...this.last }; }
    get faceSize(): { width: number; height: number } { return { width: this.sprite.width, height: this.sprite.height }; }
    get outlineColor(): number { return OUTLINE[this.direction]; }
    get finalVisualState(): FinalFighterState { return this.finalState; }
    // The sprite keeps its own animation. Only the lip pixels change.
    speak(open: number, opacity = 1): void {
        const anchor = open && !this.frozen ? lips[this.sprite.frame.name] : undefined;
        if (!anchor) {
            if (this.aperture) this.mouth.setVisible(false);
            this.aperture = 0;
            return;
        }
        const s = this.sprite;
        const flip = s.flipX ? -1 : 1;
        const x = (anchor[0] - 100) * s.scaleX * flip, y = (anchor[1] - 200) * s.scaleY;
        const cos = Math.cos(s.rotation), sin = Math.sin(s.rotation);
        this.mouth.setVisible(true).setAlpha(s.alpha * opacity)
            .setPosition(s.x + x*cos - y*sin, s.y + x*sin + y*cos)
            .setScale(s.scaleX * flip, s.scaleY).setRotation(s.rotation + anchor[2] * flip);
        if (this.aperture === open) return;
        this.aperture = open;
        const h = open * 2 + 2;
        this.mouth.clear().fillStyle(0x080b10).fillRect(-6,-1,12,h-1)
            .fillRect(-4,-2,8,h+1).fillStyle(0xfff4dc).fillRect(-4,-1,8,1);
        if (open > 1) this.mouth.fillStyle(0xf46a68).fillRect(-3,h-3,6,2);
    }

    get speechAnchor(): { x: number; y: number } {
        // The atlas frame includes transparent padding above the illustrated face.
        return { x: this.speechAnchorX, y: this.speechAnchorY };
    }
    get speechAnchorX(): number { return this.root.x + this.sprite.x; }
    get speechAnchorY(): number { return this.root.y + this.sprite.y - 165; }
    get moneyFlowAnchors(): MoneyFlowAnchors {
        // Anchor offsets derive from the live sprite scale so the money-flow
        // region follows the real fighter instead of assuming the 0.8 baseline.
        return buildMoneyFlowAnchors({
            side: this.side,
            centreX: this.root.x + this.sprite.x,
            groundY: this.root.y + this.sprite.y,
            fighterScale: this.presentationScale,
            laneLeft: this.side === 'left' ? 80 : 720,
            laneRight: this.side === 'left' ? 560 : 1200,
        });
    }

    update(time: number, delta: number, progress = 0): void {
        this.clockNow = Number.isFinite(time) ? time : this.clockNow;
        this.expireResultBeat(this.clockNow);
        if (!this.target || !this.from) {
            // The closing pose keeps celebrating/defending even when a seek has
            // cleared the candle geometry; only the OHLC layer needs a snapshot.
            this.applyClosingMotion(time, delta);
            return;
        }
        this.elapsed += Math.max(0, delta);
        const t = this.frozen ? 1 : Math.min(1, this.elapsed / 240);
        this.visibleGeometry = interpolate(this.from, this.target, t * t * (3 - 2 * t));
        const g = this.visibleGeometry;
        const color = TEAM[this.side];
        this.outline = OUTLINE[this.direction];
        const bounce = this.frozen ? 0 : Math.sin(time / (650-this.preparation*250)) * (1.2+this.preparation*1.8);

        // This layer is the exact financial OHLC body/wick. It is never scaled
        // or transformed with the illustrated fighter sprite.
        this.body.clear().lineStyle(6, 0x071317, 1).lineBetween(0, g.highY, 0, g.lowY);
        this.body.lineStyle(2, this.outline, 1).lineBetween(0, g.highY, 0, g.lowY);
        if (g.height > 0) {
            this.body.fillStyle(color).fillRect(-15, g.top, 30, g.height);
            this.body.fillStyle(0xffffff, .15).fillRect(-13, g.top, 6, g.height);
            this.body.fillStyle(0x001015, .2).fillRect(8, g.top, 5, g.height);
            this.body.lineStyle(2, this.outline).strokeRect(-15, g.top, 30, g.height);
            if (g.height > 8) this.body.lineStyle(1, 0xf3fff3, .7).lineBetween(-12, g.top + 3, 12, g.top + 3);
        } else this.body.lineStyle(2, this.outline).lineBetween(-15, g.top, 15, g.top);

        // Keep the OHLC body crisp and isolated from the illustrated fighter.
        // The former procedural envelope around this layer looked like a halo
        // when the character locomotion and pixel-perfect canvas were active.
        this.aura.clear();

        const facing = this.side === 'left' ? 1 : -1;
        // The candle stays above the fighter. A fixed foot line keeps market
        // updates from resizing or lifting the character mid-fight. The closing
        // cinematic drives celebration/defeat as intensities so the winner keeps
        // celebrating and the loser keeps an animated defeat until capture.
        const illustrated = this.finisher != null;
        const celebration = !this.frozen ? this.celebration * Math.abs(Math.sin(time / 190)) * (illustrated ? 2 : 17) : 0;
        const defeat = illustrated ? (this.frozen ? 0 : this.defeat * Math.sin(time / 800) * .8)
            : this.defeat * (18 + (this.frozen ? 0 : Math.sin(time / 800) * 2));
        const stateAge = this.frozen ? 1e6 : Math.max(0, time - this.combatStartedAt);
        // Reduced motion and frozen captures stay still: only the frame driver
        // runs below, and it parks on the plan's stable capture frame.
        const ct = this.ownsSpriteFrame && this.combatPlan && !this.frozen
            ? transformAt(this.combatPlan, time, facing, this.presentationScale, stateAge)
            : null;
        const attack = !this.strideFrame && ct && this.combatPlan && combatStateKind(this.combatPlan.state) === 'attack' ? this.combatPlan : null;
        const phase = attack ? strikePhase(attack, stateAge) : 0;
        const contact = Math.sin(Math.PI * Math.min(1, Math.max(0, (phase - .16) / .64))) ** 2;
        const weight = attack ? contact - .38 * Math.sin(Math.PI * Math.min(1, phase / .25)) : 1;
        const footY = illustrated ? 185 : 185 - celebration + defeat;
        const spriteX = facing * (this.combat.attack * 5 * weight - this.combat.dodge * 3)
            + (ct ? ct.x * weight : 0);
        const scale = ct ? ct.scale : this.presentationScale + (this.frozen ? 0 : Math.sin(time / 730) * .008);
        const rotation = (illustrated ? 0 : this.celebration > 0 && this.defeat === 0 ? Math.sin(time / 190) * .08 * this.celebration
            : this.defeat > 0 && this.celebration === 0 ? facing * .27 * this.defeat
            : this.frozen || this.phase !== 'FORMING_CANDLE' ? 0 : Math.sin(time/1150)*(0.012+this.preparation*.015))
            + (this.strideFrame ? this.strideLean : ct ? ct.rotation * weight : 0);
        // Absorb the wind-up through the legs, then stretch into contact.
        // The bottom-centre pivot stays on the floor throughout the beat.
        const windup = attack ? Math.sin(Math.PI * Math.min(1, phase / .3)) : 0;
        const recoilFlex = attack ? Math.sin(Math.PI * Math.max(0, (phase - .65) / .35)) : 0;
        const flex = this.frozen ? 0 : Math.max(-.055, Math.min(.065,
            (bounce + (ct?.y ?? 0) + defeat - celebration * 2) / 120
            + .052 * windup - .034 * contact + .022 * recoilFlex));
        this.sprite.setPosition(spriteX, footY).setScale(scale * (1 + flex * .45), scale * (1 - flex)).setFlipX(this.side === 'right').setRotation(rotation);
        this.aura.fillStyle(0x020711, .48).fillEllipse(0, 185 + CANDLE_LIFT - 3 * scale, 80 * scale, 9 * scale);
        if (attack && contact > .05) {
            const force = Math.min(1, Math.max(.2, this.combat.attack, this.combat.counter));
            const upper = combatPose(attack, stateAge, false) === 5;
            const x = spriteX + facing * (upper ? 25 : 55) * scale;
            const y = footY + CANDLE_LIFT - (upper ? 89 : 49) * scale;
            this.aura.fillStyle(color, contact * force * .16).fillCircle(x, y, 22 * scale);
            this.aura.lineStyle(2, color, contact * .7).strokeCircle(x, y, (12 + phase * 14) * scale);
            for (let i = -2; i <= 2; i++) {
                const reach = (18 + force * (26 - 5 * Math.abs(i))) * scale;
                this.aura.lineStyle(2, i ? color : 0xffffff, contact * force)
                    .lineBetween(x + facing * 12 * scale, y + i * 4 * scale, x + facing * reach, y + i * reach * .32);
            }
        }
        this.updateBlinkLayer(scale, rotation);
        if (this.strideFrame && !this.frozen && !this.finisher) {
            const name = fighterFrame(this.side, 'neutral', 'run', this.strideFrame);
            if (this.sprite.frame.name !== name) this.sprite.setTexture('modular', name);
        } else if (this.ownsSpriteFrame && this.combatPlan) {
            // Frames come from the simulation clock, so live, replay, seeking,
            // accelerated playback and pause all land on the same drawing.
            const plan = this.combatPlan;
            const name = poseFrame(this.side, plan, stateAge, this.frozen);
            if (this.sprite.frame?.name !== name) this.sprite.setTexture('modular', name);
        } else {
            this.syncFighterDeterministicFrame(delta);
        }

        const breakFrame = Math.min(7, Math.floor(progress * 8));
        const recovery = this.phase === 'SPAWNING' ? (Math.min(2, Math.floor(progress * 3)) + 1) / 3 : 1;
        const bodyAlpha = (this.phase === 'DESTROYING' && !this.win) ? 1 - breakFrame / 7 :
            (!this.draw && !this.win && ['VICTORY', 'BLOCK_FALLING', 'BLOCK_LOCKING', 'ROUND_COMPLETE'].includes(this.phase)) ? 0 : recovery;
        this.body.setAlpha(bodyAlpha);
        if (this.celebration > 0) {
            const strength = Math.min(1, this.celebration);
            for (let i = 0; i < 3; i++) this.aura.lineStyle(2, this.outline, (.3 - i * .06) * strength)
                .strokeCircle(0, 178 - celebration, 28 + i * 12 + Math.sin(time / 230 + i) * 5);
        }
        this.aura.setAlpha(1);
        // The destroyed candle fades while the fighter stays visible to reel or
        // celebrate the round result until the next battle starts. The spawn
        // recovery ramp belongs to the candle body only: the fighter sprite is
        // restored to its full baseline whenever a new confrontation begins.
        const spriteAlpha = this.resultRole ? recovery : 1;
        this.sprite.setAlpha(spriteAlpha * (1 - .28 * Math.min(1, this.defeat)) * (1 - .45 * (ct?.flash ?? 0)));
        this.positionImpactFx(Math.max(0, delta), facing, scale);
        this.positionOverlays(time);
    }

    /**
     * The supplied modular atlas has no standalone closed-eye frames. This
     * tiny pixel layer is only visible during a compatible idle/walk beat; it
     * never replaces, recolours, or resamples the original character sprite.
     */
    private updateBlinkLayer(scale: number, rotation: number): void {
        const compatible = !this.strideFrame && this.blinking && !this.frozen && this.finalState === 'none'
            && !this.resultRole && !this.finisher && !this.combatPlan;
        this.blinkLayer.clear();
        if (!compatible) return;
        this.blinkLayer.setPosition(this.sprite.x, this.sprite.y)
            .setScale(this.side === 'right' ? -scale : scale, scale)
            .setRotation(rotation)
            .setAlpha(this.sprite.alpha);
        // The original angry eyes occupy roughly x=96..103 and x=114..121
        // in the 200px source cell. Cover those pixels opaquely before drawing
        // a short closed-eye line; a dark overlay alone leaves the open pupils
        // visible underneath and reads as a halo instead of a blink.
        this.blinkLayer.fillStyle(this.side === 'left' ? 0xb8ff00 : 0x31d3d0, 1);
        this.blinkLayer.fillRect(-4, -54, 9, 8).fillRect(14, -54, 9, 8);
        this.blinkLayer.lineStyle(2, 0x071317, 1);
        this.blinkLayer.lineBetween(-2, -49, 2, -49).lineBetween(16, -49, 20, -49);
    }

    /**
     * Ages and re-anchors the impact particles. Each one is a real frame from
     * candle-finishers.png; nothing generic is drawn when the atlas is absent.
     */
    private positionImpactFx(delta: number, facing: number, scale: number): void {
        for (let i = this.impactFx.length - 1; i >= 0; i--) {
            const entry = this.impactFx[i];
            entry.age += delta;
            const life = IMPACT_FX_LIFETIME_MS[entry.kind];
            const anchor = IMPACT_FX_ANCHORS[entry.kind];
            entry.image.setPosition(this.sprite.x + anchor.x * facing * scale, this.sprite.y + anchor.y * scale);
            entry.image.setScale(scale * IMPACT_FX_SCALES[entry.kind] * (1 + entry.age / life))
                .setFlipX(this.side === 'right')
                .setAlpha(Math.max(0, 1 - entry.age / life) * this.sprite.alpha);
            if (entry.age >= life) { entry.image.destroy(); this.impactFx.splice(i, 1); }
        }
    }

    /** Closing pose motion that does not depend on candle geometry. */
    private applyClosingMotion(time: number, delta = 0): void {
        if (this.finalState === 'none') { this.positionOverlays(time); return; }
        const facing = this.side === 'left' ? 1 : -1;
        const illustrated = this.finisher != null;
        const celebration = this.frozen ? 0 : this.celebration * Math.abs(Math.sin(time / 190)) * (illustrated ? 2 : 17);
        const defeat = illustrated ? (this.frozen ? 0 : this.defeat * Math.sin(time / 800) * .8)
            : this.defeat * (18 + (this.frozen ? 0 : Math.sin(time / 800) * 2));
        const footY = illustrated ? 185 : 185 - celebration + defeat;
        const spriteX = this.frozen ? 0 : facing * Math.sin(time / 900) * .8;
        const scale = this.presentationScale + (this.frozen ? 0 : Math.sin(time / 730) * .008);
        const rotation = illustrated ? 0 : this.celebration > 0 && this.defeat === 0 ? Math.sin(time / 190) * .08 * this.celebration
            : this.defeat > 0 && this.celebration === 0 ? facing * .27 * this.defeat
            : this.frozen ? 0 : Math.sin(time / 1150) * .012;
        this.sprite.setPosition(spriteX, footY).setScale(scale).setFlipX(this.side === 'right').setRotation(rotation);
        this.syncFighterDeterministicFrame(delta);
        this.positionOverlays(time);
    }

    /** Keeps decals glued to the fighter's cell space, including flip and tilt. */
    private positionOverlays(time: number): void {
        if (!this.overlays.length) return;
        const facing = this.side === 'left' ? 1 : -1;
        const scale = Math.abs(this.sprite.scaleX);
        const rotation = this.sprite.rotation;
        const cos = Math.cos(rotation), sin = Math.sin(rotation);
        for (const entry of this.overlays) {
            const fallen = this.finisher === 'knockout' || this.finisher === 'defeated-idle';
            const anchor = fallen
                ? entry.kind === 'bandage' ? { x: 18, y: -18 }
                    : entry.kind === 'bruise' ? { x: -18, y: -12 }
                        : { x: 0, y: -62 }
                : OVERLAY_ANCHORS[entry.kind];
            const sway = entry.star && !this.frozen ? Math.sin(time / 260) * 9 : 0;
            const ax = (anchor.x + sway) * facing * scale;
            const ay = anchor.y * scale;
            entry.image.setPosition(this.sprite.x + ax * cos - ay * sin, this.sprite.y + ax * sin + ay * cos);
            entry.image.setScale(scale * OVERLAY_SCALES[entry.kind]).setRotation(rotation * .5)
                .setFlipX(this.side === 'right').setAlpha(this.sprite.alpha);
        }
    }

    private playAnimation(restart: boolean): void {
        // The combat beat drives its own frames from the simulation clock.
        if (this.ownsSpriteFrame) return;
        if (this.deterministicFrames) {
            if (restart) this.animStateAge = 0;
            this.sprite.anims.stop();
            this.syncFighterDeterministicFrame(0);
            return;
        }
        // The colour variants overlap in the supplied triptych. Keep each
        // team's neutral character while the OHLC outline conveys direction.
        const key = animationKey(this.side, 'neutral', this.animation);
        if (!this.scene.anims.exists(key)) return;
        this.sprite.anims.play(key, !restart);
        if (this.frozen) this.sprite.anims.pause();
    }

    private syncFighterDeterministicFrame(deltaMs: number): void {
        if (!this.deterministicFrames || this.ownsSpriteFrame) return;
        if (!this.frozen && deltaMs > 0) this.animStateAge += deltaMs;
        if (this.finisher) {
            const count = FINISHER_FRAME_COUNTS[this.finisher];
            const rate = FINISHER_FRAME_RATES[this.finisher];
            const loops = this.finisher === 'defeated-idle' || this.finisher === 'victory-loop' || this.finisher === 'dizzy' || this.finisher === 'charge';
            const frame = this.frozen
                ? FINISHER_CAPTURE_FRAMES[this.finisher]
                : loops
                    ? (Math.floor((this.animStateAge / 1000) * rate) % count) + 1
                    : Math.min(count, Math.floor((this.animStateAge / 1000) * rate) + 1);
            const name = finisherFrameName(this.side, this.finisher, frame);
            if (hasFrame(this.scene, FINISHER_ATLAS, name)) {
                this.sprite.setTexture(FINISHER_ATLAS, name);
                return;
            }
        }
        if (this.heldFrame) {
            this.sprite.setTexture('modular', this.heldFrame);
            return;
        }
        const count = this.animation === 'idle' ? 1 : ACTION_FRAME_COUNTS[this.animation];
        const rate = this.animation === 'run' ? 8 : this.animation === 'punch' ? 12 : this.animation === 'break' ? 14 : 8;
        const loops = this.animation === 'idle' || this.animation === 'run';
        const frame = count <= 1 || this.frozen
            ? count
            : loops
                ? (Math.floor((this.animStateAge / 1000) * rate) % count) + 1
                : Math.min(count, Math.floor((this.animStateAge / 1000) * rate) + 1);
        this.sprite.setTexture('modular', fighterFrame(this.side, 'neutral', this.animation, frame));
    }

    destroy(): void { this.root.destroy(true); }
}
