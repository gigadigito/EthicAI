import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ArenaPressureHud } from '../../dist/arena-pressure/hud.js';
import { determineDominance, resolveTopHudState, shouldRevealResult } from '../../dist/arena-pressure/model.js';

const WEB_ROOT = new URL('../../../../', import.meta.url);

function loadArenaPressureLabels(cultureCode) {
    const raw = readFileSync(new URL(`i18n.${cultureCode}.json`, WEB_ROOT), 'utf8');
    return JSON.parse(raw).arenaPressure;
}

function createHudSceneMock() {
    const texts = [];
    const graphics = [];
    const scene = {
        add: {
            graphics() {
                const g = {
                    depth: 0,
                    setDepth(value) { this.depth = value; return this; },
                    clear() { return this; },
                    fillStyle() { return this; },
                    fillRoundedRect() { return this; },
                    lineStyle() { return this; },
                    strokeRoundedRect() { return this; },
                    fillCircle() { return this; },
                    fillRect() { return this; },
                    destroy() { this.destroyed = true; }
                };
                graphics.push(g);
                return g;
            },
            text(x, y, text, style) {
                const obj = {
                    x,
                    y,
                    text,
                    color: style?.color ?? '#ffffff',
                    style: style ? { ...style } : {},
                    width: 120,
                    scaleX: 1,
                    scaleY: 1,
                    setOrigin() { return this; },
                    setDepth(value) { this.depth = value; return this; },
                    setText(value) { this.text = value; this.width = Math.max(80, String(value).length * 14); return this; },
                    setColor(value) { this.color = value; return this; },
                    setLetterSpacing(value) { this.style.letterSpacing = value; return this; },
                    setScale(x, y = x) { this.scaleX = x; this.scaleY = y; return this; },
                    destroy() { this.destroyed = true; }
                };
                texts.push(obj);
                return obj;
            }
        }
    };
    return {
        scene,
        texts,
        graphics,
        get leftSymbolText() { return texts[1]; },
        get rightSymbolText() { return texts[2]; },
        get leftPercentText() { return texts[4]; },
        get rightPercentText() { return texts[6]; },
        get statusText() { return texts[7]; }
    };
}

test('match 46156 (PAXG/USDT vs ANTB/USDT) does not anticipate winner during historical replay and shows ANTB WIN at finish', () => {
    const labels = loadArenaPressureLabels('en-US');
    const mock = createHudSceneMock();
    const hud = new ArenaPressureHud(mock.scene, labels, 'PAXG/USDT', 'ANTB/USDT');

    assert.equal(mock.leftSymbolText.text, 'PAXG / USDT');
    assert.equal(mock.rightSymbolText.text, 'ANTB / USDT');

    // During segmented historical replay (before final frame), official result is hidden.
    const midReplayFinished = shouldRevealResult(true, true, 60, 120);
    assert.equal(midReplayFinished, false);
    hud.update(43, determineDominance(43, 57), 'PAXG/USDT', 'ANTB/USDT', midReplayFinished, 'right');
    assert.equal(mock.leftPercentText.text, '43%');
    assert.equal(mock.rightPercentText.text, '57%');
    assert.equal(mock.statusText.text, 'RIGHT DOMINANCE');
    assert.equal(mock.statusText.color, '#18d8d2');

    // When replay reaches the end, the official winner is revealed dynamically.
    const endReplayFinished = shouldRevealResult(true, true, 120, 120);
    assert.equal(endReplayFinished, true);
    hud.update(43, determineDominance(43, 57), 'PAXG/USDT', 'ANTB/USDT', endReplayFinished, 'right');
    assert.equal(mock.statusText.text, 'ANTB WIN');
    assert.equal(mock.statusText.color, '#18d8d2');

    hud.destroy();
});

test('ArenaPressureHud renders left victory, right victory, draw, and diverse crypto pairs', () => {
    const labels = loadArenaPressureLabels('en-US');
    const mock = createHudSceneMock();
    const hud = new ArenaPressureHud(mock.scene, labels, 'PAXG/USDT', 'ANTB/USDT');

    // Left victory for match 46156
    hud.update(61, determineDominance(61, 39), 'PAXG/USDT', 'ANTB/USDT', true, 'left');
    assert.equal(mock.statusText.text, 'PAXG WIN');
    assert.equal(mock.statusText.color, '#ff9100');

    // Draw
    hud.update(50, determineDominance(50, 50), 'PAXG/USDT', 'ANTB/USDT', true, 'draw');
    assert.equal(mock.statusText.text, 'DRAW');
    assert.equal(mock.statusText.color, '#ffffff');

    // Other crypto pairs
    hud.update(68, determineDominance(68, 32), 'BTC/USDT', 'ETH/USDT', true, 'left');
    assert.equal(mock.leftSymbolText.text, 'BTC / USDT');
    assert.equal(mock.rightSymbolText.text, 'ETH / USDT');
    assert.equal(mock.statusText.text, 'BTC WIN');

    hud.update(34, determineDominance(34, 66), 'SOLUSDT', 'DOGEUSDT', true, 'right');
    assert.equal(mock.leftSymbolText.text, 'SOL / USDT');
    assert.equal(mock.rightSymbolText.text, 'DOGE / USDT');
    assert.equal(mock.statusText.text, 'DOGE WIN');

    hud.destroy();
});

