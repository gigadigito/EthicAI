export type AudioLayer = 'music' | 'combat' | 'money_flow';

export type AudioEventType =
    | 'combat_dash'
    | 'combat_punch'
    | 'combat_heavy_hit'
    | 'combat_dodge'
    | 'combat_block_fall'
    | 'combat_block_lock'
    | 'combat_score'
    | 'combat_combo'
    | 'combat_draw'
    | 'combat_round_end'
    | 'combat_finisher_charge'
    | 'combat_ko'
    | 'combat_victory'
    | 'angel_enter'
    | 'angel_approach'
    | 'angel_grab'
    | 'angel_coin_reward'
    | 'angel_ascend'
    | 'demon_emerge'
    | 'demon_approach'
    | 'demon_grab'
    | 'demon_carry'
    | 'demon_vanish'
    | 'money_flow_positive'
    | 'money_flow_negative'
    | 'money_flow_surge';

export interface AudioTimelineEvent {
    id: string;
    type: AudioEventType;
    layer: AudioLayer;
    videoTimeSeconds: number;
    durationSeconds: number;
    volume: number;
    priority: number;
    pan: number;
    visualEventId?: string;
}

export interface AudioLayerVolumes {
    music: number;
    combat: number;
    moneyFlow: number;
    sfxEnabled: boolean;
    muted: boolean;
}

export const DEFAULT_AUDIO_LAYER_VOLUMES: AudioLayerVolumes = {
    music: 0.55,
    combat: 0.90,
    moneyFlow: 0.78,
    sfxEnabled: true,
    muted: false,
};

export interface AudioTimelineAudit {
    totalEvents: number;
    duplicateIdsSuppressed: number;
    burstEventsThrottled: number;
    byLayer: Record<AudioLayer, number>;
    combatEvents: number;
    angelEvents: number;
    demonEvents: number;
    moneyFlowEvents: number;
    finaleEvents: number;
}

const DEFAULT_DURATIONS: Record<AudioEventType, number> = {
    combat_dash: 0.28,
    combat_punch: 0.30,
    combat_heavy_hit: 0.42,
    combat_dodge: 0.24,
    combat_block_fall: 0.35,
    combat_block_lock: 0.19,
    combat_score: 0.47,
    combat_combo: 0.70,
    combat_draw: 0.68,
    combat_round_end: 0.85,
    combat_finisher_charge: 1.10,
    combat_ko: 0.95,
    combat_victory: 1.80,
    angel_enter: 0.42,
    angel_approach: 0.28,
    angel_grab: 0.32,
    angel_coin_reward: 0.38,
    angel_ascend: 0.45,
    demon_emerge: 0.55,
    demon_approach: 0.26,
    demon_grab: 0.30,
    demon_carry: 0.36,
    demon_vanish: 0.48,
    money_flow_positive: 0.22,
    money_flow_negative: 0.24,
    money_flow_surge: 0.45,
};

const MIN_TYPE_GAP_SECONDS: Partial<Record<AudioEventType, number>> = {
    combat_dash: 0.28,
    combat_punch: 0.25,
    combat_heavy_hit: 0.30,
    combat_dodge: 0.30,
    combat_block_fall: 0.30,
    combat_block_lock: 0.22,
    angel_enter: 0.35,
    angel_approach: 0.35,
    angel_grab: 0.30,
    angel_coin_reward: 0.30,
    angel_ascend: 0.40,
    demon_emerge: 0.40,
    demon_approach: 0.35,
    demon_grab: 0.30,
    demon_carry: 0.40,
    demon_vanish: 0.40,
    money_flow_positive: 0.42,
    money_flow_negative: 0.42,
    money_flow_surge: 0.55,
};

export function defaultAudioDuration(type: AudioEventType): number {
    return DEFAULT_DURATIONS[type] ?? 0.35;
}

/**
 * Global deterministic audio timeline recorder for Arcade Turbo.
 * Every recorded event carries a deterministic ID, exact video timestamp,
 * duration, priority, volume and stereo pan so segmented capture never duplicates
 * or truncates sounds across segment boundaries.
 */
export class ArcadeTurboAudioTimeline {
    private readonly eventsById = new Map<string, AudioTimelineEvent>();
    private readonly lastTimeByType = new Map<string, number>();
    private duplicateIdsSuppressed = 0;
    private burstEventsThrottled = 0;

    reset(): void {
        this.eventsById.clear();
        this.lastTimeByType.clear();
        this.duplicateIdsSuppressed = 0;
        this.burstEventsThrottled = 0;
    }

    record(input: Omit<AudioTimelineEvent, 'durationSeconds'> & { durationSeconds?: number }): boolean {
        if (!input.id || !Number.isFinite(input.videoTimeSeconds) || input.videoTimeSeconds < 0) return false;
        if (this.eventsById.has(input.id)) {
            this.duplicateIdsSuppressed++;
            return false;
        }

