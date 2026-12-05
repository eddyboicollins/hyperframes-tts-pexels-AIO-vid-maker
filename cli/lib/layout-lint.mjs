// Layout check for agent-written "html" scenes, for models WITHOUT vision.
// Renders each scene in a hidden browser at 3 moments and reports, as text:
// text off-screen, text cut off, blank scene, design under the captions.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "./cdp.mjs";
import { ENGINE, WORKSPACE } from "./paths.mjs";

const require = createRequire(path.join(ENGINE, "package.json"));
const gsapFile = (() => {
  try {
    return pathToFileURL(path.join(path.dirname(require.resolve("gsap/package.json")), "dist", "gsap.min.js")).href;
  } catch {
    return null;
  }
})();

// same base CSS as the engine (my-video/src/engine/HtmlScene.tsx)
const BASE_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.scene { position: absolute; inset: 0; overflow: hidden; color: var(--fg); font-family: var(--font); -webkit-font-smoothing: antialiased; }
img, svg, video { max-width: 100%; display: block; }
`;

const GRAY = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="#556"/></svg>');
const fileUrl = (rel) => pathToFileURL(path.join(ENGINE, "public", rel)).href;

function fill(text, scene, spec) {
  return String(text || "")
    .replace(/\{\{\s*media\s*\}\}/g, scene.image ? fileUrl(scene.image) : GRAY)
    .replace(/\{\{\s*logo\s*\}\}/g, spec.brand?.logo ? fileUrl(spec.brand.logo) : GRAY)
    .replace(/\{\{\s*asset:([^}]+)\}\}/g, (_m, p) => (existsSync(path.join(ENGINE, "public", p.trim())) ? fileUrl(p.trim()) : GRAY));
}

// runs inside the page
const PAGE_SCRIPT = `
const data = JSON.parse(document.getElementById('data').textContent);
const host = document.getElementById('host');
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<style>' + data.css + '</style><div class="scene">' + data.html + '</div>';
let tl = null;
if (data.timeline && window.gsap) {
  tl = gsap.timeline({ paused: true });
  const q = (s) => Array.from(root.querySelectorAll(s));
  try { new Function('tl', 'gsap', 'root', 'q', data.timeline)(tl, gsap, root.querySelector('.scene'), q); }
  catch (e) { window.__timelineError = String(e && e.message || e); }
}
window.__check = (t) => {
  host.style.setProperty('--t', t.toFixed(3));
  host.style.setProperty('--p', Math.min(1, t / data.dur).toFixed(4));
  for (const a of root.getAnimations()) { a.pause(); a.currentTime = t * 1000; }
  if (tl) tl.seek(t, false);
  const W = data.w, H = data.h, out = { off: [], cut: [], caption: [], visible: 0 };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + Array.from(el.classList).join('.') : '');
  for (const el of root.querySelectorAll('.scene *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const vis = el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
    if (!vis) continue;
    if (r.width * r.height > W * H * 0.004) out.visible++;
    const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!ownText) continue;
    const txt = el.textContent.trim().slice(0, 30);
    if (r.right > W + 4 || r.left < -4 || r.bottom > H + 4 || r.top < -4) out.off.push(name(el) + ' "' + txt + '"');
    const cs = getComputedStyle(el);
    if ((el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) && /hidden|clip/.test(cs.overflow + cs.overflowX + cs.overflowY)) out.cut.push(name(el) + ' "' + txt + '"');
    if (r.bottom > H * data.capTop && r.top < H * data.capBottom) out.caption.push(name(el) + ' "' + txt + '"');
  }
  return out;
};
window.__ready = true;
`;

/** Returns { errors: string[], warnings: string[] } for all html scenes of a validated spec. */
export async function lintHtmlScenes(spec) {
  const scenes = spec.scenes.filter((s) => s.type === "html" && s.html);
  const errors = [];
  const warnings = [];
  if (!scenes.length) return { errors, warnings };
  let browser;
  try {
    browser = await launch({ width: spec.width, height: spec.height });
  } catch (e) {
    warnings.push(`layout check skipped (${e.message})`);
    return { errors, warnings };
  }
  const tmp = path.join(ENGINE, ".tmp");
  mkdirSync(tmp, { recursive: true });
  const vertical = spec.height > spec.width;
  try {
    for (const s of scenes) {
      const where = `scene ${s.id} (html)`;
      const words = s.say.split(/\s+/).length;
      const dur = Math.max(1.5, words / 2.6 + 0.4);
      const vars = {
        "--w": `${spec.width}px`,
        "--h": `${spec.height}px`,
        "--dur": dur.toFixed(2),
        "--bg": spec.theme.bg,
        "--fg": spec.theme.fg,
        "--muted": spec.theme.muted,
        "--accent": spec.theme.accent,
        "--surface": spec.theme.surface,
        "--hairline": spec.theme.hairline,
        "--font": spec.brand?.font ? `"${spec.brand.font}", Inter, sans-serif` : "Inter, sans-serif",
      };
      for (const [k, v] of Object.entries(spec.brand?.vars || {})) vars[`--brand-${k.replace(/^-+/, "")}`] = v;
      const style = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
      const fontImport = `@import url("https://fonts.googleapis.com/css2?family=${encodeURIComponent(spec.brand?.font || "Inter")}:wght@400;500;600;700;800;900&display=block");`;
      const data = {
        html: fill(s.html, s, spec),
        css: fontImport + BASE_CSS + fill(s.css, s, spec),
        timeline: s.timeline || "",
        dur,
        w: spec.width,
        h: spec.height,
        capTop: vertical ? 0.68 : 0.66,
        capBottom: vertical ? 0.82 : 0.84,
      };
      const page = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:${spec.theme.bg}}</style></head><body>
<div id="host" style="position:absolute;left:0;top:0;width:${spec.width}px;height:${spec.height}px;${style}"></div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
${gsapFile ? `<script src="${gsapFile}"></script>` : ""}
<script>${PAGE_SCRIPT}</script></body></html>`;
      const file = path.join(tmp, `lint-${spec.slug}-${s.id}.html`);
      writeFileSync(file, page);
      await browser.navigate(pathToFileURL(file).href);
      await browser.eval("document.fonts.ready.then(() => true)");
      const tErr = await browser.eval("window.__timelineError || ''");
      if (tErr) errors.push(`${where}: timeline code error - ${tErr}`);
      const moments = [
        ["start", 0.15],
        ["middle", dur * 0.5],
        ["end", Math.max(0.2, dur - 0.1)],
      ];
      const seen = new Set();
      for (const [label, t] of moments) {
        const r = await browser.eval(`window.__check(${t})`);
        const add = (list, msg) => {
          if (seen.has(msg)) return;
          seen.add(msg);
          list.push(msg);
        };
        // things may slide in from off-screen at the start; at middle/end they must be on screen
        for (const x of r.off) add(label === "start" ? warnings : errors, `${where}: ${x} is off-screen at the ${label} (${t.toFixed(1)}s) - keep text inside the ${spec.width}x${spec.height} frame`);
        if (label !== "start") for (const x of r.cut) add(errors, `${where}: ${x} is cut off (text bigger than its box) - make the font smaller or the box bigger`);
        if (label === "middle" && r.visible === 0) add(errors, `${where}: looks empty at ${t.toFixed(1)}s - check opacity/animations, nothing visible`);
        if (label === "middle") for (const x of r.caption) add(warnings, `${where}: ${x} sits where captions appear (${Math.round(data.capTop * 100)}-${Math.round(data.capBottom * 100)}% down) - move it higher`);
      }
    }
  } finally {
    browser.close();
  }
  return { errors, warnings };
}

export const relWorkspace = (p) => path.relative(WORKSPACE, p).replace(/\\/g, "/");
