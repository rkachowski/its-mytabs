import { expect, test } from "./fixtures.ts";
import { AUDIO_FILENAME, openTab, playbackRange, selectBars, tickPosition, waitForDemoTab } from "./helpers.ts";

test.describe("toolbar playback controls", () => {
    test("play/pause toggles playback", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.getByRole("button", { name: "Play" }).click();
        await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.api.playerState)).toBe(1);

        await page.getByRole("button", { name: "Pause" }).click();
        await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.api.playerState)).toBe(0);
    });

    test("loop toggles the loop range and persists", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.getByRole("button", { name: "Loop" }).click();
        await expect(page.getByRole("button", { name: "Loop" })).toHaveClass(/active/);
        await expect.poll(() => page.evaluate(() => window.api.isLooping)).toBe(true);
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem("tab-1-isLooping")))
            .toBe("true");

        await page.getByRole("button", { name: "Loop" }).click();
        await expect.poll(() => page.evaluate(() => window.api.isLooping)).toBe(false);
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem("tab-1-isLooping")))
            .toBe("false");
    });

    test("count in toggles and arms the count-in volume", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.getByRole("button", { name: "Count in" }).click();
        await expect(page.getByRole("button", { name: "Count in" })).toHaveClass(/active/);
        await expect.poll(() => page.evaluate(() => window.api.countInVolume)).toBe(1);

        await page.getByRole("button", { name: "Count in" }).click();
        await expect.poll(() => page.evaluate(() => window.api.countInVolume)).toBe(0);
    });

    test("metronome toggles and is disabled on external audio", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.getByRole("button", { name: "Metronome" }).click();
        await expect(page.getByRole("button", { name: "Metronome" })).toHaveClass(/active/);
        await expect.poll(() => page.evaluate(() => window.api.metronomeVolume)).toBe(1);

        // Switching to an external audio source marks it disabled
        await page.click(".audio-selector .button");
        await page.locator(".audio-list .audio.item", { hasText: AUDIO_FILENAME }).click();
        await expect(page.getByRole("button", { name: "Metronome" })).toHaveClass(/disabled/);
    });

    test("tempo control changes, clamps and persists the speed", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        const speed = () => page.evaluate(() => window.api.playbackSpeed);
        const slider = page.getByRole("slider", { name: "Playback speed" });
        await expect(slider).toContainText("BPM · 100%");

        // ±5 buttons
        await page.getByRole("button", { name: "Faster by 5%" }).click();
        await expect.poll(speed).toBeCloseTo(1.05);
        await page.getByRole("button", { name: "Slower by 5%" }).click();
        await expect.poll(speed).toBeCloseTo(1);

        // Keyboard: arrows ±1, PageUp/PageDown ±5, Home/End clamp to 25%/150%
        await slider.focus();
        await slider.press("ArrowUp");
        await expect.poll(speed).toBeCloseTo(1.01);
        await slider.press("PageDown");
        await expect.poll(speed).toBeCloseTo(0.96);
        await slider.press("Home");
        await expect.poll(speed).toBeCloseTo(0.25);
        await slider.press("End");
        await expect.poll(speed).toBeCloseTo(1.5);
        await expect(slider).toContainText("150%");
        await expect.poll(() => page.evaluate(() => localStorage.getItem("tab-1-speed"))).toBe("150");

        // 2D drag: left + down both decrease (0.5% per px, combined axes)
        const box = await slider.boundingBox();
        const x = box!.x + box!.width / 2;
        const y = box!.y + box!.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 20, y + 20, { steps: 5 });
        await page.mouse.up();
        await expect.poll(speed).toBeCloseTo(1.3);

        // Reset
        await page.getByRole("button", { name: "Reset speed to 100%" }).click();
        await expect.poll(speed).toBeCloseTo(1);
        await expect.poll(() => page.evaluate(() => localStorage.getItem("tab-1-speed"))).toBe("100");
    });

    test("restart plays from the beginning of the highlighted range", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        const range = await selectBars(page, 1, 3);
        const restart = page.getByRole("button", { name: "Restart" });
        await expect(restart).toBeVisible();

        await restart.click();
        await expect.poll(() => page.evaluate(() => window.api.playerState)).toBe(1);
        await expect.poll(() => tickPosition(page)).toBeGreaterThanOrEqual(range.startTick);

        // The selected range is still locked (not cleared by playing)
        expect(await playbackRange(page)).toEqual(range);
    });
});
