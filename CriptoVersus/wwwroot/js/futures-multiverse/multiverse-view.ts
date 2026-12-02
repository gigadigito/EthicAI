import {
    allocateDots,
    buildDeterministicGrid,
    diffGrid,
    TOTAL_DOTS,
    type DotOutcome
} from "./multiverse-model.js";

export interface MultiverseViewPayload {
    winsA: number;
    winsB: number;
    draws: number;
    probabilityA: number;
    probabilityB: number;
    probabilityDraw: number;
    totalUniverses: number;
    locale: string;
    sideALabel: string;
    sideBLabel: string;
    drawsLabel: string;
    assetA: string;
    assetB: string;
    universesTemplate: string;
    pendingDotTitle?: string;
}

interface ControllerState {
    root: HTMLElement;
    dots: HTMLElement[];
    grid: DotOutcome[];
    payload: MultiverseViewPayload;
    rafId: number | null;
    flipTimeoutIds: Set<ReturnType<typeof setTimeout>>;
    hasRevealedOnce: boolean;
}

const controllers = new Map<string, ControllerState>();

function prefersReducedMotion(): boolean {
    try {
        return typeof window !== "undefined"
            && typeof window.matchMedia === "function"
            && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
        return false;
    }
}

function formatPercent(probability: number, locale: string): string {
    const pct = Math.max(0, Math.min(100, probability * 100));
    try {
        return `${new Intl.NumberFormat(locale || "en-US", {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        }).format(pct)}%`;
    } catch {
        return `${pct.toFixed(1)}%`;
    }
}

function formatInteger(value: number, locale: string): string {
    const rounded = Math.max(0, Math.round(value));
    try {
        return new Intl.NumberFormat(locale || "en-US", {
            maximumFractionDigits: 0
        }).format(rounded);
    } catch {
        return String(rounded);
    }
}

function formatUniverses(count: number, template: string, locale: string): string {
    const formattedCount = formatInteger(count, locale);
    return template ? template.replace("{0}", formattedCount) : formattedCount;
}

function collectDots(root: HTMLElement): HTMLElement[] {
    const existing = Array.from(root.querySelectorAll<HTMLElement>("[data-fm-dot]"));
    if (existing.length === TOTAL_DOTS) {
        return existing;
    }

    const gridHost = root.querySelector<HTMLElement>("[data-fm-grid]") ?? root;
    gridHost.replaceChildren();
    const created: HTMLElement[] = [];
    for (let i = 0; i < TOTAL_DOTS; i++) {
        const dot = root.ownerDocument.createElement("span");
        dot.className = "fm-dot";
        dot.setAttribute("data-fm-dot", String(i));
        dot.setAttribute("data-outcome", "neutral");
        dot.setAttribute("aria-hidden", "true");
        gridHost.appendChild(dot);
        created.push(dot);
    }
    return created;
}

function applyDotOutcome(dot: HTMLElement, outcome: DotOutcome, payload: MultiverseViewPayload): void {
    dot.setAttribute("data-outcome", outcome);
    const label = outcome === "a"
        ? payload.assetA || payload.sideALabel
        : outcome === "b"
            ? payload.assetB || payload.sideBLabel
            : outcome === "draw"
                ? payload.drawsLabel
                : (payload.pendingDotTitle || "...");
    dot.setAttribute("title", label);
}

