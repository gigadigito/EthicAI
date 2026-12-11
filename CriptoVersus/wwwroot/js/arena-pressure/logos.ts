import type Phaser from 'phaser';
import { ARENA_COLORS, formatDisplaySymbol, RopePoint } from './model.js';

type TeamSide = 'left' | 'right';

const COIN_IMAGE_SIZE = 29 * 1.5 * 1.5;
const COIN_BADGE_Y_OFFSET = -18;
const COIN_FALLBACK_FONT_SIZE = '24.75px';

interface TeamBadge {
    readonly side: TeamSide;
    readonly frame: Phaser.GameObjects.Graphics;
    symbol: string;
    displaySymbol: string;
    textureKey?: string;
    image?: Phaser.GameObjects.Image;
    fallback?: Phaser.GameObjects.Text;
}

/** Keeps one cached coin emblem per team and follows the middle candle. */
export class TeamLogoRenderer {
    private readonly scene: Phaser.Scene;
    private readonly badges: Record<TeamSide, TeamBadge>;
    private readonly loading = new Set<string>();
    private readonly ownedTextures = new Set<string>();
    private visible = true;
    private textResolution = 2;
    private disposed = false;

    constructor(scene: Phaser.Scene, leftSymbol: string, rightSymbol: string, initialResolution: number = 2) {
        this.scene = scene;
        this.textResolution = Math.max(1, Math.min(3, Number.isFinite(initialResolution) ? initialResolution : 2));
        this.badges = {
            left: this.createBadge('left'),
            right: this.createBadge('right')
        };
        this.setSymbol(this.badges.left, leftSymbol);
        this.setSymbol(this.badges.right, rightSymbol);
    }

    public setSymbols(leftSymbol: string, rightSymbol: string): void {
        this.setSymbol(this.badges.left, leftSymbol);
        this.setSymbol(this.badges.right, rightSymbol);
    }

    public setVisible(visible: boolean): void {
        const next = Boolean(visible);
        if (this.visible === next) {
            return;
        }
        this.visible = next;
        for (const badge of Object.values(this.badges)) {
            badge.frame.setVisible(this.visible);
            badge.image?.setVisible(this.visible);
            badge.fallback?.setVisible(this.visible);
        }
    }

    public update(_time: number, leftAnchor: RopePoint, rightAnchor: RopePoint): void {
        this.updateBadge(this.badges.left, leftAnchor);
        this.updateBadge(this.badges.right, rightAnchor);
    }

    private createBadge(side: TeamSide): TeamBadge {
        const badge: TeamBadge = {
            side,
            frame: this.scene.add.graphics().setDepth(16).setVisible(this.visible),
            symbol: '',
            displaySymbol: '?'
        };
        this.drawFrame(badge);
        return badge;
    }

    private setSymbol(badge: TeamBadge, rawSymbol: string): void {
        const display = formatDisplaySymbol(rawSymbol).slice(0, 8) || '?';
        const normalized = /^[A-Z0-9]{1,20}$/.test(display) ? display : '';
        if (badge.symbol === normalized && badge.displaySymbol === display) {
            return;
        }

        badge.symbol = normalized;
        badge.displaySymbol = display;
        badge.textureKey = normalized ? `arena-coin-${normalized}` : undefined;
        badge.image?.destroy();
        badge.image = undefined;
        badge.fallback?.destroy();
        badge.fallback = undefined;
        this.showFallback(badge);

        if (!normalized || !badge.textureKey) {
            return;
        }

        const key = badge.textureKey;
        if (this.scene.textures.exists(key)) {
            this.showImage(badge, key);
            return;
        }
        if (this.loading.has(key)) {
            return;
        }

        this.loading.add(key);
        const completed = (): void => {
            this.scene.load.off(`filecomplete-image-${key}`, completed);
            this.scene.load.off('loaderror', failed);
            this.loading.delete(key);
            this.ownedTextures.add(key);
            if (!this.disposed) {
                this.showImageIfCurrent(key);
            }
        };
        const failed = (file: Phaser.Loader.File): void => {
            if (file.key !== key) {
                return;
            }
            this.scene.load.off(`filecomplete-image-${key}`, completed);
            this.scene.load.off('loaderror', failed);
            this.loading.delete(key);
        };

        this.scene.load.once(`filecomplete-image-${key}`, completed);
        this.scene.load.on('loaderror', failed);
        this.scene.load.image(key, `/futurebol/team-logo/${encodeURIComponent(normalized)}`);
        this.scene.load.start();
    }

