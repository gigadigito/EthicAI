import type Phaser from 'phaser';
import type { RopePoint } from './model.js';
import type { RopeMicroMotion } from './micro-motion.js';

export const ROPE_TILE_PERIOD = 256;
export const ROPE_FRAME_WIDTH = 34;
export const ROPE_TEX_WIDTH = ROPE_TILE_PERIOD + ROPE_FRAME_WIDTH;
export const ROPE_TEX_HEIGHT = 42;
export const ROPE_FRAME_COUNT = 128;
export const ROPE_DISPLAY_HEIGHT = 14;
export const ROPE_TEXELS_PER_WORLD_PX = ROPE_TEX_HEIGHT / ROPE_DISPLAY_HEIGHT;

const STRAND_COUNT = 8;
const MAX_SPAN_STEPS = 40;

let nextRopeTextureId = 0;

function clamp(value: number, min: number, max: number): number {
    return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
    const span = edge1 - edge0;
    if (span <= 0) return x >= edge1 ? 1 : 0;
    const t = clamp((x - edge0) / span, 0, 1);
    return t * t * (3 - 2 * t);
}

function hash2D(x: number, y: number): number {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967295;
}

/**
 * Generates a deterministic, 3x supersampled, seamlessly tileable 3-strand braided
 * golden-hemp rope texture into an RGBA pixel buffer (`width >= tilePeriod`).
 * Columns `[0, width - tilePeriod)` are copied verbatim to `[tilePeriod, width)` so
 * frame sampling wraps with zero visible seam.
 */
export function paintBraidedRopeTexture(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    tilePeriod: number = ROPE_TILE_PERIOD
): void {
    const period = Math.max(1, Math.min(width, tilePeriod));
    const cy = (height - 1) * 0.5;
    const baseHalf = height * 0.372; // ~15.6 texels in 42px texture -> ~10.4px body + rim
    const strandSpan = period / STRAND_COUNT;

    // Upper-left-front directional key light for crisp cylindrical relief.
    const lx = -0.40;
    const ly = -0.74;
    const lz = 0.54;

    for (let y = 0; y < height; y++) {
        const dy = y - cy;
        const yn = dy / baseHalf;

        for (let x = 0; x < period; x++) {
            const sCoord = x / strandSpan;

            // Scalloped outer contour synchronized with diagonal strand crests.
            const topPhase = (sCoord - 0.42) - Math.floor(sCoord - 0.42);
            const botPhase = (sCoord + 0.42) - Math.floor(sCoord + 0.42);
            const edgeCrest = yn < 0 ? Math.sin(topPhase * Math.PI) : Math.sin(botPhase * Math.PI);
            const localHalf = baseHalf - 1.55 * (1 - edgeCrest);
            const rNorm = dy / localHalf;
            const absR = Math.abs(rNorm);

            const idx = (y * width + x) * 4;
            if (absR > 1.07) {
                data[idx] = 0;
                data[idx + 1] = 0;
                data[idx + 2] = 0;
                data[idx + 3] = 0;
                continue;
            }

            // Soft antialiased outer silhouette.
            const alpha = absR <= 0.96
                ? 255
                : Math.round(255 * (1 - smoothstep(0.96, 1.07, absR)));

            if (alpha <= 0) {
                data[idx] = 0;
                data[idx + 1] = 0;
                data[idx + 2] = 0;
                data[idx + 3] = 0;
                continue;
            }

            // Diagonal helical strand coordinate.
            const uStrand = sCoord + yn * 0.52;
            const strandIndex = ((Math.floor(uStrand) % STRAND_COUNT) + STRAND_COUNT) % STRAND_COUNT;
            const f = uStrand - Math.floor(uStrand);
            const sinF = Math.sin(f * Math.PI);
            const cosF = Math.cos(f * Math.PI);

            const cylZ = Math.sqrt(Math.max(0, 1 - Math.min(1, rNorm * rNorm)));
            const strandZ = Math.pow(sinF, 0.52);

            // Surface normal combining rope cylinder and twisted strand lobe.
            let nx = cosF * 0.68;
            let ny = rNorm * 0.72 + cosF * 0.24;
            let nz = Math.max(0.14, cylZ * (0.42 + 0.58 * strandZ));
            const nLen = Math.hypot(nx, ny, nz);
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;

            const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
            const spec = Math.pow(Math.max(0, nx * lx + ny * ly + nz * (lz + 0.15)), 7) * strandZ;
            const crevice = smoothstep(0.0, 0.26, sinF);

            // Parallel hemp fiber grooves running inside each strand bump.
            const fiberWave = Math.sin(f * Math.PI * 10.0 + hash2D(x, y) * 0.35) * 0.5 + 0.5;
            const grain = (hash2D(x, y) - 0.5) * 0.11;
            const strandTint = (hash2D(strandIndex, 91) - 0.5) * 0.06;

            const light = clamp(
                (0.24 + 0.78 * diff + 0.30 * spec) * (0.34 + 0.66 * crevice)
                * (0.91 + 0.14 * fiberWave + grain + strandTint),
                0.08,
                1.25
            );

            // Rich golden-hemp palette matching cordas_extremidades.png.
            const rimBlend = smoothstep(0.82, 0.99, absR);
            const baseR = 48 + light * 188;
            const baseG = 24 + light * 124;
            const baseB = 7 + light * 44;

            const highlightBoost = Math.max(0, light - 0.85) * 1.4;
            const warmR = clamp(baseR + highlightBoost * 45, 0, 255);
            const warmG = clamp(baseG + highlightBoost * 58, 0, 255);
            const warmB = clamp(baseB + highlightBoost * 42, 0, 255);

            // Dark crisp outline contour for clean readability against the dark arena.
            data[idx] = Math.round(warmR * (1 - rimBlend) + 26 * rimBlend);
            data[idx + 1] = Math.round(warmG * (1 - rimBlend) + 13 * rimBlend);
            data[idx + 2] = Math.round(warmB * (1 - rimBlend) + 5 * rimBlend);
            data[idx + 3] = alpha;
        }
    }

    // Mirror [0, width - period) into [period, width) for seamless circular frame slicing.
    const wrapCols = Math.max(0, width - period);
    if (wrapCols > 0) {
        for (let y = 0; y < height; y++) {
            const rowOffset = y * width * 4;
            for (let dx = 0; dx < wrapCols; dx++) {
                const src = rowOffset + dx * 4;
                const dst = rowOffset + (period + dx) * 4;
                data[dst] = data[src];
                data[dst + 1] = data[src + 1];
                data[dst + 2] = data[src + 2];
                data[dst + 3] = data[src + 3];
            }
        }
    }
}

