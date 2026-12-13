import assert from "node:assert/strict";
import test from "node:test";

test("the match clock clamps at the limit and cancels when navigation removes it", async (t) => {
    let Clock;
    let now = 0;
    let timerId = 0;
    const timers = new Map();
    t.mock.method(globalThis, "setTimeout", (callback) => {
        timers.set(++timerId, callback);
        return timerId;
    });
    t.mock.method(globalThis, "clearTimeout", (id) => timers.delete(id));
    t.mock.method(Date, "now", () => now);

    globalThis.HTMLElement = class {};
    globalThis.customElements = { get: () => undefined, define: (_, type) => { Clock = type; } };
    t.after(() => {
        delete globalThis.HTMLElement;
        delete globalThis.customElements;
    });

    const { elapsedMilliseconds } = await import("./matchDetailClock.mjs");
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
});
