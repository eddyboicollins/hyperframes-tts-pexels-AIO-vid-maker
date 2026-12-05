import { loadFont } from "@remotion/google-fonts/Inter";

const interFont = loadFont("normal", {
  weights: ["400", "500", "600", "700", "800", "900"],
  subsets: ["latin"],
});

export const inter = interFont.fontFamily;
export const display = interFont.fontFamily;

/** The video's font (spec.design.font, loaded at render time), with Inter as the fallback. */
export const FONT = `var(--vf-font, ${interFont.fontFamily}), sans-serif`;
