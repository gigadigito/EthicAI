import assert from "node:assert/strict";
import test from "node:test";
import {
    MATRIX_COLUMNS,
    MATRIX_ROWS,
    TOTAL_DOTS,
    allocateDots,
    buildDeterministicGrid,
    cellRank,
    diffGrid
} from "../../dist/futures-multiverse/multiverse-model.js";
import { mount, update, dispose } from "../../dist/futures-multiverse/multiverse-view.js";

function createFakeElement(tagName = "span") {
    const attributes = new Map();
    const classes = new Set();
    return {
        tagName,
        children: [],
        textContent: "",
        style: {},
        ownerDocument: {
            createElement: (tag) => createFakeElement(tag)
        },
        className: "",
        classList: {
            add: (name) => classes.add(name),
            remove: (name) => classes.delete(name),
            contains: (name) => classes.has(name)
        },
        setAttribute: (name, value) => attributes.set(name, String(value)),
        getAttribute: (name) => attributes.get(name) ?? null,
        appendChild: (child) => {
            return child;
        }
    };
}

function createFakeMultiverseRoot() {
    const root = createFakeElement("div");
    const gridHost = createFakeElement("div");
    const dots = [];
    for (let i = 0; i < TOTAL_DOTS; i++) {
        const dot = createFakeElement("span");
        dot.setAttribute("data-fm-dot", String(i));
        dot.setAttribute("data-outcome", "neutral");
        dots.push(dot);
    }

    const targets = new Map([
        ["pct-a", createFakeElement("strong")],
        ["pct-draw", createFakeElement("strong")],
        ["pct-b", createFakeElement("strong")],
        ["wins-a", createFakeElement("span")],
        ["wins-draw", createFakeElement("span")],
        ["wins-b", createFakeElement("span")],
        ["dots-a", createFakeElement("span")],
        ["dots-draw", createFakeElement("span")],
        ["dots-b", createFakeElement("span")],
        ["bar-a", createFakeElement("span")],
        ["bar-draw", createFakeElement("span")],
        ["bar-b", createFakeElement("span")],
        ["favorite-banner", createFakeElement("section")]
    ]);

    root.querySelectorAll = (selector) => (selector === "[data-fm-dot]" ? dots : []);
    root.querySelector = (selector) => {
        if (selector === "[data-fm-grid]") return gridHost;
        const match = /^\[data-fm="([^"]+)"\]$/.exec(selector);
        return match ? targets.get(match[1]) ?? null : null;
    };

    return { root, dots, targets };
}

function buildPayload(winsA, winsB, draws) {
    const total = winsA + winsB + draws;
    return {
        winsA,
        winsB,
        draws,
        probabilityA: winsA / total,
        probabilityB: winsB / total,
        probabilityDraw: draws / total,
        totalUniverses: total,
        locale: "en-US",
        sideALabel: "Asset A",
        sideBLabel: "Asset B",
        drawsLabel: "Draws",
        assetA: "SKY",
        assetB: "QTUM",
        universesTemplate: "{0} universes"
    };
}

test("allocateDots always sums to 100 across Largest Remainder edge cases", () => {
    const cases = [
        [5900, 3600, 500, { dotsA: 59, dotsB: 36, dotsDraw: 5 }],
        [3333, 3333, 3334, { dotsA: 33, dotsB: 33, dotsDraw: 34 }],
        [0, 0, 10000, { dotsA: 0, dotsB: 0, dotsDraw: 100 }],
        [1, 1, 9998, { dotsA: 0, dotsB: 0, dotsDraw: 100 }],
        [9999, 1, 0, { dotsA: 100, dotsB: 0, dotsDraw: 0 }],
        [0, 0, 0, { dotsA: 0, dotsB: 0, dotsDraw: 100 }]
    ];

    for (const [a, b, d, expected] of cases) {
        const res = allocateDots(a, b, d);
        assert.equal(res.dotsA + res.dotsB + res.dotsDraw, 100);
        assert.deepEqual(res, expected);
    }
});

