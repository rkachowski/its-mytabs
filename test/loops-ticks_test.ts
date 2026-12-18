// Saved loops are stored as alphaTab ticks. When a loop is chosen, the
// frontend maps the ticks back to beats to redraw the selection highlight and
// to show the bar range. Check that round trip against real tick lookups.
import "./_alphatab-node-env.ts";
import * as alphaTab from "@coderline/alphatab";
import { assertEquals, assertExists } from "jsr:@std/assert@^1.0.17";
import { findLoopBars, findLoopBeats } from "../frontend/src/loops.ts";

type Beat = alphaTab.model.Beat;

// 6 bars of quarter notes, bars 2-3 (0-based 1-2) repeated once.
const TEX = "\\tempo 120\n" + [
    "1.3.4 2.3.4 3.3.4 4.3.4",
    "\\ro 5.3.4 6.3.4 7.3.4 8.3.4",
    "\\rc 2 9.3.4 10.3.4 11.3.4 12.3.4",
    "1.2.4 2.2.4 3.2.4 4.2.4",
    "5.2.4 6.2.4 7.2.4 8.2.4",
    "9.2.4 10.2.4 11.2.4 12.2.4",
].join(" | ");

function load() {
    const settings = new alphaTab.Settings();
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(TEX, settings);
    const midi = new alphaTab.midi.MidiFile();
    const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midi);
    const generator = new alphaTab.midi.MidiFileGenerator(score, settings, handler);
    generator.generate();
    const tickCache = generator.tickLookup;
    const beats = score.tracks[0].staves[0].bars.map((bar) => bar.voices[0].beats);
    return { score, tickCache, beats, tracks: new Set([0]) };
}

// The range alphaTab's applyPlaybackRangeFromHighlight() builds from a drag selection
function rangeFromSelection(tickCache: alphaTab.midi.MidiTickLookup, start: Beat, end: Beat) {
    const startTick = tickCache.getMasterBarStart(start.voice.bar.masterBar) + (tickCache.getRelativeBeatPlaybackRange(start)?.startTick ?? start.playbackStart);
    const endTick = tickCache.getMasterBarStart(end.voice.bar.masterBar) + (tickCache.getRelativeBeatPlaybackRange(end)?.endTick ?? end.playbackStart + end.playbackDuration) - 50;
    return { startTick, endTick };
}

Deno.test("loop ticks map back to the selected beats and bars", () => {
    const { score, tickCache, beats, tracks } = load();
    assertEquals(score.masterBars.length, 6);
    assertEquals(score.masterBars[1].isRepeatStart, true);

    const cases: [number, number, number, number][] = [
        // [startBar, startBeat, endBar, endBeat]
        [0, 0, 0, 3], // a single whole bar
        [0, 1, 0, 2], // part of a bar
        [0, 2, 4, 1], // across the repeat
        [3, 0, 5, 3], // after the repeat (ticks shifted by the repeated bars)
        [1, 0, 2, 3], // the repeated bars themselves
    ];

    for (const [sb, sbeat, eb, ebeat] of cases) {
        const start = beats[sb][sbeat];
        const end = beats[eb][ebeat];
        const range = rangeFromSelection(tickCache, start, end);
        const label = `bars ${sb}:${sbeat}-${eb}:${ebeat} (${range.startTick}-${range.endTick})`;

        const found = findLoopBeats(tickCache, tracks, range);
        assertExists(found, label);
        assertEquals(found!.startBeat, start, label + " start beat");
        assertEquals(found!.endBeat, end, label + " end beat");

        assertEquals(findLoopBars(tickCache, tracks, range), { startBar: sb, endBar: eb }, label + " bars");
    }
});

Deno.test("loop ticks outside the score find nothing", () => {
    const { tickCache, tracks } = load();
    assertEquals(findLoopBeats(tickCache, tracks, { startTick: 10_000_000, endTick: 10_000_960 }), null);
    assertEquals(findLoopBars(tickCache, tracks, { startTick: 10_000_000, endTick: 10_000_960 }), null);
});
