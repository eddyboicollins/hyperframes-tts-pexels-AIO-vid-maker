#!/usr/bin/env node
// npm run frame -- <slug> <scene-id> [seconds-into-scene]
// One still PNG of a scene, for models that can see. Needs a build first
// (npm run make, or npm run make -- <spec> --no-render for a fast build without the video).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ENGINE, OUTPUTS, remotionCli } from "./lib/paths.mjs";
import { run } from "./lib/run.mjs";

const [slugArg, sceneId, secArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!slugArg || !sceneId) {
  console.log("usage: npm run frame -- <slug> <scene-id> [seconds into the scene, default: middle]");
  process.exit(1);
}
const slug = path.basename(slugArg, ".json");
const outDir = path.join(OUTPUTS, slug);
const propsFile = path.join(outDir, "props.json");
if (!existsSync(propsFile)) {
  console.log(`no build for "${slug}" yet - run: npm run make -- specs/${slug}.json --no-render`);
  process.exit(1);
}
const { spec } = JSON.parse(readFileSync(propsFile, "utf8"));
let start = 0;
const scene = spec.scenes.find((s) => {
  if (s.id === sceneId) return true;
  start += s.durationInFrames;
  return false;
});
if (!scene) {
  console.log(`no scene "${sceneId}". Scenes: ${spec.scenes.map((s) => s.id).join(", ")}`);
  process.exit(1);
}
const sec = secArg !== undefined ? Number(secArg) : scene.durationInFrames / spec.fps / 2;
const frame = Math.min(start + scene.durationInFrames - 1, start + Math.max(0, Math.round(sec * spec.fps)));
const cli = remotionCli();
if (!cli) {
  console.log("video engine missing - run: npm install");
  process.exit(1);
}
const dir = path.join(outDir, "frames");
mkdirSync(dir, { recursive: true });
const out = path.join(dir, `${sceneId}-${sec.toFixed(1)}s.png`);
const r = await run(process.execPath, [cli, "still", "Video", out, `--props=${propsFile}`, `--frame=${frame}`, "--log=error"], { cwd: ENGINE, capture: true, allowFail: true });
if (r.code !== 0 || !existsSync(out)) {
  console.log((r.err || r.out).trim().split("\n").slice(-10).join("\n"));
  console.log("FAILED to render the frame");
  process.exit(1);
}
console.log(`frame: ${out}`);
