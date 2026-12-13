import assert from "node:assert/strict";
import test from "node:test";

test("the match clock clamps at the limit and cancels when navigation removes it", async (t) => {
    let Clock;
    let now = 0;
    let browserTime = 0;
    let rendered = [];
    let timerId = 0;
    const timers = new Map();
    t.mock.method(globalThis, "setTimeout", (callback) => {
        timers.set(++timerId, callback);
        return timerId;
    });
    t.mock.method(globalThis, "clearTimeout", (id) => timers.delete(id));
    t.mock.method(Date, "now", () => now);
    t.mock.method(performance, "now", () => browserTime);

    globalThis.HTMLElement = class {};
    globalThis.customElements = { get: () => undefined, define: (_, type) => { Clock = type; } };
    globalThis.document = { querySelectorAll: () => rendered };
    t.after(() => {
        delete globalThis.HTMLElement;
        delete globalThis.customElements;
        delete globalThis.document;
    });

    const { elapsedMilliseconds, synchronize } = await import("./matchDetailClock.mjs");
    const duration = 5_400_000;
    assert.equal(elapsedMilliseconds(99, 100, duration), 0);
    assert.equal(elapsedMilliseconds(101, 100, duration), 1);
    assert.equal(elapsedMilliseconds(duration + 500, 100, duration), duration);

    function createClock(start) {
        const clock = new Clock();
        clock.dataset = { start: String(start), duration: String(duration) };
        clock.firstElementChild = { dataset: {}, nextElementSibling: { dataset: {} } };
        clock.isConnected = true;
        return clock;
    }

    const previous = createClock(0);
    previous.connectedCallback();
    await Promise.resolve();
    assert.equal(timers.size, 1);
    previous.isConnected = false;
    previous.disconnectedCallback();
    assert.equal(timers.size, 0);

    const current = createClock(100);
    now = duration;
    current.connectedCallback();
    await Promise.resolve();
    assert.equal(timers.size, 1);
    const [id, tick] = [...timers.entries()][0];
    timers.delete(id);
    now += 150;
    tick();
    assert.equal(current.firstElementChild.dataset.clockValue, "01:30:00");
    assert.equal(current.firstElementChild.nextElementSibling.dataset.clockValue, ".000");
    assert.equal(timers.size, 0);

    const reconnected = createClock(100);
    rendered = [reconnected];
    synchronize(2_100);
    synchronize(2_200);
    assert.equal(timers.size, 1);
    assert.equal(reconnected.firstElementChild.dataset.clockValue, "00:00:02");
    assert.equal(reconnected.firstElementChild.nextElementSibling.dataset.clockValue, ".100");

    // A throttled background tab can skip all display ticks until it wakes.
    const [backgroundId, backgroundTick] = [...timers.entries()][0];
    timers.delete(backgroundId);
    browserTime += duration;
    backgroundTick();
    assert.equal(reconnected.firstElementChild.dataset.clockValue, "01:30:00");
    assert.equal(timers.size, 0);
});
