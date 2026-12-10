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
    drawMarginText?: string;
    tooltipTitleTemplate?: string;
    tooltipFavorsTemplate?: string;
    tooltipDrawTemplate?: string;
    tooltipPendingText?: string;
    tooltipApproxTemplate?: string;
    tooltipGlobalTemplate?: string;
}

interface PreparedPayloadMeta {
    locale: string;
    titleTemplate: string;
    approxText: string;
    shortA: string;
    shortB: string;
    shortDraw: string;
    shortPending: string;
    outcomeA: string;
    outcomeB: string;
    outcomeDraw: string;
    outcomePending: string;
    globalA: string;
    globalB: string;
    globalDraw: string;
    ariaSuffixA: string;
    ariaSuffixB: string;
    ariaSuffixDraw: string;
    ariaSuffixPending: string;
}

interface CachedDomElements {
    pctA: HTMLElement | null;
    pctDraw: HTMLElement | null;
    pctB: HTMLElement | null;
    legendPctA: HTMLElement | null;
    legendPctDraw: HTMLElement | null;
    legendPctB: HTMLElement | null;
    domPctA: HTMLElement | null;
    domPctDraw: HTMLElement | null;
    domPctB: HTMLElement | null;
    winsA: HTMLElement | null;
    winsDraw: HTMLElement | null;
    winsB: HTMLElement | null;
    barA: HTMLElement | null;
    barDraw: HTMLElement | null;
    barB: HTMLElement | null;
    dotsA: HTMLElement | null;
    dotsDraw: HTMLElement | null;
    dotsB: HTMLElement | null;
    favoriteBanner: HTMLElement | null;
    cosmos: HTMLElement | null;
    tooltip: HTMLElement | null;
    tooltipTitle: HTMLElement | null;
    tooltipOutcome: HTMLElement | null;
    tooltipApprox: HTMLElement | null;
    tooltipGlobal: HTMLElement | null;
}

interface ControllerState {
    root: HTMLElement;
    dots: HTMLElement[];
    els: CachedDomElements;
    grid: DotOutcome[];
    payload: MultiverseViewPayload;
    meta: PreparedPayloadMeta;
    rafId: number | null;
    timeoutIds: Set<ReturnType<typeof setTimeout>>;
    hasRevealedOnce: boolean;
    pinnedIndex: number | null;
    activeIndex: number | null;
    cleanupListeners: (() => void) | null;
}

const controllers = new Map<string, ControllerState>();
const percentFormatters = new Map<string, Intl.NumberFormat | null>();
const integerFormatters = new Map<string, Intl.NumberFormat | null>();

function prefersReducedMotion(): boolean {
    try {
        return typeof window !== "undefined"
            && typeof window.matchMedia === "function"
            && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
        return false;
    }
}

function getPercentFormatter(locale: string): Intl.NumberFormat | null {
    const key = locale || "en-US";
    if (percentFormatters.has(key)) {
        return percentFormatters.get(key) ?? null;
    }
    try {
        const fmt = new Intl.NumberFormat(key, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        });
        percentFormatters.set(key, fmt);
        return fmt;
    } catch {
        percentFormatters.set(key, null);
        return null;
    }
}

function getIntegerFormatter(locale: string): Intl.NumberFormat | null {
    const key = locale || "en-US";
    if (integerFormatters.has(key)) {
        return integerFormatters.get(key) ?? null;
    }
    try {
        const fmt = new Intl.NumberFormat(key, {
            maximumFractionDigits: 0
        });
        integerFormatters.set(key, fmt);
        return fmt;
    } catch {
        integerFormatters.set(key, null);
        return null;
    }
}

function formatPercent(probability: number, locale: string): string {
    const pct = Math.max(0, Math.min(100, probability * 100));
    const fmt = getPercentFormatter(locale);
    return fmt ? `${fmt.format(pct)}%` : `${pct.toFixed(1)}%`;
}

function formatInteger(value: number, locale: string): string {
    const rounded = Math.max(0, Math.round(value));
    const fmt = getIntegerFormatter(locale);
    return fmt ? fmt.format(rounded) : String(rounded);
}