        const time = Math.round(input.videoTimeSeconds * 1000) / 1000;
        const panSide = input.pan < -0.05 ? 'L' : input.pan > 0.05 ? 'R' : 'C';
        const cooldownKey = `${input.type}:${panSide}`;
        const minGap = MIN_TYPE_GAP_SECONDS[input.type] ?? 0;
        const previous = this.lastTimeByType.get(cooldownKey);
        if (minGap > 0 && previous != null && time - previous < minGap) {
            this.burstEventsThrottled++;
            return false;
        }

        const event: AudioTimelineEvent = {
            id: input.id,
            type: input.type,
            layer: input.layer,
            videoTimeSeconds: time,
            durationSeconds: input.durationSeconds ?? defaultAudioDuration(input.type),
            volume: Math.max(0.05, Math.min(1.5, input.volume)),
            priority: input.priority,
            pan: Math.max(-0.85, Math.min(0.85, input.pan)),
            visualEventId: input.visualEventId,
        };

        this.eventsById.set(event.id, event);
        this.lastTimeByType.set(cooldownKey, time);
        return true;
    }

    allEvents(): AudioTimelineEvent[] {
        return [...this.eventsById.values()].sort((a, b) => {
            if (a.videoTimeSeconds !== b.videoTimeSeconds) return a.videoTimeSeconds - b.videoTimeSeconds;
            if (a.priority !== b.priority) return b.priority - a.priority;
            return a.id.localeCompare(b.id);
        });
    }

    eventsInRange(startSeconds: number, endSeconds: number): AudioTimelineEvent[] {
        return this.allEvents().filter(e => e.videoTimeSeconds >= startSeconds && e.videoTimeSeconds <= endSeconds);
    }

    audit(): AudioTimelineAudit {
        const events = this.allEvents();
        const byLayer: Record<AudioLayer, number> = { music: 0, combat: 0, money_flow: 0 };
        let combatEvents = 0, angelEvents = 0, demonEvents = 0, moneyFlowEvents = 0, finaleEvents = 0;

        for (const e of events) {
            byLayer[e.layer] = (byLayer[e.layer] ?? 0) + 1;
            if (e.type.startsWith('combat_')) combatEvents++;
            if (e.type === 'combat_round_end' || e.type === 'combat_finisher_charge' || e.type === 'combat_ko' || e.type === 'combat_victory') finaleEvents++;
            if (e.type.startsWith('angel_')) angelEvents++;
            if (e.type.startsWith('demon_')) demonEvents++;
            if (e.type.startsWith('money_flow_')) moneyFlowEvents++;
        }

        return {
            totalEvents: events.length,
            duplicateIdsSuppressed: this.duplicateIdsSuppressed,
            burstEventsThrottled: this.burstEventsThrottled,
            byLayer,
            combatEvents,
            angelEvents,
            demonEvents,
            moneyFlowEvents,
            finaleEvents,
        };
    }
}

const AUDIO_BASE = '/games/candle-battles/assets/audio/';
const WAV_BY_EVENT: Partial<Record<AudioEventType, string>> = {
    combat_dash: 'sfx/sfx_dash.wav',
    combat_punch: 'sfx/sfx_punch_impact.wav',
    combat_heavy_hit: 'sfx/sfx_candle_destroy.wav',
    combat_block_fall: 'sfx/sfx_block_fall.wav',
    combat_block_lock: 'sfx/sfx_block_lock.wav',
    combat_score: 'sfx/sfx_score_point.wav',
    combat_combo: 'sfx/sfx_combo.wav',
    combat_draw: 'sfx/sfx_draw.wav',
    combat_ko: 'sfx/sfx_candle_destroy.wav',
    combat_victory: 'sfx/sfx_big_win.wav',
    money_flow_positive: 'sfx/sfx_buy_green.wav',
    money_flow_negative: 'sfx/sfx_sell_red.wav',
};

/**
 * Interactive WebAudio calibration preview used exclusively in the DEV
 * `/dev/candle-battle-arcade-turbo-preview` page for real-time 3-layer auditioning.
 */
export class ArcadeTurboWebAudioPreview {
    private ctx?: AudioContext;
    private musicGain?: GainNode;
    private combatGain?: GainNode;
    private moneyFlowGain?: GainNode;
    private masterGain?: GainNode;
    private musicSource?: AudioBufferSourceNode;
    private readonly buffers = new Map<string, AudioBuffer>();
    private readonly triggered = new Set<string>();
    private volumes: AudioLayerVolumes = { ...DEFAULT_AUDIO_LAYER_VOLUMES };
    private loading?: Promise<void>;

    configure(volumes: Partial<AudioLayerVolumes>): void {
        this.volumes = { ...this.volumes, ...volumes };
        this.applyGains();
    }