test('ArenaPressureHud respects localized winner templates via setLabels', () => {
    const enLabels = loadArenaPressureLabels('en-US');
    const ptLabels = loadArenaPressureLabels('pt-BR');
    const mock = createHudSceneMock();
    const hud = new ArenaPressureHud(mock.scene, enLabels, 'PAXG/USDT', 'ANTB/USDT');

    hud.update(43, 'right', 'PAXG/USDT', 'ANTB/USDT', true, 'right');
    assert.equal(mock.statusText.text, 'ANTB WIN');

    hud.setLabels(ptLabels);
    hud.update(43, 'right', 'PAXG/USDT', 'ANTB/USDT', true, 'right');
    assert.equal(mock.statusText.text, 'ANTB VENCE');

    hud.update(60, 'left', 'PAXG/USDT', 'ANTB/USDT', true, 'left');
    assert.equal(mock.statusText.text, 'PAXG VENCE');

    hud.update(50, 'balanced', 'PAXG/USDT', 'ANTB/USDT', true, 'draw');
    assert.equal(mock.statusText.text, 'EMPATE');

    hud.destroy();
});

test('all i18n arenaPressure winner templates use {symbol} and remove hardcoded OIL/LEMON placeholders', () => {
    const files = readdirSync(WEB_ROOT).filter(name => /^i18n\.[a-z]{2}-[A-Z]{2}\.json$/.test(name));
    assert.equal(files.length, 9);

    for (const file of files) {
        const block = JSON.parse(readFileSync(new URL(file, WEB_ROOT), 'utf8')).arenaPressure;
        assert.ok(block, `${file} missing arenaPressure block`);
        assert.ok(typeof block.winner === 'string' && block.winner.includes('{symbol}'), `${file} winner must contain {symbol}`);
        assert.equal(block.leftVictory, undefined, `${file} must not keep legacy leftVictory`);
        assert.equal(block.rightVictory, undefined, `${file} must not keep legacy rightVictory`);

        const serialized = JSON.stringify(block).toUpperCase();
        for (const forbidden of ['OIL', 'LEMON', 'LIMÃO', 'PETRÓLEO']) {
            assert.equal(serialized.includes(forbidden), false, `${file} contains forbidden placeholder ${forbidden}`);
        }
    }

    const en = loadArenaPressureLabels('en-US');
    assert.equal(en.winner, '{symbol} WIN');
});

test('compiled 20261208a, 20261208b and 20261208c runtime bundles exist and contain no OIL WINS or LEMON WINS text', () => {
    for (const moduleName of ['engine', 'hud', 'model']) {
        const url = new URL(`../../dist/arena-pressure/${moduleName}.20261208a.js`, import.meta.url);
        assert.ok(existsSync(url), `Missing ${moduleName}.20261208a.js`);
        const content = readFileSync(url, 'utf8');
        assert.equal(content.includes('OIL WINS'), false);
        assert.equal(content.includes('LEMON WINS'), false);
    }
    for (const revision of ['20261208b', '20261208c', '20261208d', '20261208e', '20261208f', '20261208g', '20261208h', '20261208i', '20261211a', '20261211b', '20261211c']) {
        for (const moduleName of ['engine', 'hud', 'model', 'micro-motion', 'pressure-art', 'rope', 'wheel']) {
            const url = new URL(`../../dist/arena-pressure/${moduleName}.${revision}.js`, import.meta.url);
            assert.ok(existsSync(url), `Missing ${moduleName}.${revision}.js`);
            const content = readFileSync(url, 'utf8');
            assert.equal(content.includes('OIL WINS'), false);
            assert.equal(content.includes('LEMON WINS'), false);
        }
    }
});

