#!/usr/bin/env node
// npm run pexels -- "words" [--aspect 9:16|16:9] [--limit 20] [--min 5]
// Text list of real Pexels VIDEOS with everything you need to choose without seeing them:
// id, length, size, orientation, title, tags, creator. Put the id you choose in a scene: "stockId": 855986
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { ENGINE, PEXELS } from "./lib/paths.mjs";
import { run } from "./lib/run.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const valued = new Set(["--aspect", "--limit", "--min"]);
const q = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1])).join(" ").trim();
if (!q) {
  console.log('usage: npm run pexels -- "dog running beach" [--aspect 9:16] [--limit 20] [--min 5]');
  process.exit(1);
}
const aspect = opt("--aspect", "");
const limit = Math.min(40, Number(opt("--limit", 20)) || 20);
const minLen = Number(opt("--min", 0)) || 0;

mkdirSync(path.join(ENGINE, ".tmp"), { recursive: true });
const out = path.join(ENGINE, ".tmp", `pexels-${Date.now()}.jsonl`);
const args = [PEXELS, "search", "-q", q, "--type", "video", "--limit", String(limit), "--out", out];
if (aspect === "16:9") args.push("--orientation", "landscape");
await run(process.execPath, args, { capture: true, allowFail: true });
const recs = existsSync(out)
  ? readFileSync(out, "utf8").split(/\r?\n/).filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l)).filter((r) => r.type === "video")
  : [];
rmSync(out, { force: true });

const want = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
const list = recs.filter((r) => !minLen || (r.duration ?? 0) >= minLen);
if (!list.length) {
  console.log(`no Pexels videos for "${q}"${minLen ? ` at ${minLen}s+` : ""}. Try fewer or more common words, or a real photo: npm run images -- "${q}"`);
  process.exit(0);
}
console.log(`Pexels videos for "${q}" (${list.length}) - choose by title, tags and length:\n`);
for (const r of list) {
  const hay = `${r.title} ${(r.tags || []).join(" ")}`.toLowerCase();
  const hits = want.filter((w) => hay.includes(w));
  const fit = aspect === "9:16" ? (r.height > r.width ? "portrait (fills 9:16)" : "landscape (shown centred on 9:16)") : r.orientation;
  console.log(`id ${r.id} | ${r.duration ?? "?"}s | ${r.width}x${r.height} ${fit} | ${r.quality || ""} | matches: ${hits.length}/${want.length}`);
  console.log(`   "${String(r.title || "(no title)").slice(0, 100)}"`);
  if (r.tags?.length) console.log(`   tags: ${r.tags.slice(0, 12).join(", ")}`);
  console.log(`   by ${r.creator?.name || "?"} | ${r.pageUrl}`);
}
console.log(`\nto use one: in the scene set "stockId": <id>  (keep "query" too). A clip should be at least as long as its sentence (~4-6s).`);
