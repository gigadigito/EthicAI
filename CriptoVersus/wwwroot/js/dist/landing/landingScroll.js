const instances = new Map();
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
function addMediaListener(media, listener) {
    if (typeof media.addEventListener === "function") {
        media.addEventListener("change", listener);
    }
    else if (typeof media.addListener === "function") {
        media.addListener(listener);
    }
}
function removeMediaListener(media, listener) {
    if (typeof media.removeEventListener === "function") {
        media.removeEventListener("change", listener);
    }
    else if (typeof media.removeListener === "function") {
        media.removeListener(listener);
    }
}
function bindVisualStateSwitcher(root) {
    const visual = root.querySelector("[data-visual-states]");
    if (!visual)
        return () => { };
    const buttons = Array.from(visual.querySelectorAll("[data-visual-state-btn]"));
    if (buttons.length === 0)
        return () => { };
    const leftShareEl = visual.querySelector("[data-visual-left-share]");
    const rightShareEl = visual.querySelector("[data-visual-right-share]");
    const meterLeftEl = visual.querySelector("[data-visual-meter-left]");
    const meterRightEl = visual.querySelector("[data-visual-meter-right]");
    const readingEl = visual.querySelector("[data-visual-reading]");
    const selectButton = (selected) => {
        const left = selected.dataset.left ?? "50";
        const right = selected.dataset.right ?? "50";
        const reading = selected.dataset.reading ?? "";
        for (const button of buttons) {
            const active = button === selected;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        }
        if (leftShareEl)
            leftShareEl.textContent = `${left}%`;
        if (rightShareEl)
            rightShareEl.textContent = `${right}%`;
        if (meterLeftEl)
            meterLeftEl.style.width = `${left}%`;
        if (meterRightEl)
            meterRightEl.style.width = `${right}%`;
        if (readingEl)
            readingEl.textContent = reading;
    };
    const handleClick = (event) => {
        const target = event.target instanceof Element
            ? event.target.closest("[data-visual-state-btn]")
            : null;
        if (!target || !visual.contains(target))
            return;
        selectButton(target);
    };
    visual.addEventListener("click", handleClick);
    return () => {
        visual.removeEventListener("click", handleClick);
    };
}
function bindShowcaseTabs(root) {
    const showcase = root.querySelector("[data-landing-showcase]");
    if (!showcase)
        return () => { };
    const tablist = showcase.querySelector("[role='tablist']");
    const tabs = Array.from(showcase.querySelectorAll("[data-showcase-tab]"));
    const panels = Array.from(showcase.querySelectorAll("[data-showcase-panel]"));
    if (!tablist || tabs.length === 0 || panels.length === 0)
        return () => { };
    const activate = (nextTab, moveFocus) => {
        const targetId = nextTab.dataset.showcaseTab;
        for (const tab of tabs) {
            const selected = tab === nextTab;
            tab.classList.toggle("is-active", selected);
            tab.setAttribute("aria-selected", selected ? "true" : "false");
            tab.tabIndex = selected ? 0 : -1;
        }
        for (const panel of panels) {
            const visible = panel.dataset.showcasePanel === targetId;
            panel.hidden = !visible;
            panel.classList.toggle("is-active", visible);
        }
        if (moveFocus) {
            nextTab.focus();
        }
    };
    const handleClick = (event) => {
        const target = event.target instanceof Element
            ? event.target.closest("[data-showcase-tab]")
            : null;
        if (!target || !tablist.contains(target))
            return;
        activate(target, false);
    };
    const handleKeyDown = (event) => {
        const current = event.target instanceof Element
            ? event.target.closest("[data-showcase-tab]")
            : null;
        if (!current)
            return;
        const index = tabs.indexOf(current);
        if (index < 0)
            return;
        let nextIndex = -1;
        if (event.key === "ArrowRight")
            nextIndex = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft")
            nextIndex = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home")
            nextIndex = 0;
        else if (event.key === "End")
            nextIndex = tabs.length - 1;
        else
            return;
        event.preventDefault();
        activate(tabs[nextIndex], true);
    };
    tablist.addEventListener("click", handleClick);
    tablist.addEventListener("keydown", handleKeyDown);
    return () => {
        tablist.removeEventListener("click", handleClick);
        tablist.removeEventListener("keydown", handleKeyDown);
    };
}
export function mountLandingScroll(root) {
    if (!root || typeof window === "undefined")
        return;
    destroyLandingScroll(root);
    const hero = root.querySelector(".landing-hero");
    const translation = root.querySelector(".landing-translation");
    const unbindVisualStates = bindVisualStateSwitcher(root);
    const unbindShowcaseTabs = bindShowcaseTabs(root);
    if (!hero || !translation) {
        instances.set(root, {
            destroy() {
                unbindVisualStates();
                unbindShowcaseTabs();
            },
        });
        return;
    }
    const reducedMotionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId = 0;
    let observer = null;
    const applyProgress = () => {
        rafId = 0;
        if (reducedMotionMedia.matches) {
            root.style.setProperty("--hero-exit", "0");
            root.style.setProperty("--section-enter", "1");
            translation.classList.add("is-in-view");
            return;
        }
        const viewportH = Math.max(window.innerHeight, 1);
        const heroRect = hero.getBoundingClientRect();
        const heroHeight = Math.max(heroRect.height, viewportH);
        // 0 at top of page, 1 when hero has scrolled 85% out of view
        const heroExit = clamp(-heroRect.top / (heroHeight * 0.85), 0, 1);
        root.style.setProperty("--hero-exit", heroExit.toFixed(4));
        const sectionRect = translation.getBoundingClientRect();
        // 0 before entering bottom of viewport, 1 once upper third reaches comfortable reading zone
        const sectionEnter = clamp((viewportH - sectionRect.top) / (viewportH * 0.72), 0, 1);
        root.style.setProperty("--section-enter", sectionEnter.toFixed(4));
    };
    const scheduleUpdate = () => {
        if (rafId !== 0)
            return;
        rafId = window.requestAnimationFrame(applyProgress);
    };
    const handleReducedMotionChange = () => {
        scheduleUpdate();
    };
    if (typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    translation.classList.add("is-in-view");
                }
            }
        }, { threshold: 0.14 });
        observer.observe(translation);
    }
    else {
        translation.classList.add("is-in-view");
    }
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    addMediaListener(reducedMotionMedia, handleReducedMotionChange);
    applyProgress();
    instances.set(root, {
        destroy() {
            unbindVisualStates();
            unbindShowcaseTabs();
            if (rafId !== 0) {
                window.cancelAnimationFrame(rafId);
                rafId = 0;
            }
            observer?.disconnect();
            observer = null;
            window.removeEventListener("scroll", scheduleUpdate);
            window.removeEventListener("resize", scheduleUpdate);
            removeMediaListener(reducedMotionMedia, handleReducedMotionChange);
            root.style.removeProperty("--hero-exit");
            root.style.removeProperty("--section-enter");
        },
    });
}
export function destroyLandingScroll(root) {
    if (!root)
        return;
    const instance = instances.get(root);
    if (!instance)
        return;
    instance.destroy();
    instances.delete(root);
}
let landingViewTracked = false;
function trackLandingViewOnce(root) {
    if (landingViewTracked)
        return;
    const culture = root.dataset.landingCulture;
    if (!culture)
        return;
    const win = window;
    const fire = () => {
        if (landingViewTracked)
            return;
        if (typeof win.CvAnalytics?.trackLandingView === "function") {
            landingViewTracked = true;
            win.CvAnalytics.trackLandingView(culture);
        }
    };
    fire();
    if (!landingViewTracked) {
        window.addEventListener("load", fire, { once: true });
    }
}
export function mountAllLandingPages(root = document) {
    if (typeof document === "undefined")
        return;
    root.querySelectorAll("[data-landing-page]").forEach((page) => {
        if (!instances.has(page)) {
            mountLandingScroll(page);
        }
        trackLandingViewOnce(page);
    });
}
if (typeof document !== "undefined") {
    mountAllLandingPages();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => mountAllLandingPages(), { once: true });
    }
}