/**
 * Samples a curved rope span between `p1` and `p2` into pre-allocated `outPoints`
 * and returns the total polyline length in world pixels. Endpoints remain pinned to
 * `p1` and `p2` regardless of sag, vibration, or impulse harmonic.
 */
export function sampleRopeSpan(
    p1: RopePoint,
    p2: RopePoint,
    phase: number,
    sag: number,
    vibration: number,
    impulseWave: number,
    steps: number,
    outPoints: RopePoint[]
): number {
    const safeSteps = Math.max(1, Math.min(MAX_SPAN_STEPS, steps));
    while (outPoints.length <= safeSteps) {
        outPoints.push({ x: 0, y: 0 });
    }

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    outPoints[0].x = p1.x;
    outPoints[0].y = p1.y;

    let totalLen = 0;
    for (let step = 1; step <= safeSteps; step++) {
        const pt = outPoints[step];
        if (step === safeSteps) {
            pt.x = p2.x;
            pt.y = p2.y;
        } else {
            const t = step / safeSteps;
            const sinPiT = Math.sin(t * Math.PI);
            const primary = Math.sin(phase + t * Math.PI * 2.0) * vibration;
            const surgeHarmonic = impulseWave > 0.001
                ? Math.sin(phase * 1.73 + t * Math.PI * 3.0) * (0.45 * impulseWave)
                : 0;
            pt.x = p1.x + dx * t;
            pt.y = p1.y + dy * t + sinPiT * sag + (primary + surgeHarmonic) * sinPiT;
        }
        const prev = outPoints[step - 1];
        totalLen += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    }

    return totalLen;
}