function formatTemplate(template: string | undefined, args: readonly string[]): string {
    if (!template) return "";
    return template.replace(/\{(\d+)\}/g, (_match, idxRaw) => {
        const idx = Number(idxRaw);
        return Number.isInteger(idx) && idx >= 0 && idx < args.length ? args[idx] : "";
    });
}

function formatUniverses(count: number, template: string, locale: string): string {
    const formattedCount = formatInteger(count, locale);
    return template ? template.replace("{0}", formattedCount) : formattedCount;
}

function preparePayloadMeta(payload: MultiverseViewPayload): PreparedPayloadMeta {
    const locale = payload.locale || "en-US";
    const total = Math.max(1, Math.round(payload.totalUniverses || (payload.winsA + payload.winsB + payload.draws) || 100));
    const approxPerSphere = Math.max(1, Math.round(total / TOTAL_DOTS));
    const totalStr = formatInteger(total, locale);

    const shortA = payload.assetA || payload.sideALabel;
    const shortB = payload.assetB || payload.sideBLabel;
    const shortDraw = payload.drawsLabel;
    const shortPending = payload.pendingDotTitle || "...";

    const outcomeA = payload.tooltipFavorsTemplate
        ? formatTemplate(payload.tooltipFavorsTemplate, [shortA])
        : shortA;
    const outcomeB = payload.tooltipFavorsTemplate
        ? formatTemplate(payload.tooltipFavorsTemplate, [shortB])
        : shortB;
    const outcomeDraw = payload.tooltipDrawTemplate
        ? formatTemplate(payload.tooltipDrawTemplate, [payload.drawMarginText || "0"])
        : shortDraw;
    const outcomePending = payload.tooltipPendingText || shortPending;

    const pctA = formatPercent(payload.probabilityA, locale);
    const pctB = formatPercent(payload.probabilityB, locale);
    const pctDraw = formatPercent(payload.probabilityDraw, locale);
    const winsAStr = formatInteger(payload.winsA, locale);
    const winsBStr = formatInteger(payload.winsB, locale);
    const drawsStr = formatInteger(payload.draws, locale);

    const globalA = payload.tooltipGlobalTemplate
        ? formatTemplate(payload.tooltipGlobalTemplate, [pctA, winsAStr, totalStr])
        : `${pctA} (${winsAStr}/${totalStr})`;
    const globalB = payload.tooltipGlobalTemplate
        ? formatTemplate(payload.tooltipGlobalTemplate, [pctB, winsBStr, totalStr])
        : `${pctB} (${winsBStr}/${totalStr})`;
    const globalDraw = payload.tooltipGlobalTemplate
        ? formatTemplate(payload.tooltipGlobalTemplate, [pctDraw, drawsStr, totalStr])
        : `${pctDraw} (${drawsStr}/${totalStr})`;

    const approxStr = formatInteger(approxPerSphere, locale);
    const approxText = payload.tooltipApproxTemplate
        ? formatTemplate(payload.tooltipApproxTemplate, [approxStr])
        : `~${approxStr}`;

    return {
        locale,
        titleTemplate: payload.tooltipTitleTemplate || "#{0}/100",
        approxText,
        shortA,
        shortB,
        shortDraw,
        shortPending,
        outcomeA,
        outcomeB,
        outcomeDraw,
        outcomePending,
        globalA,
        globalB,
        globalDraw,
        ariaSuffixA: `${outcomeA}. ${approxText}. ${globalA}`,
        ariaSuffixB: `${outcomeB}. ${approxText}. ${globalB}`,
        ariaSuffixDraw: `${outcomeDraw}. ${approxText}. ${globalDraw}`,
        ariaSuffixPending: `${outcomePending}.`
    };
}

