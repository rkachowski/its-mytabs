<script>
import { defineComponent } from "vue";
import { loadFocusMixSettings, saveFocusMixSettings } from "../focus-mix.ts";

/**
 * "Focus" toggle + backing level slider for the track list.
 * Settings are stored app-wide per device (localStorage), emitted on change.
 */
export default defineComponent({
    emits: ["change"],
    data() {
        const settings = loadFocusMixSettings();
        return {
            enabled: settings.enabled,
            backingPercent: Math.round(settings.backingLevel * 100),
        };
    },
    watch: {
        backingPercent() {
            this.save();
        },
    },
    methods: {
        toggle() {
            this.enabled = !this.enabled;
            this.save();
        },
        save() {
            const settings = {
                enabled: this.enabled,
                backingLevel: Number(this.backingPercent) / 100,
            };
            saveFocusMixSettings(settings);
            this.$emit("change", settings);
        },
    },
});
</script>

<template>
    <div class="focus-mix">
        <button
            type="button"
            class="btn btn-sm btn-secondary"
            :class="{ active: enabled }"
            :title='$t("Play the selected track at full volume and the other tracks quieter")'
            @click="toggle()"
        >
            {{ $t("Focus") }}
        </button>
        <label class="backing" v-if="enabled" :title='$t("Volume of the other tracks")'>
            {{ $t("Others") }}
            <input type="range" min="0" max="100" step="5" v-model.number="backingPercent" />
            <span class="value">{{ backingPercent }}%</span>
        </label>
    </div>
</template>

<style scoped lang="scss">
.focus-mix {
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: start;

    .backing {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: 0;
        font-size: 14px;
    }

    input[type="range"] {
        width: 120px;
    }

    .value {
        min-width: 3em;
    }
}
</style>
