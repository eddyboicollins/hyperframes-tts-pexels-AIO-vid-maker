export type CaptionChunk = { text: string; start: number; end: number };

export type SceneType =
  | "stock"
  | "photo"
  | "html"
  | "block"
  | "text"
  | "panel"
  | "split"
  | "metric"
  | "end";

export type CaptionPos = "upper" | "center" | "lower";

export type Row = {
  label: string;
  value: string;
  accent?: boolean;
};

export type Column = {
  title: string;
  items: string[];
  tone?: "bad" | "good";
};

export type SceneSpec = {
  id: string;
  type: SceneType;
  /** Final length in frames. Set by the pipeline from measured audio. */
  durationInFrames: number;
  /** public/ path to the voiceover wav, e.g. vo/my-slug/01-hook.wav */
  vo?: string;
  captionId?: string;
  /** The spoken line. Used as a fallback when captions.ts is empty. */
  captionText?: string;
  captionPos?: CaptionPos;

  // stock (Pexels video) / photo (still image)
  credit?: string;
  mediaAspect?: number;
  /** length of the clip in seconds (web clips): if the scene is longer, the clip plays slower to fill it */
  mediaSeconds?: number;
  src?: string;
  startFrom?: number;
  overlay?: number;

  // text
  kicker?: string;
  headline?: string;
  sub?: string;
  align?: "center" | "left";

  // panel
  panelTitle?: string;
  rows?: Row[];
  badge?: string;

  // split
  left?: Column;
  right?: Column;

  // metric
  value?: string;
  label?: string;

  // end
  cta?: string;

  // html scene (agent-written HTML/CSS, optional GSAP timeline code)
  html?: string;
  css?: string;
  timeline?: string;

  // block scene (ready-made animated layouts filled with data)
  block?: string;
  url?: string;
  clicks?: { x?: number; y?: number; at?: number }[];
  items?: { title: string; text?: string }[];
  plans?: { name: string; price: string; period?: string; features?: string[]; highlight?: boolean }[];
  text?: string;
  results?: string[];
  bars?: { label: string; value: number; highlight?: boolean }[];
  unit?: string;
  quote?: string;
  author?: string;
  role?: string;
  words?: string[];

  // CSS design screens: backdrop + headline motion (auto-rotated when omitted)
  style?: string;
  motion?: string;

  // per-scene overrides
  bg?: string;
  fg?: string;
  muted?: string;
  accent?: string;
  top?: number;
};

export type BrandTokens = {
  name: string;
  font?: string;
  logo?: string;
  vars?: Record<string, string>;
  assets?: Record<string, string>;
};

export type Theme = {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  surface: string;
  hairline: string;
};

/** Video identity chosen per video (font, caption style, colour grade, texture, scene transition). */
export type Design = {
  font?: string;
  captions?: "box" | "bold" | "karaoke" | "pill" | "minimal" | "outline";
  grade?: "none" | "warm" | "cool" | "mono" | "punchy" | "faded" | "film" | "noir";
  texture?: "none" | "grain" | "vignette" | "scanlines";
  transition?: "cut" | "fade" | "zoom" | "slide" | "blur";
};

export type VideoSpec = {
  slug: string;
  title: string;
  width: number;
  height: number;
  fps: number;
  theme: Theme;
  design?: Design;
  /** Word timings per scene id (written by the pipeline). */
  captions?: Record<string, CaptionChunk[]>;
  /** Brand kit tokens + assets (npm run brand), for html scenes, blocks and the end card. */
  brand?: BrandTokens;
  /** Optional bed track. src is a public/ path (e.g. audio/my-slug/bed.mp3). */
  music?: { src: string; volume?: number };
  scenes: SceneSpec[];
};

export const defaultTheme: Theme = {
  bg: "#0B0D12",
  fg: "#F4F6F8",
  muted: "#98A2B3",
  accent: "#E4572E",
  surface: "#151922",
  hairline: "rgba(255,255,255,0.10)",
};