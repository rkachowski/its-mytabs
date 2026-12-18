<script>
import { defineComponent } from "vue";
import { formatSemitones, shiftedTuningName } from "../tuning.ts";

/**
 * Shows the tuning of the displayed track, as heard during playback.
 * E.g. "E Standard (shifted from E♭ Standard)" when E♭ Standard is played +1.
 * Hidden for plain standard tunings without an offset and for undetected tunings without an offset.
 */
export default defineComponent({
    props: {
        // Result of detectTuningShift() for the displayed track, or null
        detected: {
            type: Object,
            default: null,
        },
        // Playback offset in semitones that is in effect (0 when not using the synth)
        offset: {
            type: Number,
            default: 0,
        },
    },
    computed: {
        label() {
            if (this.offset === 0) {
                return this.detected && this.detected.shift !== 0 ? this.detected.name : "";
            }
            if (this.detected) {
                return this.$t("{target} (shifted from {original})", {
                    target: shiftedTuningName(this.detected, this.offset),
                    original: this.detected.name,
                });
            }
            return this.$t("Playback shifted {offset} semitones", { offset: formatSemitones(this.offset) });
        },
    },
});
</script>

<template>
    <div class="badge bg-secondary" v-if="label">{{ label }}</div>
</template>
