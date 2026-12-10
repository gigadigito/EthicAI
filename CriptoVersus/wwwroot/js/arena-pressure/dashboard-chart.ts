export interface PressureChartPoint {
    t: number;
    utcMs: number;
    l: number;
    r: number;
}

export interface PressureChartLabels {
    equilibrium?: string;
    advantageUnit?: string;
    utcLabel?: string;
    replayLabel?: string;
}

export interface PressureChartPayload {
    leftSymbol: string;
    rightSymbol: string;
    culture?: string;
    playheadSeconds?: number | null;
    totalDurationSeconds?: number | null;
    points: PressureChartPoint[];
    labels?: PressureChartLabels;
}

export interface PressureChartInstance {
    update(payload: PressureChartPayload): void;
    setPlayhead(seconds: number | null): void;
    dispose(): void;
}

const LEFT_COLOR = '#ff9100';
const RIGHT_COLOR = '#18d8d2';
const GRID_COLOR = 'rgba(148, 163, 184, 0.14)';
const EQUILIBRIUM_COLOR = 'rgba(226, 232, 240, 0.36)';
const AXIS_TEXT_COLOR = '#8ea1b8';
const PLAYHEAD_COLOR = '#f4c66b';

function formatElapsedAxis(seconds: number, useHours: boolean): string {
    const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const hours = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (useHours || hours > 0) {
        return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatUtcShort(utcMs: number, utcLabel: string): string {
    if (!Number.isFinite(utcMs) || utcMs <= 0) return '';
    const d = new Date(utcMs);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss} ${utcLabel}`;
}

function clampPct(value: number): number {
    if (!Number.isFinite(value)) return 50;
    return Math.max(0, Math.min(100, value));
}

export function createPressureHistoryChart(
    container: HTMLElement,
    initialPayload: PressureChartPayload
): PressureChartInstance {
    container.innerHTML = '';
    container.style.position = 'relative';

    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'pan-y';
    container.appendChild(canvas);

    const tooltip = document.createElement('div');
    tooltip.className = 'ap-chart__tooltip';
    tooltip.style.position = 'absolute';
    tooltip.style.pointerEvents = 'none';
    tooltip.style.display = 'none';
    tooltip.style.zIndex = '5';
    container.appendChild(tooltip);

    let payload: PressureChartPayload = normalizePayload(initialPayload);
    let hoverIndex: number | null = null;
    let width = 0;
    let height = 0;
    let disposed = false;

    const padding = { top: 14, right: 16, bottom: 28, left: 42 };

    function normalizePayload(raw: PressureChartPayload): PressureChartPayload {
        const points = Array.isArray(raw?.points)
            ? raw.points
                .filter(p => p && Number.isFinite(p.t) && Number.isFinite(p.l))
                .map(p => ({
                    t: Math.max(0, p.t),
                    utcMs: Number.isFinite(p.utcMs) ? p.utcMs : 0,
                    l: clampPct(p.l),
                    r: Number.isFinite(p.r) ? clampPct(p.r) : 100 - clampPct(p.l)
                }))
                .sort((a, b) => a.t - b.t)
            : [];
        return {
            leftSymbol: raw?.leftSymbol || 'LEFT',
            rightSymbol: raw?.rightSymbol || 'RIGHT',
            culture: raw?.culture || 'en-US',
            playheadSeconds: typeof raw?.playheadSeconds === 'number' && Number.isFinite(raw.playheadSeconds)
                ? raw.playheadSeconds
                : null,
            totalDurationSeconds: typeof raw?.totalDurationSeconds === 'number' && Number.isFinite(raw.totalDurationSeconds)
                ? raw.totalDurationSeconds
                : null,
            points,
            labels: raw?.labels ?? {}
        };
    }

    function getBounds(): { minT: number; maxT: number; spanT: number } {
        const pts = payload.points;
        if (pts.length === 0) {
            return { minT: 0, maxT: 1, spanT: 1 };
        }
        const minT = pts[0].t;
        const maxPointT = pts[pts.length - 1].t;
        const maxT = Math.max(maxPointT, minT + 1);
        return { minT, maxT, spanT: maxT - minT };
    }

    function xForTime(t: number, minT: number, spanT: number, plotW: number): number {
        return padding.left + ((t - minT) / spanT) * plotW;
    }

    function yForPct(pct: number, plotH: number): number {
        return padding.top + (1 - clampPct(pct) / 100) * plotH;
    }

    function sampleAtTime(t: number): { l: number; r: number } | null {
        const pts = payload.points;
        if (pts.length === 0) return null;
        if (t <= pts[0].t) return { l: pts[0].l, r: pts[0].r };
        if (t >= pts[pts.length - 1].t) return { l: pts[pts.length - 1].l, r: pts[pts.length - 1].r };

        let lo = 0;
        let hi = pts.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (pts[mid].t <= t) lo = mid + 1;
            else hi = mid - 1;
        }
        const idx = Math.max(0, Math.min(pts.length - 2, hi));
        const a = pts[idx];
        const b = pts[idx + 1];
        const dt = b.t - a.t;
        if (dt <= 0) return { l: a.l, r: a.r };
        const ratio = (t - a.t) / dt;
        const l = a.l + (b.l - a.l) * ratio;
        return { l, r: 100 - l };
    }

    function render(): void {
        if (disposed) return;
        const rect = container.getBoundingClientRect();
        width = Math.max(240, Math.floor(rect.width));
        height = Math.max(150, Math.floor(rect.height));

        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const plotW = Math.max(40, width - padding.left - padding.right);
        const plotH = Math.max(40, height - padding.top - padding.bottom);
        const { minT, maxT, spanT } = getBounds();
        const useHours = maxT >= 3600;

        // Gridlines & Y labels
        ctx.font = '600 11px Inter, "Segoe UI", system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';

        for (const pct of [0, 25, 50, 75, 100]) {
            const y = Math.round(yForPct(pct, plotH)) + 0.5;
            ctx.beginPath();
            if (pct === 50) {
                ctx.setLineDash([5, 4]);
                ctx.strokeStyle = EQUILIBRIUM_COLOR;
                ctx.lineWidth = 1.25;
            } else {
                ctx.setLineDash([]);
                ctx.strokeStyle = GRID_COLOR;
                ctx.lineWidth = 1;
            }
            ctx.moveTo(padding.left, y);
            ctx.lineTo(padding.left + plotW, y);
            ctx.stroke();

            ctx.fillStyle = pct === 50 ? '#cbd5e1' : AXIS_TEXT_COLOR;
            ctx.fillText(`${pct}%`, padding.left - 8, y);
        }
        ctx.setLineDash([]);

        if (payload.labels?.equilibrium) {
            const eqY = yForPct(50, plotH) - 9;
            ctx.textAlign = 'right';
            ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
            ctx.font = '600 10px Inter, "Segoe UI", system-ui, sans-serif';
            ctx.fillText(payload.labels.equilibrium, padding.left + plotW - 6, eqY);
        }

        // X-axis time ticks
        const tickCount = width < 420 ? 4 : 6;
        ctx.font = '600 11px Inter, "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = AXIS_TEXT_COLOR;
        ctx.textBaseline = 'top';
        for (let i = 0; i <= tickCount; i++) {
            const ratio = i / tickCount;
            const tVal = minT + ratio * spanT;
            const x = padding.left + ratio * plotW;
            ctx.textAlign = i === 0 ? 'left' : i === tickCount ? 'right' : 'center';
            ctx.fillText(formatElapsedAxis(tVal, useHours), x, padding.top + plotH + 8);
        }

        const pts = payload.points;
        if (pts.length >= 2) {
            const leftGrad = ctx.createLinearGradient(0, padding.top, 0, padding.top + plotH);
            leftGrad.addColorStop(0, 'rgba(255, 145, 0, 0.18)');
            leftGrad.addColorStop(1, 'rgba(255, 145, 0, 0.01)');

            const drawSeries = (): void => {
                ctx.beginPath();
                ctx.moveTo(xForTime(pts[0].t, minT, spanT, plotW), padding.top + plotH);
                for (const p of pts) {
                    ctx.lineTo(xForTime(p.t, minT, spanT, plotW), yForPct(p.l, plotH));
                }
                ctx.lineTo(xForTime(pts[pts.length - 1].t, minT, spanT, plotW), padding.top + plotH);
                ctx.closePath();
                ctx.fillStyle = leftGrad;
                ctx.fill();

                ctx.beginPath();
                pts.forEach((p, idx) => {
                    const x = xForTime(p.t, minT, spanT, plotW);
                    const y = yForPct(p.r, plotH);
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
                ctx.strokeStyle = RIGHT_COLOR;
                ctx.lineWidth = 2.2;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.stroke();

                ctx.beginPath();
                pts.forEach((p, idx) => {
                    const x = xForTime(p.t, minT, spanT, plotW);
                    const y = yForPct(p.l, plotH);
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
                ctx.strokeStyle = LEFT_COLOR;
                ctx.lineWidth = 2.4;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.stroke();
            };

            const hasPlayhead = payload.playheadSeconds !== null && payload.playheadSeconds !== undefined;
            if (hasPlayhead) {
                const clampedT = Math.max(minT, Math.min(maxT, payload.playheadSeconds!));
                const px = xForTime(clampedT, minT, spanT, plotW);

                // Replayed past segment (full opacity)
                ctx.save();
                ctx.beginPath();
                ctx.rect(padding.left - 2, padding.top - 4, Math.max(0, px - padding.left + 2), plotH + 8);
                ctx.clip();
                drawSeries();
                ctx.restore();

                // Future unplayed segment (dimmed opacity + subtle veil)
                ctx.save();
                ctx.beginPath();
                ctx.rect(px, padding.top - 4, Math.max(0, padding.left + plotW - px + 4), plotH + 8);
                ctx.clip();
                ctx.fillStyle = 'rgba(7, 15, 28, 0.24)';
                ctx.fillRect(px, padding.top, Math.max(0, padding.left + plotW - px), plotH);
                ctx.globalAlpha = 0.26;
                drawSeries();
                ctx.restore();

                // Playhead cursor line & markers
                ctx.beginPath();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = PLAYHEAD_COLOR;
                ctx.lineWidth = 1.5;
                ctx.moveTo(px, padding.top);
                ctx.lineTo(px, padding.top + plotH);
                ctx.stroke();
                ctx.setLineDash([]);

                const sampled = sampleAtTime(clampedT);
                if (sampled) {
                    drawDot(ctx, px, yForPct(sampled.l, plotH), LEFT_COLOR, 4.5);
                    drawDot(ctx, px, yForPct(sampled.r, plotH), RIGHT_COLOR, 4.5);
                }
            } else {
                drawSeries();
            }

            // Hover highlight
            if (hoverIndex !== null && hoverIndex >= 0 && hoverIndex < pts.length) {
                const pt = pts[hoverIndex];
                const hx = xForTime(pt.t, minT, spanT, plotW);
                ctx.beginPath();
                ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
                ctx.lineWidth = 1;
                ctx.moveTo(hx, padding.top);
                ctx.lineTo(hx, padding.top + plotH);
                ctx.stroke();

                drawDot(ctx, hx, yForPct(pt.l, plotH), LEFT_COLOR, 5);
                drawDot(ctx, hx, yForPct(pt.r, plotH), RIGHT_COLOR, 5);
            }
        }

        ctx.restore();
    }

    function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, radius: number): void {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#07101d';
        ctx.stroke();
    }

    function updateTooltip(clientX: number, clientY: number): void {
        const pts = payload.points;
        if (pts.length < 2) {
            hideTooltip();
            return;
        }
        const rect = canvas.getBoundingClientRect();
        const relX = clientX - rect.left;
        const relY = clientY - rect.top;
        const plotW = Math.max(40, width - padding.left - padding.right);

        if (relX < padding.left || relX > padding.left + plotW || relY < 0 || relY > height) {
            hideTooltip();
            return;
        }

        const { minT, spanT, maxT } = getBounds();
        const targetT = minT + ((relX - padding.left) / plotW) * spanT;

        let nearestIdx = 0;
        let bestDist = Math.abs(pts[0].t - targetT);
        for (let i = 1; i < pts.length; i++) {
            const d = Math.abs(pts[i].t - targetT);
            if (d < bestDist) {
                bestDist = d;
                nearestIdx = i;
            }
        }

        hoverIndex = nearestIdx;
        const pt = pts[nearestIdx];
        const useHours = maxT >= 3600;
        const utcStr = pt.utcMs > 0 ? formatUtcShort(pt.utcMs, payload.labels?.utcLabel || 'UTC') : '';
        const unit = payload.labels?.advantageUnit || 'p.p.';
        const adv = Math.abs(pt.l - pt.r);

        tooltip.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'ap-chart__tooltip-time';
        head.textContent = utcStr
            ? `${formatElapsedAxis(pt.t, useHours)} · ${utcStr}`
            : formatElapsedAxis(pt.t, useHours);
        tooltip.appendChild(head);

        const rowL = document.createElement('div');
        rowL.className = 'ap-chart__tooltip-row';
        rowL.innerHTML = `<span class="ap-dot ap-dot--left"></span><span>${escapeHtml(payload.leftSymbol)}</span><strong>${Math.round(pt.l)}%</strong>`;
        tooltip.appendChild(rowL);

        const rowR = document.createElement('div');
        rowR.className = 'ap-chart__tooltip-row';
        rowR.innerHTML = `<span class="ap-dot ap-dot--right"></span><span>${escapeHtml(payload.rightSymbol)}</span><strong>${Math.round(pt.r)}%</strong>`;
        tooltip.appendChild(rowR);

        const rowAdv = document.createElement('div');
        rowAdv.className = 'ap-chart__tooltip-adv';
        rowAdv.textContent = `Δ ${Math.round(adv)} ${unit}`;
        tooltip.appendChild(rowAdv);

        tooltip.style.display = 'block';
        const px = xForTime(pt.t, minT, spanT, plotW);
        const tipW = tooltip.offsetWidth || 130;
        const leftPos = px + 12 + tipW > width - 8 ? Math.max(8, px - tipW - 12) : px + 12;
        tooltip.style.left = `${Math.round(leftPos)}px`;
        tooltip.style.top = '12px';

        render();
    }

    function hideTooltip(): void {
        if (hoverIndex !== null || tooltip.style.display !== 'none') {
            hoverIndex = null;
            tooltip.style.display = 'none';
            render();
        }
    }

    function escapeHtml(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const onPointerMove = (ev: PointerEvent): void => updateTooltip(ev.clientX, ev.clientY);
    const onPointerLeave = (): void => hideTooltip();

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => render());
        resizeObserver.observe(container);
    }

    render();

    return {
        update(nextPayload: PressureChartPayload): void {
            if (disposed) return;
            payload = normalizePayload(nextPayload);
            if (hoverIndex !== null && hoverIndex >= payload.points.length) {
                hoverIndex = null;
                tooltip.style.display = 'none';
            }
            render();
        },
        setPlayhead(seconds: number | null): void {
            if (disposed) return;
            payload = {
                ...payload,
                playheadSeconds: typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : null
            };
            render();
        },
        dispose(): void {
            disposed = true;
            canvas.removeEventListener('pointermove', onPointerMove);
            canvas.removeEventListener('pointerleave', onPointerLeave);
            resizeObserver?.disconnect();
            resizeObserver = null;
            container.innerHTML = '';
        }
    };
}
