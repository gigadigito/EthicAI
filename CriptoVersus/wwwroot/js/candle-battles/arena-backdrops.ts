export const ORIGINAL_ARENA = 'original';
export const ARENA_BACKDROP_PREFIX = 'cb-arena-';

// Floor is the vertical position of the fighters' standing plane in the artwork.
const launchBackdrops = [
    { id: 'bulkhead', label: 'Bulkhead', floor: .77 },
    { id: 'tunnel', label: 'Tunnel', floor: .765 },
    { id: 'launch-bay', label: 'Launch Bay', floor: .795 },
    { id: 'reactor', label: 'Reactor', floor: .815 },
    { id: 'observation-deck', label: 'Observation Deck', floor: .77 },
    { id: 'ring', label: 'Ring', floor: .745 },
    { id: 'gantry', label: 'Gantry', floor: .835 },
    { id: 'dome', label: 'Dome', floor: .77 },
] as const;

export interface ArenaBackdrop { readonly id: string; readonly label: string; readonly floor: number; }

// Freeze each rotation. Add future artwork in a new rotation starting at the
// first match ID eligible for it, so published matches keep their backdrop.
const rotations: readonly { firstMatchId: number; backdrops: readonly ArenaBackdrop[] }[] = [
    { firstMatchId: 1, backdrops: launchBackdrops },
];

export const ARENA_BACKDROPS = [...new Set(rotations.flatMap(rotation => rotation.backdrops))];

export function getArenaBackdrop(matchId?: number): ArenaBackdrop | undefined {
    if (matchId == null || !Number.isSafeInteger(matchId) || matchId < 1) return;
    for (let i = rotations.length - 1; i >= 0; i--) {
        const { firstMatchId, backdrops } = rotations[i];
        if (matchId >= firstMatchId) {
            return backdrops[(matchId - firstMatchId) % (backdrops.length + 1)];
        }
    }
}

export function arenaBackdropKey(backdrop: ArenaBackdrop): string {
    return ARENA_BACKDROP_PREFIX + backdrop.id;
}

export function arenaBackdropUrl(backdrop: ArenaBackdrop): string {
    return `/games/candle-battles/assets/arenas/${backdrop.id}.webp`;
}
