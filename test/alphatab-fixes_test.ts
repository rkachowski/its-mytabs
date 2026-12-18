// Regression test for the whammy-bar pitch leak: alphaTab plays whammy moves as
// channel-wide pitch bends and never returns the channel to centre afterwards,
// so every later note on that channel (bends use the same channel) sounds
// transposed by however far the last whammy moved.
import "./_alphatab-node-env.ts";
import * as alphaTab from "@coderline/alphatab";
import { applyAlphaTabFixes } from "../frontend/src/alphatab-fixes.ts";

const PITCH_WHEEL_CENTRE = 8192;

function assertEquals(actual: unknown, expected: unknown, message: string) {
    if (actual !== expected) {
        throw new Error(`${message}: expected ${expected}, got ${actual}`);
    }
}

// Generates the MIDI the player would get and returns the channel pitch wheel
// value in effect when each note starts, keyed by "channel:key@tick".
function pitchWheelAtNoteOns(tex: string): { channel: number; key: number; tick: number; wheel: number }[] {
    const settings = new alphaTab.Settings();
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
    const midi = new alphaTab.midi.MidiFile();
    const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midi);
    new alphaTab.midi.MidiFileGenerator(score, settings, handler).generate();

    const wheel = new Map<number, number>();
    const result = [];
    // deno-lint-ignore no-explicit-any
    for (const e of midi.events as any[]) {
        if (e instanceof alphaTab.midi.PitchBendEvent) {
            wheel.set(e.channel, e.value);
        } else if (e instanceof alphaTab.midi.NoteOnEvent) {
            result.push({
                channel: e.channel,
                key: e.noteKey,
                tick: e.tick,
                wheel: wheel.get(e.channel) ?? PITCH_WHEEL_CENTRE,
            });
        }
    }
    return result;
}

// Beat 1: whammy rising to +8 semitones. Beat 2: a whole-step string bend
// (goes to the same "secondary" channel as the whammy). Beat 3: a plain note.
const WHAMMY_THEN_BEND = "\\tempo 120\n3.3.4 {tb (0 16)} 5.3{b (0 4)}.4 3.3.4 r.4";

Deno.test("unpatched alphaTab leaks the whammy bend into later notes (documents the bug)", () => {
    const notes = pitchWheelAtNoteOns(WHAMMY_THEN_BEND);
    if (!notes.slice(1).some((n) => n.wheel !== PITCH_WHEEL_CENTRE)) {
        throw new Error("alphaTab no longer leaks whammy bends; applyAlphaTabFixes may be obsolete");
    }
});

Deno.test("after the fix, notes following a whammy start at normal pitch", () => {
    applyAlphaTabFixes(alphaTab);
    const notes = pitchWheelAtNoteOns(WHAMMY_THEN_BEND);
    assertEquals(notes.length, 3, "note count");
    for (const n of notes.slice(1)) {
        assertEquals(n.wheel, PITCH_WHEEL_CENTRE, `channel pitch wheel at note ${n.key} (tick ${n.tick})`);
    }
});

Deno.test("a whammy continued onto the next beat is not interrupted", () => {
    applyAlphaTabFixes(alphaTab);
    // dive held across two beats: second beat continues from 16 down to 8
    const settings = new alphaTab.Settings();
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex("\\tempo 120\n3.3.4 {tb (0 16)} 3.3.4 {tb (16 8)} 3.3.4 r.4", settings);
    const midi = new alphaTab.midi.MidiFile();
    new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(midi)).generate();
    const secondBeatStart = score.tracks[0].staves[0].bars[0].voices[0].beats[1].absolutePlaybackStart;
    // deno-lint-ignore no-explicit-any
    const centredBetween = (midi.events as any[]).some((e) =>
        e instanceof alphaTab.midi.PitchBendEvent && e.value === PITCH_WHEEL_CENTRE &&
        e.tick > secondBeatStart - 5 && e.tick <= secondBeatStart
    );
    assertEquals(centredBetween, false, "pitch reset to centre between continued whammy beats");
});
