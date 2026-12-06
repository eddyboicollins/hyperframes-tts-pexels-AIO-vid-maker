#!/usr/bin/env node
// npm run watch [-- <slug>]
// A live progress view FOR PEOPLE (not agents): progress bar, current step, time left.
// `npm run make` opens it in its own window automatically on Windows.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { OUTPUTS } from "./lib/paths.mjs";
import { fmtLeft } from "./lib/progress.mjs";

const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const latest = () => {
  if (!existsSync(OUTPUTS)) return null;
  return (
    readdirSync(OUTPUTS)
      .map((d) => path.join(OUTPUTS, d, "progress.json"))
      .filter((p) => existsSync(p))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] || null
  );
};
const file = () => (arg ? path.join(OUTPUTS, path.basename(arg, ".json"), "progress.json") : latest());

const STEPS = {
  pexels: "Finding videos and photos",
  voice: "Recording the voiceover",
  trim: "Cleaning up the audio",
  build: "Putting the scenes together",
  render: "Rendering the video",
  verify: "Checking the final video",
};
const ORDER = Object.keys(STEPS);

const c = { dim: "\x1b[2m", bold: "\x1b[1m", green: "\x1b[32m", red: "\x1b[31m", cyan: "\x1b[36m", reset: "\x1b[0m" };
const bar = (pct, width = 40) => {
  const n = Math.round((pct / 100) * width);
  return `${c.cyan}${"█".repeat(n)}${c.dim}${"░".repeat(width - n)}${c.reset}`;
};
const clock = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

if (process.platform === "win32") process.stdout.write("\x1b]0;Video render\x07");
let waited = 0;
let finished = false;

const draw = () => {
  const f = file();
  if (!f || !existsSync(f)) {
    process.stdout.write(`\x1b[2J\x1b[H  Waiting for the video to start...${waited++ > 30 ? "\n  (nothing yet - is npm run make running?)" : ""}\n`);
    return;
  }
  let p;
  try {
    p = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return; // being written right now
  }
  const elapsed = (Date.now() - Date.parse(p.startedAt)) / 1000;
  const age = (Date.now() - Date.parse(p.updatedAt)) / 1000;
  const out = [];
  out.push("", `  ${c.bold}${p.slug}${c.reset}`, "");
  if (p.status === "done") {
    out.push(`  ${bar(100)}  ${c.green}${c.bold}100%${c.reset}`, "");
    out.push(`  ${c.green}${c.bold}Done!${c.reset} Made in ${clock(elapsed)}.`, "");
    out.push(`  ${p.link || p.video}`, "", `  ${c.dim}Click the notification (or the link above) to open it. This window closes in 30 s.${c.reset}`);
    finished = true;
  } else if (p.status === "failed") {
    out.push(`  ${bar(p.percent)}  ${c.red}${p.percent}%${c.reset}`, "");
    out.push(`  ${c.red}${c.bold}Failed${c.reset} while ${(STEPS[p.step] || p.step).toLowerCase()}:`, `  ${p.detail}`, "");
    out.push(`  ${c.dim}Ask your agent to run: npm run status${c.reset}`);
    finished = true;
  } else if (p.status === "cancelled") {
    out.push(`  ${bar(p.percent)}  ${c.dim}${p.percent}%${c.reset}`, "");
    out.push(`  ${c.bold}Stopped.${c.reset} This render was cancelled (a new one may start in its own window).`);
    finished = true;
  } else {
    const left = Math.max(0, (p.etaSeconds ?? 0) - age);
    out.push(`  ${bar(p.percent)}  ${c.bold}${p.percent}%${c.reset}`, "");
    out.push(`  Now:        ${c.bold}${STEPS[p.step] || p.step}${c.reset}  ${c.dim}(${p.detail})${c.reset}`);
    out.push(`  Time left:  ${c.bold}${p.etaSeconds == null ? "estimating" : fmtLeft(left)}${c.reset}`);
    out.push(`  Running:    ${clock(elapsed)}`, "");
    const at = ORDER.indexOf(p.step);
    for (const [i, k] of ORDER.entries()) {
      const mark = i < at ? `${c.green}✓${c.reset}` : i === at ? `${c.cyan}›${c.reset}` : `${c.dim}·${c.reset}`;
      out.push(`  ${mark} ${i === at ? c.bold : i < at ? "" : c.dim}${STEPS[k]}${c.reset}`);
    }
    if (age > 300) out.push("", `  ${c.red}No progress for ${Math.round(age / 60)} min - the render may have stopped.${c.reset}`);
    out.push("", `  ${c.dim}You can close this window; the render keeps going and a notification pops up when it's done.${c.reset}`);
  }
  process.stdout.write("\x1b[2J\x1b[H" + out.join("\n") + "\n");
};

draw();
const timer = setInterval(() => {
  draw();
  if (finished) {
    clearInterval(timer);
    setTimeout(() => process.exit(0), 30000);
  }
}, 1000);