test('ArenaPressureHud disables letterSpacing for non-Latin scripts and clamps long labels without overflow', () => {
    const hiLabels = loadArenaPressureLabels('hi-IN');
    const mock = createHudSceneMock();
    const hud = new ArenaPressureHud(mock.scene, hiLabels, 'BTCUSDT', 'ETHUSDT');

    hud.setLabels({
        leftPressure: 'अतिरिक्त लंबा बायाँ प्रेशर लेबल जांच',
        rightPressure: 'अतिरिक्त लंबा दायाँ प्रेशर लेबल जांच'
    });
    assert.equal(mock.texts[0].text, '');
    const topHud = resolveTopHudState({
        mode: 'live',
        visualFinished: true,
        officialResult: 'left',
        leftSymbol: 'BTCUSDT',
        rightSymbol: 'ETHUSDT',
        playheadSeconds: 0,
        historyDurationSeconds: 0,
        labels: hiLabels
    });
    hud.update(62, 'left', 'BTCUSDT', 'ETHUSDT', true, 'left', topHud);

    assert.equal(mock.texts[0].style.letterSpacing, 0);
    assert.ok(mock.texts[3].scaleX < 1);
    assert.equal(mock.statusText.style.letterSpacing, 0);
    hud.destroy();
});

test('ArenaPressureHud renders top-center timer, UTC timestamp, status, and localized winner banner', () => {
    const ptLabels = loadArenaPressureLabels('pt-BR');
    const enLabels = loadArenaPressureLabels('en-US');
    const zhLabels = loadArenaPressureLabels('zh-CN');
    const mock = createHudSceneMock();
    const hud = new ArenaPressureHud(mock.scene, ptLabels, 'NIL/USDT', 'CRCLB/USDT');

    const startMs = Date.UTC(2026, 11, 9, 22, 11, 37);
    const timeline = {
        matchStartUtcMs: startMs,
        scheduledEndUtcMs: startMs + 5400 * 1000,
        matchEndUtcMs: startMs + 5426 * 1000,
        serverNowUtcMs: startMs + 5078 * 1000,
        matchSpanSeconds: 5426,
        lifecycleState: 'live'
    };

    const liveTop = resolveTopHudState({
        mode: 'live',
        visualFinished: false,
        officialResult: null,
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 0,
        historyDurationSeconds: 0,
        liveNowUtcMs: startMs + 5078 * 1000,
        timeline,
        culture: 'pt-BR',
        labels: ptLabels
    });
    hud.update(47, determineDominance(47, 53), 'NIL/USDT', 'CRCLB/USDT', false, null, liveTop, true);
    assert.equal(mock.texts[0].text, '01:24:38 / 01:30:00');
    assert.equal(mock.texts[8].text, '09/12/2026 · 23:36 UTC');
    assert.equal(mock.texts[9].text, ptLabels.live);

    const finishedPt = resolveTopHudState({
        mode: 'replay',
        visualFinished: true,
        officialResult: 'right',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 120,
        historyDurationSeconds: 120,
        timeline: { ...timeline, lifecycleState: 'finished' },
        culture: 'pt-BR',
        labels: ptLabels
    });
    hud.update(47, determineDominance(47, 53), 'NIL/USDT', 'CRCLB/USDT', true, 'right', finishedPt, true);
    assert.equal(mock.texts[0].text, 'CRCLB VENCEU!');
    assert.equal(mock.texts[0].color, '#18d8d2');
    assert.equal(mock.texts[8].text, '01:30:26');
    assert.equal(mock.texts[9].text, `${ptLabels.finished} · 09/12/2026 23:42:03 UTC`);

    hud.setLabels(enLabels);
    const finishedEn = resolveTopHudState({
        mode: 'replay',
        visualFinished: true,
        officialResult: 'right',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 120,
        historyDurationSeconds: 120,
        timeline: { ...timeline, lifecycleState: 'finished' },
        culture: 'en-US',
        labels: enLabels
    });
    hud.update(47, determineDominance(47, 53), 'NIL/USDT', 'CRCLB/USDT', true, 'right', finishedEn, true);
    assert.equal(mock.texts[0].text, 'CRCLB WINS!');
    assert.equal(mock.texts[9].text, `${enLabels.finished} · 2026-12-09 23:42:03 UTC`);

    hud.setLabels(zhLabels);
    const finishedZh = resolveTopHudState({
        mode: 'replay',
        visualFinished: true,
        officialResult: 'right',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 120,
        historyDurationSeconds: 120,
        timeline: { ...timeline, lifecycleState: 'finished' },
        culture: 'zh-CN',
        labels: zhLabels
    });
    hud.update(47, determineDominance(47, 53), 'NIL/USDT', 'CRCLB/USDT', true, 'right', finishedZh, true);
    assert.equal(mock.texts[0].text, 'CRCLB 获胜！');
    assert.equal(mock.texts[9].text, `${zhLabels.finished} · 2026/12/09 23:42:03 UTC`);

    hud.destroy();
});
