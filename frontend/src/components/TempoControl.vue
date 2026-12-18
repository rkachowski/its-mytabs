<script>
import { defineComponent } from "vue";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { clampSpeed, DEFAULT_SPEED, formatTempo, MAX_SPEED, MIN_SPEED, speedFromDrag, speedFromKey } from "../tempo.ts";

/**
 * Playback speed control: a compact slider showing "<BPM> BPM · <N>%".
 *
 * Press and drag anywhere on it: right or up increases, left or down
 * decreases (both axes count, so diagonal drags work). Arrow keys step 1%,
 * PageUp/PageDown 5%, Home/End jump to the limits. The ±5 buttons and the
 * reset button sit either side.
 */
export default defineComponent({
    components: { FontAwesomeIcon },
    props: {
        /** Playback speed in percent */
        modelValue: {
            type: Number,
            default: DEFAULT_SPEED,
        },
        /** Written tempo at the playback position (unscaled), or null if unknown */
        baseBpm: {
            type: Number,
            default: null,
        },
    },
    emits: ["update:modelValue"],
    data() {
        return {
            dragging: false,
            dragPointerId: null,
            dragStartX: 0,
            dragStartY: 0,
            dragStartSpeed: DEFAULT_SPEED,
            MIN_SPEED,
            MAX_SPEED,
            DEFAULT_SPEED,
        };
    },
    computed: {
        speed() {
            return clampSpeed(this.modelValue);
        },
        label() {
            return formatTempo(this.speed, this.baseBpm);
        },
        fillPercent() {
            return ((this.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
        },
        defaultMarkPercent() {
            return ((DEFAULT_SPEED - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
        },
    },
    methods: {
        setSpeed(value) {
            const speed = clampSpeed(value);
            if (speed !== this.modelValue) {
                this.$emit("update:modelValue", speed);
            }
        },
        step(delta) {
            this.setSpeed(this.speed + delta);
        },
        reset() {
            this.setSpeed(DEFAULT_SPEED);
        },
        onPointerDown(e) {
            // Primary mouse button / any touch or pen contact only
            if (e.pointerType === "mouse" && e.button !== 0) {
                return;
            }
            e.preventDefault();
            this.$refs.dial.focus({ preventScroll: true });
            this.dragging = true;
            this.dragPointerId = e.pointerId;
            this.dragStartX = e.clientX;
            this.dragStartY = e.clientY;
            this.dragStartSpeed = this.speed;
            try {
                this.$refs.dial.setPointerCapture(e.pointerId);
            } catch {
                // Pointer already gone; the drag simply ends on the next up/cancel
            }
        },
        onPointerMove(e) {
            if (!this.dragging || e.pointerId !== this.dragPointerId) {
                return;
            }
            this.setSpeed(speedFromDrag(this.dragStartSpeed, e.clientX - this.dragStartX, e.clientY - this.dragStartY));
        },
        onPointerEnd(e) {
            if (!this.dragging || e.pointerId !== this.dragPointerId) {
                return;
            }
            this.dragging = false;
            this.dragPointerId = null;
            if (this.$refs.dial.hasPointerCapture?.(e.pointerId)) {
                this.$refs.dial.releasePointerCapture(e.pointerId);
            }
        },
        onKeyDown(e) {
            const speed = speedFromKey(this.speed, e.key);
            if (speed === null) {
                return;
            }
            // Keep the page's own arrow-key shortcuts (move bar, replay) from firing too
            e.preventDefault();
            e.stopPropagation();
            this.setSpeed(speed);
        },
    },
});
</script>

<template>
    <div class="tempo-control">
        <button type="button" class="btn btn-secondary step" :disabled="speed <= MIN_SPEED" title="Slower (-5%)" aria-label="Slower by 5%" @click="step(-5)">
            −5
        </button>

        <div
            ref="dial"
            class="dial"
            :class="{ dragging }"
            role="slider"
            tabindex="0"
            aria-label="Playback speed"
            :aria-valuemin="MIN_SPEED"
            :aria-valuemax="MAX_SPEED"
            :aria-valuenow="speed"
            :aria-valuetext="label"
            title="Drag right/up to speed up, left/down to slow down"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerEnd"
            @pointercancel="onPointerEnd"
            @lostpointercapture="onPointerEnd"
            @keydown="onKeyDown"
        >
            <div class="label">{{ label }}</div>
            <div class="track">
                <div class="fill" :style="{ width: fillPercent + '%' }"></div>
                <div class="mark" :style="{ left: defaultMarkPercent + '%' }"></div>
            </div>
        </div>

        <button type="button" class="btn btn-secondary step" :disabled="speed >= MAX_SPEED" title="Faster (+5%)" aria-label="Faster by 5%" @click="step(5)">
            +5
        </button>

        <button type="button" class="btn btn-secondary reset" :disabled="speed === DEFAULT_SPEED" title="Reset to 100%" aria-label="Reset speed to 100%" @click="reset">
            <font-awesome-icon :icon='["fas", "rotate-left"]' />
        </button>
    </div>
</template>

<style scoped lang="scss">
@import "../styles/vars.scss";

.tempo-control {
    display: flex;
    align-items: center;
    gap: 4px;

    .btn {
        height: 44px;
        white-space: nowrap;
    }

    .step {
        min-width: 44px;
        padding-left: 8px;
        padding-right: 8px;
        font-variant-numeric: tabular-nums;
    }
}

.dial {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    width: 150px;
    height: 44px;
    padding: 0 10px;
    border-radius: $border-radius;
    background-color: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.15);
    cursor: ew-resize;
    user-select: none;
    -webkit-user-select: none;
    // Let pointer events drive the drag instead of the toolbar's horizontal scroll / page panning
    touch-action: none;

    &:hover {
        background-color: rgba(255, 255, 255, 0.12);
    }

    &:focus-visible {
        outline: 2px solid lighten($primary, 20%);
        outline-offset: 1px;
    }

    &.dragging {
        cursor: grabbing;
        background-color: rgba(255, 255, 255, 0.16);
        border-color: lighten($primary, 20%);
    }

    .label {
        text-align: center;
        font-size: 14px;
        line-height: 1;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }

    .track {
        position: relative;
        height: 4px;
        border-radius: 2px;
        background-color: rgba(255, 255, 255, 0.2);

        .fill {
            position: absolute;
            top: 0;
            left: 0;
            bottom: 0;
            border-radius: 2px;
            background-color: lighten($primary, 15%);
        }

        .mark {
            position: absolute;
            top: -3px;
            width: 2px;
            height: 10px;
            margin-left: -1px;
            background-color: rgba(255, 255, 255, 0.6);
        }
    }
}
</style>
