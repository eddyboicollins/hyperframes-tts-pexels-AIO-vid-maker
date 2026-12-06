#!/usr/bin/env node
// npm run transcribe -- V7K2Q [--lang en] [--find "words"] [--from 1:00 --to 3:00]
// What is said in a web video, with times: "[1:05-1:12] text". Uses the video's own captions
// (YouTube has them for almost everything); without captions it uses a local speech model if installed.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ENGINE, ffmpegPath } from "./lib/paths.mjs";
import { run } from "./lib/run.mjs";
import { clock, resolveVideo, toSec, ytdlp } from "./lib/webvideo.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const target = argv.find((a, i) => !a.startsWith("--") && !argv[i - 1]?.startsWith("--"));
const lang = String(opt("--lang", "en")).toLowerCase();
const find = opt("--find", "");
const from = opt("--from") ? toSec(opt("--from")) : 0;
const to = opt("--to") ? toSec(opt("--to")) : Infinity;
if (!target) {
  console.log('usage: npm run transcribe -- V7K2Q [--lang en] [--find "words"] [--from 1:00 --to 3:00]');
  process.exit(1);
}

const TMP = path.join(ENGINE, ".tmp", "transcripts");
mkdirSync(TMP, { recursive: true });

/** WebVTT (incl. YouTube's rolling auto-captions) -> [{start, end, text}] without repeats */
function parseVtt(vtt) {
  const cues = [];
  for (const block of vtt.replace(/\r/g, "").split(/\n\n+/)) {
    const m = block.match(/(\d+:)?(\d+):(\d+)\.(\d+)\s+-->\s+(\d+:)?(\d+):(\d+)\.(\d+)/);
    if (!m) continue;
    const t = (h, mm, ss, ms) => (Number((h || "0:").slice(0, -1)) * 3600 + Number(mm) * 60 + Number(ss) + Number(ms) / 1000);
    const lines = block
      .split("\n")
      .slice(block.split("\n").findIndex((l) => l.includes("-->")) + 1)
      .map((l) => l.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").trim())
      .filter(Boolean);
    cues.push({ start: t(m[1], m[2], m[3], m[4]), end: t(m[5], m[6], m[7], m[8]), lines });
  }
  const out = [];
  let prev = [];
  for (const c of cues) {
    const fresh = c.lines.filter((l) => !prev.includes(l));
    prev = c.lines;
    if (c.end - c.start < 0.05) continue; // YouTube's 10 ms "carry over" cues
    for (const l of fresh) out.push({ start: c.start, end: c.end, text: l });
  }
  return out;
}

/** Glue short pieces into readable lines of up to ~9 s, cut at sentence ends. */
function group(pieces) {
  const out = [];
  let cur = null;
  for (const p of pieces) {
    if (cur && p.start - cur.end < 1.5 && p.end - cur.start < 9 && !/[.!?]$/.test(cur.text)) {
      cur.text += " " + p.text;
      cur.end = p.end;
    } else {
      if (cur) out.push(cur);
      cur = { ...p };
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function fromCaptions(url, id) {
  for (const langs of [`${lang}.*,${lang}`, ".*-orig"]) {
    for (const f of readdirSync(TMP).filter((f) => f.startsWith(id + "."))) rmSync(path.join(TMP, f), { force: true });
    await ytdlp(["--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", `${langs},-live_chat`, "--sub-format", "vtt/best", "-o", path.join(TMP, `${id}.%(ext)s`), url], { allowFail: true });
    const files = readdirSync(TMP).filter((f) => f.startsWith(id + ".") && f.endsWith(".vtt"));
    // prefer human captions (no "-orig"/auto marker) in the asked language
    const pick = files.find((f) => f === `${id}.${lang}.vtt`) || files.find((f) => f.includes(`.${lang}`)) || files[0];
    if (pick) {
      const pieces = parseVtt(readFileSync(path.join(TMP, pick), "utf8"));
      for (const f of files) rmSync(path.join(TMP, f), { force: true });
      if (pieces.length) return { pieces, source: `captions (${pick.split(".").slice(1, -1).join(".")})` };
    }
  }
  return null;
}

async function fromSpeech(url, id, duration) {
  let tr;
  try {
    tr = await import("@huggingface/transformers");
  } catch {
    return { error: "this video has no captions. Pick another video (most YouTube videos have captions). (Optional, for the user: `npm install @huggingface/transformers` adds a local speech model for videos without captions.)" };
  }
  if (duration && duration > 1800) return { error: "no captions and the video is over 30 min - too long to transcribe here. Pick a shorter video or one with captions." };
  const audio = path.join(TMP, `${id}.audio`);
  await ytdlp(["-f", "ba/b", "-o", audio, "--force-overwrites", url]);
  const raw = audio + ".f32";
  await run(ffmpegPath(), ["-v", "error", "-y", "-i", audio, "-ac", "1", "-ar", "16000", "-f", "f32le", raw], { capture: true, allowFail: true });
  rmSync(audio, { force: true });
  if (!existsSync(raw)) return { error: "could not read the audio of this video" };
  const pcm = readFileSync(raw);
  rmSync(raw, { force: true });
  process.stderr.write("transcribing with the local speech model (first time downloads it, ~150 MB)...\n");
  const asr = await tr.pipeline("automatic-speech-recognition", "onnx-community/whisper-base", { dtype: "q8" });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const res = await asr(samples, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, language: lang === "auto" ? undefined : lang });
  const pieces = (res.chunks || []).map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? (c.timestamp[0] ?? 0) + 3, text: c.text.trim() })).filter((p) => p.text);
  return { pieces, source: "local speech model (whisper-base)" };
}

