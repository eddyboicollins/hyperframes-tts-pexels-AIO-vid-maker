#!/usr/bin/env node
// npm run stop [-- <slug>]
// Stops the background render (of that video, or every running one) when the user wants it stopped or redone.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { OUTPUTS } from "./lib/paths.mjs";
import { renderJob, stopRender } from "./lib/render-job.mjs";

const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const dirs = arg
  ? [path.join(OUTPUTS, path.basename(arg, ".json"))]
  : existsSync(OUTPUTS)
    ? readdirSync(OUTPUTS).map((d) => path.join(OUTPUTS, d)).filter((d) => renderJob(d).running)
    : [];
if (!dirs.length) {
  console.log("STOP: no render is running.");
  process.exit(0);
}
let bad = 0;
for (const d of dirs) {
  const r = stopRender(d);
  if (!r.stopped && r.line !== "no render is running for this video") bad++;
  console.log(`STOP ${path.basename(d)}: ${r.line}.`);
}
console.log("To render again with the current spec: npm run make -- specs/<slug>.json");
process.exit(bad ? 1 : 0);
