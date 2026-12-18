import * as z from "zod";

export const SignUpSchema = z.object({
    email: z.email(),
    name: z.string().min(1),
    password: z.string().min(8),
});
export type SignUpData = z.infer<typeof SignUpSchema>;

const title = z.string().min(1);
const artist = z.string().min(0);
const isPublic = z.boolean();
const isFav = z.boolean();

export const TabInfoSchema = z.object({
    id: z.string().default("-1"),
    title: title.default("Unknown"),
    artist: artist.default(""),
    filename: z.string().default("tab.gp"),
    originalFilename: z.string().default("Unknown"),
    createdAt: z.iso.datetime().default(() => new Date().toISOString()),
    public: isPublic.default(false),
    fav: isFav.default(false),
    // When the tab was last opened (ISO date). Not required so existing
    // config.json files parse fine.
    lastAccessAt: z.iso.datetime().optional(),
});
export type TabInfo = z.infer<typeof TabInfoSchema>;

export const UpdateTabInfoSchema = z.object({
    title,
    artist,
    public: isPublic,
});
export type UpdateTabInfo = z.infer<typeof UpdateTabInfoSchema>;

export const UpdateTabFavSchema = z.object({
    fav: isFav,
});
export type UpdateTabFav = z.infer<typeof UpdateTabFavSchema>;

const videoID = z.string().min(1);
const syncMethod = z.enum(["simple", "advanced"]);
const simpleSync = z.number();
const advancedSync = z.string();

export const YoutubeSchema = z.object({
    videoID,
    syncMethod: syncMethod.default("simple"),
    simpleSync: simpleSync.default(0),
    advancedSync: advancedSync.default(""),
});
export type Youtube = z.infer<typeof YoutubeSchema>;

export const YoutubeAddDataSchema = z.object({
    videoID,
});
export type YoutubeData = z.infer<typeof YoutubeAddDataSchema>;

export const SyncRequestSchema = z.object({
    syncMethod,
    simpleSync,
    advancedSync,
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

export const AudioDataSchema = z.object({
    filename: z.string().min(1),
    syncMethod: syncMethod.default("simple"),
    simpleSync: simpleSync.default(0),
    advancedSync: advancedSync.default(""),
});

export type AudioData = z.infer<typeof AudioDataSchema>;

// A saved, named loop (practice range) of a tab. Positions are alphaTab MIDI
// ticks so a loop survives tempo / playback speed changes. Bar indexes are
// 0-based master bar indexes, only stored for display.
const loopName = z.string().trim().min(1).max(100);
const loopTick = z.number().int().min(0);
const loopBar = z.number().int().min(0);

const LoopFieldsSchema = z.object({
    name: loopName,
    startTick: loopTick,
    endTick: loopTick,
    startBar: loopBar.optional(),
    endBar: loopBar.optional(),
});

const loopRangeCheck = (loop: { startTick: number; endTick: number }) => loop.endTick > loop.startTick;
const loopRangeError = { message: "endTick must be greater than startTick", path: ["endTick"] };

export const LoopSchema = LoopFieldsSchema.extend({
    id: z.string().min(1),
}).refine(loopRangeCheck, loopRangeError);
export type Loop = z.infer<typeof LoopSchema>;

export const AddLoopSchema = LoopFieldsSchema.refine(loopRangeCheck, loopRangeError);
export type AddLoop = z.infer<typeof AddLoopSchema>;

// Rename and/or move an existing loop; the merged loop is validated with LoopSchema.
export const UpdateLoopSchema = LoopFieldsSchema.partial();
export type UpdateLoop = z.infer<typeof UpdateLoopSchema>;

export const ConfigJSONSchema = z.object({
    tab: TabInfoSchema,
    audio: z.array(AudioDataSchema).default([]),
    youtube: z.array(YoutubeSchema).default([]),
    loops: z.array(LoopSchema).default([]),
});
export type ConfigJSON = z.infer<typeof ConfigJSONSchema>;