try {
  const v = resolveVideo(target);
  const cache = path.join(TMP, `${v.code}.${lang}.json`);
  let data = existsSync(cache) ? JSON.parse(readFileSync(cache, "utf8")) : null;
  if (!data) {
    data = await fromCaptions(v.url, v.code);
    if (!data) data = await fromSpeech(v.url, v.code, v.duration);
    if (data.error) {
      console.log(`TRANSCRIPT FAILED for ${v.code}: ${data.error}`);
      process.exit(1);
    }
    data.lines = group(data.pieces);
    delete data.pieces;
    writeFileSync(cache, JSON.stringify(data));
  }
  let lines = data.lines.filter((l) => l.end >= from && l.start <= to);
  if (find) {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = new Set();
    lines.forEach((l, i) => {
      if (words.every((w) => l.text.toLowerCase().includes(w))) for (let k = i - 1; k <= i + 1; k++) if (lines[k]) hits.add(k);
    });
    lines = [...hits].sort((a, b) => a - b).map((i) => lines[i]);
    if (!lines.length) {
      console.log(`"${find}" is not said in ${v.code}${v.title ? ` "${v.title}"` : ""}. Try fewer or other words, or read it all without --find.`);
      process.exit(1);
    }
  }
  const MAX = 400;
  console.log(`TRANSCRIPT ${v.code}${v.title ? ` "${v.title}"` : ""} - from ${data.source}${find ? `, lines with "${find}" (+ the lines around them)` : ""}:\n`);
  for (const l of lines.slice(0, MAX)) console.log(`[${clock(l.start)}-${clock(Math.ceil(l.end))}] ${l.text}`);
  if (lines.length > MAX) console.log(`\n... ${lines.length - MAX} more lines. Read on with --from ${clock(lines[MAX].start)}, or jump with --find "words".`);
  console.log(`\nCut the moment you need: npm run cut -- ${v.code} --from <start> --to <end> --aspect <the video's aspect, e.g. 9:16>`);
} catch (e) {
  console.log(`TRANSCRIPT FAILED: ${e.message}`);
  process.exit(1);
}
