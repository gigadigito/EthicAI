import type Phaser from 'phaser';
import type { RopePoint } from './model.js';

export class RopeRenderer {
    private readonly graphics: Phaser.GameObjects.Graphics;
    private readonly pointsScratch: RopePoint[] = [];

    constructor(scene: Phaser.Scene, depth: number = 5) {
        this.graphics = scene.add.graphics().setDepth(depth);
    }

    /**
     * Renders dynamic ropes on both sides, anchored to the moving hands and to the
     * fixed rope cleats of the central mechanism.
     */
    public render(
        time: number,
        leftAnchor: RopePoint,
        rightAnchor: RopePoint,
        leftHandPoints: RopePoint[],
        rightHandPoints: RopePoint[],
        leftPressure: number,
        rightPressure: number
    ): void {
        this.graphics.clear();

        // 1. Left Side: from the outer candle through the middle one to the inner candle,
        //    then into the wheel's left rope cleat.
        if (leftHandPoints.length > 0) {
            this.drawSideRope(time, leftHandPoints, leftAnchor, leftPressure, -1);
        }

        // 2. Right Side: mirrored into the wheel's right rope cleat.
        if (rightHandPoints.length > 0) {
            this.drawSideRope(time, rightHandPoints, rightAnchor, rightPressure, 1);
        }
    }

    private drawSideRope(
        time: number,
        handPoints: RopePoint[],
        wheelAnchor: RopePoint,
        pressure: number,
        direction: number // -1 for left, 1 for right
    ): void {
        const points = this.pointsScratch;
        points.length = 0;
        for (let i = 0; i < handPoints.length; i++) {
            points.push(handPoints[i]);
        }
        points.push(wheelAnchor);

        // The rope is intentionally kept taut. Pressure only adds a restrained
        // vibration, so the line never turns into a hanging wave between grips.
        const tension = Math.max(0.78, Math.min(1.0, 0.82 + Math.abs(pressure - 50) * 0.008));
        const sag = 1.1 + (1.0 - tension) * 2.4;
        const vibration = 0.35 + Math.abs(pressure - 50) * 0.018;

        for (let i = 0; i < points.length - 1; i++) {
            const p1 = points[i];
            const p2 = points[i + 1];

            const phase = time * 0.014 + i * 1.3 + direction;

            // 1. Dark core rope layer (thick braided shadow).
            this.graphics.lineStyle(11, 0x2e2017, 0.96);
            this.drawRopePath(p1, p2, phase, sag, vibration, 12);

            // 2. Main hemp / synthetic fiber body.
            this.graphics.lineStyle(7, 0xb18a61, 1.0);
            this.drawRopePath(p1, p2, phase, sag, vibration, 12);

            // 3. Repeated diagonal fibers make the rope read as braided instead of
            // a flat tube. Batch highlight and shadow strokes to minimize draw calls.
            this.drawBraidedFibers(p1, p2, phase, sag, vibration, direction);

            // 4. Joint wrap node at each grip.
            this.graphics.fillStyle(0x403126, 1);
            this.graphics.fillCircle(p1.x, p1.y, 4.8);
        }

        // Connection cleat at the wheel entry point
        this.graphics.fillStyle(0x19212d, 1);
        this.graphics.fillRoundedRect(wheelAnchor.x - 7, wheelAnchor.y - 7, 14, 14, 4);
        this.graphics.lineStyle(2, direction < 0 ? 0xff9100 : 0x18d8d2, 0.9);
        this.graphics.strokeRoundedRect(wheelAnchor.x - 7, wheelAnchor.y - 7, 14, 14, 4);
    }

    private drawRopePath(
        p1: RopePoint,
        p2: RopePoint,
        phase: number,
        sag: number,
        vibration: number,
        steps: number
    ): void {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        this.graphics.beginPath();
        this.graphics.moveTo(p1.x, p1.y);
        for (let step = 1; step <= steps; step++) {
            const t = step / steps;
            const sinPiT = Math.sin(t * Math.PI);
            const wave = Math.sin(phase + t * Math.PI * 2.0) * vibration * sinPiT;
            this.graphics.lineTo(p1.x + dx * t, p1.y + dy * t + sinPiT * sag + wave);
        }
        this.graphics.strokePath();
    }

    private drawBraidedFibers(
        p1: RopePoint,
        p2: RopePoint,
        phase: number,
        sag: number,
        vibration: number,
        direction: number
    ): void {
        const fiberColor = direction < 0 ? 0xffd09c : 0x91f8f3;
        const shadowColor = direction < 0 ? 0x6f4c31 : 0x236a6b;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const length = Math.max(1, Math.hypot(dx, dy));
        const tx = dx / length;
        const ty = dy / length;
        const nx = -ty;
        const ny = tx;
        const count = Math.max(2, Math.floor(length / 13));
        const along = 3.2;

        // Pass 1: even highlight fibers
        this.graphics.lineStyle(1.35, fiberColor, 0.82);
        this.graphics.beginPath();
        let hasEven = false;
        for (let index = 2; index < count; index += 2) {
            const t = index / count;
            const sinPiT = Math.sin(t * Math.PI);
            const cx = p1.x + dx * t;
            const cy = p1.y + dy * t + sinPiT * sag + Math.sin(phase + t * Math.PI * 2.0) * vibration * sinPiT;
            const ox = tx * along + nx * 2.7;
            const oy = ty * along + ny * 2.7;
            this.graphics.moveTo(cx - ox, cy - oy);
            this.graphics.lineTo(cx + ox, cy + oy);
            hasEven = true;
        }
        if (hasEven) this.graphics.strokePath();

        // Pass 2: odd shadow fibers
        this.graphics.lineStyle(1.35, shadowColor, 0.82);
        this.graphics.beginPath();
        let hasOdd = false;
        for (let index = 1; index < count; index += 2) {
            const t = index / count;
            const sinPiT = Math.sin(t * Math.PI);
            const cx = p1.x + dx * t;
            const cy = p1.y + dy * t + sinPiT * sag + Math.sin(phase + t * Math.PI * 2.0) * vibration * sinPiT;
            const ox = tx * along - nx * 2.7;
            const oy = ty * along - ny * 2.7;
            this.graphics.moveTo(cx - ox, cy - oy);
            this.graphics.lineTo(cx + ox, cy + oy);
            hasOdd = true;
        }
        if (hasOdd) this.graphics.strokePath();
    }

    public destroy(): void {
        this.graphics.destroy();
    }
}