function queryCachedElements(root: HTMLElement): CachedDomElements {
    const q = (selector: string): HTMLElement | null => root.querySelector<HTMLElement>(selector);
    const tooltip = q("[data-fm-tooltip]");
    return {
        pctA: q('[data-fm="pct-a"]'),
        pctDraw: q('[data-fm="pct-draw"]'),
        pctB: q('[data-fm="pct-b"]'),
        legendPctA: q('[data-fm="legend-pct-a"]'),
        legendPctDraw: q('[data-fm="legend-pct-draw"]'),
        legendPctB: q('[data-fm="legend-pct-b"]'),
        domPctA: q('[data-fm="dom-pct-a"]'),
        domPctDraw: q('[data-fm="dom-pct-draw"]'),
        domPctB: q('[data-fm="dom-pct-b"]'),
        winsA: q('[data-fm="wins-a"]'),
        winsDraw: q('[data-fm="wins-draw"]'),
        winsB: q('[data-fm="wins-b"]'),
        barA: q('[data-fm="bar-a"]'),
        barDraw: q('[data-fm="bar-draw"]'),
        barB: q('[data-fm="bar-b"]'),
        dotsA: q('[data-fm="dots-a"]'),
        dotsDraw: q('[data-fm="dots-draw"]'),
        dotsB: q('[data-fm="dots-b"]'),
        favoriteBanner: q('[data-fm="favorite-banner"]'),
        cosmos: q("[data-fm-cosmos]") ?? q("[data-fm-grid]"),
        tooltip,
        tooltipTitle: tooltip?.querySelector<HTMLElement>("[data-fm-tooltip-title]") ?? null,
        tooltipOutcome: tooltip?.querySelector<HTMLElement>("[data-fm-tooltip-outcome]") ?? null,
        tooltipApprox: tooltip?.querySelector<HTMLElement>("[data-fm-tooltip-approx]") ?? null,
        tooltipGlobal: tooltip?.querySelector<HTMLElement>("[data-fm-tooltip-global]") ?? null
    };
}

function formatDotTitle(index: number, meta: PreparedPayloadMeta): string {
    return meta.titleTemplate.replace("{0}", String(index + 1));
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
        const dot = root.ownerDocument.createElement("button");
        dot.className = "fm-dot";
        dot.setAttribute("type", "button");
        dot.setAttribute("data-fm-dot", String(i));
        dot.setAttribute("data-outcome", "neutral");
        gridHost.appendChild(dot);
        created.push(dot);
    }
    return created;
}

function applyDotOutcome(dot: HTMLElement, index: number, outcome: DotOutcome, meta: PreparedPayloadMeta): void {
    dot.setAttribute("data-outcome", outcome);
    const orbTitle = formatDotTitle(index, meta);
    if (outcome === "a") {
        dot.setAttribute("title", meta.shortA);
        dot.setAttribute("aria-label", `${orbTitle}. ${meta.ariaSuffixA}`);
    } else if (outcome === "b") {
        dot.setAttribute("title", meta.shortB);
        dot.setAttribute("aria-label", `${orbTitle}. ${meta.ariaSuffixB}`);
    } else if (outcome === "draw") {
        dot.setAttribute("title", meta.shortDraw);
        dot.setAttribute("aria-label", `${orbTitle}. ${meta.ariaSuffixDraw}`);
    } else {
        dot.setAttribute("title", meta.shortPending);
        dot.setAttribute("aria-label", `${orbTitle}. ${meta.ariaSuffixPending}`);
    }
}

function hideTooltip(state: ControllerState): void {
    const tooltip = state.els.tooltip;
    if (tooltip) {
        tooltip.setAttribute("data-visible", "false");
        tooltip.setAttribute("aria-hidden", "true");
    }
    if (state.activeIndex !== null && state.dots[state.activeIndex]) {
        state.dots[state.activeIndex].classList.remove("is-inspected");
    }
    state.activeIndex = null;
}

