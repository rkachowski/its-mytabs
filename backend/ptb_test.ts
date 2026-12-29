// "deno task test" to run this test
import { assertEquals, assertRejects } from "jsr:@std/assert@^1.0.17";
import * as path from "@std/path";
import { convertPtbToGp, prepareTabUpload } from "./ptb.ts";

// Stand-in for tools/ptb2gp: copies IN to OUT (prefixed), prints song info, fails on "bad".
const fakeDir = await Deno.makeTempDir();
const fake = path.join(fakeDir, "ptb2gp");
await Deno.writeTextFile(
    fake,
    `#!/bin/sh
if grep -q bad "$1"; then echo "Unsupported file version" >&2; exit 1; fi
{ printf 'GP:'; cat "$1"; } > "$2"
printf '{"title":"Caf\\351 Song","artist":" The Band "}\\n'
`,
);
await Deno.chmod(fake, 0o755);

function withConverter(p: string, fn: () => Promise<void>) {
    return async () => {
        const before = Deno.env.get("PTB2GP_PATH");
        Deno.env.set("PTB2GP_PATH", p);
        try {
            await fn();
        } finally {
            if (before === undefined) {
                Deno.env.delete("PTB2GP_PATH");
            } else Deno.env.set("PTB2GP_PATH", before);
        }
    };
}

const enc = (s: string) => new TextEncoder().encode(s);

Deno.test(
    "convertPtbToGp returns the converted file and Windows-1252 song info",
    withConverter(fake, async () => {
        const res = await convertPtbToGp(enc("ptb"));
        assertEquals(new TextDecoder().decode(res.gp), "GP:ptb");
        assertEquals(res.title, "Café Song");
        assertEquals(res.artist, "The Band");
    }),
);

Deno.test(
    "convertPtbToGp reports the converter's error",
    withConverter(fake, async () => {
        await assertRejects(() => convertPtbToGp(enc("bad")), Error, "Could not convert the PowerTab file: Unsupported file version");
    }),
);

Deno.test(
    "convertPtbToGp explains when the converter isn't installed",
    withConverter(path.join(fakeDir, "missing"), async () => {
        await assertRejects(() => convertPtbToGp(enc("ptb")), Error, "ptb2gp is not installed");
    }),
);

Deno.test(
    "prepareTabUpload converts .ptb and keeps the original, passes others through",
    withConverter(fake, async () => {
        const ptb = await prepareTabUpload(enc("ptb"), "ptb");
        assertEquals(ptb.ext, "gp");
        assertEquals(new TextDecoder().decode(ptb.data), "GP:ptb");
        assertEquals(ptb.source?.ext, "ptb");
        assertEquals(new TextDecoder().decode(ptb.source!.data), "ptb");
        assertEquals(ptb.title, "Café Song");

        const gp = await prepareTabUpload(enc("gp"), "gp");
        assertEquals(gp, { data: enc("gp"), ext: "gp" });
    }),
);