    async unlock(): Promise<void> {
        if (typeof window === 'undefined') return;
        if (!this.ctx) {
            const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) return;
            this.ctx = new Ctor();
            this.masterGain = this.ctx.createGain();
            this.musicGain = this.ctx.createGain();
            this.combatGain = this.ctx.createGain();
            this.moneyFlowGain = this.ctx.createGain();
            this.musicGain.connect(this.masterGain);
            this.combatGain.connect(this.masterGain);
            this.moneyFlowGain.connect(this.masterGain);
            this.masterGain.connect(this.ctx.destination);
            this.applyGains();
        }
        if (this.ctx.state === 'suspended') {
            await this.ctx.resume().catch(() => {});
        }
        await this.preload();
    }

    private async preload(): Promise<void> {
        if (this.loading) return this.loading;
        this.loading = (async () => {
            if (!this.ctx) return;
            const paths = ['music/music_arena_loop_132bpm.wav', ...new Set(Object.values(WAV_BY_EVENT).filter((x): x is string => Boolean(x)))];
            await Promise.all(paths.map(async rel => {
                try {
                    const res = await fetch(AUDIO_BASE + rel);
                    if (!res.ok) return;
                    const arr = await res.arrayBuffer();
                    const decoded = await this.ctx!.decodeAudioData(arr);
                    this.buffers.set(rel, decoded);
                } catch {
                    // Ignore missing optional buffer in headless browser tests.
                }
            }));
        })();
        return this.loading;
    }

    private applyGains(): void {
        if (!this.ctx || !this.masterGain || !this.musicGain || !this.combatGain || !this.moneyFlowGain) return;
        const t = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(this.volumes.muted ? 0 : 1, t, 0.02);
        this.musicGain.gain.setTargetAtTime(this.volumes.music, t, 0.03);
        this.combatGain.gain.setTargetAtTime(this.volumes.sfxEnabled ? this.volumes.combat : 0, t, 0.02);
        this.moneyFlowGain.gain.setTargetAtTime(this.volumes.sfxEnabled ? this.volumes.moneyFlow : 0, t, 0.02);
    }

    startMusic(): void {
        if (!this.ctx || !this.musicGain || this.musicSource) return;
        const buf = this.buffers.get('music/music_arena_loop_132bpm.wav');
        if (!buf) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(this.musicGain);
        src.start();
        this.musicSource = src;
    }

    stopMusic(): void {
        if (!this.musicSource) return;
        try { this.musicSource.stop(); } catch { }
        this.musicSource.disconnect();
        this.musicSource = undefined;
    }

    resetTriggered(): void {
        this.triggered.clear();
    }

    playNewlyReached(events: readonly AudioTimelineEvent[], prevTimeSec: number, nextTimeSec: number): void {
        if (!this.ctx || !this.volumes.sfxEnabled || this.volumes.muted) return;
        for (const ev of events) {
            if (ev.videoTimeSeconds <= prevTimeSec || ev.videoTimeSeconds > nextTimeSec) continue;
            if (this.triggered.has(ev.id)) continue;
            this.triggered.add(ev.id);
            this.playEvent(ev);
        }
    }

    playEvent(ev: AudioTimelineEvent): void {
        if (!this.ctx || !this.combatGain || !this.moneyFlowGain) return;
        const target = ev.layer === 'money_flow' ? this.moneyFlowGain : this.combatGain;
        const wav = WAV_BY_EVENT[ev.type];
        const buf = wav ? this.buffers.get(wav) : undefined;
        if (buf) {
            const src = this.ctx.createBufferSource();
            src.buffer = buf;
            const g = this.ctx.createGain();
            g.gain.value = Math.min(1, ev.volume);
            src.connect(g);
            g.connect(target);
            src.start();
            return;
        }
        this.playSynthCue(ev, target);
    }

    private playSynthCue(ev: AudioTimelineEvent, target: AudioNode): void {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const isAngel = ev.type.startsWith('angel_');
        const isDemon = ev.type.startsWith('demon_');

        if (isAngel) {
            osc.type = 'triangle';
            const base = ev.type === 'angel_coin_reward' ? 880 : ev.type === 'angel_grab' ? 740 : 620;
            osc.frequency.setValueAtTime(base, now);
            osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + Math.min(0.28, ev.durationSeconds));
        } else if (isDemon) {
            osc.type = 'sawtooth';
            const base = ev.type === 'demon_emerge' ? 110 : ev.type === 'demon_vanish' ? 160 : 130;
            osc.frequency.setValueAtTime(base, now);
            osc.frequency.exponentialRampToValueAtTime(Math.max(48, base * 0.55), now + Math.min(0.35, ev.durationSeconds));
        } else {
            osc.type = 'square';
            osc.frequency.setValueAtTime(ev.type === 'combat_finisher_charge' ? 320 : 520, now);
            osc.frequency.exponentialRampToValueAtTime(ev.type === 'combat_round_end' ? 880 : 660, now + 0.25);
        }

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(Math.min(0.45, ev.volume * 0.35), now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.15, ev.durationSeconds));
        osc.connect(gain);
        gain.connect(target);
        osc.start(now);
        osc.stop(now + Math.max(0.16, ev.durationSeconds));
    }

    dispose(): void {
        this.stopMusic();
        this.triggered.clear();
        this.buffers.clear();
        if (this.ctx) {
            void this.ctx.close().catch(() => {});
            this.ctx = undefined;
        }
    }
}
