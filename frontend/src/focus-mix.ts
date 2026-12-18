/**
 * "Focus" mix: make the selected instrument cut through the mix by playing
 * every other track at a lower "backing" level.
 *
 * This module is pure logic (no Vue / alphaTab imports) so it can be unit
 * tested with Deno. Tab.vue feeds the result into api.changeTrackVolume().
 *
 * How it composes with the existing track controls:
 * - Mute: untouched. Muting is done with api.changeTrackMute, which is
 *   independent of the channel volume, so a muted track stays muted.
 * - Solo: wins. While a track is soloed, that track is the one in focus
 *   (played at full level), whichever track is displayed.
 * - Per-track volume: the user's volume is multiplied by the focus factor,
 *   never replaced.
 */

/** Gain applied to the focused track(s). Kept at 1 (no boost) to avoid clipping. */
export const FOCUS_GAIN = 1;

/** Default level of the non-focused tracks (0..1) */
export const DEFAULT_BACKING_LEVEL = 0.4;

/** localStorage key (app-wide, per device; not per tab) */
export const FOCUS_MIX_STORAGE_KEY = "focusMix";

export interface FocusMixSettings {
    enabled: boolean;
    /** Level of the non-focused tracks, 0..1 */
    backingLevel: number;
}

export interface FocusMixInput {
    /** Indexes of all tracks in the score */
    trackIndexes: number[];
    /** Indexes of the selected / displayed track(s) */
    focusedTracks: number[];
    /** Index of the soloed track, or -1 if none */
    soloTrack: number;
    /** User-chosen per-track volume multipliers (1 = normal); missing = 1 */
    userVolumes: Record<number, number>;
}

export interface TrackVolume {
    index: number;
    volume: number;
}

export function defaultFocusMixSettings(): FocusMixSettings {
    return {
        enabled: false,
        backingLevel: DEFAULT_BACKING_LEVEL,
    };
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) {
        return DEFAULT_BACKING_LEVEL;
    }
    return Math.min(1, Math.max(0, value));
}

function userVolume(volumes: Record<number, number>, index: number): number {
    const v = volumes[index];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
        return 1;
    }
    return v;
}

/**
 * Compute the volume multiplier to pass to api.changeTrackVolume for every
 * track.
 *
 * The result is sorted by ascending volume: tracks may share MIDI channels
 * (changeTrackVolume works per channel), so applying in this order lets the
 * loudest (focused) track win on a shared channel instead of being ducked.
 */
export function computeTrackVolumes(input: FocusMixInput, settings: FocusMixSettings): TrackVolume[] {
    const lead = new Set<number>(input.soloTrack >= 0 ? [input.soloTrack] : input.focusedTracks);
    const backing = clamp01(settings.backingLevel);

    const result = input.trackIndexes.map((index) => {
        const base = userVolume(input.userVolumes, index);
        if (!settings.enabled) {
            return { index, volume: base };
        }
        const factor = lead.has(index) ? FOCUS_GAIN : backing;
        return { index, volume: base * factor };
    });

    // Stable sort: equal volumes keep track order
    return result.sort((a, b) => a.volume - b.volume);
}

/** Minimal subset of the Web Storage API, injectable for tests */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export function loadFocusMixSettings(storage: KeyValueStorage | undefined = globalThis.localStorage): FocusMixSettings {
    const settings = defaultFocusMixSettings();
    try {
        const raw = storage?.getItem(FOCUS_MIX_STORAGE_KEY);
        if (!raw) {
            return settings;
        }
        const parsed = JSON.parse(raw);
        if (typeof parsed?.enabled === "boolean") {
            settings.enabled = parsed.enabled;
        }
        if (typeof parsed?.backingLevel === "number" && Number.isFinite(parsed.backingLevel)) {
            settings.backingLevel = clamp01(parsed.backingLevel);
        }
    } catch (_e) {
        // Corrupted value: fall back to defaults
    }
    return settings;
}

export function saveFocusMixSettings(settings: FocusMixSettings, storage: KeyValueStorage | undefined = globalThis.localStorage): void {
    storage?.setItem(
        FOCUS_MIX_STORAGE_KEY,
        JSON.stringify({
            enabled: settings.enabled,
            backingLevel: clamp01(settings.backingLevel),
        }),
    );
}
