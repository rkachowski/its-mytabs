// Saved, named loops per tab: storage in config.json + HTTP API.
// "deno task test" to run this test

import { assertEquals, assertExists, assertRejects } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import * as path from "@std/path";

const tempDir = await Deno.makeTempDir();
Deno.env.set("DATA_DIR", tempDir);
Deno.env.set("MYTABS_PORT", "47779");

// main() exits without a built frontend
const distDir = path.join("./", "dist");
const indexPath = path.join(distDir, "index.html");
const hadIndex = await fs.exists(indexPath);
if (!hadIndex) {
    await fs.ensureDir(distDir);
    await Deno.writeTextFile(indexPath, "<html><head></head><body>test</body></html>");
}

// Import after the env setup
const { createTab, getConfigJSON, getConfigJSONPath, getLoops, addLoop, updateLoop, removeLoop, updateConfigJSON } = await import("../backend/tab.ts");
const { main, closeServer } = await import("../backend/main.ts");

await main();
await new Promise((res) => setTimeout(res, 3000));

const baseURL = `http://127.0.0.1:47779`;

async function signIn(): Promise<Record<string, string>> {
    const email = "loops@example.com";
    const credentials = { email, password: "password123" };
    let res = await fetch(`${baseURL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
    });
    if (res.status !== 200) {
        await res.body?.cancel();
        const signup = await fetch(`${baseURL}/api/auth/sign-up/email`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...credentials, name: "loops" }),
        });
        assertEquals(signup.ok, true, "signup failed: " + await signup.text());
        res = await fetch(`${baseURL}/api/auth/sign-in/email`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(credentials),
        });
    }
    assertEquals(res.status, 200, "sign-in failed");
    await res.body?.cancel();
    const setCookie = res.headers.get("set-cookie");
    assertExists(setCookie);
    return { Cookie: setCookie!.split(";", 1)[0] };
}

async function request(method: string, url: string, headers: Record<string, string> = {}, body?: unknown) {
    const res = await fetch(baseURL + url, {
        method,
        headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
}

Deno.test("loops - old config.json without loops parses with an empty list", async () => {
    const id = await createTab(new Uint8Array([1, 2, 3]), "gp", "Old", "Artist", "old.gp");

    // Simulate a config.json written before loops existed
    const configPath = getConfigJSONPath(id);
    const raw = JSON.parse(await Deno.readTextFile(configPath));
    delete raw.loops;
    await Deno.writeTextFile(configPath, JSON.stringify(raw));

    const config = await getConfigJSON(id);
    assertExists(config);
    assertEquals(config!.loops, []);
    assertEquals(await getLoops(id), []);
});

Deno.test("loops - add, sort, rename, move, delete (storage)", async () => {
    const id = await createTab(new Uint8Array([4, 5, 6]), "gp", "Storage", "Artist", "storage.gp");

    const chorus = await addLoop(id, { name: "Chorus", startTick: 15360, endTick: 30670, startBar: 4, endBar: 7 });
    const intro = await addLoop(id, { name: "Intro", startTick: 0, endTick: 7630 });
    assertExists(chorus.id);
    assertEquals(chorus.id !== intro.id, true);

    // Persisted in config.json and listed by start position
    let loops = await getLoops(id);
    assertEquals(loops.map((l) => l.name), ["Intro", "Chorus"]);
    assertEquals(loops[1], chorus);

    // Rename keeps the range
    const renamed = await updateLoop(id, chorus.id, { name: "  Big chorus  " });
    assertEquals(renamed.name, "Big chorus");
    assertEquals(renamed.startTick, 15360);
    assertEquals(renamed.endBar, 7);

    // Move keeps the name
    const moved = await updateLoop(id, intro.id, { startTick: 30720, endTick: 40000, startBar: 8, endBar: 9 });
    assertEquals(moved.name, "Intro");
    loops = await getLoops(id);
    assertEquals(loops.map((l) => l.name), ["Big chorus", "Intro"]);

    // Invalid updates are rejected and nothing changes
    await assertRejects(() => updateLoop(id, chorus.id, { endTick: 100 }));
    await assertRejects(() => updateLoop(id, chorus.id, { name: "   " }));
    await assertRejects(() => updateLoop(id, "missing", { name: "x" }), Error, "Loop not found");
    assertEquals((await getLoops(id))[0], renamed);

    await removeLoop(id, chorus.id);
    loops = await getLoops(id);
    assertEquals(loops.length, 1);
    assertEquals(loops[0].id, intro.id);
    await assertRejects(() => removeLoop(id, chorus.id), Error, "Loop not found");
});

Deno.test({
    name: "loops - HTTP API: writes need login, reads follow tab visibility",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const id = await createTab(new Uint8Array([7, 8, 9]), "gp", "HTTP", "Artist", "http.gp");
        const url = `/api/tab/${id}/loops`;

        // Private tab: anonymous read and writes are rejected
        let res = await request("GET", url);
        assertEquals(res.status, 400);
        assertEquals(res.json.ok, false);
        res = await request("POST", url, {}, { name: "Riff", startTick: 0, endTick: 3840 });
        assertEquals(res.status, 400);
        assertEquals((await getLoops(id)).length, 0);

        const authed = await signIn();

        // Validation errors
        res = await request("POST", url, authed, { name: "", startTick: 0, endTick: 3840 });
        assertEquals(res.status, 400);
        res = await request("POST", url, authed, { name: "Backwards", startTick: 3840, endTick: 0 });
        assertEquals(res.status, 400);
        res = await request("POST", url, authed, { name: "Fraction", startTick: 0.5, endTick: 3840 });
        assertEquals(res.status, 400);

        // Create
        res = await request("POST", url, authed, { name: "Solo", startTick: 7680, endTick: 15310, startBar: 2, endBar: 3 });
        assertEquals(res.status, 200, JSON.stringify(res.json));
        const solo = res.json.loop;
        assertExists(solo.id);
        assertEquals(solo.name, "Solo");
        res = await request("POST", url, authed, { name: "Riff", startTick: 0, endTick: 3790, startBar: 0, endBar: 0 });
        assertEquals(res.status, 200);
        const riff = res.json.loop;

        // List (sorted by start)
        res = await request("GET", url, authed);
        assertEquals(res.status, 200);
        assertEquals(res.json.loops.map((l: { name: string }) => l.name), ["Riff", "Solo"]);

        // Rename
        res = await request("POST", `${url}/${solo.id}`, authed, { name: "Guitar solo" });
        assertEquals(res.status, 200);
        assertEquals(res.json.loop.name, "Guitar solo");
        assertEquals(res.json.loop.startTick, 7680);

        // Anonymous rename / delete rejected
        res = await request("POST", `${url}/${solo.id}`, {}, { name: "Hacked" });
        assertEquals(res.status, 400);
        res = await request("DELETE", `${url}/${solo.id}`);
        assertEquals(res.status, 400);

        // Unknown loop
        res = await request("DELETE", `${url}/does-not-exist`, authed);
        assertEquals(res.status, 400);
        assertEquals(res.json.msg, "Loop not found");

        // Public tab: anonymous can read but still not write
        await updateConfigJSON(id, async (config) => {
            config.tab.public = true;
        });
        res = await request("GET", url);
        assertEquals(res.status, 200);
        assertEquals(res.json.loops.length, 2);
        res = await request("POST", url, {}, { name: "Nope", startTick: 0, endTick: 100 });
        assertEquals(res.status, 400);

        // Delete
        res = await request("DELETE", `${url}/${riff.id}`, authed);
        assertEquals(res.status, 200);
        res = await request("GET", url);
        assertEquals(res.json.loops.map((l: { name: string }) => l.name), ["Guitar solo"]);

        // Other config.json data is untouched by loop writes
        const config = await getConfigJSON(id);
        assertEquals(config!.tab.title, "HTTP");
        assertEquals(config!.tab.public, true);

        // Unknown tab
        res = await request("GET", `/api/tab/999999/loops`, authed);
        assertEquals(res.status, 400);
    },
});

Deno.test.afterAll(async () => {
    closeServer();
    if (!hadIndex) {
        try {
            await Deno.remove(indexPath);
            await Deno.remove(distDir);
        } catch {
            // ignore
        }
    }
    await fs.emptyDir(tempDir);
    await Deno.remove(tempDir);
});
