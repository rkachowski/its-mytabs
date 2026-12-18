/**
 * Detects tunings that are a standard (or drop) tuning shifted uniformly up or
 * down, e.g. "E♭ Standard" = every string of E Standard one semitone lower.
 *
 * Tunings are MIDI note numbers, highest string first (alphaTab's order for
 * `staff.stringTuning.tunings` / `staff.tuning`).
 *
 * Pure module (no alphaTab import) so it can be unit tested with Deno.
 */

/** Note names used for tuning labels. */
const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

/** Largest offset the player supports, in semitones. */
export const MAX_TUNING_OFFSET = 12;

/** Shifts (in semitones, relative to the reference) that are recognised as a "shifted standard" tuning. */
const MIN_SHIFT = -6;
const MAX_SHIFT = 2;

interface ReferenceTuning {
    /** MIDI notes, highest string first */
    tunings: number[];
    isDrop: boolean;
}

/**
 * Reference tunings. Only the interval pattern matters for detection (a whole
 * octave difference is ignored), so a 6-string guitar and a 6-string bass are
 * told apart by their intervals (guitar has a major third between G and B).
 */
export const REFERENCE_TUNINGS: ReferenceTuning[] = [
    // Guitar
    { tunings: [64, 59, 55, 50, 45, 40], isDrop: false }, // E Standard
    { tunings: [64, 59, 55, 50, 45, 38], isDrop: true }, // Drop D
    { tunings: [64, 59, 55, 50, 45, 40, 35], isDrop: false }, // 7-string B Standard
    { tunings: [64, 59, 55, 50, 45, 40, 33], isDrop: true }, // 7-string Drop A
    { tunings: [64, 59, 55, 50, 45, 40, 35, 30], isDrop: false }, // 8-string F♯ Standard
    { tunings: [64, 59, 55, 50, 45, 40, 35, 28], isDrop: true }, // 8-string Drop E
    // Bass
    { tunings: [43, 38, 33, 28], isDrop: false }, // 4-string E Standard
    { tunings: [43, 38, 33, 26], isDrop: true }, // 4-string Drop D
    { tunings: [43, 38, 33, 28, 23], isDrop: false }, // 5-string B Standard
    { tunings: [43, 38, 33, 28, 21], isDrop: true }, // 5-string Drop A
    { tunings: [48, 43, 38, 33, 28, 23], isDrop: false }, // 6-string B Standard
];

export interface TuningShift {
    /** MIDI notes of the matching unshifted tuning, highest string first */
    reference: number[];
    isDrop: boolean;
    /** Semitones the actual tuning is away from the reference, e.g. -1 for E♭ Standard */
    shift: number;
    /** Name of the actual tuning, e.g. "E♭ Standard", "Drop C♯" */
    name: string;
    /** Name of the unshifted tuning, e.g. "E Standard", "Drop D" */
    standardName: string;
}

/** Name of a MIDI note without octave, e.g. 63 -> "E♭". */
export function noteName(midi: number): string {
    return NOTE_NAMES[((midi % 12) + 12) % 12];
}

/** Name of a (shifted) standard or drop tuning by its lowest string, e.g. "D Standard", "Drop C♯". */
export function tuningName(lowestString: number, isDrop: boolean): string {
    const note = noteName(lowestString);
    return isDrop ? `Drop ${note}` : `${note} Standard`;
}

/** Reduce a semitone difference to the range -6..+5, ignoring whole octaves. */
function reduceOctave(diff: number): number {
    let r = ((diff % 12) + 12) % 12;
    if (r > 5) {
        r -= 12;
    }
    return r;
}

/**
 * Detect whether the tuning is a standard/drop tuning shifted uniformly.
 * Returns null for any other tuning (open tunings, DADGAD, unknown string count, ...).
 * A result with `shift === 0` means the tuning already is standard / drop.
 */
export function detectTuningShift(tunings: readonly number[] | null | undefined): TuningShift | null {
    if (!tunings || tunings.length === 0) {
        return null;
    }

    for (const ref of REFERENCE_TUNINGS) {
        if (ref.tunings.length !== tunings.length) {
            continue;
        }

        const diff: number = tunings[0] - ref.tunings[0];
        if (!tunings.every((t, i) => t - ref.tunings[i] === diff)) {
            continue;
        }

        const shift = reduceOctave(diff);
        if (shift < MIN_SHIFT || shift > MAX_SHIFT) {
            continue;
        }

        const lowest = tunings[tunings.length - 1];
        return {
            reference: [...ref.tunings],
            isDrop: ref.isDrop,
            shift,
            name: tuningName(lowest, ref.isDrop),
            standardName: tuningName(lowest - shift, ref.isDrop),
        };
    }

    return null;
}

/** Clamp/round a user supplied semitone offset to the supported range. Invalid input becomes 0. */
export function normalizeTuningOffset(value: unknown): number {
    const n = typeof value === "number" ? value : parseInt(String(value), 10);
    if (!Number.isFinite(n)) {
        return 0;
    }
    return Math.max(-MAX_TUNING_OFFSET, Math.min(MAX_TUNING_OFFSET, Math.round(n)));
}

/** "+1", "-2", "0" */
export function formatSemitones(offset: number): string {
    return offset > 0 ? `+${offset}` : `${offset}`;
}

/**
 * Name of the tuning the playback sounds like with the given offset applied,
 * e.g. E♭ Standard + 1 -> "E Standard". Null if the tuning was not detected.
 */
export function shiftedTuningName(detected: TuningShift | null, offset: number): string | null {
    if (!detected) {
        return null;
    }
    const lowestReference = detected.reference[detected.reference.length - 1];
    return tuningName(lowestReference + detected.shift + offset, detected.isDrop);
}
