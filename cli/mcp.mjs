#!/usr/bin/env node
// MCP server (stdio, zero dependencies) that gives agents typed tools for this repo,
// so they never compose shell commands or hand-edit big JSON files.
// opencode starts it from opencode.json; any MCP client can: `node cli/mcp.mjs`.
import { spawn } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DESIGN, LOOKS, BLOCKS, TYPES, resolveSpecPath, validateSpec } from "./lib/spec.mjs";
import { resolvePhoto } from "./lib/picks.mjs";
import { downloadImage } from "../tools/images/images.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPECS = path.join(ROOT, "specs");

// ------------------------------------------------------------------ helpers
// Every tool call runs in its own context, so when the user presses stop (MCP "notifications/cancelled")
// the scripts it started are really killed - with all their children (downloads, browsers).
const callContext = new AsyncLocalStorage();
const calls = new Map(); // request id -> { cancelled, children: Set }

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
  else {
    try {
      process.kill(-child.pid, "SIGTERM"); // whole process group
    } catch {
      child.kill("SIGTERM");
    }
  }
}
function cancelCall(id) {
  const c = calls.get(id);
  if (!c) return;
  c.cancelled = true;
  for (const ch of c.children) killTree(ch);
}
const isCancelled = () => Boolean(callContext.getStore()?.cancelled);

/** Run one of the repo's own scripts and return everything it printed. */
function runScript(rel, args, { timeoutMs = 15 * 60 * 1000 } = {}) {
  const ctx = callContext.getStore();
  if (ctx?.cancelled) return Promise.resolve({ code: 1, out: "(stopped by the user)" });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, rel), ...args], {
      cwd: ROOT,
      windowsHide: true,
      detached: process.platform !== "win32", // own process group, so a stop kills its children too
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    ctx?.children.add(child);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => {
      out += "\n(stopped: took too long)";
      killTree(child);
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      ctx?.children.delete(child);
      if (ctx?.cancelled) out += "\n(stopped by the user)";
      resolve({ code, out: out.replace(/\x1b\[[0-9;]*m/g, "").trim() });
    });
  });
}

/** Commands in script output -> the matching tool names, so agents keep using tools. */
const toToolHints = (text) =>
  text
    .replace(/npm run assets -- (\S+)/g, "video_find_media (spec: $1)")
    .replace(/npm run make -- (\S+) --restart/g, "video_make_video (spec: $1, restart: true)")
    .replace(/npm run make -- (\S+)/g, "video_make_video (spec: $1)")
    .replace(/npm run stop/g, "video_stop_render")
    .replace(/npm run check -- (\S+)/g, "video_check (spec: $1)")
    .replace(/npm run scenes -- (\S+)/g, "video_list_scenes (spec: $1)")
    .replace(/npm run pexels -- /g, "video_search_videos ")
    .replace(/npm run images -- /g, "video_search_photos ")
    .replace(/npm run status/g, "video_status");

function specFile(spec) {
  const p = resolveSpecPath(String(spec || "")) || resolveSpecPath(path.join("specs", `${String(spec || "").replace(/\.json$/, "")}.json`));
  if (!p) throw new Error(`spec "${spec}" not found. Start one with video_new_video. Specs: ${listSpecs().join(", ") || "none"}`);
  // relative path: shorter, and what the scripts then print back is easy to reuse
  return path.relative(ROOT, p).split(path.sep).join("/");
}
function listSpecs() {
  try {
    return readdirSync(SPECS).filter((f) => f.endsWith(".json")).map((f) => `specs/${f}`);
  } catch {
    return [];
  }
}

const readRaw = (file) => JSON.parse(readFileSync(path.resolve(ROOT, file), "utf8").replace(/^﻿/, ""));
const writeRaw = (file, raw) => writeFileSync(path.resolve(ROOT, file), JSON.stringify(raw, null, 2) + "\n");

