import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaPressureEngine } from '../../dist/arena-pressure/engine.js';

function createFakeCanvasContext() {
    return {
        imageSmoothingEnabled: true,
        setTransform() {},
        clearRect() {},
        save() {},
        restore() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        closePath() {},
        clip() {},
        drawImage() {},
        createImageData(w, h) {
            return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        },
        putImageData() {},
        translate() {},
        rotate() {},
        scale() {},
        createLinearGradient() {
            return { addColorStop() {} };
        },
        fillRect() {},
        strokeRect() {},
        fillText() {},
        measureText() { return { width: 20 }; },
        globalAlpha: 1,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1
    };
}

function createChainableObject(extra = {}) {
    const obj = {
        visible: true,
        alpha: 1,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        text: '',
        style: {},
        anims: {
            timeScale: 1,
            currentFrame: { index: 0 },
            setProgress() {},
            resume() {},
            pause() {}
        },
        setDisplaySize() { return this; },
        setOrigin() { return this; },
        setDepth() { return this; },
        setVisible(v) { this.visible = v; return this; },
        setAlpha(a) { this.alpha = a; return this; },
        setPosition(x, y) { this.x = x; this.y = y; return this; },
        setRotation() { return this; },
        setScale() { return this; },
        setBlendMode() { return this; },
        setTint() { return this; },
        clearTint() { return this; },
        setTexture() { return this; },
        setFrame() { return this; },
        setText(v) { this.text = v; return this; },
        setColor() { return this; },
        setLetterSpacing(v) { this.style.letterSpacing = v; return this; },
        setCrop() { return this; },
        play() { return this; },
        clear() { return this; },
        fillStyle() { return this; },
        fillRoundedRect() { return this; },
        lineStyle() { return this; },
        strokeRoundedRect() { return this; },
        fillCircle() { return this; },
        strokeCircle() { return this; },
        fillEllipse() { return this; },
        strokeEllipse() { return this; },
        setFillStyle() { return this; },
        setStrokeStyle() { return this; },
        fillRect() { return this; },
        lineBetween() { return this; },
        moveTo() { return this; },
        lineTo() { return this; },
        beginPath() { return this; },
        strokePath() { return this; },
        fillPath() { return this; },
        destroy() {},
        ...extra
    };
    return obj;
}

function createFakeWheelPack() {
    const emptyFrame = { sheet: 'shell', sx: 0, sy: 0, sw: 10, sh: 10, dx: 0, dy: 0, dw: 10, dh: 10 };
    const frames = {
        'base/suporte_fixo.png': emptyFrame,
        'wheel/shell': emptyFrame,
        'lights/special/left_raios_internos.png': emptyFrame,
        'lights/special/right_raios_internos.png': emptyFrame,
        'lights/special/left_suporte.png': emptyFrame,
        'lights/special/right_suporte.png': emptyFrame,
        'hub/orange': emptyFrame,
        'hub/cyan': emptyFrame,
        'hub/neutral': emptyFrame
    };
    const segments = [];
    for (let i = 0; i < 18; i++) {
        const orange = `seg_o_${i}`;
        const cyan = `seg_c_${i}`;
        frames[orange] = emptyFrame;
        frames[cyan] = emptyFrame;
        segments.push({ index: i, orange, cyan });
    }
    const fakeSheet = {};
    return Promise.resolve({
        manifest: {
            source_size: [1254, 1254],
            center_pivot_px: [626, 599],
            full_ring_v2: { mode: 'full', wheel_pivot: [626, 599], segments },
            optimized_v3: {
                version: '3',
                wheel_pivot: [626, 599],
                sheets: { shell: 'shell.webp', parts: 'parts.webp', fullring: 'fullring.webp' },
                frames
            }
        },
        sheets: new Map([
            ['shell', fakeSheet],
            ['parts', fakeSheet],
            ['fullring', fakeSheet]
        ])
    });
}