export class RopeRenderer {
    private readonly scene: Phaser.Scene;
    private readonly depth: number;
    private readonly backGraphics: Phaser.GameObjects.Graphics;
    private readonly frontGraphics: Phaser.GameObjects.Graphics;
    private readonly segmentPool: Phaser.GameObjects.Image[] = [];
    private readonly pointsScratch: RopePoint[] = [];
    private readonly spanSamplesScratch: RopePoint[] = [];
    private readonly leftSpansScratch: RopePoint[][] = [];
    private readonly rightSpansScratch: RopePoint[][] = [];
    private readonly leftSpanStepsScratch: number[] = [];
    private readonly rightSpanStepsScratch: number[] = [];
    private readonly textureKey: string;
    private readonly hasTexturedSegments: boolean;
    private activeSegmentCount = 0;

    constructor(scene: Phaser.Scene, depth: number = 9) {
        this.scene = scene;
        this.depth = depth;
        this.backGraphics = scene.add.graphics().setDepth(depth - 0.1);
        this.frontGraphics = scene.add.graphics().setDepth(depth + 0.1);
        this.textureKey = `arena-pressure-braided-rope-${nextRopeTextureId++}`;
        this.hasTexturedSegments = this.initializeBraidedTexture();
    }

    private initializeBraidedTexture(): boolean {
        if (typeof document === 'undefined' || !this.scene.sys?.textures?.addCanvas || !this.scene.add?.image) {
            return false;
        }
        const canvas = document.createElement('canvas');
        canvas.width = ROPE_TEX_WIDTH;
        canvas.height = ROPE_TEX_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;

        const imgData = ctx.createImageData(ROPE_TEX_WIDTH, ROPE_TEX_HEIGHT);
        paintBraidedRopeTexture(imgData.data, ROPE_TEX_WIDTH, ROPE_TEX_HEIGHT, ROPE_TILE_PERIOD);
        ctx.putImageData(imgData, 0, 0);

        const texture = this.scene.sys.textures.addCanvas(this.textureKey, canvas);
        if (!texture) return false;

        const frameStep = ROPE_TILE_PERIOD / ROPE_FRAME_COUNT;
        for (let i = 0; i < ROPE_FRAME_COUNT; i++) {
            texture.add(`seg-${i}`, 0, i * frameStep, 0, ROPE_FRAME_WIDTH, ROPE_TEX_HEIGHT);
        }
        return true;
    }

    private acquireSegment(): Phaser.GameObjects.Image {
        const idx = this.activeSegmentCount++;
        let image = this.segmentPool[idx];
        if (!image) {
            image = this.scene.add.image(0, 0, this.textureKey, 'seg-0')
                .setOrigin(0, 0.5)
                .setDepth(this.depth);
            this.segmentPool.push(image);
        } else {
            image.setVisible(true);
        }
        return image;
    }

    /**
     * Renders dynamic textured ropes on both sides, anchored to the moving hands and
     * cleanly seated into the recessed anchor sockets on the central wheel.
     */
    public render(
        time: number,
        leftAnchor: RopePoint,
        rightAnchor: RopePoint,
        leftHandPoints: RopePoint[],
        rightHandPoints: RopePoint[],
        leftPressure: number,
        rightPressure: number,
        ropeMotion?: RopeMicroMotion
    ): void {
        this.backGraphics.clear();
        this.frontGraphics.clear();
        this.activeSegmentCount = 0;

        if (leftHandPoints.length > 0) {
            this.drawSideRope(time, leftHandPoints, leftAnchor, leftPressure, -1, ropeMotion);
        }

        if (rightHandPoints.length > 0) {
            this.drawSideRope(time, rightHandPoints, rightAnchor, rightPressure, 1, ropeMotion);
        }

        for (let i = this.activeSegmentCount; i < this.segmentPool.length; i++) {
            this.segmentPool[i].setVisible(false);
        }
    }