function showTooltipForDot(state: ControllerState, index: number): void {
    if (index < 0 || index >= state.dots.length) return;
    const dot = state.dots[index];
    const tooltip = state.els.tooltip;
    const container = state.els.cosmos;
    if (!tooltip || !container) return;

    const outcome = (dot.getAttribute("data-outcome") as DotOutcome) || state.grid[index] || "neutral";
    const meta = state.meta;
    const title = formatDotTitle(index, meta);
    const outcomeText = outcome === "a"
        ? meta.outcomeA
        : outcome === "b"
            ? meta.outcomeB
            : outcome === "draw"
                ? meta.outcomeDraw
                : meta.outcomePending;
    const globalText = outcome === "a"
        ? meta.globalA
        : outcome === "b"
            ? meta.globalB
            : outcome === "draw"
                ? meta.globalDraw
                : "";

    if (state.activeIndex !== null && state.activeIndex !== index && state.dots[state.activeIndex]) {
        state.dots[state.activeIndex].classList.remove("is-inspected");
    }
    dot.classList.add("is-inspected");
    state.activeIndex = index;

    tooltip.setAttribute("data-outcome", outcome);
    if (state.els.tooltipTitle) state.els.tooltipTitle.textContent = title;
    if (state.els.tooltipOutcome) state.els.tooltipOutcome.textContent = outcomeText;
    if (state.els.tooltipApprox) state.els.tooltipApprox.textContent = meta.approxText;
    if (state.els.tooltipGlobal) {
        state.els.tooltipGlobal.textContent = globalText;
        state.els.tooltipGlobal.style.display = globalText ? "" : "none";
    }

    tooltip.setAttribute("data-visible", "true");
    tooltip.setAttribute("aria-hidden", "false");

    if (typeof dot.getBoundingClientRect === "function" && typeof container.getBoundingClientRect === "function") {
        const dotRect = dot.getBoundingClientRect();
        const boxRect = container.getBoundingClientRect();
        if (boxRect.width > 0 && dotRect.width > 0) {
            const tipW = tooltip.offsetWidth || 236;
            const tipH = tooltip.offsetHeight || 92;
            const centerX = (dotRect.left - boxRect.left) + (dotRect.width / 2);
            const pad = 10;
            const clampedLeft = Math.max(pad, Math.min(boxRect.width - tipW - pad, centerX - (tipW / 2)));

            const dotTop = dotRect.top - boxRect.top;
            const dotBottom = dotRect.bottom - boxRect.top;
            const preferAbove = dotTop >= tipH + 14;
            const topPos = preferAbove
                ? Math.max(6, dotTop - tipH - 10)
                : Math.min(Math.max(6, boxRect.height - tipH - 6), dotBottom + 10);

            tooltip.style.left = `${Math.round(clampedLeft)}px`;
            tooltip.style.top = `${Math.round(topPos)}px`;
        }
    }
}