function createFakePhaserRuntime() {
    let activeUpdate = null;
    let activeScene = null;
    let phaserTime = 0;

    const sceneObj = {
        time: { now: 0 },
        scene: {
            pause() {},
            resume() {}
        },
        load: {
            once() {},
            on() {},
            off() {},
            image() {},
            spritesheet() {},
            isLoading() { return false; },
            start() {}
        },
        textures: {
            exists() { return false; },
            addCanvas() { return { refresh() {}, add() {} }; },
            remove() {}
        },
        sys: {
            textures: {
                addCanvas() { return { refresh() {}, add() {} }; },
                remove() {}
            }
        },
        anims: {
            exists() { return true; },
            create() {},
            generateFrameNumbers() { return []; }
        },
        add: {
            image(_x, _y, _key) { return createChainableObject(); },
            sprite(x, y, _key) { return createChainableObject({ x, y }); },
            ellipse(x, y) { return createChainableObject({ x, y }); },
            circle(x, y) { return createChainableObject({ x, y }); },
            graphics() { return createChainableObject(); },
            text(x, y, text) { return createChainableObject({ x, y, text }); }
        }
    };

    const FakePhaser = {
        CANVAS: 1,
        WEBGL: 2,
        AUTO: 0,
        Scale: {
            FIT: 1,
            CENTER_BOTH: 1
        },
        Game: class {
            constructor(config) {
                this.config = config;
                this.canvas = null;
                this.renderer = { type: 1 };
                this.events = { on() {}, off() {} };
                activeScene = config.scene;
                queueMicrotask(() => {
                    activeScene.preload.call(sceneObj);
                    activeScene.create.call(sceneObj);
                    activeUpdate = activeScene.update;
                });
            }
            destroy() {}
        }
    };

    return {
        FakePhaser,
        tick(deltaMs = 16) {
            phaserTime += deltaMs;
            sceneObj.time.now = phaserTime;
            if (activeUpdate) {
                activeUpdate.call(sceneObj, phaserTime, deltaMs);
            }
        }
    };
}

async function withFakeGlobals(fn) {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    globalThis.window = {};
    globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        createElement() {
            return {
                width: 0,
                height: 0,
                getContext() { return createFakeCanvasContext(); }
            };
        }
    };
    try {
        await fn();
    } finally {
        if (prevWindow === undefined) delete globalThis.window;
        else globalThis.window = prevWindow;
        if (prevDocument === undefined) delete globalThis.document;
        else globalThis.document = prevDocument;
    }
}

