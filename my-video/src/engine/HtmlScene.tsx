import React, { useLayoutEffect, useRef, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import gsap from "gsap";
import { inter } from "../fonts";
import type { SceneSpec, VideoSpec } from "./types";

/**
 * An agent-written scene: plain HTML + CSS (+ optional GSAP timeline), rendered in a
 * Shadow DOM so its styles can't leak. Every frame, all CSS animations and the GSAP
 * timeline are moved to the exact video time, so normal @keyframes are frame-accurate.
 *
 * Available to the agent's CSS as variables: --t (seconds), --p (0..1 progress),
 * --dur, --w, --h, --bg, --fg, --muted, --accent, --surface, --hairline, --font,
 * plus brand tokens as --brand-*. Placeholders in html/css: {{media}} (the scene's
 * photo), {{logo}} (brand logo), {{asset:brand/x/home.png}} (any file in public/).
 */
export const BASE_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.scene { position: absolute; inset: 0; overflow: hidden; color: var(--fg); font-family: var(--font); -webkit-font-smoothing: antialiased; }
img, svg, video { max-width: 100%; display: block; }
`;

export const fillPlaceholders = (text: string, scene: SceneSpec, spec: VideoSpec) =>
  text
    .replace(/\{\{\s*media\s*\}\}/g, scene.src && !/\.(mp4|mov|webm|m4v)$/i.test(scene.src) ? staticFile(scene.src) : "")
    .replace(/\{\{\s*logo\s*\}\}/g, spec.brand?.logo ? staticFile(spec.brand.logo) : "")
    .replace(/\{\{\s*asset:([^}]+)\}\}/g, (_m, p: string) => staticFile(p.trim().replace(/^\/+/, "")));

export const HtmlScene: React.FC<{ scene: SceneSpec; spec: VideoSpec; transparent?: boolean }> = ({ scene, spec, transparent }) => {
  const host = useRef<HTMLDivElement>(null);
  const shadow = useRef<ShadowRoot | null>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const released = useRef(false);
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const [ready] = useState(() => delayRender(`html scene ${scene.id}`, { timeoutInMilliseconds: 20000 }));
  const t = frame / fps;
  const dur = Math.max(0.1, scene.durationInFrames / fps);
  const theme = spec.theme;

  const vars: Record<string, string | number> = {
    "--t": t.toFixed(3),
    "--p": Math.min(1, t / dur).toFixed(4),
    "--dur": dur.toFixed(3),
    "--w": `${width}px`,
    "--h": `${height}px`,
    "--bg": scene.bg ?? theme.bg,
    "--fg": scene.fg ?? theme.fg,
    "--muted": scene.muted ?? theme.muted,
    "--accent": scene.accent ?? theme.accent,
    "--surface": theme.surface,
    "--hairline": theme.hairline,
    "--font": spec.brand?.font ? `"${spec.brand.font}", ${inter}, sans-serif` : spec.design?.font ? `"${spec.design.font}", ${inter}, sans-serif` : `${inter}, sans-serif`,
  };
  for (const [k, v] of Object.entries(spec.brand?.vars ?? {})) vars[`--brand-${k.replace(/^-+/, "")}`] = v;

  // build once
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    shadow.current = root;
    const fontImport = spec.brand?.font ? `@import url("https://fonts.googleapis.com/css2?family=${encodeURIComponent(spec.brand.font)}:wght@400;500;600;700;800&display=block");\n` : "";
    root.innerHTML = `<style>${fontImport}${BASE_CSS}${fillPlaceholders(scene.css ?? "", scene, spec)}</style><div class="scene">${fillPlaceholders(scene.html ?? "", scene, spec)}</div>`;
    if (scene.timeline) {
      const tl = gsap.timeline({ paused: true });
      const sceneEl = root.querySelector(".scene");
      const q = (sel: string) => Array.from(root.querySelectorAll(sel));
      try {
        // the agent's code gets: tl (paused timeline), gsap, root (the .scene element), q(selector)
        new Function("tl", "gsap", "root", "q", scene.timeline)(tl, gsap, sceneEl, q);
      } catch (e) {
        console.error(`timeline error in scene ${scene.id}:`, e);
      }
      timeline.current = tl;
    }
    // don't capture frames until fonts and images are in
    const imgs = Array.from(root.querySelectorAll("img"));
    Promise.race([
      Promise.all([document.fonts.ready, ...imgs.map((i) => (i.complete ? Promise.resolve() : i.decode().catch(() => undefined)))]),
      new Promise((r) => setTimeout(r, 15000)),
    ]).then(() => {
      if (!released.current) {
        released.current = true;
        continueRender(ready);
      }
    });
    return () => {
      timeline.current?.kill();
      timeline.current = null;
    };
  }, [scene, spec, ready]);

  // every frame: move all animations to the video time
  useLayoutEffect(() => {
    const root = shadow.current;
    if (!root) return;
    for (const a of root.getAnimations()) {
      a.pause();
      a.currentTime = t * 1000;
    }
    timeline.current?.seek(t, false);
  }, [t]);

  return (
    <AbsoluteFill style={{ backgroundColor: transparent ? "transparent" : (scene.bg ?? theme.bg) }}>
      <div ref={host} style={{ position: "absolute", inset: 0, ...(vars as React.CSSProperties) }} />
    </AbsoluteFill>
  );
};