    private computeSideKinematics(
        pressure: number,
        direction: number,
        ropeMotion?: RopeMicroMotion
    ): { sag: number; vibration: number; impulseWave: number } {
        const tensionScale = ropeMotion ? Math.max(0, ropeMotion.tensionMultiplier) : 0;
        const sideTensionBoost = ropeMotion
            ? (direction < 0 ? ropeMotion.leftTensionBoost : ropeMotion.rightTensionBoost)
            : 0;
        const sideVibrationScale = ropeMotion && tensionScale > 0
            ? 1 + ((direction < 0 ? ropeMotion.leftVibrationScale : ropeMotion.rightVibrationScale) - 1) * Math.min(1.5, tensionScale)
            : 1;
        const impulseWave = ropeMotion && tensionScale > 0
            ? (direction < 0 ? ropeMotion.leftImpulseWave : ropeMotion.rightImpulseWave) * Math.min(1.5, tensionScale)
            : 0;

        const baseTension = 0.82 + Math.abs(pressure - 50) * 0.008;
        const tension = Math.max(0.72, Math.min(1.0, baseTension + sideTensionBoost * 0.14 * tensionScale));
        const sag = 1.1 + (1.0 - tension) * 2.4;
        const vibration = (0.35 + Math.abs(pressure - 50) * 0.018) * sideVibrationScale;
        return { sag, vibration, impulseWave };
    }

    private drawSideRope(
        time: number,
        handPoints: RopePoint[],
        wheelAnchor: RopePoint,
        pressure: number,
        direction: number, // -1 for left, 1 for right
        ropeMotion?: RopeMicroMotion
    ): void {
        const points = this.pointsScratch;
        points.length = 0;
        if (direction < 0) {
            // Left side left-to-right: outer -> middle -> inner -> wheelAnchor
            for (let i = 0; i < handPoints.length; i++) {
                points.push(handPoints[i]);
            }
            points.push(wheelAnchor);
        } else {
            // Right side ALSO left-to-right (wheelAnchor -> inner -> middle -> outer)
            // so segment rotation stays in (-PI/2, PI/2) and top highlights match BUY.
            points.push(wheelAnchor);
            for (let i = handPoints.length - 1; i >= 0; i--) {
                points.push(handPoints[i]);
            }
        }

        const { sag, vibration, impulseWave } = this.computeSideKinematics(pressure, direction, ropeMotion);

        // Recessed socket backing at wheel entry port.
        this.backGraphics.fillStyle(0x090e16, 0.95);
        this.backGraphics.fillCircle(wheelAnchor.x, wheelAnchor.y, 7.2);

        if (this.hasTexturedSegments) {
            const spanScratch = direction < 0 ? this.leftSpansScratch : this.rightSpansScratch;
            const spanStepCounts = direction < 0 ? this.leftSpanStepsScratch : this.rightSpanStepsScratch;
            const spanCount = points.length - 1;
            let totalSideLength = 0;

            for (let i = 0; i < spanCount; i++) {
                const p1 = points[i];
                const p2 = points[i + 1];
                const approxLen = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
                const steps = Math.max(2, Math.min(MAX_SPAN_STEPS, Math.round(approxLen / 9.8)));
                spanStepCounts[i] = steps;
                const phaseIdx = direction < 0 ? i : (spanCount - 1 - i);
                const phase = time * 0.014 + phaseIdx * 1.3 + direction;
                if (!spanScratch[i]) spanScratch[i] = [];
                totalSideLength += sampleRopeSpan(p1, p2, phase, sag, vibration, impulseWave, steps, spanScratch[i]);
            }

            // Anchor texture phase to the outer hand so braid twists travel naturally with hand pulls.
            let uTexels = direction < 0 ? 0 : -(totalSideLength * ROPE_TEXELS_PER_WORLD_PX);

            for (let i = 0; i < spanCount; i++) {
                const pts = spanScratch[i];
                const steps = spanStepCounts[i];
                for (let s = 0; s < steps; s++) {
                    const a = pts[s];
                    const b = pts[s + 1];
                    const dx = b.x - a.x;
                    const dy = b.y - a.y;
                    const segLen = Math.hypot(dx, dy);
                    if (segLen < 0.05) continue;

                    const angle = Math.atan2(dy, dx);
                    const wrappedTexels = ((uTexels % ROPE_TILE_PERIOD) + ROPE_TILE_PERIOD) % ROPE_TILE_PERIOD;
                    const frameIdx = Math.floor(wrappedTexels / (ROPE_TILE_PERIOD / ROPE_FRAME_COUNT)) % ROPE_FRAME_COUNT;

                    const isWheelEdge = (direction < 0 && i === spanCount - 1 && s === steps - 1)
                        || (direction > 0 && i === 0 && s === 0);
                    const overlap = isWheelEdge ? 0.2 : 1.15;
                    const drawLen = segLen + overlap;

                    const seg = this.acquireSegment();
                    seg.setFrame(`seg-${frameIdx}`);
                    seg.setPosition(a.x, a.y);
                    seg.setRotation(angle);
                    seg.setDisplaySize(drawLen, ROPE_DISPLAY_HEIGHT);

                    uTexels += segLen * ROPE_TEXELS_PER_WORLD_PX;
                }

                // Subtle cord wrap node at hand grip bends so angle changes look physically wrapped.
                const isJoint = direction < 0 ? i < spanCount - 1 : i > 0;
                if (isJoint) {
                    const jointPt = points[direction < 0 ? i + 1 : i];
                    this.backGraphics.fillStyle(0x3a2410, 0.92);
                    this.backGraphics.fillCircle(jointPt.x, jointPt.y, 4.7);
                }
            }
        } else {
            this.drawFallbackVectorRope(time, points, sag, vibration, impulseWave, direction);
        }

        // Sleek recessed metallic socket bezel / ferrule lip cleanly seating the rope into the wheel port.
        const rimColor = direction < 0 ? 0xff9100 : 0x18d8d2;
        const ferruleX = wheelAnchor.x + (direction < 0 ? 2.2 : -2.2);
        this.frontGraphics.fillStyle(0x141b26, 0.96);
        this.frontGraphics.fillCircle(ferruleX, wheelAnchor.y, 6.4);
        this.frontGraphics.fillStyle(0x090e16, 1);
        this.frontGraphics.fillCircle(ferruleX, wheelAnchor.y, 3.8);
        this.frontGraphics.lineStyle(1.8, rimColor, 0.88);
        this.frontGraphics.strokeCircle(ferruleX, wheelAnchor.y, 6.4);
    }

