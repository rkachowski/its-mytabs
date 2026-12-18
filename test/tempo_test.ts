// Tests for the tempo control logic: clamping, 2D drag, keyboard stepping and
// the BPM shown next to the playback speed.
import "./_alphatab-node-env.ts";
import * as alphaTab from "@coderline/alphatab";
import { clampSpeed, DEFAULT_SPEED, formatTempo, MAX_SPEED, MIN_SPEED, scaledBpm, speedFromDrag, speedFromKey, tempoAtTick } from "../frontend/src/tempo.ts";

function assertEquals(actual: unknown, expected: unknown, message = "") {
    if (actual !== expected) {
        throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}

Deno.test("clampSpeed rounds and clamps to 25-150", () => {
    assertEquals(clampSpeed(100), 100, "in range");
    assertEquals(clampSpeed(99.6), 100, "rounds");
    assertEquals(clampSpeed(10), MIN_SPEED, "below min");
    assertEquals(clampSpeed(1000), MAX_SPEED, "above max");
    assertEquals(clampSpeed("80"), 80, "numeric string (old persisted / v-model value)");
    assertEquals(clampSpeed(NaN), DEFAULT_SPEED, "NaN");
    assertEquals(clampSpeed(""), DEFAULT_SPEED, "empty string");
    assertEquals(clampSpeed(undefined), DEFAULT_SPEED, "undefined");
    assertEquals(clampSpeed(null), DEFAULT_SPEED, "null");
});

Deno.test("dragging right or up increases, left or down decreases", () => {
    assertEquals(speedFromDrag(100, 20, 0), 110, "right");
    assertEquals(speedFromDrag(100, 0, -20), 110, "up");
    assertEquals(speedFromDrag(100, -20, 0), 90, "left");
    assertEquals(speedFromDrag(100, 0, 20), 90, "down");
});

Deno.test("diagonal drags combine both axes", () => {
    assertEquals(speedFromDrag(100, 20, -20), 120, "up-right counts fully");
    assertEquals(speedFromDrag(100, -20, 20), 80, "down-left counts fully");
    assertEquals(speedFromDrag(100, 20, 20), 100, "down-right cancels out");
});

Deno.test("drag result is clamped and uses the given sensitivity", () => {
    assertEquals(speedFromDrag(100, 10000, 0), MAX_SPEED, "max");
    assertEquals(speedFromDrag(100, 0, 10000), MIN_SPEED, "min");
    assertEquals(speedFromDrag(100, 10, 0, 1), 110, "1%/px");
    assertEquals(speedFromDrag(100, 1, 0), 101, "half a percent rounds up");
});

Deno.test("keyboard: arrows step 1, page keys step 5, home/end jump to limits", () => {
    assertEquals(speedFromKey(100, "ArrowUp"), 101, "ArrowUp");
    assertEquals(speedFromKey(100, "ArrowRight"), 101, "ArrowRight");
    assertEquals(speedFromKey(100, "ArrowDown"), 99, "ArrowDown");
    assertEquals(speedFromKey(100, "ArrowLeft"), 99, "ArrowLeft");
    assertEquals(speedFromKey(100, "PageUp"), 105, "PageUp");
    assertEquals(speedFromKey(100, "PageDown"), 95, "PageDown");
    assertEquals(speedFromKey(100, "Home"), MIN_SPEED, "Home");
    assertEquals(speedFromKey(100, "End"), MAX_SPEED, "End");
    assertEquals(speedFromKey(150, "PageUp"), MAX_SPEED, "clamped at max");
    assertEquals(speedFromKey(27, "PageDown"), MIN_SPEED, "clamped at min");
    assertEquals(speedFromKey(100, "KeyA"), null, "unhandled key");
});

Deno.test("formatTempo shows scaled BPM and percent", () => {
    assertEquals(scaledBpm(120, 75), 90, "scaled");
    assertEquals(formatTempo(75, 120), "90 BPM · 75%", "label");
    assertEquals(formatTempo(100, 133), "133 BPM · 100%", "label at 100%");
    assertEquals(formatTempo(33, 100), "33 BPM · 33%", "rounded");
    assertEquals(formatTempo(80, null), "80%", "no tempo known");
    assertEquals(formatTempo(80, 0), "80%", "invalid tempo");
});

Deno.test("tempoAtTick falls back to the score tempo or 120", () => {
    assertEquals(tempoAtTick(null, 0), 120, "no score");
    assertEquals(tempoAtTick({ tempo: 90, masterBars: [] }, 0), 90, "score tempo");
    assertEquals(tempoAtTick({ masterBars: [{ start: 0, tempoAutomations: [] }] }, 0), 120, "nothing at all");
});

Deno.test("tempoAtTick carries a tempo change through later bars and honours the position inside a bar", () => {
    const score = {
        tempo: 100,
        masterBars: [
            { start: 0, tempoAutomations: [{ value: 100, ratioPosition: 0 }], calculateDuration: () => 3840 },
            { start: 3840, tempoAutomations: [{ value: 140, ratioPosition: 0.5 }], calculateDuration: () => 3840 },
            { start: 7680, tempoAutomations: [], calculateDuration: () => 3840 },
        ],
    };
    assertEquals(tempoAtTick(score, 0), 100, "bar 1");
    assertEquals(tempoAtTick(score, 3840), 100, "start of bar 2, before the mid-bar change");
    assertEquals(tempoAtTick(score, 5760), 140, "at the mid-bar change");
    assertEquals(tempoAtTick(score, 9000), 140, "bar 3 has no automation, keeps 140");
});

Deno.test("tempoAtTick works on a real alphaTab score with a tempo change", () => {
    const tex = "\\tempo 90\n3.3.4 3.3.4 3.3.4 3.3.4 | 3.3.4 3.3.4 3.3.4 3.3.4 | \\tempo 150 3.3.4 3.3.4 3.3.4 3.3.4 | 3.3.4 3.3.4 3.3.4 3.3.4";
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings());
    const bars = score.masterBars;
    assertEquals(bars.length, 4, "bar count");
    assertEquals(tempoAtTick(score, bars[0].start), 90, "bar 1");
    assertEquals(tempoAtTick(score, bars[1].start + 10), 90, "bar 2 (no automation of its own)");
    assertEquals(tempoAtTick(score, bars[2].start), 150, "bar 3 tempo change");
    assertEquals(tempoAtTick(score, bars[3].start + 10), 150, "bar 4 keeps the new tempo");
});
