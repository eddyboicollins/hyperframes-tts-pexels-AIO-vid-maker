// Short codes for photo search results ("P7K2Q") so agents never copy long URLs by hand.
// npm run images / video_search_photos save every result here; specs may use the code as "photoUrl".
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ENGINE } from "./paths.mjs";

const FILE = path.join(ENGINE, ".tmp", "photo-picks.json");
export const CODE_RE = /^P[0-9A-Z]{4}$/;

/** Drop tracking junk (utm_*) so URLs are shorter and stable. */
export function cleanUrl(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

const load = () => {
  try {
    return JSON.parse(readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
};

/** Stable code for a URL: P + 4 base-36 chars. */
export function codeFor(url) {
  let h = 2166136261;
  for (const c of cleanUrl(url)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return "P" + (h % 1679616).toString(36).toUpperCase().padStart(4, "0");
}

/** Remember search results; returns them with a .code each. */
export function savePicks(results) {
  const all = load();
  const out = results.map((r) => {
    const url = cleanUrl(r.image);
    const code = codeFor(url);
    all[code] = { url, title: r.title || "", width: r.width ?? r.imageWidth ?? null, height: r.height ?? r.imageHeight ?? null, source: r.source || "", savedAt: Date.now() };
    return { ...r, image: url, code };
  });
  try {
    mkdirSync(path.dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(all, null, 1));
  } catch {
    /* codes are a convenience; full URLs still work */
  }
  return out;
}

/** "P7K2Q" -> its URL; a URL -> cleaned URL; unknown code -> null. */
export function resolvePhoto(value) {
  const v = String(value || "").trim();
  if (CODE_RE.test(v.toUpperCase())) return load()[v.toUpperCase()]?.url ?? null;
  return cleanUrl(v);
}