function attachInteractiveTooltip(state: ControllerState): void {
    if (state.cleanupListeners) {
        state.cleanupListeners();
        state.cleanupListeners = null;
    }

    const gridHost = state.root.querySelector<HTMLElement>("[data-fm-grid]");
    if (!gridHost || typeof gridHost.addEventListener !== "function") {
        return;
    }

    const resolveDotIndex = (target: EventTarget | null): number => {
        if (!target || typeof (target as HTMLElement).closest !== "function") return -1;
        const dot = (target as HTMLElement).closest<HTMLElement>("[data-fm-dot]");
        if (!dot) return -1;
        const raw = dot.getAttribute("data-fm-dot");
        const parsed = raw !== null ? Number.parseInt(raw, 10) : -1;
        return Number.isInteger(parsed) && parsed >= 0 && parsed < TOTAL_DOTS ? parsed : -1;
    };

    const onPointerOver = (ev: Event): void => {
        const idx = resolveDotIndex(ev.target);
        if (idx >= 0) {
            showTooltipForDot(state, idx);
        }
    };

    const onPointerLeave = (): void => {
        if (state.pinnedIndex === null) {
            hideTooltip(state);
        } else {
            showTooltipForDot(state, state.pinnedIndex);
        }
    };

    const onFocusIn = (ev: Event): void => {
        const idx = resolveDotIndex(ev.target);
        if (idx >= 0) {
            showTooltipForDot(state, idx);
        }
    };

    const onFocusOut = (): void => {
        if (state.pinnedIndex === null) {
            hideTooltip(state);
        }
    };

    const onClick = (ev: Event): void => {
        const idx = resolveDotIndex(ev.target);
        if (idx < 0) return;
        if (state.pinnedIndex === idx) {
            state.pinnedIndex = null;
            hideTooltip(state);
        } else {
            state.pinnedIndex = idx;
            showTooltipForDot(state, idx);
        }
    };

    const onKeyDown = (ev: Event): void => {
        const key = (ev as KeyboardEvent).key;
        if (key === "Escape") {
            state.pinnedIndex = null;
            hideTooltip(state);
        }
    };

    const doc = state.root.ownerDocument;
    const onDocPointerDown = (ev: Event): void => {
        if (state.pinnedIndex === null) return;
        const target = ev.target as Node | null;
        if (target && typeof gridHost.contains === "function" && gridHost.contains(target)) {
            return;
        }
        state.pinnedIndex = null;
        hideTooltip(state);
    };

    gridHost.addEventListener("pointerover", onPointerOver);
    gridHost.addEventListener("pointerleave", onPointerLeave);
    gridHost.addEventListener("focusin", onFocusIn);
    gridHost.addEventListener("focusout", onFocusOut);
    gridHost.addEventListener("click", onClick);
    gridHost.addEventListener("keydown", onKeyDown);
    if (doc && typeof doc.addEventListener === "function") {
        doc.addEventListener("pointerdown", onDocPointerDown);
    }

    state.cleanupListeners = () => {
        gridHost.removeEventListener("pointerover", onPointerOver);
        gridHost.removeEventListener("pointerleave", onPointerLeave);
        gridHost.removeEventListener("focusin", onFocusIn);
        gridHost.removeEventListener("focusout", onFocusOut);
        gridHost.removeEventListener("click", onClick);
        gridHost.removeEventListener("keydown", onKeyDown);
        if (doc && typeof doc.removeEventListener === "function") {
            doc.removeEventListener("pointerdown", onDocPointerDown);
        }
    };
}

function applyCountersAndBars(
    els: CachedDomElements,
    payload: MultiverseViewPayload,
    progress: number,
    dotsA: number,
    dotsB: number,
    dotsDraw: number
): void {
    const p = Math.max(0, Math.min(1, progress));
    const locale = payload.locale || "en-US";

    const fmtPctA = formatPercent(payload.probabilityA * p, locale);
    const fmtPctDraw = formatPercent(payload.probabilityDraw * p, locale);
    const fmtPctB = formatPercent(payload.probabilityB * p, locale);

    if (els.pctA) els.pctA.textContent = fmtPctA;
    if (els.pctDraw) els.pctDraw.textContent = fmtPctDraw;
    if (els.pctB) els.pctB.textContent = fmtPctB;

    if (els.legendPctA) els.legendPctA.textContent = `(${fmtPctA})`;
    if (els.legendPctDraw) els.legendPctDraw.textContent = `(${fmtPctDraw})`;
    if (els.legendPctB) els.legendPctB.textContent = `(${fmtPctB})`;

    if (els.domPctA) els.domPctA.textContent = fmtPctA;
    if (els.domPctDraw) els.domPctDraw.textContent = fmtPctDraw;
    if (els.domPctB) els.domPctB.textContent = fmtPctB;

    if (els.winsA) els.winsA.textContent = formatUniverses(payload.winsA * p, payload.universesTemplate, locale);
    if (els.winsDraw) els.winsDraw.textContent = formatUniverses(payload.draws * p, payload.universesTemplate, locale);
    if (els.winsB) els.winsB.textContent = formatUniverses(payload.winsB * p, payload.universesTemplate, locale);

    if (els.barA) els.barA.style.width = `${(payload.probabilityA * 100 * p).toFixed(2)}%`;
    if (els.barDraw) els.barDraw.style.width = `${(payload.probabilityDraw * 100 * p).toFixed(2)}%`;
    if (els.barB) els.barB.style.width = `${(payload.probabilityB * 100 * p).toFixed(2)}%`;

    if (els.dotsA) els.dotsA.textContent = `${Math.round(dotsA * p)}/100`;
    if (els.dotsDraw) els.dotsDraw.textContent = `${Math.round(dotsDraw * p)}/100`;
    if (els.dotsB) els.dotsB.textContent = `${Math.round(dotsB * p)}/100`;
}

