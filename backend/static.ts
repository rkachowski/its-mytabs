/**
 * Static file serving for the built frontend (dist).
 *
 * Replaces Hono's serveStatic, which streams the file without Content-Length,
 * validators (ETag / Last-Modified), Range support or Cache-Control, so browsers
 * had to re-download everything (including the 32 MB soundfont) on every visit.
 *
 * Files are stat'ed on every request (no build-time manifest), so files that are
 * mounted into dist at runtime (e.g. the soundfont from NFS) work too.
 */
import type { Context, MiddlewareHandler } from "@hono/hono";
import { getMimeType } from "@hono/hono/utils/mime";
import * as path from "@std/path";

/** Files up to this size are read into memory in one go, larger ones are streamed. */
const SMALL_FILE_SIZE = 1024 * 1024;

/**
 * Read size for streamed files. Deno's FsFile.readable uses 64 KiB reads; a larger
 * read size means fewer round trips per MB on network filesystems (NFS) and fewer
 * stream / socket write iterations.
 */
const STREAM_CHUNK_SIZE = 1024 * 1024;

export const CACHE_IMMUTABLE = "public, max-age=31536000, immutable";
export const CACHE_REVALIDATE_LONG = "public, max-age=86400";
export const CACHE_DEFAULT = "public, max-age=3600";
export const CACHE_NO_CACHE = "no-cache";

/**
 * Cache-Control by request path:
 * - /assets/*: Vite output with content hash in the filename, never changes
 * - /soundfont/*, /font/*: large, rarely change, but may be swapped in place without a rename,
 *   so allow a day of caching and revalidate with ETag / Last-Modified afterwards
 * - index.html: always revalidate
 */
export function getCacheControl(urlPath: string): string {
    if (urlPath.startsWith("/assets/")) {
        return CACHE_IMMUTABLE;
    }
    if (urlPath.startsWith("/soundfont/") || urlPath.startsWith("/font/")) {
        return CACHE_REVALIDATE_LONG;
    }
    if (urlPath === "/" || urlPath.endsWith(".html")) {
        return CACHE_NO_CACHE;
    }
    return CACHE_DEFAULT;
}

function makeETag(stat: Deno.FileInfo, suffix = ""): string {
    const mtime = stat.mtime?.getTime() ?? 0;
    return `"${stat.size.toString(16)}-${mtime.toString(16)}${suffix}"`;
}

function stripWeak(tag: string): string {
    return tag.startsWith("W/") ? tag.slice(2) : tag;
}

/** If-None-Match uses weak comparison */
function etagMatches(header: string, etag: string): boolean {
    if (header.trim() === "*") {
        return true;
    }
    const target = stripWeak(etag);
    return header.split(",").some((t) => stripWeak(t.trim()) === target);
}

/**
 * Returns true if the client's cached copy is still fresh (respond 304).
 * If-None-Match takes precedence over If-Modified-Since (RFC 9110 13.2.2).
 */
export function isNotModified(headers: Headers, etag: string, lastModified: Date | null): boolean {
    const ifNoneMatch = headers.get("If-None-Match");
    if (ifNoneMatch !== null) {
        return etagMatches(ifNoneMatch, etag);
    }
    const ifModifiedSince = headers.get("If-Modified-Since");
    if (ifModifiedSince !== null && lastModified) {
        const since = Date.parse(ifModifiedSince);
        if (!isNaN(since)) {
            // HTTP dates have second precision
            return Math.floor(lastModified.getTime() / 1000) <= Math.floor(since / 1000);
        }
    }
    return false;
}

export type ByteRange = { start: number; end: number };

/**
 * Parse a Range header for a file of `size` bytes.
 * Returns:
 * - a ByteRange (inclusive end) for a single satisfiable range
 * - "unsatisfiable" if the range cannot be satisfied (416)
 * - null if the header should be ignored (missing, malformed, not bytes, or multiple ranges) -> serve full content
 */