    private drawFallbackVectorRope(
        time: number,
        points: RopePoint[],
        sag: number,
        vibration: number,
        impulseWave: number,
        direction: number
    ): void {
        const spanCount = points.length - 1;
        for (let i = 0; i < spanCount; i++) {
            const p1 = points[i];
            const p2 = points[i + 1];
            const phaseIdx = direction < 0 ? i : (spanCount - 1 - i);
            const phase = time * 0.014 + phaseIdx * 1.3 + direction;
            const totalPts = 12;
            sampleRopeSpan(p1, p2, phase, sag, vibration, impulseWave, totalPts, this.spanSamplesScratch);

            this.backGraphics.lineStyle(10, 0x241508, 0.96);
            this.backGraphics.beginPath();
            this.backGraphics.moveTo(this.spanSamplesScratch[0].x, this.spanSamplesScratch[0].y);
            for (let s = 1; s <= totalPts; s++) {
                this.backGraphics.lineTo(this.spanSamplesScratch[s].x, this.spanSamplesScratch[s].y);
            }
            this.backGraphics.strokePath();

            this.backGraphics.lineStyle(6.8, 0xc88a32, 1.0);
            this.backGraphics.beginPath();
            this.backGraphics.moveTo(this.spanSamplesScratch[0].x, this.spanSamplesScratch[0].y);
            for (let s = 1; s <= totalPts; s++) {
                this.backGraphics.lineTo(this.spanSamplesScratch[s].x, this.spanSamplesScratch[s].y);
            }
            this.backGraphics.strokePath();
        }
    }

    public destroy(): void {
        this.backGraphics.destroy();
        this.frontGraphics.destroy();
        for (const seg of this.segmentPool) {
            seg.destroy();
        }
        this.segmentPool.length = 0;
        if (this.hasTexturedSegments && this.scene.sys?.textures?.remove) {
            this.scene.sys.textures.remove(this.textureKey);
        }
    }
}