function setFavoriteRevealed(els: CachedDomElements, revealed: boolean): void {
    if (els.favoriteBanner) {
        els.favoriteBanner.setAttribute("data-revealed", revealed ? "true" : "false");
    }
}

function clearTransientDotClasses(dots: HTMLElement[]): void {
    for (let i = 0; i < dots.length; i++) {
        dots[i].classList.remove("is-flipping");
        dots[i].classList.remove("is-popping");
    }
}

function cancelPendingAnimation(state: ControllerState): void {
    if (state.rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
    }
    for (const id of state.timeoutIds) {
        clearTimeout(id);
    }
    state.timeoutIds.clear();
    clearTransientDotClasses(state.dots);
    state.root.setAttribute("data-fm-revealing", "false");
}

function revealProgressive(state: ControllerState, targetGrid: DotOutcome[], payload: MultiverseViewPayload): void {
    cancelPendingAnimation(state);
    const { dotsA, dotsB, dotsDraw } = allocateDots(payload.winsA, payload.winsB, payload.draws);
    const meta = state.meta;

    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function") {
        state.root.setAttribute("data-fm-revealing", "false");
        for (let i = 0; i < TOTAL_DOTS; i++) {
            applyDotOutcome(state.dots[i], i, targetGrid[i], meta);
        }
        state.grid = targetGrid;
        state.hasRevealedOnce = true;
        applyCountersAndBars(state.els, payload, 1, dotsA, dotsB, dotsDraw);
        setFavoriteRevealed(state.els, true);
        return;
    }

    state.root.setAttribute("data-fm-revealing", "true");
    for (let i = 0; i < TOTAL_DOTS; i++) {
        state.dots[i].setAttribute("data-outcome", "neutral");
    }
    state.grid = new Array<DotOutcome>(TOTAL_DOTS).fill("neutral");
    setFavoriteRevealed(state.els, false);

    const durationMs = 820;
    const popDurationMs = 180;
    const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    let revealedCount = 0;
    const poppingQueue: Array<{ dot: HTMLElement; untilMs: number }> = [];
    let popHead = 0;

    const tick = (nowMs: number): void => {
        const elapsed = Math.max(0, nowMs - startMs);
        const linear = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - linear, 3);
        const targetCount = Math.min(TOTAL_DOTS, Math.floor(linear * TOTAL_DOTS));

        while (popHead < poppingQueue.length && poppingQueue[popHead].untilMs <= nowMs) {
            poppingQueue[popHead].dot.classList.remove("is-popping");
            popHead++;
        }

        while (revealedCount < targetCount) {
            const idx = revealedCount;
            const dot = state.dots[idx];
            applyDotOutcome(dot, idx, targetGrid[idx], meta);
            dot.classList.add("is-popping");
            poppingQueue.push({ dot, untilMs: nowMs + popDurationMs });
            state.grid[idx] = targetGrid[idx];
            revealedCount++;
        }

        applyCountersAndBars(state.els, payload, eased, dotsA, dotsB, dotsDraw);

        if (linear < 1) {
            state.rafId = requestAnimationFrame(tick);
        } else {
            for (let i = revealedCount; i < TOTAL_DOTS; i++) {
                const dot = state.dots[i];
                applyDotOutcome(dot, i, targetGrid[i], meta);
                dot.classList.add("is-popping");
                poppingQueue.push({ dot, untilMs: nowMs + popDurationMs });
            }
            state.grid = targetGrid;
            state.rafId = null;
            state.hasRevealedOnce = true;
            state.root.setAttribute("data-fm-revealing", "false");
            applyCountersAndBars(state.els, payload, 1, dotsA, dotsB, dotsDraw);
            setFavoriteRevealed(state.els, true);

            const remainingDots = poppingQueue.slice(popHead).map((item) => item.dot);
            if (remainingDots.length > 0) {
                const cleanupId = setTimeout(() => {
                    for (let i = 0; i < remainingDots.length; i++) {
                        remainingDots[i].classList.remove("is-popping");
                    }
                    state.timeoutIds.delete(cleanupId);
                }, popDurationMs);
                state.timeoutIds.add(cleanupId);
            }

            if (state.activeIndex !== null) {
                showTooltipForDot(state, state.activeIndex);
            }
        }
    };

    state.rafId = requestAnimationFrame(tick);
}