export function parseRange(header: string | null, size: number): ByteRange | "unsatisfiable" | null {
    if (!header) {
        return null;
    }
    const match = /^bytes=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header.trim());
    if (!match) {
        // Malformed or multi-range: ignoring Range is always allowed
        return null;
    }
    const [, startStr, endStr] = match;
    if (startStr === "" && endStr === "") {
        return null;
    }

    let start: number;
    let end: number;

    if (startStr === "") {
        // Suffix range: last N bytes
        const suffix = parseInt(endStr, 10);
        if (suffix === 0) {
            return "unsatisfiable";
        }
        start = Math.max(0, size - suffix);
        end = size - 1;
    } else {
        start = parseInt(startStr, 10);
        end = endStr === "" ? size - 1 : Math.min(parseInt(endStr, 10), size - 1);
        if (endStr !== "" && parseInt(endStr, 10) < start) {
            return null;
        }
    }

    if (start >= size || size === 0) {
        return "unsatisfiable";
    }
    return { start, end };
}

/** If-Range: only honour Range if the validator still matches (strong comparison for ETags) */
function ifRangeMatches(header: string | null, etag: string, lastModified: Date | null): boolean {
    if (header === null) {
        return true;
    }
    const value = header.trim();
    if (value.startsWith('"')) {
        return value === etag;
    }
    if (value.startsWith("W/")) {
        return false;
    }
    const date = Date.parse(value);
    return !isNaN(date) && lastModified !== null && Math.floor(date / 1000) === Math.floor(lastModified.getTime() / 1000);
}

/** Stream `length` bytes of the file starting at `start`, closing the file when done or cancelled. */
function fileStream(file: Deno.FsFile, start: number, length: number): ReadableStream<Uint8Array<ArrayBuffer>> {
    let remaining = length;
    let closed = false;
    const close = () => {
        if (!closed) {
            closed = true;
            try {
                file.close();
            } catch {
                // ignore
            }
        }
    };

    return new ReadableStream<Uint8Array<ArrayBuffer>>({
        async start() {
            if (start > 0) {
                await file.seek(start, Deno.SeekMode.Start);
            }
        },
        async pull(controller) {
            try {
                if (remaining <= 0) {
                    close();
                    controller.close();
                    return;
                }
                const buf = new Uint8Array(Math.min(STREAM_CHUNK_SIZE, remaining));
                let filled = 0;
                // Fill the whole buffer so every chunk is large
                while (filled < buf.length) {
                    const n = await file.read(buf.subarray(filled));
                    if (n === null) {
                        break;
                    }
                    filled += n;
                }
                if (filled === 0) {
                    // File shrank underneath us
                    close();
                    controller.close();
                    return;
                }
                remaining -= filled;
                controller.enqueue(filled === buf.length ? buf : buf.subarray(0, filled));
                if (remaining <= 0) {
                    close();
                    controller.close();
                }
            } catch (e) {
                close();
                controller.error(e);
            }
        },
        cancel() {
            close();
        },
    }, { highWaterMark: 0 });
}

async function readBody(filePath: string, start: number, length: number): Promise<Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array<ArrayBuffer>>> {
    const file = await Deno.open(filePath, { read: true });
    if (length > SMALL_FILE_SIZE) {
        return fileStream(file, start, length);
    }
    try {
        if (start > 0) {
            await file.seek(start, Deno.SeekMode.Start);
        }
        const buf = new Uint8Array(length);
        let filled = 0;
        while (filled < length) {
            const n = await file.read(buf.subarray(filled));
            if (n === null) {
                break;
            }
            filled += n;
        }
        return filled === length ? buf : buf.subarray(0, filled);
    } finally {
        file.close();
    }
}

async function statFile(filePath: string): Promise<Deno.FileInfo | null> {
    try {
        // stat (not lstat) so symlinks and bind / subPath mounts resolve to the real file
        const stat = await Deno.stat(filePath);
        return stat.isFile ? stat : null;
    } catch {
        return null;
    }
}

export type ServeStaticOptions = {
    root: string;
    cacheControl?: (urlPath: string) => string;
};

/**
 * Hono middleware serving files from `root`. Calls next() when the file does not exist
 * (or is a directory), so later handlers / notFound (SPA fallback) still run.
 */
