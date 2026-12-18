// Focus mix: the selected track plays at full level, the rest at the backing
// level, composed with the user's solo and per-track volume choices.
import {
    computeTrackVolumes,
    DEFAULT_BACKING_LEVEL,
    defaultFocusMixSettings,
    FOCUS_MIX_STORAGE_KEY,
    type FocusMixInput,
    type KeyValueStorage,
    loadFocusMixSettings,
    saveFocusMixSettings,
    type TrackVolume,
} from "../frontend/src/focus-mix.ts";

function assertEquals(actual: unknown, expected: unknown, message = ""): void {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) {
        throw new Error(`${message}\n  expected: ${e}\n  actual:   ${a}`);
    }
}

function byIndex(volumes: TrackVolume[]): Record<number, number> {
    const out: Record<number, number> = {};
    for (const v of volumes) {
        out[v.index] = Math.round(v.volume * 1000) / 1000;
    }
    return out;
}

function input(partial: Partial<FocusMixInput> = {}): FocusMixInput {
    return {
        trackIndexes: [0, 1, 2],
        focusedTracks: [1],
        soloTrack: -1,
        userVolumes: {},
        ...partial,
    };
}

const ON = { enabled: true, backingLevel: 0.4 };
const OFF = { enabled: false, backingLevel: 0.4 };

Deno.test("disabled: every track keeps its user volume", () => {
    assertEquals(byIndex(computeTrackVolumes(input(), OFF)), { 0: 1, 1: 1, 2: 1 });
    assertEquals(byIndex(computeTrackVolumes(input({ userVolumes: { 2: 0.5 } }), OFF)), { 0: 1, 1: 1, 2: 0.5 });
});

Deno.test("enabled: focused track full, others at backing level", () => {
    assertEquals(byIndex(computeTrackVolumes(input(), ON)), { 0: 0.4, 1: 1, 2: 0.4 });
});

Deno.test("user volume is multiplied, not overwritten", () => {
    const result = byIndex(computeTrackVolumes(input({ userVolumes: { 0: 2, 1: 0.5 } }), ON));
    assertEquals(result, { 0: 0.8, 1: 0.5, 2: 0.4 });
});

Deno.test("solo wins over the displayed track", () => {
    const result = byIndex(computeTrackVolumes(input({ soloTrack: 2 }), ON));
    assertEquals(result, { 0: 0.4, 1: 0.4, 2: 1 });
});

Deno.test("multiple focused tracks", () => {
    const result = byIndex(computeTrackVolumes(input({ focusedTracks: [0, 2] }), ON));
    assertEquals(result, { 0: 1, 1: 0.4, 2: 1 });
});

Deno.test("backing level is clamped to 0..1", () => {
    assertEquals(byIndex(computeTrackVolumes(input(), { enabled: true, backingLevel: 5 })), { 0: 1, 1: 1, 2: 1 });
    assertEquals(byIndex(computeTrackVolumes(input(), { enabled: true, backingLevel: -1 })), { 0: 0, 1: 1, 2: 0 });
});

Deno.test("invalid user volumes fall back to 1", () => {
    const result = byIndex(computeTrackVolumes(input({ userVolumes: { 0: NaN, 2: -3 } }), ON));
    assertEquals(result, { 0: 0.4, 1: 1, 2: 0.4 });
});

Deno.test("result is ordered quietest first so the focused track wins on a shared channel", () => {
    const result = computeTrackVolumes(input({ focusedTracks: [0] }), ON);
    assertEquals(result.map((v) => v.index), [1, 2, 0]);
});

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
    const data = { ...initial };
    return {
        data,
        getItem: (key) => key in data ? data[key] : null,
        setItem: (key, value) => {
            data[key] = value;
        },
    };
}

Deno.test("settings: defaults when nothing stored or corrupted", () => {
    assertEquals(loadFocusMixSettings(memoryStorage()), { enabled: false, backingLevel: DEFAULT_BACKING_LEVEL });
    assertEquals(loadFocusMixSettings(memoryStorage({ [FOCUS_MIX_STORAGE_KEY]: "{not json" })), defaultFocusMixSettings());
    assertEquals(loadFocusMixSettings(memoryStorage({ [FOCUS_MIX_STORAGE_KEY]: '{"enabled":"yes","backingLevel":"x"}' })), defaultFocusMixSettings());
});

Deno.test("settings: save and load round trip", () => {
    const storage = memoryStorage();
    saveFocusMixSettings({ enabled: true, backingLevel: 0.25 }, storage);
    assertEquals(loadFocusMixSettings(storage), { enabled: true, backingLevel: 0.25 });
    saveFocusMixSettings({ enabled: false, backingLevel: 3 }, storage);
    assertEquals(loadFocusMixSettings(storage), { enabled: false, backingLevel: 1 });
});
