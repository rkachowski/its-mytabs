import * as path from "@std/path";

/**
 * PowerTab (.ptb) support.
 *
 * alphaTab can't read PowerTab files, so uploads are converted to Guitar Pro 7 with the
 * `ptb2gp` tool (tools/ptb2gp, built into the Docker image). The converted .gp becomes the
 * tab file and the uploaded .ptb is kept next to it as `source.ptb`.
 */

export const SOURCE_BASENAME = "source";
const CONVERT_TIMEOUT_MS = 60_000;

export interface TabUpload {
    /** File alphaTab will load. */
    data: Uint8Array;
    ext: string;
    /** The file as uploaded, when it had to be converted. */
    source?: { data: Uint8Array; ext: string };
    /** Song info read by the converter, for uploads the browser can't parse. */
    title?: string;
    artist?: string;
}

export interface PtbConversion {
    gp: Uint8Array;
    title: string;
    artist: string;
}

/** PowerTab 1.7 strings are usually Windows-1252, but accept UTF-8 when it decodes cleanly. */
function decodeText(bytes: Uint8Array): string {
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder("windows-1252").decode(bytes);
    }
}

function converterPath(): string {
    return Deno.env.get("PTB2GP_PATH") || "ptb2gp";
}

export async function convertPtbToGp(ptb: Uint8Array): Promise<PtbConversion> {
    const dir = await Deno.makeTempDir({ prefix: "ptb2gp-" });
    try {
        const input = path.join(dir, "in.ptb");
        const output = path.join(dir, "out.gp");
        await Deno.writeFile(input, ptb);

        let result: Deno.CommandOutput;
        try {
            result = await new Deno.Command(converterPath(), {
                args: [input, output],
                stdout: "piped",
                stderr: "piped",
                signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS),
            }).output();
        } catch (e) {
            if (e instanceof Deno.errors.NotFound) {
                throw new Error("PowerTab conversion is not available on this server (ptb2gp is not installed)");
            }
            throw e;
        }

        if (!result.success) {
            const reason = new TextDecoder().decode(result.stderr).trim() ||
                (result.signal ? `converter stopped (${result.signal})` : `exit code ${result.code}`);
            throw new Error("Could not convert the PowerTab file: " + reason);
        }
        let info: { title?: unknown; artist?: unknown } = {};
        try {
            info = JSON.parse(decodeText(result.stdout));
        } catch {
            // Song info is a nicety; the conversion itself worked
        }
        return {
            gp: await Deno.readFile(output),
            title: typeof info.title === "string" ? info.title.trim() : "",
            artist: typeof info.artist === "string" ? info.artist.trim() : "",
        };
    } finally {
        await Deno.remove(dir, { recursive: true }).catch(() => {});
    }
}

/**
 * Turn an uploaded file into something alphaTab can load, converting formats it can't read.
 * `ext` must already be lowercase and in uploadFormatList.
 */
export async function prepareTabUpload(data: Uint8Array, ext: string): Promise<TabUpload> {
    if (ext === "ptb") {
        const converted = await convertPtbToGp(data);
        return {
            data: converted.gp,
            ext: "gp",
            source: { data, ext },
            title: converted.title || undefined,
            artist: converted.artist || undefined,
        };
    }
    return { data, ext };
}