test('Ongoing match runs strictly in live mode, ignores replay commands, and accepts SignalR/reconnect updates', async () => {
    await withFakeGlobals(async () => {
        const runtime = createFakePhaserRuntime();
        const host = { dataset: {} };
        const engine = new ArenaPressureEngine(
            host,
            {
                mode: 'live',
                isLive: true,
                isFinished: false,
                initialLeft: 67,
                initialRight: 33,
                // Even if stale/partial history is passed defensively, live mode discards it.
                history: [{ t: 0, l: 45 }, { t: 60, l: 67 }],
                historyDurationSeconds: 60
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await engine.ready;

        // Immediately reflects current 30-minute pressure, not t=0 historical 45%.
        assert.equal(engine.getState().mode, 'live');
        assert.equal(engine.getState().leftPercent, 67);
        assert.equal(engine.getState().durationSeconds, 0);

        // Replay transport commands must be no-ops in live mode.
        engine.command('pause');
        engine.command('seek', 10);
        engine.command('speed', 4);
        assert.equal(engine.getState().mode, 'live');
        assert.equal(engine.getState().playheadSeconds, 0);
        assert.equal(engine.getState().speed, 1);

        // Simulated real-time update and SignalR reconnect recovery.
        engine.updatePressure(74, false, null);
        for (let i = 0; i < 40; i++) runtime.tick(32);
        assert.equal(engine.getState().leftPercent, 74);

        engine.updatePressure(39, false, null);
        for (let i = 0; i < 40; i++) runtime.tick(32);
        assert.equal(engine.getState().leftPercent, 39);

        // Cannot enter replay while match is still ongoing.
        assert.equal(engine.enableReplay([{ t: 0, l: 50 }, { t: 30, l: 39 }], 30, false), false);
        assert.equal(engine.getState().mode, 'live');

        engine.dispose();
    });
});

test('Live-to-Finished transition preserves final celebration and unlocks Replay paused at the end until user plays', async () => {
    await withFakeGlobals(async () => {
        const runtime = createFakePhaserRuntime();
        const host = { dataset: {} };
        const engine = new ArenaPressureEngine(
            host,
            {
                mode: 'live',
                isLive: true,
                isFinished: false,
                initialLeft: 58,
                initialRight: 42
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await engine.ready;

        // Match completes naturally while user is watching.
        engine.updatePressure(66, true, 'left');
        for (let i = 0; i < 40; i++) runtime.tick(32);
        assert.equal(engine.getState().leftPercent, 66);

        // History finishes consolidating: enableReplay(autoPlay=false) must NOT rewind to t=0 or interrupt celebration.
        const enabled = engine.enableReplay(
            [{ t: 0, l: 42 }, { t: 30, l: 55 }, { t: 60, l: 66 }],
            60,
            false
        );
        assert.equal(enabled, true);

        const stateAfterEnable = engine.getState();
        assert.equal(stateAfterEnable.mode, 'replay');
        assert.equal(stateAfterEnable.playing, false);
        assert.equal(stateAfterEnable.playheadSeconds, 60);
        assert.equal(stateAfterEnable.durationSeconds, 60);
        assert.equal(stateAfterEnable.leftPercent, 66);

        // User explicitly clicks Play -> rewinds to t=0 and plays deterministically.
        engine.command('play');
        assert.equal(engine.getState().playing, true);
        assert.equal(engine.getState().playheadSeconds, 0);
        assert.equal(engine.getState().leftPercent, 42);

        // Seek and speed work in Replay mode; late updatePressure is ignored.
        engine.command('speed', 2);
        engine.command('seek', 30);
        engine.updatePressure(10, true, 'right');
        assert.equal(engine.getState().speed, 2);
        assert.equal(engine.getState().playheadSeconds, 30);
        assert.equal(engine.getState().leftPercent, 55);

        engine.dispose();
    });
});

test('Finished match without valid history and cancelled match never enter Replay mode', async () => {
    await withFakeGlobals(async () => {
        const runtime = createFakePhaserRuntime();
        const host = { dataset: {} };
        const finishedNoHistory = new ArenaPressureEngine(
            host,
            {
                isLive: false,
                isFinished: true,
                officialResult: 'draw',
                initialLeft: 50,
                initialRight: 50,
                history: [{ t: 0, l: 50 }]
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await finishedNoHistory.ready;
        assert.equal(finishedNoHistory.getState().mode, 'live');
        assert.equal(finishedNoHistory.enableReplay([{ t: 0, l: 50 }], 15, false), false);
        finishedNoHistory.dispose();

        const cancelled = new ArenaPressureEngine(
            host,
            {
                isLive: false,
                isFinished: true,
                officialResult: 'cancelled',
                initialLeft: 50,
                initialRight: 50,
                history: [{ t: 0, l: 40 }, { t: 30, l: 60 }]
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await cancelled.ready;
        assert.equal(cancelled.enableReplay([{ t: 0, l: 40 }, { t: 30, l: 60 }], 30, false), false);
        cancelled.dispose();
    });
});

test('VideoCapture contract remains intact for finished matches and rejects ongoing matches', async () => {
    await withFakeGlobals(async () => {
        const runtime = createFakePhaserRuntime();
        const hostFinished = { dataset: {} };
        const captureEngine = new ArenaPressureEngine(
            hostFinished,
            {
                mode: 'replay',
                isLive: false,
                isFinished: true,
                officialResult: 'left',
                initialLeft: 62,
                initialRight: 38,
                history: [{ t: 0, l: 50 }, { t: 40, l: 62 }],
                historyDurationSeconds: 40,
                videoCapture: true
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await captureEngine.ready;
        captureEngine.installVideoCaptureControl();

        const ctrl = globalThis.window.__arenaPressureCapture;
        assert.ok(ctrl);
        assert.equal(ctrl.version, 1);
        assert.deepEqual(ctrl.capabilities, ['seek', 'dynamicSpeed', 'prepareSegment']);
        const ready = ctrl.getState();
        assert.equal(ready.status, 'ready');
        assert.equal(ready.isFinished, true);
        assert.equal(ready.speed, 4);
        assert.equal(ready.historyPoints, 2);

        const prepared = await ctrl.prepareSegment({ startSeconds: 20, speed: 2, videoStartSeconds: 5 });
        assert.equal(prepared.ok, true);
        assert.equal(prepared.playheadSeconds, 20);
        assert.equal(prepared.speed, 2);
        assert.equal(ctrl.start({ startSeconds: 20, speed: 2, videoStartSeconds: 5 }), true);
        captureEngine.dispose();

        const hostOngoing = { dataset: {} };
        const ongoingCapture = new ArenaPressureEngine(
            hostOngoing,
            {
                mode: 'live',
                isLive: true,
                isFinished: false,
                initialLeft: 55,
                initialRight: 45,
                videoCapture: true
            },
            runtime.FakePhaser,
            createFakeWheelPack()
        );
        await ongoingCapture.ready;
        ongoingCapture.installVideoCaptureControl();
        const ongoingCtrl = globalThis.window.__arenaPressureCapture;
        assert.equal(ongoingCtrl.getState().status, 'ready');
        assert.equal(ongoingCtrl.getState().isFinished, false);
        assert.equal(ongoingCtrl.getState().historyPoints, 0);
        assert.equal(ongoingCtrl.start(), false);
        ongoingCapture.dispose();
    });
});
