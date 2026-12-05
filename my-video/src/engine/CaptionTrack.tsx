import React, { useMemo } from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { FONT } from "../fonts";
import type { CaptionChunk, CaptionPos } from "./types";

type Props = {
  id: string;
  /** Word timings for this scene (from the video spec). */
  words?: CaptionChunk[];
  /** The scene line. Used to build word timings when there are none. */
  text?: string;
  durationInFrames?: number;
  pos?: CaptionPos;
  size?: number;
  color: string;
  accent?: string;
  weight?: number;
  shadow?: boolean;
  /** spec.design.captions */
  variant?: string;
};

const fallbackWords = (text: string, duration: number): CaptionChunk[] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || duration <= 0) return [];
  const total = words.reduce((n, word) => n + word.length + 1, 0);
  let cursor = 0;
  return words.map((word) => {
    const span = ((word.length + 1) / total) * duration;
    const start = cursor;
    cursor += span;
    return { text: word, start, end: cursor };
  });
};

/** Index of the word that should be active at `time`, including gaps. */
const activeIndex = (words: CaptionChunk[], time: number) => {
  if (!words.length) return -1;
  if (time < words[0].start) return 0;
  for (let i = 0; i < words.length; i++) {
    if (time >= words[i].start && time < words[i].end) return i;
  }
  let last = 0;
  for (let i = 0; i < words.length; i++) {
    if (time >= words[i].start) last = i;
  }
  return last;
};

export const CaptionTrack: React.FC<Props> = ({
  words: timed,
  text = "",
  durationInFrames = 0,
  pos = "lower",
  size,
  color,
  accent = "#E4572E",
  weight = 700,
  shadow = true,
  variant,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  const duration = durationInFrames / fps;
  const generated = useMemo(
    () => fallbackWords(text, duration),
    [text, duration],
  );
  const words = timed?.length ? timed : generated;

  if (!words.length) return null;

  const time = frame / fps;
  const index = activeIndex(words, time);
  if (index < 0) return null;

  // A short rolling line keeps the caption readable while still changing on
  // every word. The active word is highlighted; neighbours stay visible.
  const first = Math.max(0, index - 1);
  const last = Math.min(words.length, index + 2);
  const visible = words.slice(first, last);

  const fontSize = size ?? Math.round(Math.min(width, height) * 0.058);
  const ratio = pos === "upper" ? 0.28 : pos === "center" ? 0.5 : 0.72;
  const top = Math.max(
    height * 0.15,
    Math.min(height * 0.82, height * ratio),
  );
  const local = (time - words[index].start) * fps;
  const pop = interpolate(local, [0, 6], [1.06, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const style = variant ?? "box";

  // karaoke shows a longer line: spoken words lit, upcoming words dim
  const kFirst = Math.max(0, index - 2);
  const kLast = Math.min(words.length, index + 4);
  const shown = style === "karaoke" ? words.slice(kFirst, kLast) : style === "minimal" ? words.slice(first, Math.min(words.length, index + 3)) : visible;
  const offset = style === "karaoke" ? kFirst : first;

  const container: React.CSSProperties = {
    display: "inline-flex",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "baseline",
    columnGap: "0.28em",
    maxWidth: "100%",
    fontFamily: FONT,
    lineHeight: 1.08,
    textAlign: "center",
    color,
  };
  const looks: Record<string, React.CSSProperties> = {
    box: {
      padding: "10px 20px 12px",
      borderRadius: 12,
      background: "rgba(8, 10, 14, 0.62)",
      border: "1px solid rgba(255,255,255,0.10)",
      backdropFilter: "blur(10px)",
      boxShadow: shadow ? "0 8px 30px rgba(0,0,0,0.28)" : undefined,
      fontSize,
      fontWeight: weight,
      letterSpacing: "-0.025em",
    },
    bold: {
      fontSize: Math.round(fontSize * 1.25),
      fontWeight: 900,
      textTransform: "uppercase",
      letterSpacing: "0.01em",
      textShadow: "0 4px 0 rgba(0,0,0,0.55), 0 0 24px rgba(0,0,0,0.5)",
    },
    karaoke: {
      padding: "10px 18px 12px",
      borderRadius: 10,
      background: "rgba(0,0,0,0.45)",
      fontSize: Math.round(fontSize * 0.92),
      fontWeight: 800,
      letterSpacing: "-0.02em",
    },
    pill: {
      fontSize: Math.round(fontSize * 1.05),
      fontWeight: 800,
      letterSpacing: "-0.02em",
      textShadow: "0 3px 14px rgba(0,0,0,0.65)",
    },
    minimal: {
      fontSize: Math.round(fontSize * 0.78),
      fontWeight: 500,
      letterSpacing: "0",
      textShadow: "0 2px 10px rgba(0,0,0,0.75)",
    },
    outline: {
      fontSize: Math.round(fontSize * 1.15),
      fontWeight: 900,
      letterSpacing: "0",
      WebkitTextStroke: `${Math.max(3, Math.round(fontSize * 0.08))}px #000`,
      paintOrder: "stroke fill",
    },
  };

  const wordStyle = (active: boolean, spoken: boolean): React.CSSProperties => {
    switch (style) {
      case "bold":
        return { color: active ? accent : color, transform: active ? `scale(${pop})` : undefined, display: "inline-block" };
      case "karaoke":
        return { color: active ? accent : spoken ? color : "rgba(255,255,255,0.38)" };
      case "pill":
        return {
          color: active ? "#0B0D12" : color,
          background: active ? accent : "transparent",
          borderRadius: 10,
          padding: "0 0.18em",
          textShadow: active ? "none" : undefined,
          transform: active ? `scale(${pop})` : undefined,
          display: "inline-block",
        };
      case "minimal":
        return { color, opacity: active ? 1 : 0.7 };
      case "outline":
        return { color: active ? accent : "#FFFFFF", transform: active ? `scale(${pop})` : undefined, display: "inline-block" };
      default:
        return {
          color,
          opacity: active ? 1 : 0.56,
          borderBottom: active ? `3px solid ${accent}` : "3px solid transparent",
          paddingBottom: 2,
          transform: active ? `scale(${pop})` : undefined,
          transformOrigin: "center bottom",
        };
    }
  };

  return (
    <div
      style={{
        position: "absolute",
        left: Math.round(width * 0.045),
        right: Math.round(width * 0.045),
        top,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div style={{ ...container, ...(looks[style] ?? looks.box) }}>
        {shown.map((word, i) => {
          const absolute = offset + i;
          return (
            <span key={`${word.text}-${absolute}`} style={wordStyle(absolute === index, absolute < index)}>
              {word.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};
