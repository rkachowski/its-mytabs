/**
 * Pure logic for the tempo (playback speed) control: clamping, 2D drag and
 * keyboard stepping, and BPM lookup / formatting. Kept free of Vue and DOM so
 * it can be unit tested with Deno.
 */

/** Slowest playback speed the control allows, in percent of the score tempo */
export const MIN_SPEED = 25;
/** Fastest playback speed the control allows, in percent of the score tempo */
export const MAX_SPEED = 150;
/** Normal speed (what "reset" goes back to) */
export const DEFAULT_SPEED = 100;
/** How many percent one pixel of drag movement changes the speed */
export const DRAG_PERCENT_PER_PX = 0.5;
/** Fallback tempo when the score has no tempo at all */
export const DEFAULT_BPM = 120;

/**
 * Round to a whole percent and clamp to [MIN_SPEED, MAX_SPEED].
 * Anything that is not a finite number becomes DEFAULT_SPEED.
 */
export function clampSpeed(value: unknown): number {
    const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) {
        return DEFAULT_SPEED;
    }
    return Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(n)));
}

/**
 * Speed after dragging the pointer by (dx, dy) screen pixels from where the drag
 * started at `startSpeed`. Right (+dx) and up (-dy, screen y grows downwards)
 * increase; left and down decrease. Both axes are combined so a diagonal drag
 * counts fully.
 */
export function speedFromDrag(startSpeed: number, dx: number, dy: number, percentPerPx = DRAG_PERCENT_PER_PX): number {
    return clampSpeed(startSpeed + (dx - dy) * percentPerPx);
}

/**
 * New speed for a keyboard key on the focused control, or null if the key is
 * not handled. Arrows step by 1, PageUp/PageDown by 5, Home/End jump to the
 * limits.
 */
export function speedFromKey(speed: number, key: string): number | null {
    switch (key) {
        case "ArrowUp":
        case "ArrowRight":
            return clampSpeed(speed + 1);
        case "ArrowDown":
        case "ArrowLeft":
            return clampSpeed(speed - 1);
        case "PageUp":
            return clampSpeed(speed + 5);
        case "PageDown":
            return clampSpeed(speed - 5);
        case "Home":
            return MIN_SPEED;
        case "End":
            return MAX_SPEED;
        default:
            return null;
    }
}

interface TempoAutomationLike {
    value: number;
    ratioPosition?: number;
}

interface MasterBarLike {
    start: number;
    tempoAutomations?: TempoAutomationLike[] | null;
    calculateDuration?: () => number;
}

interface ScoreLike {
    tempo?: number;
    masterBars: MasterBarLike[];
}

/**
 * The written tempo (BPM, unscaled by playback speed) in effect at `tick`:
 * the last tempo automation at or before that tick, falling back to the score's
 * initial tempo. Unlike looking only at the current bar, this carries a tempo
 * change forward through the following bars that have no automation of their own.
 */
export function tempoAtTick(score: ScoreLike | null | undefined, tick: number): number {
    let bpm = score?.tempo && score.tempo > 0 ? score.tempo : DEFAULT_BPM;
    if (!score?.masterBars) {
        return bpm;
    }
    for (const bar of score.masterBars) {
        if (bar.start > tick) {
            break;
        }
        const automations = bar.tempoAutomations;
        if (!automations || automations.length === 0) {
            continue;
        }
        const duration = typeof bar.calculateDuration === "function" ? bar.calculateDuration() : 0;
        const sorted = [...automations].sort((a, b) => (a.ratioPosition ?? 0) - (b.ratioPosition ?? 0));
        for (const automation of sorted) {
            const automationTick = bar.start + (automation.ratioPosition ?? 0) * duration;
            if (automationTick > tick) {
                break;
            }
            if (automation.value > 0) {
                bpm = automation.value;
            }
        }
    }
    return bpm;
}

/** Tempo heard at the given playback speed, rounded to a whole BPM */
export function scaledBpm(baseBpm: number, speed: number): number {
    return Math.round((baseBpm * speed) / 100);
}

/** Label for the control, e.g. "90 BPM · 75%" (or just "75%" without a tempo) */
export function formatTempo(speed: number, baseBpm: number | null | undefined): string {
    if (typeof baseBpm !== "number" || !Number.isFinite(baseBpm) || baseBpm <= 0) {
        return `${speed}%`;
    }
    return `${scaledBpm(baseBpm, speed)} BPM · ${speed}%`;
}