export function serveStaticFiles(options: ServeStaticOptions): MiddlewareHandler {
    const root = path.resolve(options.root);
    const cacheControl = options.cacheControl ?? getCacheControl;

    return async (c, next) => {
        if (c.finalized || (c.req.method !== "GET" && c.req.method !== "HEAD")) {
            return next();
        }

        let urlPath: string;
        try {
            urlPath = decodeURIComponent(c.req.path);
        } catch {
            return next();
        }
        if (urlPath.includes("\0") || /(?:^|[\/\\])\.\.(?:$|[\/\\])/.test(urlPath)) {
            return next();
        }

        const filePath = path.join(root, urlPath);
        if (filePath !== root && !filePath.startsWith(root + path.SEPARATOR)) {
            return next();
        }

        const stat = await statFile(filePath);
        if (!stat) {
            return next();
        }

        return await respondWithFile(c, filePath, stat, urlPath, cacheControl(urlPath));
    };
}

async function respondWithFile(c: Context, filePath: string, stat: Deno.FileInfo, urlPath: string, cacheControlValue: string): Promise<Response> {
    const isHead = c.req.method === "HEAD";
    const headers = new Headers();
    headers.set("Content-Type", getMimeType(filePath) ?? "application/octet-stream");
    headers.set("Cache-Control", cacheControlValue);
    headers.set("Accept-Ranges", "bytes");

    let servePath = filePath;
    let serveStat = stat;
    let etagSuffix = "";

    // Precompressed variant generated by vite-plugin-compression
    const gzStat = await statFile(filePath + ".gz");
    if (gzStat) {
        headers.set("Vary", "Accept-Encoding");
        const acceptEncoding = c.req.header("Accept-Encoding") ?? "";
        const acceptsGzip = acceptEncoding.split(",").some((e) => {
            const [name, ...params] = e.trim().toLowerCase().split(";");
            return name.trim() === "gzip" && !params.some((p) => /^\s*q\s*=\s*0(\.0*)?\s*$/.test(p));
        });
        // Ranges are only served from the identity encoding to keep things simple
        if (acceptsGzip && !c.req.header("Range")) {
            servePath = filePath + ".gz";
            serveStat = gzStat;
            etagSuffix = "-gz";
            headers.set("Content-Encoding", "gzip");
        }
    }

    const etag = makeETag(serveStat, etagSuffix);
    const lastModified = serveStat.mtime;
    headers.set("ETag", etag);
    if (lastModified) {
        headers.set("Last-Modified", lastModified.toUTCString());
    }

    if (isNotModified(c.req.raw.headers, etag, lastModified)) {
        headers.delete("Content-Encoding");
        return new Response(null, { status: 304, headers });
    }

    const size = serveStat.size;
    let status = 200;
    let start = 0;
    let length = size;

    if (!headers.has("Content-Encoding") && ifRangeMatches(c.req.header("If-Range") ?? null, etag, lastModified)) {
        const range = parseRange(c.req.header("Range") ?? null, size);
        if (range === "unsatisfiable") {
            headers.set("Content-Range", `bytes */${size}`);
            headers.delete("Content-Type");
            return new Response(null, { status: 416, headers });
        }
        if (range) {
            status = 206;
            start = range.start;
            length = range.end - range.start + 1;
            headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
        }
    }

    headers.set("Content-Length", String(length));

    if (isHead || length === 0) {
        return new Response(null, { status, headers });
    }

    const body = await readBody(servePath, start, length);
    return new Response(body, { status, headers });
}

/**
 * Response for in-memory HTML (index.html with injected config): ETag + no-cache so the
 * browser revalidates every time but gets a cheap 304 when nothing changed.
 */
export function createHTMLResponder(html: string): (c: Context) => Response {
    const bytes = new TextEncoder().encode(html);
    // Simple FNV-1a hash is enough for a validator
    let hash = 0x811c9dc5;
    for (const b of bytes) {
        hash ^= b;
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    const etag = `"${bytes.length.toString(16)}-${hash.toString(16)}"`;

    return (c: Context) => {
        const headers = new Headers({
            "Content-Type": "text/html; charset=UTF-8",
            "Cache-Control": CACHE_NO_CACHE,
            "ETag": etag,
        });
        if (isNotModified(c.req.raw.headers, etag, null)) {
            return new Response(null, { status: 304, headers });
        }
        headers.set("Content-Length", String(bytes.length));
        return new Response(c.req.method === "HEAD" ? null : bytes, { status: 200, headers });
    };
}
