import { assert, assertEquals, assertMatch } from "jsr:@std/assert@^1.0.17";
import { Hono } from "@hono/hono";
import * as path from "@std/path";
import { CACHE_IMMUTABLE, CACHE_NO_CACHE, CACHE_REVALIDATE_LONG, createHTMLResponder, parseRange, serveStaticFiles } from "../backend/static.ts";

const root = await Deno.makeTempDir();
await Deno.mkdir(path.join(root, "assets"));
await Deno.mkdir(path.join(root, "soundfont"));
await Deno.mkdir(path.join(root, "font"));

// 3 MiB "soundfont" so the streaming path (> 1 MiB) is exercised
const big = new Uint8Array(3 * 1024 * 1024 + 123);
for (let i = 0; i < big.length; i++) {
    big[i] = (i * 31 + 7) & 0xff;
}
await Deno.writeFile(path.join(root, "soundfont", "sonivox.sf2"), big);
await Deno.writeTextFile(path.join(root, "font", "Bravura.woff2"), "font");
const js = "console.log('hello world');".repeat(10);
await Deno.writeTextFile(path.join(root, "assets", "index-abc123.js"), js);
const jsGz = new Uint8Array(await new Response(new Blob([js]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
await Deno.writeFile(path.join(root, "assets", "index-abc123.js.gz"), jsGz);
await Deno.writeTextFile(path.join(root, "favicon.ico"), "ico");

const indexHTML = "<html><head></head><body>spa</body></html>";
const sendIndex = createHTMLResponder(indexHTML);

const app = new Hono();
app.get("/", sendIndex);
app.get("/index.html", sendIndex);
app.get("/api/hello", (c) => c.json({ ok: true }));
app.get("*", serveStaticFiles({ root }));
app.all("/api/*", (c) => c.json({ ok: false }, 404));
app.notFound((c) => sendIndex(c));

const req = (p: string, init?: RequestInit) => app.request(`http://localhost${p}`, init);

Deno.test("static: full GET has Content-Length, validators and cache headers", async () => {
    const res = await req("/soundfont/sonivox.sf2");
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("Content-Length"), String(big.length));
    assertEquals(res.headers.get("Cache-Control"), CACHE_REVALIDATE_LONG);
    assertEquals(res.headers.get("Accept-Ranges"), "bytes");
    assertMatch(res.headers.get("ETag") ?? "", /^"[0-9a-f]+-[0-9a-f]+"$/);
    assert(res.headers.get("Last-Modified"));
    const body = new Uint8Array(await res.arrayBuffer());
    assertEquals(body.length, big.length);
    assertEquals(body, big);
});

Deno.test("static: HEAD returns headers without body", async () => {
    const res = await req("/soundfont/sonivox.sf2", { method: "HEAD" });
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("Content-Length"), String(big.length));
    assertEquals(res.body, null);
});

Deno.test("static: If-None-Match returns 304", async () => {
    const first = await req("/soundfont/sonivox.sf2", { method: "HEAD" });
    const etag = first.headers.get("ETag")!;
    const res = await req("/soundfont/sonivox.sf2", { headers: { "If-None-Match": etag } });
    assertEquals(res.status, 304);
    assertEquals(res.headers.get("ETag"), etag);
    assertEquals(res.headers.get("Cache-Control"), CACHE_REVALIDATE_LONG);
    assertEquals(await res.text(), "");

    const weak = await req("/soundfont/sonivox.sf2", { headers: { "If-None-Match": `"nope", W/${etag}` } });
    assertEquals(weak.status, 304);
    await weak.body?.cancel();

    const stale = await req("/soundfont/sonivox.sf2", { headers: { "If-None-Match": `"other"` } });
    assertEquals(stale.status, 200);
    await stale.body?.cancel();
});

Deno.test("static: If-Modified-Since returns 304 / 200", async () => {
    const first = await req("/font/Bravura.woff2", { method: "HEAD" });
    const lastModified = first.headers.get("Last-Modified")!;
    assertEquals(first.headers.get("Cache-Control"), CACHE_REVALIDATE_LONG);

    const res = await req("/font/Bravura.woff2", { headers: { "If-Modified-Since": lastModified } });
    assertEquals(res.status, 304);
    await res.body?.cancel();

    const old = await req("/font/Bravura.woff2", { headers: { "If-Modified-Since": new Date(0).toUTCString() } });
    assertEquals(old.status, 200);
    assertEquals(await old.text(), "font");
});

Deno.test("static: changed file gets a new ETag (soundfont swapped in place)", async () => {
    const p = path.join(root, "font", "swap.bin");
    await Deno.writeTextFile(p, "aaaa");
    await Deno.utime(p, 1000, 1000);
    const a = (await req("/font/swap.bin", { method: "HEAD" })).headers.get("ETag");
    await Deno.writeTextFile(p, "bbbbbb");
    await Deno.utime(p, 2000, 2000);
    const res = await req("/font/swap.bin", { headers: { "If-None-Match": a! } });
    assertEquals(res.status, 200);
    assertEquals(await res.text(), "bbbbbb");
});

Deno.test("static: Range requests return 206", async () => {
    const res = await req("/soundfont/sonivox.sf2", { headers: { Range: "bytes=100-199" } });
    assertEquals(res.status, 206);
    assertEquals(res.headers.get("Content-Range"), `bytes 100-199/${big.length}`);
    assertEquals(res.headers.get("Content-Length"), "100");
    assertEquals(new Uint8Array(await res.arrayBuffer()), big.slice(100, 200));

    // Large range crossing the streaming threshold
    const start = 1000;
    const largeRes = await req("/soundfont/sonivox.sf2", { headers: { Range: `bytes=${start}-` } });
    assertEquals(largeRes.status, 206);
    assertEquals(largeRes.headers.get("Content-Range"), `bytes ${start}-${big.length - 1}/${big.length}`);
    assertEquals(new Uint8Array(await largeRes.arrayBuffer()), big.slice(start));

    // Suffix range
    const suffix = await req("/soundfont/sonivox.sf2", { headers: { Range: "bytes=-10" } });
    assertEquals(suffix.status, 206);
    assertEquals(new Uint8Array(await suffix.arrayBuffer()), big.slice(big.length - 10));
});

Deno.test("static: unsatisfiable Range returns 416, If-Range mismatch returns 200", async () => {
    const res = await req("/soundfont/sonivox.sf2", { headers: { Range: `bytes=${big.length}-` } });
    assertEquals(res.status, 416);
    assertEquals(res.headers.get("Content-Range"), `bytes */${big.length}`);
    await res.body?.cancel();

    const ifRange = await req("/font/Bravura.woff2", { headers: { Range: "bytes=0-1", "If-Range": `"stale"` } });
    assertEquals(ifRange.status, 200);
    assertEquals(await ifRange.text(), "font");

    const etag = (await req("/font/Bravura.woff2", { method: "HEAD" })).headers.get("ETag")!;
    const ifRangeOk = await req("/font/Bravura.woff2", { headers: { Range: "bytes=0-1", "If-Range": etag } });
    assertEquals(ifRangeOk.status, 206);
    assertEquals(await ifRangeOk.text(), "fo");
});

Deno.test("static: parseRange edge cases", () => {
    assertEquals(parseRange(null, 10), null);
    assertEquals(parseRange("bytes=0-4", 10), { start: 0, end: 4 });
    assertEquals(parseRange("bytes=5-100", 10), { start: 5, end: 9 });
    assertEquals(parseRange("bytes=-3", 10), { start: 7, end: 9 });
    assertEquals(parseRange("bytes=-30", 10), { start: 0, end: 9 });
    assertEquals(parseRange("bytes=10-", 10), "unsatisfiable");
    assertEquals(parseRange("bytes=-0", 10), "unsatisfiable");
    assertEquals(parseRange("bytes=0-1,3-4", 10), null);
    assertEquals(parseRange("items=0-1", 10), null);
    assertEquals(parseRange("bytes=5-2", 10), null);
});

Deno.test("static: hashed assets are immutable and served precompressed", async () => {
    const gz = await req("/assets/index-abc123.js", { headers: { "Accept-Encoding": "gzip, deflate, br" } });
    assertEquals(gz.status, 200);
    assertEquals(gz.headers.get("Cache-Control"), CACHE_IMMUTABLE);
    assertEquals(gz.headers.get("Content-Encoding"), "gzip");
    assertEquals(gz.headers.get("Vary"), "Accept-Encoding");
    assertMatch(gz.headers.get("Content-Type") ?? "", /javascript/);
    assertEquals(gz.headers.get("Content-Length"), String(jsGz.length));
    assertMatch(gz.headers.get("ETag") ?? "", /-gz"$/);
    assertEquals(new Uint8Array(await gz.arrayBuffer()), jsGz);

    const plain = await req("/assets/index-abc123.js");
    assertEquals(plain.headers.get("Content-Encoding"), null);
    assertEquals(plain.headers.get("Vary"), "Accept-Encoding");
    assertEquals(await plain.text(), js);

    const refused = await req("/assets/index-abc123.js", { headers: { "Accept-Encoding": "gzip;q=0" } });
    assertEquals(refused.headers.get("Content-Encoding"), null);
    await refused.body?.cancel();
});

Deno.test("static: index.html and SPA fallback are no-cache with ETag 304", async () => {
    for (const p of ["/", "/index.html", "/tab/123", "/assets/"]) {
        const res = await req(p);
        assertEquals(res.status, 200, p);
        assertEquals(res.headers.get("Cache-Control"), CACHE_NO_CACHE, p);
        assertMatch(res.headers.get("Content-Type") ?? "", /text\/html/);
        assertEquals(await res.text(), indexHTML, p);
        const etag = res.headers.get("ETag")!;
        const cached = await req(p, { headers: { "If-None-Match": etag } });
        assertEquals(cached.status, 304, p);
        await cached.body?.cancel();
    }
});

Deno.test("static: other routes and path traversal", async () => {
    const api = await req("/api/hello");
    assertEquals(await api.json(), { ok: true });

    const apiMissing = await req("/api/missing");
    assertEquals(apiMissing.status, 404);
    await apiMissing.body?.cancel();

    const ico = await req("/favicon.ico");
    assertEquals(ico.status, 200);
    assertEquals(await ico.text(), "ico");

    const traversal = await req("/%2e%2e/%2e%2e/etc/passwd");
    assertEquals(await traversal.text(), indexHTML);
});

Deno.test.afterAll(async () => {
    await Deno.remove(root, { recursive: true });
});
