#!/usr/bin/env node
// npm run images -- "what the photo shows" [--source all|free|web] [--limit 10] [--aspect 9:16|16:9]
// Text list of REAL photos (Wikimedia Commons, Openverse, Internet Archive, web image search) with
// size, licence, title, description and the image url - choose without seeing them.
// Put the url you choose in a scene: "photoUrl": "https://..."
import { searchImages } from "../tools/images/images.js";
import { rankPhotos } from "./lib/photos.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const valued = new Set(["--source", "--limit", "--aspect"]);
const q = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1])).join(" ").trim();
if (!q) {
  console.log('usage: npm run images -- "Omaha beach landing 1944" [--source all|free|web] [--limit 10] [--aspect 9:16]');
  process.exit(1);
}
const frame = opt("--aspect", "16:9") === "9:16" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
const res = rankPhotos(await searchImages(q, { source: opt("--source", "all"), limit: 16, onError: (s, m) => console.log(`(${s} unavailable: ${m})`) }), q, frame);
const limit = Number(opt("--limit", 10));
if (!res.length) {
  console.log("no photos found - try fewer, more common words, or the exact name (person, place, event, product)");
  process.exit(0);
}
console.log(`Real photos for "${q}" - choose by title, description, size and licence:\n`);
res.slice(0, limit).forEach((r, i) => {
  const w = r.width ?? r.imageWidth;
  const h = r.height ?? r.imageHeight;
  const shape = w && h ? (w > h * 1.1 ? "landscape" : h > w * 1.1 ? "portrait" : "square") : "?";
  console.log(`${i + 1}. "${String(r.title || "").slice(0, 90)}"`);
  console.log(`   ${w ?? "?"}x${h ?? "?"} ${shape} | ${r.source} | licence: ${r.free ? r.license : "unknown (web - check before publishing)"}${w && w < 1000 ? " | SMALL: will look soft" : ""}`);
  if (r.description) console.log(`   about: ${r.description.replace(/\s+/g, " ").slice(0, 160)}`);
  console.log(`   photoUrl: ${r.image}`);
});
console.log(`\nto use one: in the scene set "photoUrl": "<the url>" (type "photo", or inside an html/block scene).`);
console.log(`Prefer: big (1000px+), free licence, title/description that names exactly your subject. Avoid maps, logos, diagrams unless wanted.`);