function applyCountersAndBars(
    root: HTMLElement,
    payload: MultiverseViewPayload,
    progress: number,
    dotsA: number,
    dotsB: number,
    dotsDraw: number
): void {
    const p = Math.max(0, Math.min(1, progress));
    const locale = payload.locale || "en-US";

    const pctAEl = root.querySelector<HTMLElement>('[data-fm="pct-a"]');
    const pctDrawEl = root.querySelector<HTMLElement>('[data-fm="pct-draw"]');
    const pctBEl = root.querySelector<HTMLElement>('[data-fm="pct-b"]');
    if (pctAEl) pctAEl.textContent = formatPercent(payload.probabilityA * p, locale);
    if (pctDrawEl) pctDrawEl.textContent = formatPercent(payload.probabilityDraw * p, locale);
    if (pctBEl) pctBEl.textContent = formatPercent(payload.probabilityB * p, locale);

    const winsAEl = root.querySelector<HTMLElement>('[data-fm="wins-a"]');
    const winsDrawEl = root.querySelector<HTMLElement>('[data-fm="wins-draw"]');
    const winsBEl = root.querySelector<HTMLElement>('[data-fm="wins-b"]');
    if (winsAEl) winsAEl.textContent = formatUniverses(payload.winsA * p, payload.universesTemplate, locale);
    if (winsDrawEl) winsDrawEl.textContent = formatUniverses(payload.draws * p, payload.universesTemplate, locale);
    if (winsBEl) winsBEl.textContent = formatUniverses(payload.winsB * p, payload.universesTemplate, locale);

    const barA = root.querySelector<HTMLElement>('[data-fm="bar-a"]');
    const barDraw = root.querySelector<HTMLElement>('[data-fm="bar-draw"]');
    const barB = root.querySelector<HTMLElement>('[data-fm="bar-b"]');
    if (barA) barA.style.width = `${(payload.probabilityA * 100 * p).toFixed(2)}%`;
    if (barDraw) barDraw.style.width = `${(payload.probabilityDraw * 100 * p).toFixed(2)}%`;
    if (barB) barB.style.width = `${(payload.probabilityB * 100 * p).toFixed(2)}%`;

    const dotsAEl = root.querySelector<HTMLElement>('[data-fm="dots-a"]');
    const dotsDrawEl = root.querySelector<HTMLElement>('[data-fm="dots-draw"]');
    const dotsBEl = root.querySelector<HTMLElement>('[data-fm="dots-b"]');
    if (dotsAEl) dotsAEl.textContent = `${Math.round(dotsA * p)}/100`;
    if (dotsDrawEl) dotsDrawEl.textContent = `${Math.round(dotsDraw * p)}/100`;
    if (dotsBEl) dotsBEl.textContent = `${Math.round(dotsB * p)}/100`;
}

function setFavoriteRevealed(root: HTMLElement, revealed: boolean): void {
    const banner = root.querySelector<HTMLElement>('[data-fm="favorite-banner"]');
    if (banner) {
        banner.setAttribute("data-revealed", revealed ? "true" : "false");
    }
}

function cancelPendingAnimation(state: ControllerState): void {
    if (state.rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
    }
    for (const id of state.flipTimeoutIds) {
        clearTimeout(id);
    }
    state.flipTimeoutIds.clear();
}

function revealProgressive(state: ControllerState, targetGrid: DotOutcome[], payload: MultiverseViewPayload): void {
    cancelPendingAnimation(state);
    const { dotsA, dotsB, dotsDraw } = allocateDots(payload.winsA, payload.winsB, payload.draws);

    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
        for (let i = 0; i < TOTAL_DOTS; i++) {
            applyDotOutcome(state.dots[i], targetGrid[i], payload);
        }
        state.grid = targetGrid;
        state.hasRevealedOnce = true;
        applyCountersAndBars(state.root, payload, 1, dotsA, dotsB, dotsDraw);
        setFavoriteRevealed(state.root, true);
        return;
    }

    for (let i = 0; i < TOTAL_DOTS; i++) {
        state.dots[i].setAttribute("data-outcome", "neutral");
        state.dots[i].classList.remove("is-flipping");
    }
    state.grid = new Array<DotOutcome>(TOTAL_DOTS).fill("neutral");
    setFavoriteRevealed(state.root, false);

    const durationMs = 820;
    const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    let revealedCount = 0;

    const tick = (nowMs: number): void => {
        const elapsed = Math.max(0, nowMs - startMs);
        const linear = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - linear, 3);
        const targetCount = Math.min(TOTAL_DOTS, Math.floor(linear * TOTAL_DOTS));

        while (revealedCount < targetCount) {
            const idx = revealedCount;
            applyDotOutcome(state.dots[idx], targetGrid[idx], payload);
            state.grid[idx] = targetGrid[idx];
            revealedCount++;
        }

        applyCountersAndBars(state.root, payload, eased, dotsA, dotsB, dotsDraw);

        if (linear < 1) {
            state.rafId = requestAnimationFrame(tick);
        } else {
            for (let i = revealedCount; i < TOTAL_DOTS; i++) {
                applyDotOutcome(state.dots[i], targetGrid[i], payload);
            }
            state.grid = targetGrid;
            state.rafId = null;
            state.hasRevealedOnce = true;
            applyCountersAndBars(state.root, payload, 1, dotsA, dotsB, dotsDraw);
            setFavoriteRevealed(state.root, true);
        }
    };

    state.rafId = requestAnimationFrame(tick);
}

