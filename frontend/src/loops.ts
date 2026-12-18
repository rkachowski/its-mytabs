import type * as alphaTab from "@coderline/alphatab";

type Beat = alphaTab.model.Beat;
type MidiTickLookup = alphaTab.midi.MidiTickLookup;

/** A saved loop's playback range (alphaTab MIDI ticks, endTick exclusive-ish like api.playbackRange) */
export interface LoopRange {
    startTick: number;
    endTick: number;
}

/** The beat played at `tick` on the given tracks, or null. */
export function findBeatAtTick(tickCache: MidiTickLookup, trackIndexes: Set<number>, tick: number): Beat | null {
    return tickCache.findBeat(trackIndexes, tick)?.beat ?? null;
}

/**
 * The first and last beats covered by a playback range, used to draw the
 * selection highlight for a saved loop. alphaTab ends a range from a drag
 * selection slightly before the end of the last beat, so look up the tick just
 * before endTick.
 */
export function findLoopBeats(tickCache: MidiTickLookup, trackIndexes: Set<number>, range: LoopRange): { startBeat: Beat; endBeat: Beat } | null {
    const startBeat = findBeatAtTick(tickCache, trackIndexes, range.startTick);
    const endBeat = findBeatAtTick(tickCache, trackIndexes, Math.max(range.startTick, range.endTick - 1));
    if (!startBeat || !endBeat) {
        return null;
    }
    return { startBeat, endBeat };
}

/** 0-based (master) bar indexes of the first and last bar of a playback range. */
export function findLoopBars(tickCache: MidiTickLookup, trackIndexes: Set<number>, range: LoopRange): { startBar: number; endBar: number } | null {
    const beats = findLoopBeats(tickCache, trackIndexes, range);
    const startBar = beats?.startBeat.voice?.bar?.index;
    const endBar = beats?.endBeat.voice?.bar?.index;
    if (startBar === undefined || endBar === undefined) {
        return null;
    }
    return { startBar, endBar };
}
