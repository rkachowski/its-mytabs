<script>
import { defineComponent } from "vue";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { formatSemitones, MAX_TUNING_OFFSET, normalizeTuningOffset } from "../tuning.ts";

/**
 * Toolbar control for the playback pitch offset (synth only).
 * - "Play in standard tuning" toggle, shown when the tuning is a shifted standard/drop tuning
 * - Free semitone offset select
 */
export default defineComponent({
    components: { FontAwesomeIcon },
    props: {
        // Offset in semitones (v-model)
        modelValue: {
            type: Number,
            default: 0,
        },
        // Result of detectTuningShift() for the displayed track, or null
        detected: {
            type: Object,
            default: null,
        },
        // True when the audio source is not the synthesizer
        disabled: {
            type: Boolean,
            default: false,
        },
    },
    emits: ["update:modelValue"],
    computed: {
        // Offset needed to sound like the unshifted tuning, e.g. +1 for E♭ Standard; 0 if none
        standardOffset() {
            return this.detected ? -this.detected.shift : 0;
        },
        offsets() {
            const list = [];
            for (let i = -MAX_TUNING_OFFSET; i <= MAX_TUNING_OFFSET; i++) {
                list.push(i);
            }
            return list;
        },
        disabledTitle() {
            return this.disabled ? this.$t("Pitch shift only works with the Synth audio source") : "";
        },
    },
    methods: {
        formatSemitones,
        set(value) {
            this.$emit("update:modelValue", normalizeTuningOffset(value));
        },
        toggleStandard() {
            this.set(this.modelValue === this.standardOffset ? 0 : this.standardOffset);
        },
    },
});
</script>

<template>
    <div class="tuning-offset" :title="disabledTitle">
        <button
            v-if="standardOffset !== 0"
            class="btn btn-secondary"
            :class="{ active: modelValue === standardOffset, disabled }"
            @click="toggleStandard"
        >
            <font-awesome-icon :icon='["fas", "check"]' v-if="modelValue === standardOffset" />
            {{ $t("Play in standard tuning ({offset})", { offset: formatSemitones(standardOffset) }) }}
        </button>

        <div class="pitch" :class="{ disabled }">
            {{ $t("Pitch") }}:
            <select class="form-select" :value="modelValue" :disabled="disabled" @change="set($event.target.value)">
                <option v-for="offset in offsets" :key="offset" :value="offset">{{ formatSemitones(offset) }}</option>
            </select>
        </div>
    </div>
</template>

<style scoped lang="scss">
.tuning-offset {
    display: flex;
    align-items: center;
    column-gap: 10px;

    .btn {
        height: 44px;
        white-space: nowrap;
    }

    .pitch {
        display: flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;

        &.disabled {
            opacity: 0.5;
        }

        select {
            min-width: 80px;
            border: 0;
        }
    }
}
</style>