export function mount(containerId: string, root: HTMLElement | null, payload: MultiverseViewPayload): void {
    if (!root) return;

    const existing = controllers.get(containerId);
    if (existing) {
        cancelPendingAnimation(existing);
    }

    const dots = collectDots(root);
    const state: ControllerState = {
        root,
        dots,
        grid: new Array<DotOutcome>(TOTAL_DOTS).fill("neutral"),
        payload,
        rafId: null,
        flipTimeoutIds: new Set(),
        hasRevealedOnce: false
    };
    controllers.set(containerId, state);

    const targetGrid = buildDeterministicGrid(payload.winsA, payload.winsB, payload.draws);
    revealProgressive(state, targetGrid, payload);
}

export function update(containerId: string, payload: MultiverseViewPayload, root?: HTMLElement | null): void {
    let state = controllers.get(containerId);
    if (!state || (root && state.root !== root)) {
        if (root) {
            mount(containerId, root, payload);
        }
        return;
    }

    if (!state.hasRevealedOnce) {
        state.payload = payload;
        const targetGrid = buildDeterministicGrid(payload.winsA, payload.winsB, payload.draws);
        revealProgressive(state, targetGrid, payload);
        return;
    }

    const nextGrid = buildDeterministicGrid(payload.winsA, payload.winsB, payload.draws);
    const changed = diffGrid(state.grid, nextGrid);
    const reduced = prefersReducedMotion();

    const prev = state.payload;
    const labelsChanged =
        prev.locale !== payload.locale ||
        prev.assetA !== payload.assetA ||
        prev.assetB !== payload.assetB ||
        prev.sideALabel !== payload.sideALabel ||
        prev.sideBLabel !== payload.sideBLabel ||
        prev.drawsLabel !== payload.drawsLabel ||
        prev.pendingDotTitle !== payload.pendingDotTitle ||
        prev.universesTemplate !== payload.universesTemplate;

    const changedSet = new Set(changed);
    for (let i = 0; i < TOTAL_DOTS; i++) {
        if (!changedSet.has(i) && !labelsChanged) {
            continue;
        }
        const dot = state.dots[i];
        applyDotOutcome(dot, nextGrid[i], payload);
        if (changedSet.has(i) && !reduced) {
            dot.classList.add("is-flipping");
            const handle = setTimeout(() => {
                dot.classList.remove("is-flipping");
                state?.flipTimeoutIds.delete(handle);
            }, 420);
            state.flipTimeoutIds.add(handle);
        }
    }

    state.grid = nextGrid;
    state.payload = payload;
    const { dotsA, dotsB, dotsDraw } = allocateDots(payload.winsA, payload.winsB, payload.draws);
    applyCountersAndBars(state.root, payload, 1, dotsA, dotsB, dotsDraw);
    setFavoriteRevealed(state.root, true);
}

export function dispose(containerId: string): void {
    const state = controllers.get(containerId);
    if (!state) return;
    cancelPendingAnimation(state);
    controllers.delete(containerId);
}
