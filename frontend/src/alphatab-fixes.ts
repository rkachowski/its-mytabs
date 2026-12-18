// Runtime fixes for alphaTab bugs that are not fixed upstream yet. They patch
// MidiFileGenerator, which runs on the main thread (AlphaTabApiBase
// .loadMidiForScore), so patching the module the page imports is enough.
// Each fix checks that the private method it wraps still exists, so an
// alphaTab upgrade that changes it fails loudly in test/alphatab-fixes_test.ts
// instead of silently doing nothing.

const PITCH_WHEEL_CENTRE = 8192;
const PATCHED = Symbol.for("its-mytabs.alphatab-fixes");

/**
 * Whammy bar pitch leak (alphaTab <= 1.10): whammy moves are played as
 * channel-wide pitch bends on the track's secondary channel, and the channel
 * is never returned to centre once the whammy ends. String bends, slides and
 * vibrato also play on that channel, so every later one sounds transposed by
 * wherever the last whammy finished (+8 semitones in Rocket Queen after its
 * bar 83 slide solo). Fix: when a whammy beat is not continued by the next
 * beat, centre the channel at the end of the whammy note.
 */
// deno-lint-ignore no-explicit-any
function fixWhammyPitchLeak(generatorProto: any): void {
    const original = generatorProto._generateWhammy;
    if (typeof original !== "function") {
        throw new Error("alphaTab MidiFileGenerator._generateWhammy not found: re-check the whammy pitch leak fix");
    }
    generatorProto._generateWhammy = function (
        // deno-lint-ignore no-explicit-any
        beat: any,
        noteStart: number,
        noteDuration: { noteOnly: number },
        channel: number,
        tempoOnBeatStart: number,
    ) {
        original.call(this, beat, noteStart, noteDuration, channel, tempoOnBeatStart);
        if (beat.nextBeat?.hasWhammyBar) {
            return; // the next beat continues or replaces the whammy and sets the pitch itself
        }
        const trackIndex = beat.voice.bar.staff.track.index;
        this._handler.addBend(trackIndex, noteStart + noteDuration.noteOnly, channel, PITCH_WHEEL_CENTRE);
    };
}

// deno-lint-ignore no-explicit-any
export function applyAlphaTabFixes(alphaTab: any): void {
    const generatorProto = alphaTab.midi.MidiFileGenerator.prototype;
    if (generatorProto[PATCHED]) {
        return;
    }
    fixWhammyPitchLeak(generatorProto);
    generatorProto[PATCHED] = true;
}
