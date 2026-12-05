#!/usr/bin/env node
// npm run brand -- https://their-saas.com [--name acme]
// Grabs a site's look so promo videos use the REAL brand: colours, fonts, CSS variables,
// logo, social image and screenshots (desktop, mobile, tall). Plain HTTP for the page and
// assets; screenshots use the browser npm install already provides, only while this runs.
// Writes brands/<name>.json + my-video/public/brand/<name>/*. Use it with "brand": "<name>".
import { mkdirSync, writeFileSync } from "node:fs";
import { launch } from "./lib/cdp.mjs";
import path from "node:path";
import { downloadImage } from "../tools/images/images.js";
import { ENGINE, WORKSPACE } from "./lib/paths.mjs";
import { BRANDS } from "./lib/spec.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const argv = process.argv.slice(2);
const url0 = argv.find((a) => /^https?:\/\//i.test(a)) || argv.find((a) => !a.startsWith("--") && a.includes("."));
const nameArg = argv.includes("--name") ? argv[argv.indexOf("--name") + 1] : null;
if (!url0) {
  console.log("usage: npm run brand -- https://their-saas.com [--name acme]");
  process.exit(1);
}
const pageUrl = /^https?:\/\//i.test(url0) ? url0 : `https://${url0}`;
const host = new URL(pageUrl).hostname.replace(/^www\./, "");
const name = (nameArg || host.split(".")[0]).toLowerCase().replace(/[^a-z0-9-]+/g, "-");
const assetDir = path.join(ENGINE, "public", "brand", name);
mkdirSync(assetDir, { recursive: true });
mkdirSync(BRANDS, { recursive: true });
const rel = (f) => `brand/${name}/${path.basename(f)}`;

const get = async (u, timeout = 20000) => {
  const r = await fetch(u, { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.8" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${u}`);
  return r;
};
const abs = (u) => {
  try {
    return new URL(u, pageUrl).href;
  } catch {
    return null;
  }
};
const attr = (tag, a) => (tag.match(new RegExp(`${a}\\s*=\\s*["']([^"']+)["']`, "i")) || [])[1];

console.log(`brand: reading ${pageUrl}`);
let html = "";
try {
  html = await (await get(pageUrl)).text();
} catch (e) {
  console.log(`FAILED: cannot open ${pageUrl} (${e.message})`);
  process.exit(1);
}
const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
const meta = (key) => {
  const t = metas.find((m) => new RegExp(`(name|property)\\s*=\\s*["']${key}["']`, "i").test(m));
  return t ? attr(t, "content") : null;
};
const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]?.trim() || meta("og:site_name") || name;
const description = meta("description") || meta("og:description") || "";
const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);

// ---- CSS: linked stylesheets + inline <style>
let css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
const sheets = links.filter((l) => /rel\s*=\s*["']?stylesheet/i.test(l)).map((l) => abs(attr(l, "href"))).filter(Boolean).slice(0, 6);
for (const s of sheets) {
  try {
    css += "\n" + (await (await get(s, 15000)).text()).slice(0, 2_000_000);
  } catch {
    /* skip */
  }
}
const inlineStyles = [...html.matchAll(/style\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(";");

// ---- CSS variables (first :root-ish ones, colour/font/radius/shadow)
const cssVars = {};
for (const m of css.matchAll(/(--[a-zA-Z0-9_-]{2,40})\s*:\s*([^;{}]{1,80})[;}]/g)) {
  const k = m[1].replace(/^--/, "");
  const v = m[2].trim();
  if (k in cssVars || Object.keys(cssVars).length >= 60) continue;
  if (/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|font|radius|shadow|px|rem/i.test(v + k) && !/var\(/.test(v)) cssVars[k] = v;
}

// ---- colours: most used saturated colour = accent
const hexes = {};
const toHex6 = (h) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h.slice(0, 7)).toUpperCase();
for (const m of (css + inlineStyles + html.slice(0, 200000)).matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
  const h = toHex6(m[0]);
  hexes[h] = (hexes[h] || 0) + 1;
}
const hsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  return { s, l };
};
const ranked = Object.entries(hexes).sort((a, b) => b[1] - a[1]).map(([h]) => h);
const themeColor = meta("theme-color");
let accent = ranked.find((h) => {
  const c = hsl(h);
  return c.s > 0.35 && c.l > 0.3 && c.l < 0.75;
});
if (themeColor && /^#[0-9a-f]{6}$/i.test(themeColor) && hsl(themeColor).s > 0.3) accent = themeColor.toUpperCase();
const palette = ranked.slice(0, 10);

// ---- fonts: first non-generic family names
const generic = /^(inherit|initial|sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica neue|helvetica|arial|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|var\(.*)$/i;
const fontCounts = {};
for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
  for (const f of m[1].split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean)) {
    if (generic.test(f) || f.length > 40 || /__/.test(f)) continue;
    fontCounts[f] = (fontCounts[f] || 0) + 1;
    break;
  }
}
const fonts = Object.entries(fontCounts).sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 4);
let font = null;
for (const f of fonts) {
  try {
    await get(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}`, 8000);
    font = f; // available on Google Fonts, so the engine can load it
    break;
  } catch {
    /* not a Google font */
  }
}

// ---- logo, social image, icon
const assets = {};
const saveImage = async (u, base) => {
  if (!u) return null;
  try {
    if (/\.svg(\?|$)/i.test(u)) {
      const svg = await (await get(u, 15000)).text();
      if (!/<svg/i.test(svg)) return null;
      const f = path.join(assetDir, `${base}.svg`);
      writeFileSync(f, svg);
      return rel(f);
    }
    const d = await downloadImage(u, path.join(assetDir, base));
    return rel(d.file);
  } catch {
    return null;
  }
};
const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
const logoTag = imgs.find((t) => /logo/i.test(t));
assets.logo = await saveImage(logoTag ? abs(attr(logoTag, "src") || attr(logoTag, "data-src")) : null, "logo");
if (!assets.logo) {
  // inline <svg> inside something called "logo"
  const m = html.match(/<(a|div|span)[^>]*(logo|brand)[^>]*>\s*(<svg[\s\S]*?<\/svg>)/i);
  if (m) {
    const f = path.join(assetDir, "logo.svg");
    writeFileSync(f, m[3].includes("xmlns") ? m[3] : m[3].replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
    assets.logo = rel(f);
  }
}
assets.social = await saveImage(abs(meta("og:image") || meta("twitter:image")), "social");
const iconLink = links.find((l) => /apple-touch-icon/i.test(l)) || links.find((l) => /rel\s*=\s*["'][^"']*icon/i.test(l));
assets.icon = await saveImage(iconLink ? abs(attr(iconLink, "href")) : abs("/favicon.ico"), "icon");
if (!assets.logo && assets.icon) assets.logo = assets.icon;

// ---- screenshots (the browser runs only for these few seconds)
// open the page, wait a few seconds (sites that animate forever never go "idle"), capture.
console.log("brand: taking screenshots...");
const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cdp = null;
try {
  cdp = await launch({ width: 1440, height: 900 });
  for (const [key, w, h, mobile] of [["desktop", 1440, 900, false], ["mobile", 390, 844, true], ["tall", 1440, 2600, false]]) {
    try {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
      await cdp.send("Network.setUserAgentOverride", { userAgent: mobile ? MOBILE_UA : UA });
      await Promise.race([cdp.navigate(pageUrl), sleep(15000)]);
      await sleep(2500); // let fonts, images and intro animations settle
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
      const f = path.join(assetDir, `${key}.png`);
      writeFileSync(f, Buffer.from(data, "base64"));
      assets[key] = rel(f);
    } catch (e) {
      console.log(`  (${key} screenshot failed: ${e.message})`);
    }
  }
} catch (e) {
  console.log(`  (screenshots skipped: ${e.message})`);
} finally {
  cdp?.close();
}

for (const k of Object.keys(assets)) if (!assets[k]) delete assets[k];
const brand = {
  name,
  url: pageUrl,
  title,
  description,
  colors: { accent: accent || null, palette, themeColor: themeColor || null },
  font,
  fonts,
  cssVars,
  assets,
  createdAt: new Date().toISOString(),
};
const out = path.join(BRANDS, `${name}.json`);
writeFileSync(out, JSON.stringify(brand, null, 2) + "\n");

console.log("");
console.log(`BRAND ${name}: ${title}`);
if (description) console.log(`  about:   ${description.slice(0, 160)}`);
console.log(`  accent:  ${accent || "none found (the look/accent of the spec is used)"}`);
console.log(`  font:    ${font || "none usable (Inter is used)"}${fonts.length ? ` | site fonts: ${fonts.join(", ")}` : ""}`);
console.log(`  css vars: ${Object.keys(cssVars).length} (available in html scenes as var(--brand-<name>))`);
console.log("  files (use as \"image\" in block scenes, or {{asset:...}} in html scenes):");
for (const [k, v] of Object.entries(assets)) console.log(`    ${k.padEnd(8)} ${v}`);
console.log("");
console.log(`use it: put "brand": "${name}" at the top of the spec. Saved ${path.relative(WORKSPACE, out).replace(/\\/g, "/")}`);