test("buildDeterministicGrid produces a deterministic 20x5 bijection", () => {
    assert.equal(MATRIX_COLUMNS, 20);
    assert.equal(MATRIX_ROWS, 5);
    assert.equal(TOTAL_DOTS, 100);

    const ranks = new Set();
    for (let r = 0; r < MATRIX_ROWS; r++) {
        for (let c = 0; c < MATRIX_COLUMNS; c++) {
            ranks.add(cellRank(r, c));
        }
    }
    assert.equal(ranks.size, 100);

    const gridA = buildDeterministicGrid(5900, 3600, 500);
    const gridB = buildDeterministicGrid(5900, 3600, 500);
    assert.equal(gridA.length, 100);
    assert.deepEqual(gridA, gridB);
    assert.equal(gridA.filter((x) => x === "a").length, 59);
    assert.equal(gridA.filter((x) => x === "b").length, 36);
    assert.equal(gridA.filter((x) => x === "draw").length, 5);

    const shifted = buildDeterministicGrid(6000, 3500, 500);
    const changedIndices = diffGrid(gridA, shifted);
    assert.ok(changedIndices.length >= 1 && changedIndices.length <= 2);
});

test("multiverse-view reveals cleanly under prefers-reduced-motion and updates minimal diff in-place without reload", () => {
    const prevWindow = globalThis.window;
    globalThis.window = {
        matchMedia: () => ({ matches: true })
    };

    try {
        const { root, dots, targets } = createFakeMultiverseRoot();
        const containerId = "fm-test-reduced";

        mount(containerId, root, buildPayload(5900, 3600, 500));

        assert.equal(dots.filter((d) => d.getAttribute("data-outcome") === "a").length, 59);
        assert.equal(dots.filter((d) => d.getAttribute("data-outcome") === "b").length, 36);
        assert.equal(dots.filter((d) => d.getAttribute("data-outcome") === "draw").length, 5);
        assert.equal(targets.get("favorite-banner").getAttribute("data-revealed"), "true");
        assert.equal(targets.get("dots-a").textContent, "59/100");
        assert.equal(targets.get("bar-a").style.width, "59.00%");

        // Snapshot exact DOM element references before live SignalR update.
        const beforeRefs = dots.slice();
        const prevGrid = buildDeterministicGrid(5900, 3600, 500);
        const nextGrid = buildDeterministicGrid(6100, 3400, 500);
        const expectedChanged = diffGrid(prevGrid, nextGrid);

        update(containerId, buildPayload(6100, 3400, 500), root);

        for (let i = 0; i < TOTAL_DOTS; i++) {
            assert.strictEqual(dots[i], beforeRefs[i], "dot DOM node must update in-place without recreation");
            assert.equal(dots[i].getAttribute("data-outcome"), nextGrid[i]);
            assert.equal(dots[i].classList.contains("is-flipping"), false, "reduced motion suppresses flip class");
        }
        assert.equal(expectedChanged.length, 4);
        assert.equal(targets.get("dots-a").textContent, "61/100");
        assert.equal(targets.get("bar-a").style.width, "61.00%");

        dispose(containerId);
    } finally {
        globalThis.window = prevWindow;
    }
});

test("multiverse-view refreshes dot title attributes when locale or labels change without dot grid changes", () => {
    const prevWindow = globalThis.window;
    globalThis.window = {
        matchMedia: () => ({ matches: true })
    };

    try {
        const { root, dots } = createFakeMultiverseRoot();
        const containerId = "fm-test-locale-refresh";

        const enPayload = buildPayload(5900, 3600, 500);
        mount(containerId, root, enPayload);
        const drawDotIndex = dots.findIndex((d) => d.getAttribute("data-outcome") === "draw");
        assert.ok(drawDotIndex >= 0);
        assert.equal(dots[drawDotIndex].getAttribute("title"), "Draws");

        update(containerId, {
            ...enPayload,
            locale: "pt-BR",
            drawsLabel: "Empates",
            pendingDotTitle: "Universo ainda não revelado",
            universesTemplate: "{0} universos"
        }, root);

        assert.equal(dots[drawDotIndex].getAttribute("title"), "Empates");
        dispose(containerId);
    } finally {
        globalThis.window = prevWindow;
    }
});

