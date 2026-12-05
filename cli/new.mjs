#!/usr/bin/env node
// npm run new -- "topic" [--aspect 9:16|16:9] [--seconds 60] [--slug my-slug] [--force]
// Writes specs/<slug>.json with the right number of scenes and the right rhythm.
// The agent only replaces every "WRITE ..." value with real content.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SPECS, WORKSPACE } from "./lib/paths.mjs";
import { LOOKS, pickDesignFor } from "./lib/spec.mjs";

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
};
const valueFlags = new Set(["--aspect", "--seconds", "--slug"]);
const topic = argv.filter((a, i) => !a.startsWith("--") && !valueFlags.has(argv[i - 1])).join(" ").trim();
if (!topic) {
  console.log('usage: npm run new -- "your topic" --aspect 9:16 --seconds 60');
  process.exit(1);
}
const aspect = opt("--aspect", "9:16") === "16:9" ? "16:9" : "9:16";
const seconds = Math.max(15, Math.min(1800, Number(opt("--seconds", 60)) || 60));
const slug = (opt("--slug", topic) || topic)
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 48) || "my-video";
const file = path.join(SPECS, `${slug}.json`);
if (existsSync(file) && !argv.includes("--force")) {
  console.log(`${path.relative(WORKSPACE, file)} already exists. Edit it, or add --force to overwrite.`);
  process.exit(1);
}

// Old specs from earlier topics confuse agents (they read them and copy
// them). Move them out of sight into archive/<time>/ - nothing is deleted.
// This must NEVER stop a new video: a folder Windows won't move (open in a viewer,
// Explorer, a player...) is copied instead, or simply left where it is.
{
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dest = path.join(WORKSPACE, "archive", stamp);
  let moved = 0;
  let left = 0;
  const move = (from, sub) => {
    const to = path.join(dest, sub, path.basename(from));
    try {
      mkdirSync(path.join(dest, sub), { recursive: true });
      try {
        renameSync(from, to);
      } catch {
        cpSync(from, to, { recursive: true, force: true }); // locked: copy instead
        try {
          rmSync(from, { recursive: true, force: true });
        } catch {
          left++; // the locked bits stay; harmless, agents never read outputs/
        }
      }
      moved++;
    } catch {
      left++;
    }
  };
  if (existsSync(SPECS)) {
    for (const f of readdirSync(SPECS)) if (f.endsWith(".json") && f !== `${slug}.json`) move(path.join(SPECS, f), "specs");
    // old html scene files from earlier videos
    const scenes = path.join(SPECS, "scenes");
    if (existsSync(scenes)) for (const f of readdirSync(scenes)) move(path.join(scenes, f), path.join("specs", "scenes"));
  }
  // outputs/ is never touched: finished videos keep their links working
  // (other sessions may still be rendering or sharing them). Agents never read outputs/.
  if (moved) console.log(`moved ${moved} old spec(s) to archive/${stamp}/ (never open archive/)`);
  if (left) console.log(`(${left} old item(s) were in use and stayed put - that's fine, just continue)`);
}

// ~4.5 s per spoken sentence. Rhythm: 3 footage shots, then 1 design screen, repeat; end card last.
// Design screens rotate through different layouts so no two videos (or minutes) look alike.
const count = Math.max(4, Math.round(seconds / 4.5));
const S = (i) => `WRITE sentence ${i} about ${topic}.`;
const DESIGN_SLOTS = [
  (id, i) => ({ id: `${id}-text`, type: "text", say: S(i), kicker: "WRITE 1-3 word label", headline: "WRITE 3-7 word statement, *one key word* in stars" }),
  (id, i) => ({ id: `${id}-metric`, type: "metric", say: `WRITE sentence ${i} with a real number about ${topic}.`, value: "WRITE number like 73%", label: "WRITE what the number means" }),
  (id, i) => ({ id: `${id}-kinetic`, type: "block", block: "kinetic", say: S(i), words: ["WRITE", "3-5 punchy", "*words*"] }),
  (id, i) => ({ id: `${id}-panel`, type: "panel", say: S(i), panelTitle: "WRITE short title", rows: [{ label: "WRITE label", value: "WRITE value" }, { label: "WRITE label", value: "WRITE value" }, { label: "WRITE label", value: "WRITE value" }] }),
  (id, i) => ({ id: `${id}-chart`, type: "block", block: "chart", say: `WRITE sentence ${i} comparing real numbers.`, headline: "WRITE chart title", bars: [{ label: "WRITE", value: 10 }, { label: "WRITE", value: 20 }, { label: "WRITE", value: 30 }], unit: "WRITE unit or delete this line" }),
  (id, i) => ({ id: `${id}-split`, type: "split", say: S(i), left: { title: "WRITE before / myth", items: ["WRITE point", "WRITE point"] }, right: { title: "WRITE after / fact", items: ["WRITE point", "WRITE point"] } }),
];
const hash = (salt) => [...(slug + salt)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const offset = hash("slots") % DESIGN_SLOTS.length;
const scenes = [];
let css = 0;
for (let i = 1; i <= count; i++) {
  const id = String(i).padStart(2, "0");
  if (i === count) {
    scenes.push({ id: `${id}-end`, type: "end", say: "WRITE the closing sentence.", headline: "WRITE 2-5 word closing title" });
  } else if (i % 4 === 0) {
    scenes.push(DESIGN_SLOTS[(offset + css++) % DESIGN_SLOTS.length](id, i));
  } else {
    scenes.push({ id: `${id}-stock`, type: "stock", say: S(i), query: "WRITE 2-4 words for the Pexels video" });
  }
}

// a colour look + a design identity picked from the topic: a starting point, the agent should make it its own
const looks = Object.keys(LOOKS);
const look = looks[hash("") % looks.length];
const design = pickDesignFor(slug);
const spec = {
  slug,
  title: topic.replace(/\b\w/g, (c) => c.toUpperCase()),
  aspect,
  seconds,
  look,
  design,
  voice: "af_heart",
  speed: 1,
  scenes,
};
mkdirSync(SPECS, { recursive: true });
writeFileSync(file, JSON.stringify(spec, null, 2) + "\n");
const rel = path.relative(WORKSPACE, file).split(path.sep).join("/");
console.log(`created ${rel} (${count} scenes, about ${seconds}s, ${aspect})`);
console.log("");
console.log("next (AGENTS.md has the details):");
console.log(`  1. edit ${rel}: replace EVERY value that starts with WRITE ("say" = ONE sentence, under 28 words)`);
console.log(`     - decide each footage scene's source: Pexels video ("query"), a real photo ("type": "photo"), or a design screen`);
console.log(`     - make the look yours: "look" (${look}) and "design" (${JSON.stringify(design)}) - see AGENTS.md "Design the video"`);
if (count > 30) {
  console.log(`     - ${count} scenes is long: fill 20 scenes, run check, fix, then the next 20. Never rewrite the whole file at once.`);
}
console.log(`  2. npm run check -- ${rel}     (keeps the length at ${seconds}s: don't delete scenes)`);
console.log(`  3. npm run assets -- ${rel}    (finds media for every scene, shows what it got, you fix bad picks)`);
console.log(`  4. npm run make -- ${rel}`);