    private showImageIfCurrent(key: string): void {
        for (const badge of Object.values(this.badges)) {
            if (badge.textureKey === key) {
                this.showImage(badge, key);
            }
        }
    }

    private showImage(badge: TeamBadge, key: string): void {
        if (this.disposed || !this.scene.textures.exists(key)) {
            return;
        }
        badge.fallback?.destroy();
        badge.fallback = undefined;
        badge.image?.destroy();

        const image = this.scene.add.image(0, 0, key).setDepth(17).setAlpha(0.98).setVisible(this.visible);
        const source = image.texture.getSourceImage() as { width?: number; height?: number };
        const width = Math.max(1, Number(source.width) || 1);
        const height = Math.max(1, Number(source.height) || 1);
        image.setScale(Math.min(COIN_IMAGE_SIZE / width, COIN_IMAGE_SIZE / height));
        badge.image = image;
    }

    public setTextResolution(resolution: number): void {
        const next = Math.max(1, Math.min(3, Number.isFinite(resolution) ? resolution : 2));
        if (Math.abs(next - this.textResolution) < 0.01) {
            return;
        }
        this.textResolution = next;
        for (const badge of Object.values(this.badges)) {
            if (badge.fallback) {
                this.applyFallbackResolution(badge.fallback, next);
            }
        }
    }

    private applyFallbackResolution(textObj: Phaser.GameObjects.Text, resolution: number): void {
        const setRes = (textObj as unknown as { setResolution?: (v: number) => void }).setResolution;
        if (typeof setRes === 'function') {
            setRes.call(textObj, resolution);
        }
        const frameSource = (textObj as unknown as { frame?: { source?: { resolution?: number } } }).frame?.source;
        if (frameSource && typeof frameSource === 'object') {
            frameSource.resolution = resolution;
        }
    }

    private showFallback(badge: TeamBadge): void {
        const color = badge.side === 'left' ? ARENA_COLORS.leftHex : ARENA_COLORS.rightHex;
        badge.fallback = this.scene.add.text(0, 0, badge.displaySymbol, {
            fontFamily: 'Inter, Montserrat, "Segoe UI", Arial, sans-serif',
            fontSize: COIN_FALLBACK_FONT_SIZE,
            fontStyle: '900',
            color,
            align: 'center'
        }).setOrigin(0.5).setDepth(17).setVisible(this.visible);
        this.applyFallbackResolution(badge.fallback, this.textResolution);
    }

    private updateBadge(badge: TeamBadge, anchor: RopePoint): void {
        const x = anchor.x;
        const y = anchor.y + COIN_BADGE_Y_OFFSET;
        badge.frame.setPosition(x, y);
        badge.image?.setPosition(x, y);
        badge.fallback?.setPosition(x, y);
    }

    private drawFrame(badge: TeamBadge): void {
        const color = badge.side === 'left' ? ARENA_COLORS.left : ARENA_COLORS.right;
        const glow = badge.side === 'left' ? 0x5d2c05 : 0x073f42;
        const pulse = 0.8;
        const g = badge.frame;
        g.clear();
        g.fillStyle(0x07101b, 0.96);
        g.fillCircle(0, 0, 25);
        g.fillStyle(glow, 0.42);
        g.fillCircle(0, 0, 22);
        g.lineStyle(3, color, pulse);
        g.strokeCircle(0, 0, 24);
        g.lineStyle(1, 0xffffff, 0.24);
        g.strokeCircle(0, 0, 19);
    }

    public destroy(): void {
        this.disposed = true;
        for (const badge of Object.values(this.badges)) {
            badge.frame.destroy();
            badge.image?.destroy();
            badge.fallback?.destroy();
        }
        for (const key of this.ownedTextures) {
            if (this.scene.textures.exists(key)) {
                this.scene.textures.remove(key);
            }
        }
        this.ownedTextures.clear();
        this.loading.clear();
    }
}
