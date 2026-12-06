// Videos from YouTube, TikTok, X, Facebook, Instagram... via yt-dlp (a standalone program from
// github.com/yt-dlp/yt-dlp, fetched into tools/bin on first use - no Python, nothing system-wide).
// Clips cut from them live in my-video/public/clips/<CODE>.mp4 and are used in scenes as "clip": "<CODE>".
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ENGINE, WORKSPACE } from "./paths.mjs";
import { run } from "./run.mjs";

const BIN_DIR = path.join(WORKSPACE, "tools", "bin");
const ASSET = { win32: "yt-dlp.exe", darwin: "yt-dlp_macos", linux: process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux" }[process.platform];
export const YTDLP = path.join(BIN_DIR, process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
export const CLIPS_DIR = path.join(ENGINE, "public", "clips");
const INDEX = path.join(CLIPS_DIR, "clips.json");
export const CLIP_RE = /^C[0-9A-Z]{4}$/;

/** yt-dlp path; downloads the official standalone build the first time (~20 MB). */
export async function ensureYtdlp(log = (m) => process.stderr.write(m + "\n")) {
  if (existsSync(YTDLP) && statSync(YTDLP).size > 1e6) return YTDLP;
  if (!ASSET) throw new Error(`no yt-dlp build for ${process.platform}`);
  mkdirSync(BIN_DIR, { recursive: true });
  log("first use: downloading yt-dlp (video downloader, ~20 MB, once)...");
  const r = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ASSET}`, { redirect: "follow", signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`could not download yt-dlp (HTTP ${r.status}) - check internet and try again`);
  const tmp = YTDLP + ".part";
  writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  if (process.platform !== "win32") chmodSync(tmp, 0o755);
  renameSync(tmp, YTDLP);
  return YTDLP;
}

/** Run yt-dlp; returns stdout. Keeps it quiet, no config files from the machine. */
export async function ytdlp(args, { allowFail = false } = {}) {
  const bin = await ensureYtdlp();
  const r = await run(bin, ["--ignore-config", "--no-warnings", "--no-progress", ...args], { capture: true, allowFail: true });
  if (r.code !== 0 && !allowFail) {
    const msg = (r.err || r.out).trim().split("\n").filter((l) => /ERROR/.test(l)).pop() || (r.err || r.out).trim().split("\n").pop() || "failed";
    throw new Error(msg.replace(/^ERROR:\s*/, "").slice(0, 300));
  }
  return r.out;
}

/** "1:23", "01:02:03", "83", "83.5s" -> seconds */
export function toSec(v) {
  if (typeof v === "number") return v;
  const s = String(v ?? "").trim().replace(/s$/i, "");
  if (!s) return NaN;
  return s.split(":").reduce((acc, p) => acc * 60 + Number(p), 0);
}
export const clock = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

export function loadClips() {
  try {
    return JSON.parse(readFileSync(INDEX, "utf8"));
  } catch {
    return {};
  }
}
export function saveClip(code, info) {
  const all = loadClips();
  all[code] = info;
  mkdirSync(CLIPS_DIR, { recursive: true });
  writeFileSync(INDEX, JSON.stringify(all, null, 1));
}
/** "C7K2Q" -> { file, width, height, duration, url, title, ... } or null */
export function resolveClip(code) {
  const c = String(code || "").trim().toUpperCase();
  if (!CLIP_RE.test(c)) return null;
  const info = loadClips()[c];
  return info && existsSync(path.join(CLIPS_DIR, info.file)) ? { code: c, ...info } : null;
}

/** Stable code for (url, from, to, area): C + 4 base-36 chars. */
export function clipCode(...parts) {
  let h = 2166136261;
  for (const c of parts.join("|")) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return "C" + (h % 1679616).toString(36).toUpperCase().padStart(4, "0");
}

// ---- web video codes ("V7K2Q" -> url), so agents never copy long URLs by hand
const VIDEOS = path.join(ENGINE, ".tmp", "web-videos.json");
export const VIDEO_RE = /^V[0-9A-Z]{4}$/;
const loadVideos = () => {
  try {
    return JSON.parse(readFileSync(VIDEOS, "utf8"));
  } catch {
    return {};
  }
};
export function saveVideos(list) {
  const all = loadVideos();
  for (const v of list) {
    v.code = clipCode("video", v.url).replace(/^C/, "V");
    all[v.code] = { url: v.url, title: v.title || "", duration: v.duration ?? null, uploader: v.uploader || "", site: v.site || "" };
  }
  mkdirSync(path.dirname(VIDEOS), { recursive: true });
  writeFileSync(VIDEOS, JSON.stringify(all, null, 1));
  return list;
}
/** "V7K2Q" or a URL -> { url, title, ... }; throws a clear error otherwise */
export function resolveVideo(value) {
  const v = String(value || "").trim();
  if (VIDEO_RE.test(v.toUpperCase())) {
    const hit = loadVideos()[v.toUpperCase()];
    if (!hit) throw new Error(`video code "${v}" is unknown - search again (npm run webvideos -- "words") and use a code it prints`);
    return { code: v.toUpperCase(), ...hit };
  }
  if (/^https?:\/\//i.test(v)) {
    const [saved] = saveVideos([{ url: v }]);
    return { ...saved, ...loadVideos()[saved.code] };
  }
  throw new Error(`"${v}" is not a video code (like V7K2Q) or an https:// link`);
}

export const SITES = {
  youtube: "YouTube",
  tiktok: "TikTok",
  x: "X / Twitter",
  facebook: "Facebook",
  instagram: "Instagram",
};
