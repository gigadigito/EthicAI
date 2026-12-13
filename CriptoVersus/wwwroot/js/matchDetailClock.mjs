export function elapsedMilliseconds(now, start, duration) {
    return Math.max(0, Math.min(now - start, duration));
}

let clockAnchor;

export function synchronize(serverUtcMs) {
    clockAnchor = { serverUtcMs, browserMs: performance.now() };
    for (const clock of document.querySelectorAll("cv-match-clock")) clock.start();
}

class MatchDetailClock extends HTMLElement {
    connectedCallback() {
        queueMicrotask(() => {
            if (this.isConnected) this.start();
        });
    }

    start() {
        clearTimeout(this.timer);
        const start = Number(this.dataset.start);
        const duration = Number(this.dataset.duration);
        const clock = this.firstElementChild;
        const millis = clock?.nextElementSibling;
        if (!clock || !millis || !Number.isFinite(start) || !(duration > 0)) return;

        const pad = (value, length = 2) => String(value).padStart(length, "0");
        const update = () => {
            const now = clockAnchor
                ? clockAnchor.serverUtcMs + Math.floor(performance.now() - clockAnchor.browserMs)
                : Date.now();
            const elapsed = elapsedMilliseconds(now, start, duration);
            const seconds = Math.floor(elapsed / 1000);
            const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
                .map(value => pad(value)).join(":");
            if (clock.dataset.clockValue !== time) clock.dataset.clockValue = time;
            millis.dataset.clockValue = "." + pad(elapsed % 1000, 3);
            if (elapsed < duration) this.timer = setTimeout(update, 50);
        };
        update();
    }

    disconnectedCallback() {
        clearTimeout(this.timer);
    }
}

if (!customElements.get("cv-match-clock")) customElements.define("cv-match-clock", MatchDetailClock);
