import { ARENA_COLORS, formatDisplaySymbol } from './model.20261211b.js';
const COIN_IMAGE_SIZE = 29 * 1.5 * 1.5;
const COIN_BADGE_Y_OFFSET = -18;
const COIN_FALLBACK_FONT_SIZE = '24.75px';
/** Keeps one cached coin emblem per team and follows the middle candle. */
export class TeamLogoRenderer {
    constructor(scene, leftSymbol, rightSymbol, initialResolution = 2) {
        this.loading = new Set();
        this.ownedTextures = new Set();
        this.visible = true;
        this.textResolution = 2;
        this.disposed = false;
        this.scene = scene;
        this.textResolution = Math.max(1, Math.min(3, Number.isFinite(initialResolution) ? initialResolution : 2));
        this.badges = {
            left: this.createBadge('left'),
            right: this.createBadge('right')
        };
        this.setSymbol(this.badges.left, leftSymbol);
        this.setSymbol(this.badges.right, rightSymbol);
    }
    setSymbols(leftSymbol, rightSymbol) {
        this.setSymbol(this.badges.left, leftSymbol);
        this.setSymbol(this.badges.right, rightSymbol);
    }
    setVisible(visible) {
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
    update(_time, leftAnchor, rightAnchor) {
        this.updateBadge(this.badges.left, leftAnchor);
        this.updateBadge(this.badges.right, rightAnchor);
    }
    createBadge(side) {
        const badge = {
            side,
            frame: this.scene.add.graphics().setDepth(16).setVisible(this.visible),
            symbol: '',
            displaySymbol: '?'
        };
        this.drawFrame(badge);
        return badge;
    }
    setSymbol(badge, rawSymbol) {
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
        const completed = () => {
            this.scene.load.off(`filecomplete-image-${key}`, completed);
            this.scene.load.off('loaderror', failed);
            this.loading.delete(key);
            this.ownedTextures.add(key);
            if (!this.disposed) {
                this.showImageIfCurrent(key);
            }
        };
        const failed = (file) => {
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
    showImageIfCurrent(key) {
        for (const badge of Object.values(this.badges)) {
            if (badge.textureKey === key) {
                this.showImage(badge, key);
            }
        }
    }
    showImage(badge, key) {
        if (this.disposed || !this.scene.textures.exists(key)) {
            return;
        }
        badge.fallback?.destroy();
        badge.fallback = undefined;
        badge.image?.destroy();
        const image = this.scene.add.image(0, 0, key).setDepth(17).setAlpha(0.98).setVisible(this.visible);
        const source = image.texture.getSourceImage();
        const width = Math.max(1, Number(source.width) || 1);
        const height = Math.max(1, Number(source.height) || 1);
        image.setScale(Math.min(COIN_IMAGE_SIZE / width, COIN_IMAGE_SIZE / height));
        badge.image = image;
    }
    setTextResolution(resolution) {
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
    applyFallbackResolution(textObj, resolution) {
        const setRes = textObj.setResolution;
        if (typeof setRes === 'function') {
            setRes.call(textObj, resolution);
        }
        const frameSource = textObj.frame?.source;
        if (frameSource && typeof frameSource === 'object') {
            frameSource.resolution = resolution;
        }
    }
    showFallback(badge) {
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
    updateBadge(badge, anchor) {
        const x = anchor.x;
        const y = anchor.y + COIN_BADGE_Y_OFFSET;
        badge.frame.setPosition(x, y);
        badge.image?.setPosition(x, y);
        badge.fallback?.setPosition(x, y);
    }
    drawFrame(badge) {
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
    destroy() {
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