export function mount(containerId: string, root: HTMLElement | null, payload: MultiverseViewPayload): void {
    if (!root) return;

    const existing = controllers.get(containerId);
    if (existing) {
        cancelPendingAnimation(existing);
        if (existing.cleanupListeners) {
            existing.cleanupListeners();
            existing.cleanupListeners = null;
        }
    }

    const dots = collectDots(root);
    const els = queryCachedElements(root);
    const meta = preparePayloadMeta(payload);
    const state: ControllerState = {
        root,
        dots,
        els,
        grid: new Array<DotOutcome>(TOTAL_DOTS).fill("neutral"),
        payload,
        meta,
        rafId: null,
        timeoutIds: new Set(),
        hasRevealedOnce: false,
        pinnedIndex: null,
        activeIndex: null,
        cleanupListeners: null
    };
    controllers.set(containerId, state);
    attachInteractiveTooltip(state);

    const targetGrid = buildDeterministicGrid(payload.winsA, payload.winsB, payload.draws);
    revealProgressive(state, targetGrid, payload);
}

export function update(containerId: string, payload: MultiverseViewPayload, root?: HTMLElement | null): void {
    const state = controllers.get(containerId);
    if (!state || (root && state.root !== root)) {
        if (root) {
            mount(containerId, root, payload);
        }
        return;
    }

    const currentDots = Array.from(state.root.querySelectorAll<HTMLElement>("[data-fm-dot]"));
    if (currentDots.length === TOTAL_DOTS && currentDots[0] !== state.dots[0]) {
        state.dots = currentDots;
        state.els = queryCachedElements(state.root);
        attachInteractiveTooltip(state);
        state.pinnedIndex = null;
        state.activeIndex = null;
    }

    state.meta = preparePayloadMeta(payload);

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
        prev.universesTemplate !== payload.universesTemplate ||
        prev.drawMarginText !== payload.drawMarginText ||
        prev.winsA !== payload.winsA ||
        prev.winsB !== payload.winsB ||
        prev.draws !== payload.draws;

    const changedSet = new Set(changed);
    const flippedDots: HTMLElement[] = [];

    for (let i = 0; i < TOTAL_DOTS; i++) {
        if (!changedSet.has(i) && !labelsChanged) {
            continue;
        }
        const dot = state.dots[i];
        if (!dot) continue;
        applyDotOutcome(dot, i, nextGrid[i], state.meta);
        if (changedSet.has(i) && !reduced) {
            dot.classList.add("is-flipping");
            flippedDots.push(dot);
        }
    }

    if (flippedDots.length > 0) {
        const handle = setTimeout(() => {
            for (let i = 0; i < flippedDots.length; i++) {
                flippedDots[i].classList.remove("is-flipping");
            }
            state.timeoutIds.delete(handle);
        }, 420);
        state.timeoutIds.add(handle);
    }

    state.grid = nextGrid;
    state.payload = payload;
    const { dotsA, dotsB, dotsDraw } = allocateDots(payload.winsA, payload.winsB, payload.draws);
    applyCountersAndBars(state.els, payload, 1, dotsA, dotsB, dotsDraw);
    setFavoriteRevealed(state.els, true);

    if (state.activeIndex !== null) {
        showTooltipForDot(state, state.activeIndex);
    }
}

export function dispose(containerId: string): void {
    const state = controllers.get(containerId);
    if (!state) return;
    cancelPendingAnimation(state);
    if (state.cleanupListeners) {
        state.cleanupListeners();
        state.cleanupListeners = null;
    }
    controllers.delete(containerId);
}
