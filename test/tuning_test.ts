import { detectTuningShift, formatSemitones, normalizeTuningOffset, shiftedTuningName } from "../frontend/src/tuning.ts";

function assertEquals(actual: unknown, expected: unknown, message: string) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}

function check(tunings: number[], expected: { shift: number; name: string; standardName: string } | null, message: string) {
    const r = detectTuningShift(tunings);
    assertEquals(r && { shift: r.shift, name: r.name, standardName: r.standardName }, expected, message);
}

Deno.test("guitar standard tuning is detected with no shift", () => {
    check([64, 59, 55, 50, 45, 40], { shift: 0, name: "E Standard", standardName: "E Standard" }, "E standard");
});

Deno.test("guitar E♭ standard is standard shifted down 1", () => {
    check([63, 58, 54, 49, 44, 39], { shift: -1, name: "E♭ Standard", standardName: "E Standard" }, "Eb standard");
});

Deno.test("guitar D and C standard", () => {
    check([62, 57, 53, 48, 43, 38], { shift: -2, name: "D Standard", standardName: "E Standard" }, "D standard");
    check([60, 55, 51, 46, 41, 36], { shift: -4, name: "C Standard", standardName: "E Standard" }, "C standard");
});

Deno.test("guitar F standard is shifted up 1", () => {
    check([65, 60, 56, 51, 46, 41], { shift: 1, name: "F Standard", standardName: "E Standard" }, "F standard");
});

Deno.test("drop tunings", () => {
    check([64, 59, 55, 50, 45, 38], { shift: 0, name: "Drop D", standardName: "Drop D" }, "drop D");
    check([63, 58, 54, 49, 44, 37], { shift: -1, name: "Drop C♯", standardName: "Drop D" }, "drop C#");
    check([62, 57, 53, 48, 43, 36], { shift: -2, name: "Drop C", standardName: "Drop D" }, "drop C");
});

Deno.test("7 and 8 string guitars", () => {
    check([64, 59, 55, 50, 45, 40, 35], { shift: 0, name: "B Standard", standardName: "B Standard" }, "7-string standard");
    check([63, 58, 54, 49, 44, 39, 34], { shift: -1, name: "B♭ Standard", standardName: "B Standard" }, "7-string Bb");
    check([62, 57, 53, 48, 43, 38, 31], { shift: -2, name: "Drop G", standardName: "Drop A" }, "7-string drop G");
    check([63, 58, 54, 49, 44, 39, 34, 29], { shift: -1, name: "F Standard", standardName: "F♯ Standard" }, "8-string F");
});

Deno.test("bass tunings", () => {
    check([43, 38, 33, 28], { shift: 0, name: "E Standard", standardName: "E Standard" }, "bass standard");
    check([42, 37, 32, 27], { shift: -1, name: "E♭ Standard", standardName: "E Standard" }, "bass Eb");
    check([43, 38, 33, 26], { shift: 0, name: "Drop D", standardName: "Drop D" }, "bass drop D");
    check([42, 37, 32, 25], { shift: -1, name: "Drop C♯", standardName: "Drop D" }, "bass drop C#");
    check([42, 37, 32, 27, 22], { shift: -1, name: "B♭ Standard", standardName: "B Standard" }, "5-string Bb");
    check([47, 42, 37, 32, 27, 22], { shift: -1, name: "B♭ Standard", standardName: "B Standard" }, "6-string bass Bb");
    // Some files store bass an octave higher; the octave is ignored
    check([54, 49, 44, 39], { shift: -1, name: "E♭ Standard", standardName: "E Standard" }, "bass Eb, octave up");
});

Deno.test("other tunings are not detected", () => {
    check([62, 57, 55, 50, 45, 38], null, "DADGAD");
    check([62, 59, 55, 50, 43, 38], null, "open G");
    check([64, 57, 50, 43], null, "mandolin");
    check([48, 43, 38, 33, 28], null, "5-string bass with high C (not a shifted B standard)");
    check([], null, "no strings");
    assertEquals(detectTuningShift(null), null, "null");
});

Deno.test("shiftedTuningName gives the tuning playback sounds like", () => {
    const eb = detectTuningShift([63, 58, 54, 49, 44, 39]);
    assertEquals(shiftedTuningName(eb, 1), "E Standard", "Eb +1");
    assertEquals(shiftedTuningName(eb, 0), "E♭ Standard", "Eb +0");
    assertEquals(shiftedTuningName(detectTuningShift([63, 58, 54, 49, 44, 37]), 1), "Drop D", "drop C# +1");
    assertEquals(shiftedTuningName(null, 1), null, "undetected");
});

Deno.test("normalizeTuningOffset and formatSemitones", () => {
    assertEquals(normalizeTuningOffset(3), 3, "3");
    assertEquals(normalizeTuningOffset("-2"), -2, "string");
    assertEquals(normalizeTuningOffset(99), 12, "clamp up");
    assertEquals(normalizeTuningOffset(-99), -12, "clamp down");
    assertEquals(normalizeTuningOffset("abc"), 0, "garbage");
    assertEquals(normalizeTuningOffset(null), 0, "null");
    assertEquals(formatSemitones(1), "+1", "+1");
    assertEquals(formatSemitones(-2), "-2", "-2");
    assertEquals(formatSemitones(0), "0", "0");
});

Deno.test("alphaTab exposes tunings highest string first, as detectTuningShift expects", async () => {
    await import("./_alphatab-node-env.ts");
    const alphaTab = await import("@coderline/alphatab");
    const tex = '\\track "Guitar" \\staff {tabs} \\tuning (eb4 bb3 gb3 db3 ab2 eb2) . 0.6 1.6 |';
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings());
    const tuning = score.tracks[0].staves[0].tuning;
    assertEquals(tuning, [63, 58, 54, 49, 44, 39], "alphaTab tuning");
    assertEquals(detectTuningShift(tuning)?.shift, -1, "detected shift");
});
