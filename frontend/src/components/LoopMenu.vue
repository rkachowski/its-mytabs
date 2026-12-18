<script>
import { defineComponent, toRaw } from "vue";
import { BDropdown, BDropdownDivider } from "bootstrap-vue-next";
import { baseURL, checkFetch, generalError, successMessage } from "../app.ts";
import { findLoopBars, findLoopBeats } from "../loops.ts";

/**
 * Toolbar loop control: the loop on/off toggle plus a dropdown of the tab's
 * saved, named loops (stored on the server in the tab's config.json).
 *
 * A loop is an alphaTab playback range in MIDI ticks. Choosing a saved loop
 * sets api.playbackRange + the selection highlight and turns looping on. The
 * saved loop is "active" while the current playback range matches it exactly,
 * so an unsaved one-off selection keeps working as before.
 */
export default defineComponent({
    components: { BDropdown, BDropdownDivider },
    props: {
        tabId: {
            type: [String, Number],
            required: true,
        },
        // alphaTab API (may be undefined while loading)
        api: {
            type: Object,
            default: null,
        },
        ready: {
            type: Boolean,
            default: false,
        },
        // Current api.playbackRange ({ startTick, endTick } or null)
        playbackRange: {
            type: Object,
            default: null,
        },
        isLooping: {
            type: Boolean,
            default: false,
        },
        isLoggedIn: {
            type: Boolean,
            default: false,
        },
    },
    emits: ["update:isLooping"],
    data() {
        return {
            loops: [],
        };
    },
    computed: {
        sortedLoops() {
            return [...this.loops].sort((a, b) => a.startTick - b.startTick || a.endTick - b.endTick);
        },
        activeLoop() {
            const range = this.playbackRange;
            if (!range) {
                return null;
            }
            return this.sortedLoops.find((l) => l.startTick === range.startTick && l.endTick === range.endTick) ?? null;
        },
        canSave() {
            return this.isLoggedIn && this.ready && !!this.playbackRange && !this.activeLoop;
        },
    },
    watch: {
        tabId: {
            immediate: true,
            handler() {
                this.fetchLoops();
            },
        },
    },
    methods: {
        loopsURL(loopID) {
            let url = baseURL + `/api/tab/${this.tabId}/loops`;
            if (loopID) {
                url += `/${encodeURIComponent(loopID)}`;
            }
            return url;
        },

        async fetchLoops() {
            if (this.tabId === -1 || this.tabId === undefined || this.tabId === null) {
                return;
            }
            try {
                const res = await fetch(this.loopsURL(), { credentials: "include" });
                await checkFetch(res);
                const data = await res.json();
                this.loops = data.loops ?? [];
            } catch (e) {
                // Tab.vue already handles "not logged in" / missing tabs
                console.error("Failed to load saved loops", e);
                this.loops = [];
            }
        },

        async send(method, url, body) {
            const res = await fetch(url, {
                method,
                credentials: "include",
                headers: body === undefined ? undefined : { "Content-Type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            await checkFetch(res);
            return await res.json();
        },

        rawAPI() {
            return this.api ? toRaw(this.api) : null;
        },

        /** Tick lookup + indexes of the currently rendered track(s) */
        tickLookup() {
            const api = this.rawAPI();
            if (!api?.tickCache || !api.tracks) {
                return null;
            }
            return { tickCache: api.tickCache, trackIndexes: new Set(api.tracks.map((t) => t.index)) };
        },

        barLabel(loop) {
            if (loop.startBar === undefined || loop.endBar === undefined) {
                return "";
            }
            if (loop.startBar === loop.endBar) {
                return this.$t("loops.bar", { start: loop.startBar + 1 });
            }
            return this.$t("loops.bars", { start: loop.startBar + 1, end: loop.endBar + 1 });
        },

        toggle() {
            this.$emit("update:isLooping", !this.isLooping);
        },

        applyLoop(loop) {
            const api = this.rawAPI();
            if (!api || !this.ready) {
                return;
            }

            const lookup = this.tickLookup();
            const beats = lookup && findLoopBeats(lookup.tickCache, lookup.trackIndexes, loop);
            if (!beats) {
                generalError(new Error(this.$t("loops.notFoundInScore")));
                return;
            }

            // Highlight first: the selection handles (selection.ts) lock onto
            // the highlighted beats. Then set the exact saved range; going
            // through applyPlaybackRangeFromHighlight() could shift the ticks.
            api.highlightPlaybackRange(beats.startBeat, beats.endBeat);
            api.playbackRange = { startTick: loop.startTick, endTick: loop.endTick };
            api.tickPosition = loop.startTick;

            if (!this.isLooping) {
                this.$emit("update:isLooping", true);
            }
        },

        async saveSelection() {
            const range = this.rawAPI()?.playbackRange;
            if (!range) {
                return;
            }
            const startTick = range.startTick;
            const endTick = range.endTick;
            const lookup = this.tickLookup();
            const bars = lookup ? findLoopBars(lookup.tickCache, lookup.trackIndexes, { startTick, endTick }) : null;
            const startBar = bars?.startBar;
            const endBar = bars?.endBar;
            const defaultName = bars ? this.barLabel(bars) : this.$t("loops.savedLoops");

            const name = window.prompt(this.$t("loops.namePrompt"), defaultName);
            if (name === null || !name.trim()) {
                return;
            }

            try {
                const data = await this.send("POST", this.loopsURL(), {
                    name: name.trim(),
                    startTick,
                    endTick,
                    startBar,
                    endBar,
                });
                this.loops.push(data.loop);
                successMessage(this.$t("loops.saved"));
            } catch (e) {
                generalError(e);
            }
        },

        async renameLoop(loop) {
            const name = window.prompt(this.$t("loops.renamePrompt"), loop.name);
            if (name === null || !name.trim() || name.trim() === loop.name) {
                return;
            }
            try {
                const data = await this.send("POST", this.loopsURL(loop.id), { name: name.trim() });
                const index = this.loops.findIndex((l) => l.id === loop.id);
                if (index >= 0) {
                    this.loops[index] = data.loop;
                }
            } catch (e) {
                generalError(e);
            }
        },

        async deleteLoop(loop) {
            if (!window.confirm(this.$t("loops.deleteConfirm", { name: loop.name }))) {
                return;
            }
            try {
                await this.send("DELETE", this.loopsURL(loop.id));
                this.loops = this.loops.filter((l) => l.id !== loop.id);
            } catch (e) {
                generalError(e);
            }
        },
    },
});
</script>

<template>
    <div class="loop-menu btn-group">
        <button class="btn btn-secondary" @click="toggle()" :class="{ active: isLooping }">
            <font-awesome-icon :icon='["fas", "check"]' v-if="isLooping" />
            {{ $t("loops.loop") }}
        </button>

        <BDropdown
            variant="secondary"
            placement="top-end"
            teleport-to="body"
            menu-class="loop-menu-dropdown"
            toggle-class="loop-menu-toggle"
            :class="{ 'has-active': !!activeLoop }"
        >
            <template #button-content>
                <span class="loop-menu-label">{{ activeLoop ? activeLoop.name : $t("loops.savedLoops") }}</span>
            </template>

            <li v-if="sortedLoops.length === 0">
                <span class="dropdown-item-text text-muted">{{ $t("loops.noSavedLoops") }}</span>
            </li>

            <li v-for="loop in sortedLoops" :key="loop.id">
                <div class="dropdown-item loop-item" :class="{ active: activeLoop && activeLoop.id === loop.id }" role="button" @click="applyLoop(loop)">
                    <span class="loop-check">
                        <font-awesome-icon :icon='["fas", "check"]' v-if="activeLoop && activeLoop.id === loop.id" />
                    </span>
                    <span class="loop-name">{{ loop.name }}</span>
                    <span class="loop-bars">{{ barLabel(loop) }}</span>
                    <template v-if="isLoggedIn">
                        <span class="loop-action" role="button" :title='$t("loops.rename")' @click.stop="renameLoop(loop)">
                            <font-awesome-icon :icon='["fas", "pen"]' />
                        </span>
                        <span class="loop-action" role="button" :title='$t("loops.delete")' @click.stop="deleteLoop(loop)">
                            <font-awesome-icon :icon='["fas", "trash"]' />
                        </span>
                    </template>
                </div>
            </li>

            <template v-if="isLoggedIn">
                <BDropdownDivider />
                <li>
                    <button class="dropdown-item" type="button" :disabled="!canSave" @click="saveSelection()">
                        <font-awesome-icon :icon='["fas", "plus"]' class="me-1" />
                        {{ $t("loops.saveSelection") }}
                    </button>
                </li>
                <li v-if="!playbackRange">
                    <span class="dropdown-item-text text-muted small">{{ $t("loops.selectHint") }}</span>
                </li>
            </template>
        </BDropdown>
    </div>
</template>

<style scoped lang="scss">
.loop-menu {
    flex-shrink: 0;

    .btn,
    :deep(.btn) {
        height: 44px;
        white-space: nowrap;
    }

    .loop-menu-label {
        display: inline-block;
        max-width: 160px;
        overflow: hidden;
        text-overflow: ellipsis;
        vertical-align: bottom;
    }

    .has-active :deep(.loop-menu-toggle) {
        font-weight: bold;
    }
}

.loop-item {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;

    .loop-check {
        width: 1em;
        flex-shrink: 0;
    }

    .loop-name {
        flex-grow: 1;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .loop-bars {
        font-size: 0.85em;
        opacity: 0.7;
        white-space: nowrap;
    }

    .loop-action {
        opacity: 0.6;
        padding: 0 4px;

        &:hover {
            opacity: 1;
        }
    }
}
</style>

<style lang="scss">
// The menu is teleported to <body>, outside the toolbar's overflow / backdrop-filter
.loop-menu-dropdown {
    z-index: 1100;
    max-height: 60vh;
}
</style>
