import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { inter } from "../fonts";
import { SceneView } from "./SceneView";
import type { VideoSpec } from "./types";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Loads the video's Google font (spec.design.font) before any frame is captured. Falls back to Inter. */
const useDesignFont = (font?: string) => {
  const [handle] = useState(() => (font && font !== "Inter" ? delayRender(`font ${font}`) : null));
  useEffect(() => {
    if (!font || handle === null) return;
    const id = "vf-design-font";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600;700;800;900&display=block`;
      document.head.appendChild(link);
    }
    const done = () => continueRender(handle);
    const timer = setTimeout(done, 8000); // offline or unknown font: render with Inter
    Promise.all([document.fonts.load(`700 40px "${font}"`), document.fonts.load(`400 40px "${font}"`)])
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        done();
      });
  }, [font, handle]);
};

/** Scene entrance (spec.design.transition). Short: 8 frames. */
const Enter: React.FC<{ kind?: string; children: React.ReactNode }> = ({ kind = "cut", children }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [0, 8], [0, 1], clamp);
  const e = 1 - Math.pow(1 - t, 3);
  const style: React.CSSProperties =
    kind === "fade"
      ? { opacity: e }
      : kind === "zoom"
        ? { opacity: e, transform: `scale(${1.08 - 0.08 * e})` }
        : kind === "slide"
          ? { transform: `translateX(${(1 - e) * 8}%)`, opacity: 0.4 + 0.6 * e }
          : kind === "blur"
            ? { filter: e < 1 ? `blur(${(1 - e) * 18}px)` : undefined, opacity: 0.3 + 0.7 * e }
            : {};
  return <AbsoluteFill style={style}>{children}</AbsoluteFill>;
};

/** Film texture over everything (spec.design.texture). */
const Texture: React.FC<{ kind?: string }> = ({ kind }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (!kind || kind === "none") return null;
  if (kind === "vignette") {
    return <AbsoluteFill style={{ pointerEvents: "none", background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)" }} />;
  }
  if (kind === "scanlines") {
    return (
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          opacity: 0.18,
          background: `repeating-linear-gradient(0deg, rgba(0,0,0,0.9) 0px, rgba(0,0,0,0.9) 1px, transparent 2px, transparent ${Math.max(3, Math.round(height / 360))}px)`,
        }}
      />
    );
  }
  // grain: an SVG noise field that changes every 2 frames
  const seed = Math.floor(random(`grain-${Math.floor(frame / 2)}`) * 1000);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", opacity: 0.12, mixBlendMode: "overlay" }}>
      <svg width={width} height={height}>
        <filter id={`g${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={seed} stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#g${seed})`} />
      </svg>
    </AbsoluteFill>
  );
};

export const GenericVideo: React.FC<{ spec: VideoSpec }> = ({ spec }) => {
  const design = spec.design ?? {};
  useDesignFont(spec.brand?.font ? undefined : design.font);
  const font = spec.brand?.font || design.font;
  let from = 0;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: spec.theme.bg,
        ...(font ? ({ "--vf-font": `"${font}", ${inter}` } as React.CSSProperties) : {}),
      }}
    >
      {spec.music ? <Audio src={staticFile(spec.music.src)} volume={spec.music.volume ?? 0.15} loop /> : null}
      {spec.scenes.map((scene, i) => {
        const start = from;
        from += scene.durationInFrames;
        return (
          <Sequence key={scene.id} name={scene.id} from={start} durationInFrames={scene.durationInFrames}>
            {scene.vo ? <Audio src={staticFile(scene.vo)} /> : null}
            <Enter kind={i === 0 ? "fade" : design.transition}>
              <SceneView scene={scene} spec={spec} />
            </Enter>
          </Sequence>
        );
      })}
      <Texture kind={design.texture} />
    </AbsoluteFill>
  );
};