test("multiverse-view progressive RAF reveal transitions from neutral to final outcomes and animates only changed dots on update", () => {
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancel = globalThis.cancelAnimationFrame;

    const callbacks = new Map();
    let nextHandle = 1;

    globalThis.window = {
        matchMedia: () => ({ matches: false })
    };
    globalThis.requestAnimationFrame = (cb) => {
        const id = nextHandle++;
        callbacks.set(id, cb);
        return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
        callbacks.delete(id);
    };

    try {
        const { root, dots, targets } = createFakeMultiverseRoot();
        const containerId = "fm-test-raf";
        mount(containerId, root, buildPayload(5900, 3600, 500));

        assert.equal(root.getAttribute("data-fm-revealing"), "true");
        assert.equal(targets.get("favorite-banner").getAttribute("data-revealed"), "false");
        assert.ok(dots.every((d) => d.getAttribute("data-outcome") === "neutral"));

        // Drive RAF loop through completion (> 820ms).
        let safety = 0;
        let sawMidRevealPop = false;
        let now = performance.now() + 250;
        while (callbacks.size > 0 && safety < 20) {
            const entries = Array.from(callbacks.entries());
            callbacks.clear();
            for (const [, cb] of entries) {
                cb(now);
            }
            if (dots.some((d) => d.classList.contains("is-popping"))) {
                sawMidRevealPop = true;
            }
            now += 350;
            safety++;
        }

        assert.equal(sawMidRevealPop, true, "progressive reveal must apply transient is-popping wave to revealed orbs");
        assert.equal(root.getAttribute("data-fm-revealing"), "false");
        assert.equal(targets.get("favorite-banner").getAttribute("data-revealed"), "true");
        assert.equal(dots.filter((d) => d.getAttribute("data-outcome") === "a").length, 59);

        const prevGrid = buildDeterministicGrid(5900, 3600, 500);
        const nextGrid = buildDeterministicGrid(6000, 3500, 500);
        const changed = new Set(diffGrid(prevGrid, nextGrid));

        update(containerId, buildPayload(6000, 3500, 500), root);

        assert.equal(root.getAttribute("data-fm-revealing"), "false", "live update must never restart full reveal");
        assert.equal(callbacks.size, 0, "live update must not re-schedule progressive RAF reveal");
        for (let i = 0; i < TOTAL_DOTS; i++) {
            assert.equal(dots[i].classList.contains("is-flipping"), changed.has(i));
        }

        dispose(containerId);
    } finally {
        globalThis.window = prevWindow;
        globalThis.requestAnimationFrame = prevRaf;
        globalThis.cancelAnimationFrame = prevCancel;
    }
});

test("multiverse-view populates accessible sphere aria-labels and syncs legend & dominance percentages", () => {
    const prevWindow = globalThis.window;
    globalThis.window = {
        matchMedia: () => ({ matches: true })
    };

    try {
        const { root, dots, targets } = createFakeMultiverseRoot();
        const legendPctA = createFakeElement("small");
        const domPctA = createFakeElement("span");
        targets.set("legend-pct-a", legendPctA);
        targets.set("dom-pct-a", domPctA);

        const containerId = "fm-test-aria-legend";
        mount(containerId, root, {
            ...buildPayload(5217, 4409, 374),
            drawMarginText: "0.2",
            tooltipTitleTemplate: "Representative orb #{0} of 100",
            tooltipFavorsTemplate: "Favors {0}",
            tooltipDrawTemplate: "Draw (within ±{0} pp)",
            tooltipApproxTemplate: "Represents ~{0} simulations (1% of total)",
            tooltipGlobalTemplate: "Class total: {0} ({1} of {2} universes)"
        });

        assert.equal(legendPctA.textContent, "(52.2%)");
        assert.equal(domPctA.textContent, "52.2%");
        const firstA = dots.findIndex((d) => d.getAttribute("data-outcome") === "a");
        assert.ok(firstA >= 0);
        const aria = dots[firstA].getAttribute("aria-label") || "";
        assert.ok(aria.includes("Representative orb #"), "aria-label must identify representative orb");
        assert.ok(aria.includes("Favors SKY"), "aria-label must state favored asset");
        assert.ok(aria.includes("52.2%"), "aria-label must state global class share");

        dispose(containerId);
    } finally {
        globalThis.window = prevWindow;
    }
});
