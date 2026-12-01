export type DotOutcome = "neutral" | "a" | "b" | "draw";

export interface DotAllocation {
    dotsA: number;
    dotsB: number;
    dotsDraw: number;
}

export const MATRIX_COLUMNS = 20;
export const MATRIX_ROWS = 5;
export const TOTAL_DOTS = MATRIX_COLUMNS * MATRIX_ROWS;

/**
 * Allocates exactly 100 dots using Hamilton's Largest Remainder Method so visual dots
 * mirror simulation proportions while strictly summing to 100.
 */
export function allocateDots(winsA: number, winsB: number, draws: number): DotAllocation {
    const safeA = Math.max(0, Math.trunc(Number.isFinite(winsA) ? winsA : 0));
    const safeB = Math.max(0, Math.trunc(Number.isFinite(winsB) ? winsB : 0));
    const safeDraw = Math.max(0, Math.trunc(Number.isFinite(draws) ? draws : 0));
    const total = safeA + safeB + safeDraw;

    if (total <= 0) {
        return { dotsA: 0, dotsB: 0, dotsDraw: TOTAL_DOTS };
    }

    const exactA = (safeA * TOTAL_DOTS) / total;
    const exactB = (safeB * TOTAL_DOTS) / total;
    const exactDraw = (safeDraw * TOTAL_DOTS) / total;

    let dotsA = Math.floor(exactA);
    let dotsB = Math.floor(exactB);
    let dotsDraw = Math.floor(exactDraw);
    const remaining = TOTAL_DOTS - (dotsA + dotsB + dotsDraw);

    if (remaining > 0) {
        const buckets = [
            { kind: "a" as const, remainder: exactA - dotsA, raw: safeA, order: 0 },
            { kind: "b" as const, remainder: exactB - dotsB, raw: safeB, order: 1 },
            { kind: "draw" as const, remainder: exactDraw - dotsDraw, raw: safeDraw, order: 2 }
        ];

        buckets.sort((left, right) => {
            const remDiff = right.remainder - left.remainder;
            if (Math.abs(remDiff) > 1e-12) return remDiff;
            const rawDiff = right.raw - left.raw;
            if (rawDiff !== 0) return rawDiff;
            return left.order - right.order;
        });

        for (let i = 0; i < remaining; i++) {
            const kind = buckets[i].kind;
            if (kind === "a") dotsA++;
            else if (kind === "b") dotsB++;
            else dotsDraw++;
        }
    }

    return { dotsA, dotsB, dotsDraw };
}

/**
 * Deterministic bijection over [0..99] that spreads outcomes across all 5 rows and 20 columns
 * without random shuffling or shifting positions between refreshes.
 */
export function cellRank(row: number, col: number): number {
    return ((row * 2 + col * 3) % MATRIX_ROWS) * MATRIX_COLUMNS + ((col * 7) % MATRIX_COLUMNS);
}

export function buildDeterministicGrid(winsA: number, winsB: number, draws: number): DotOutcome[] {
    const { dotsA, dotsB } = allocateDots(winsA, winsB, draws);
    const grid: DotOutcome[] = new Array<DotOutcome>(TOTAL_DOTS);

    for (let row = 0; row < MATRIX_ROWS; row++) {
        for (let col = 0; col < MATRIX_COLUMNS; col++) {
            const rank = cellRank(row, col);
            const index = row * MATRIX_COLUMNS + col;
            if (rank < dotsA) {
                grid[index] = "a";
            } else if (rank >= TOTAL_DOTS - dotsB) {
                grid[index] = "b";
            } else {
                grid[index] = "draw";
            }
        }
    }

    return grid;
}

export function diffGrid(previous: readonly DotOutcome[], next: readonly DotOutcome[]): number[] {
    const length = Math.min(previous.length, next.length);
    const changed: number[] = [];
    for (let i = 0; i < length; i++) {
        if (previous[i] !== next[i]) {
            changed.push(i);
        }
    }
    return changed;
}
