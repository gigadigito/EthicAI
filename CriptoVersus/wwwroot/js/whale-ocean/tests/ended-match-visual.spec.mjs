import { expect, test } from '@playwright/test';

const fixture = '/js/whale-ocean/tests/ended-match-visual.html';

async function inspectLayout(page) {
    return page.evaluate(() => {
        const rect = selector => {
            const el = document.querySelector(selector);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const z = getComputedStyle(el).zIndex;
            return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
                centerX: r.left + r.width / 2,
                centerY: r.top + r.height / 2,
                zIndex: z === 'auto' ? 0 : Number(z)
            };
        };

        const cardEl = document.querySelector('[data-whale-ocean="match-ended-card"]');
        let hitPoints = [];
        if (cardEl) {
            const cr = cardEl.getBoundingClientRect();
            const inset = 6;
            const points = [
                { name: 'center', x: cr.left + cr.width / 2, y: cr.top + cr.height / 2 },
                { name: 'topLeft', x: cr.left + inset, y: cr.top + inset },
                { name: 'topRight', x: cr.right - inset, y: cr.top + inset },
                { name: 'bottomLeft', x: cr.left + inset, y: cr.bottom - inset },
                { name: 'bottomRight', x: cr.right - inset, y: cr.bottom - inset }
            ];
            hitPoints = points.map(p => {
                const hit = document.elementFromPoint(p.x, p.y);
                return {
                    name: p.name,
                    insideCard: Boolean(hit && (hit === cardEl || cardEl.contains(hit))),
                    hitTag: hit?.tagName ?? null,
                    hitClass: hit?.className ?? null
                };
            });
        }

        return {
            header: rect('.whale-ocean__header'),
            stage: rect('.whale-ocean__stage'),
            layer: rect('[data-whale-ocean="match-ended-layer"]'),
            card: rect('[data-whale-ocean="match-ended-card"]'),
            canvas: rect('.whale-ocean__canvas'),
            divider: rect('.whale-ocean__divider'),
            labels: rect('.whale-ocean__labels'),
            scoreboard: rect('.whale-ocean__scoreboard'),
            direction: rect('.whale-ocean__direction'),
            scoreControl: rect('.whale-ocean__score-control'),
            territoryLeft: rect('.whale-ocean__territory--left'),
            territoryRight: rect('.whale-ocean__territory--right'),
            viewportHeight: window.innerHeight,
            viewportWidth: window.innerWidth,
            hitPoints
        };
    });
}

for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 2560, height: 1440 },
    { width: 390, height: 844 },
    { width: 360, height: 640 }
]) {
    test(`ended-match card is centered in stage and above all HUD/3D elements at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        const errors = [];
        page.on('pageerror', err => errors.push(String(err)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

        await page.setViewportSize(viewport);
        await page.goto(fixture);
        await page.waitForFunction(() => window.woReady === true);

        const state = await inspectLayout(page);
        expect(state.stage).not.toBeNull();
        expect(state.layer).not.toBeNull();
        expect(state.card).not.toBeNull();
        expect(state.stage.top).toBeGreaterThan(state.header.top);

        expect(Math.abs(state.card.centerX - state.stage.centerX)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(state.card.centerY - state.stage.centerY)).toBeLessThanOrEqual(1.5);

        expect(state.card.left).toBeGreaterThanOrEqual(state.stage.left - 0.5);
        expect(state.card.right).toBeLessThanOrEqual(state.stage.right + 0.5);
        expect(state.card.top).toBeGreaterThanOrEqual(state.stage.top - 0.5);
        expect(state.card.bottom).toBeLessThanOrEqual(state.stage.bottom + 0.5);

        for (const sibling of [
            state.canvas,
            state.divider,
            state.labels,
            state.scoreboard,
            state.direction,
            state.scoreControl,
            state.territoryLeft,
            state.territoryRight
        ]) {
            expect(sibling).not.toBeNull();
            expect(state.layer.zIndex).toBeGreaterThan(sibling.zIndex);
        }

        for (const hit of state.hitPoints) {
            expect(hit.insideCard, `hit test at ${hit.name} (${hit.hitTag}.${hit.hitClass})`).toBe(true);
        }

        expect(errors).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`whale-ocean-ended-${viewport.width}x${viewport.height}.png`) });
    });
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    test(`active match hides ended-match layer and preserves HUD at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        const errors = [];
        page.on('pageerror', err => errors.push(String(err)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

        await page.setViewportSize(viewport);
        await page.goto(`${fixture}?state=live`);
        await page.waitForFunction(() => window.woReady === true);

        await expect(page.locator('[data-whale-ocean="match-ended-layer"]')).toHaveCount(0);
        await expect(page.locator('[data-whale-ocean="match-ended-card"]')).toHaveCount(0);
        await expect(page.locator('.whale-ocean__direction')).toBeVisible();
        await expect(page.locator('.whale-ocean__score-control')).toBeVisible();
        await expect(page.locator('.whale-ocean__scoreboard')).toBeVisible();
        await expect(page.locator('.whale-ocean__territory--left')).toBeVisible();
        await expect(page.locator('.whale-ocean__territory--right')).toBeVisible();
        await expect(page.locator('.whale-ocean__divider')).toBeVisible();

        expect(errors).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`whale-ocean-live-${viewport.width}x${viewport.height}.png`) });
    });
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    test(`match 47730 ended-match card stays centered and above canvas even with stale cached external CSS at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        const errors = [];
        page.on('pageerror', err => errors.push(String(err)));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

        // Simulate browser/CDN serving an older cached external scoped stylesheet without state-layer rules
        // while the HTML + inline #whale-ocean-hud-styles are updated.
        await page.route('**/tests/whale-ocean-scoped.css', async route => {
            const response = await route.fetch();
            let css = await response.text();
            css = css
                .replace(/\.whale-ocean__state-layer[\s\S]*?\}/g, '')
                .replace(/\.whale-ocean__ended-card[\s\S]*?\}/g, '');
            await route.fulfill({ response, body: css, headers: { ...response.headers(), 'cache-control': 'public, max-age=14400' } });
        });

        await page.setViewportSize(viewport);
        await page.goto(`${fixture}?match=47730`);
        await page.waitForFunction(() => window.woReady === true);

        const state = await inspectLayout(page);
        expect(state.layer).not.toBeNull();
        expect(state.card).not.toBeNull();
        expect(state.layer.zIndex).toBe(5);
        expect(Math.abs(state.card.centerX - state.stage.centerX)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(state.card.centerY - state.stage.centerY)).toBeLessThanOrEqual(1.5);
        for (const hit of state.hitPoints) {
            expect(hit.insideCard, `stale-CSS hit test at ${hit.name} (${hit.hitTag}.${hit.hitClass})`).toBe(true);
        }

        expect(errors).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`whale-ocean-stale-css-47730-${viewport.width}x${viewport.height}.png`) });
    });
}