/** Find a scene by id ("51-stock") or position (51 or "#51"). Returns its index. */
function sceneIndex(raw, scene) {
  const scenes = raw.scenes || [];
  const s = String(scene ?? "").trim();
  let i = scenes.findIndex((x) => x && x.id === s);
  if (i < 0 && /^#?\d+$/.test(s)) i = Number(s.replace("#", "")) - 1;
  if (i < 0 || i >= scenes.length) throw new Error(`scene "${scene}" not found. Use an id like "${scenes[0]?.id ?? "01-stock"}" or a position 1-${scenes.length} (video_list_scenes shows them).`);
  return i;
}

/** Errors from the checker that are about one scene (by id), plus how many others exist. */
function problemsFor(file, id) {
  const raw = readRaw(file);
  const { errors, fixes } = validateSpec(raw, { file: path.basename(file) });
  const mine = errors.filter((e) => e.includes(`(${id},`) || e.includes(`"${id}"`));
  const notes = fixes.filter((e) => e.includes(`(${id},`) || e.includes(`"${id}"`));
  return { mine, notes, others: errors.length - mine.length };
}

const sceneSummary = (file, i) => {
  const raw = readRaw(file);
  const s = raw.scenes[i];
  const p = problemsFor(file, s.id);
  return [
    `scene #${i + 1} "${s.id}" now:`,
    JSON.stringify(s, null, 2),
    p.mine.length ? `\nPROBLEMS with this scene:\n${p.mine.map((e) => `- ${e}`).join("\n")}` : "\nthis scene is OK.",
    p.notes.length ? p.notes.map((e) => `note: ${e}`).join("\n") : "",
    p.others ? `(${p.others} problem(s) in other scenes - video_check lists them)` : "",
  ]
    .filter(Boolean)
    .join("\n");
};

// ------------------------------------------------------------------ tools
const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const specArg = str('the spec, e.g. "specs/my-video.json" or just "my-video"');
const sceneArg = str('scene id like "07-stock", or its position like "7"');

const TOOLS = [
  {
    name: "new_video",
    description:
      "Step 1. Create a new video spec with the right number of scenes for the length, and a varied rhythm of footage and design screens. Returns the spec path. Then fill every WRITE value with video_update_scene.",
    inputSchema: {
      type: "object",
      properties: {
        topic: str("what the video is about, a few words"),
        platform: str("where it goes: youtube (16:9) or shorts / tiktok / reels / instagram (9:16)", { enum: ["youtube", "shorts", "tiktok", "reels", "instagram"] }),
        length: str('how long, as the user said it: "45", "90", "1:30", "3-4m", "180-240" (a range uses the middle)'),
        subject: str(
          'IMPORTANT when the video is about one specific named thing - a game, person, product, brand, film, city or event (e.g. "GTA 6", "Elon Musk", "iPhone 17", "Eiffel Tower"). Half the footage then becomes real photos of it, and photo searches include it automatically. Leave empty only for general topics (e.g. "why the sea is salty").',
        ),
        facts: str(
          'What you found with your web search tool BEFORE calling this: real dates, numbers, names, quotes, and where from. Required for news, recent events, people, products, games. For a timeless topic (e.g. "why the sea is salty") write "timeless topic".',
        ),
      },
      required: ["topic", "platform", "length", "facts"],
    },
    run: async ({ topic, platform, length, subject, facts }) => {
      const args = [topic, "--for", platform, "--seconds", String(length)];
      if (subject && String(subject).trim()) args.push("--subject", String(subject).trim());
      if (facts && String(facts).trim()) args.push("--facts", String(facts).trim());
      const r = await runScript("cli/new.mjs", args);
      return toToolHints(r.out).replace(/edit (specs\/\S+): replace EVERY value/g, "fill $1 with video_update_scene: replace EVERY value");
    },
  },
  {
    name: "list_scenes",
    description: "One line per scene: position, id, type, sentence, on-screen text, media picked or not. Use this instead of reading the JSON file.",
    inputSchema: { type: "object", properties: { spec: specArg }, required: ["spec"] },
    run: async ({ spec }) => toToolHints((await runScript("cli/scenes.mjs", [specFile(spec)])).out),
  },
  {
    name: "get_scene",
    description: "Show one scene's full JSON (all its fields).",
    inputSchema: { type: "object", properties: { spec: specArg, scene: sceneArg }, required: ["spec", "scene"] },
    run: async ({ spec, scene }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      const i = sceneIndex(raw, scene);
      return `scene #${i + 1} of ${raw.scenes.length}:\n${JSON.stringify(raw.scenes[i], null, 2)}`;
    },
  },
  {
    name: "update_scene",
    description:
      'Change fields of ONE scene. "set" merges fields into it, e.g. {"say": "One spoken sentence.", "query": "dog running beach"} or {"type": "photo", "photo": "Eiffel Tower 1889"} or {"stockId": 855986}. "unset" removes fields, e.g. ["stockId"]. Returns the scene and any problems with it.',
    inputSchema: {
      type: "object",
      properties: {
        spec: specArg,
        scene: sceneArg,
        set: { type: "object", description: "fields to set on the scene", additionalProperties: true },
        unset: { type: "array", items: { type: "string" }, description: "field names to remove" },
      },
      required: ["spec", "scene"],
    },
    run: async ({ spec, scene, set = {}, unset = [] }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      const i = sceneIndex(raw, scene);
      const before = raw.scenes[i].photoUrl;
      if (set && typeof set === "object") {
        if ("id" in set) delete set.id; // ids stay stable (voice files are named after them)
        Object.assign(raw.scenes[i], set);
      }
      for (const k of Array.isArray(unset) ? unset : []) if (k !== "id") delete raw.scenes[i][k];
      // a chosen photo is checked right now (not at render time): it must really download as an image
      let photoNote = "";
      if (set && set.photoUrl) {
        const url = resolvePhoto(set.photoUrl);
        const bad = (why) => {
          if (before) raw.scenes[i].photoUrl = before;
          else delete raw.scenes[i].photoUrl;
          return `PHOTO NOT SAVED: "${set.photoUrl}" ${why}. Use a CODE exactly as video_search_photos prints it (like "PW4ZN"), or search again.`;
        };
        if (!url) photoNote = bad("is not a code from the last photo searches");
        else if (!/^https?:\/\//i.test(url)) photoNote = bad("is not a code or an https:// link");
        else {
          try {
            const d = await downloadImage(url, path.join(ROOT, "my-video", ".tmp", `check-${raw.scenes[i].id}`));
            photoNote = d.width < 640 ? `photo OK but small (${d.width}x${d.height}) - it will look soft; a bigger one is better.` : `photo checked: real image, ${d.width}x${d.height}.`;
          } catch (e) {
            photoNote = bad(`does not download as an image (${e.message})`);
          }
        }
      }
      writeRaw(file, raw);
      return [photoNote, sceneSummary(file, i)].filter(Boolean).join("\n");
    },
  },
  {
    name: "add_scene",
    description: 'Insert a new scene after another one. "scene" is the full scene, e.g. {"type": "text", "say": "...", "headline": "..."}. Gets a fresh id.',
    inputSchema: {
      type: "object",
      properties: { spec: specArg, after: str("id or position to insert after (0 = at the start)"), scene: { type: "object", additionalProperties: true } },
      required: ["spec", "after", "scene"],
    },
    run: async ({ spec, after, scene }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      const at = String(after) === "0" ? -1 : sceneIndex(raw, after);
      const ids = new Set(raw.scenes.map((s) => s.id));
      let n = raw.scenes.length + 1;
      let id = `${String(n).padStart(2, "0")}-${scene.type || "scene"}`;
      while (ids.has(id)) id = `${String(++n).padStart(2, "0")}-${scene.type || "scene"}`;
      raw.scenes.splice(at + 1, 0, { id, ...scene, id });
      writeRaw(file, raw);
      return sceneSummary(file, at + 1);
    },
  },
  {
    name: "remove_scene",
    description: "Delete one scene (e.g. when the video is longer than asked).",
    inputSchema: { type: "object", properties: { spec: specArg, scene: sceneArg }, required: ["spec", "scene"] },
    run: async ({ spec, scene }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      const i = sceneIndex(raw, scene);
      const [gone] = raw.scenes.splice(i, 1);
      writeRaw(file, raw);
      const { spec: v } = validateSpec(raw, { file: path.basename(file) });
      return `removed scene #${i + 1} "${gone.id}". Now ${raw.scenes.length} scenes, about ${v.estimatedSeconds}s of voice${raw.seconds ? ` (target ${raw.seconds}s)` : ""}.`;
    },
  },
  {
    name: "update_video",
    description: `Change video-wide settings. "set" may hold: "title"; "look" (${Object.keys(LOOKS).join(", ")}) or "accent" ("#D9772B"); "design": {"font", "captions" (${DESIGN.captions.join("/")}), "grade" (${DESIGN.grade.join("/")}), "texture" (${DESIGN.texture.join("/")}), "transition" (${DESIGN.transition.join("/")})}; "brand" (a name from video_brand_kit); "seconds" (target length).`,
    inputSchema: { type: "object", properties: { spec: specArg, set: { type: "object", additionalProperties: true } }, required: ["spec", "set"] },
    run: async ({ spec, set }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      for (const [k, v] of Object.entries(set || {})) {
        if (k === "scenes" || k === "slug") continue;
        if (k === "design" && v && typeof v === "object") raw.design = { ...(raw.design || {}), ...v };
        else raw[k] = v;
      }
      writeRaw(file, raw);
      const { errors, fixes, spec: s } = validateSpec(raw, { file: path.basename(file) });
      const top = [...fixes, ...errors].filter((e) => !/^scene #/.test(e));
      return `saved. title "${s.title}", ${s.width}x${s.height}, design ${JSON.stringify(s.design)}, accent ${s.theme.accent}.${top.length ? `\n${top.map((e) => `- ${e}`).join("\n")}` : ""}`;
    },
  },
  {
    name: "check",
    description: "Step 2. Check the whole spec. Lists every problem with the scene id and the exact fix. Repeat until it says SPEC OK.",
    inputSchema: { type: "object", properties: { spec: specArg }, required: ["spec"] },
    run: async ({ spec }) => toToolHints((await runScript("cli/check.mjs", [specFile(spec)], { timeoutMs: 5 * 60 * 1000 })).out),
  },
  {
    name: "search_videos",
    description: "Search real Pexels VIDEOS. Returns ~20 with id, length, size, title, tags. Choose one, then video_update_scene with {\"stockId\": <id>}.",
    inputSchema: {
      type: "object",
      properties: { words: str('2-4 plain words, e.g. "crowd cheering stadium"'), aspect: str("16:9 or 9:16", { enum: ["16:9", "9:16"] }), min_seconds: { type: "number", description: "only clips at least this long" } },
      required: ["words"],
    },
    run: async ({ words, aspect, min_seconds }) => {
      const args = [words];
      if (aspect) args.push("--aspect", aspect);
      if (min_seconds) args.push("--min", String(min_seconds));
      return toToolHints((await runScript("cli/pexels.mjs", args, { timeoutMs: 90000 })).out).replace(/in the scene set "stockId": <id>/, 'video_update_scene with {"stockId": <id>}');
    },
  },
  {
    name: "search_photos",
    description: "Search REAL photos (Wikimedia Commons, Openverse, Internet Archive, web) of a specific person, place, event, game or product. Returns each photo with a short CODE (like PW4ZN), size, licence, title and description. Choose one, then video_update_scene with {\"type\": \"photo\", \"photo\": \"what it shows\", \"photoUrl\": \"<the CODE>\"} - the code, never a copied URL.",
    inputSchema: { type: "object", properties: { words: str('the exact subject, e.g. "Eiffel Tower 1889"'), aspect: str("16:9 or 9:16", { enum: ["16:9", "9:16"] }) }, required: ["words"] },
    run: async ({ words, aspect }) => {
      const args = [words];
      if (aspect) args.push("--aspect", aspect);
      return toToolHints((await runScript("cli/images.mjs", args, { timeoutMs: 90000 })).out);
    },
  },
  {
    name: "find_media",
    description:
      "Step 3 (required before video_make_video). Finds and downloads media for EVERY footage scene, saves each pick into the spec, and reports per scene what it got (title, tags, length, source, licence, word matches, other options). Runs until all scenes are done - just wait for it. Then handle each CHECK line (video_update_scene with another stockId / photoUrl, or new words and unset the pick) and call it again if you changed picks.",
    inputSchema: { type: "object", properties: { spec: specArg }, required: ["spec"] },
    run: async ({ spec }) => {
      const file = specFile(spec);
      const reports = [];
      let last = "";
      for (let round = 1; round <= 12 && !isCancelled(); round++) {
        const r = await runScript("my-video/scripts/pipeline.mjs", [file, "--assets"], { timeoutMs: 5 * 60 * 1000 });
        reports.push(r.out.split("\n").filter((l) => !/^\[\d\/\d\]|^media \d+ \(scene|^media \d+\/\d+ |^\s+skipped |^spec OK$/.test(l)).join("\n"));
        if (!/ASSETS NOT DONE/.test(r.out) || r.code !== 0) break;
        const now = (r.out.match(/media: (\d+) of/) || [])[1];
        if (now === last) break; // no progress: stop and report
        last = now;
      }
      return toToolHints(reports.join("\n\n----- next batch -----\n\n"));
    },
  },
  {
    name: "make_video",
    description: "Step 4. Starts the render in the background and returns at once. Then tell the user the line it gives you and STOP: no status checks, no waiting. The user gets a progress window and a notification. The user wants changes while it is still rendering (\"cancel and redo\")? Make the changes, then call this with restart: true - it stops the old render and starts a new one.",
    inputSchema: {
      type: "object",
      properties: { spec: specArg, restart: { type: "boolean", description: "true = stop the render already running for this video and start again with the current spec. Only when the user wants it redone." } },
      required: ["spec"],
    },
    run: async ({ spec, restart }) =>
      toToolHints((await runScript("my-video/scripts/pipeline.mjs", restart ? [specFile(spec), "--restart"] : [specFile(spec)], { timeoutMs: 5 * 60 * 1000 })).out.split("\n").slice(-14).join("\n")),
  },
  {
    name: "stop_render",
    description: "Stops the background render when the user asks to stop or cancel it (no new render). To stop AND render again, use video_make_video with restart: true instead.",
    inputSchema: { type: "object", properties: { spec: { ...specArg, description: "the video to stop (optional: without it, every running render stops)" } } },
    run: async ({ spec }) => toToolHints((await runScript("cli/stop.mjs", spec ? [path.basename(specFile(spec), ".json")] : [], { timeoutMs: 60000 })).out),
  },
  {
    name: "status",
    description: "ONLY when the user asks how far the video is, or for the link: progress %, time left, or the VIDEO LINK when done. Never call it on your own.",
    // never an empty "properties": opencode drops it and LM Studio then rejects every request
    inputSchema: { type: "object", properties: { spec: { ...specArg, description: "the video (optional: without it, the most recent one)" } } },
    run: async ({ spec } = {}) => toToolHints((await runScript("cli/status.mjs", spec ? [path.basename(specFile(spec), ".json")] : [], { timeoutMs: 120000 })).out),
  },
  {
    name: "brand_kit",
    description: "For a product/SaaS video: grabs a website's colours, fonts, logo and desktop/mobile screenshots. Then video_update_video with {\"brand\": \"<name>\"} and use the screenshots in browser/phone blocks.",
    inputSchema: { type: "object", properties: { url: str("the website, https://..."), name: str("short name for the brand (optional)") }, required: ["url"] },
    run: async ({ url, name }) => toToolHints((await runScript("cli/brand.mjs", name ? [url, "--name", name] : [url], { timeoutMs: 3 * 60 * 1000 })).out),
  },
  {
    name: "look_at_scene",
    description: "Only for models that can see images, and only after the video was made: returns a picture of one scene at a moment, to judge the shot or the design.",
    inputSchema: { type: "object", properties: { spec: specArg, scene: sceneArg, second: { type: "number", description: "seconds into the scene (default 1.5)" } }, required: ["spec", "scene"] },
    run: async ({ spec, scene, second = 1.5 }) => {
      const file = specFile(spec);
      const raw = readRaw(file);
      const i = sceneIndex(raw, scene);
      const slug = raw.slug || path.basename(file, ".json");
      const r = await runScript("cli/frame.mjs", [slug, raw.scenes[i].id, String(second)], { timeoutMs: 3 * 60 * 1000 });
      const png = (r.out.match(/([A-Za-z]:[\\/][^\s]+\.png|outputs[\\/][^\s]+\.png)/) || [])[1];
      const abs = png && (path.isAbsolute(png) ? png : path.join(ROOT, png));
      if (!abs || !existsSync(abs)) return r.out || "no picture - make the video first (video_make_video), and wait until the user says it is done";
      return [{ type: "text", text: `scene #${i + 1} "${raw.scenes[i].id}" at ${second}s:` }, { type: "image", data: readFileSync(abs).toString("base64"), mimeType: "image/png" }];
    },
  },
];

// Friendly names shown by MCP clients instead of the raw tool id (MCP "title" + annotations).
const LABELS = {
  new_video: ["Create video plan", { readOnlyHint: false }],
  list_scenes: ["List scenes", { readOnlyHint: true }],
  get_scene: ["Read scene", { readOnlyHint: true }],
  update_scene: ["Edit scene", { readOnlyHint: false, idempotentHint: true }],
  add_scene: ["Add scene", { readOnlyHint: false }],
  remove_scene: ["Remove scene", { readOnlyHint: false, destructiveHint: true }],
  update_video: ["Set video style", { readOnlyHint: false, idempotentHint: true }],
  check: ["Check script", { readOnlyHint: true }],
  search_videos: ["Search Pexels videos", { readOnlyHint: true, openWorldHint: true }],
  search_photos: ["Search real photos", { readOnlyHint: true, openWorldHint: true }],
  find_media: ["Find and check media", { readOnlyHint: false, openWorldHint: true }],
  make_video: ["Render video", { readOnlyHint: false }],
  status: ["Render status", { readOnlyHint: true }],
  stop_render: ["Stop render", { readOnlyHint: false, destructiveHint: true }],
  brand_kit: ["Grab brand kit", { readOnlyHint: false, openWorldHint: true }],
  look_at_scene: ["Look at scene", { readOnlyHint: true }],
};

const INSTRUCTIONS = `THE USER COMES FIRST: if the user says wait, stop, hold on, no, or asks a question, stop working at once - call no more tools - answer them and wait for their go.
Facts first: for news, recent events, numbers, people or products, use your web search tool BEFORE writing, and pass what you found as "facts" to video_new_video. Never invent facts.
Video tools for this repo (also read AGENTS.md). Order: video_new_video -> fill every WRITE value with video_update_scene (one scene per call) -> video_check until SPEC OK -> video_find_media, then fix CHECK lines -> video_make_video -> tell the user and STOP.
Generic visuals: Pexels (video_search_videos, set "stockId"). A specific person/game/product/place/event: video_search_photos, set "type":"photo" + "photoUrl". A video ABOUT a named thing (a game, person, product...) must show it: pass "subject" to video_new_video, and use real photos for every scene that names something specific.
Files or folders the user points you to (brand docs, a design .md, uploads, anywhere on the computer): read them with your read tool, read-only, and follow them exactly (facts, colours, fonts, CSS). Never edit or run anything outside this repo.
Scene types: ${TYPES.join(", ")}. Blocks: ${BLOCKS.join(", ")}. Never write scripts, and never read this repo's my-video/, tools/, outputs/, archive/ folders.`;

// ------------------------------------------------------------------ JSON-RPC over stdio
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const replyError = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return reply(id, {
      protocolVersion: params?.protocolVersion || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "video", version: "1.0.0" },
      instructions: INSTRUCTIONS,
    });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") {
    return reply(id, {
      tools: TOOLS.map(({ name, description, inputSchema }) => {
        const [title, hints] = LABELS[name] || [name, {}];
        return { name, title, description, inputSchema, annotations: { title, ...hints } };
      }),
    });
  }
  if (method === "tools/call") {
    const tool = TOOLS.find((t) => t.name === params?.name);
    if (!tool) return reply(id, { content: [{ type: "text", text: `unknown tool ${params?.name}` }], isError: true });
    const ctx = { cancelled: false, children: new Set() };
    calls.set(id, ctx);
    try {
      const out = await callContext.run(ctx, () => tool.run(params?.arguments || {}));
      if (ctx.cancelled) return; // the client stopped this call: no answer expected
      const content = Array.isArray(out) ? out : [{ type: "text", text: String(out || "(no output)") }];
      return reply(id, { content });
    } catch (e) {
      if (ctx.cancelled) return;
      return reply(id, { content: [{ type: "text", text: `ERROR: ${e.message}` }], isError: true });
    } finally {
      calls.delete(id);
    }
  }
  if (method === "notifications/cancelled") return cancelCall(params?.requestId);
  if (id !== undefined && id !== null) return replyError(id, -32601, `method not found: ${method}`);
  // notifications (initialized, cancelled...) need no answer
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    handle(msg).catch((e) => msg.id != null && replyError(msg.id, -32603, e.message));
  }
});
// client gone (opencode closed or restarted): stop everything we started
const stopAll = () => {
  for (const id of calls.keys()) cancelCall(id);
  setTimeout(() => process.exit(0), 300);
};
process.stdin.on("end", stopAll);
process.on("SIGTERM", stopAll);
process.on("SIGINT", stopAll);
