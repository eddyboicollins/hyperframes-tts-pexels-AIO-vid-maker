# AGENTS.md — how to make a video here

You make narrated videos: **snipsound voiceover + Pexels videos + CSS design screens + captions**.
Everything is already set up by `npm install`. Follow these steps exactly. Do not improvise.

## Never do these

- Never read `my-video/`, `tools/`, `node_modules/`, `archive/`, `outputs/` or any spec except the one `npm run new` just made. You don't need them, and they will confuse you.
- Something seems missing or broken? Run `npm run doctor` and do what it says. Never guess, never reinstall.
- Don't think for long. Run the next step below.
- Never install anything (no winget, choco, pip, Python, ffmpeg, global npm packages). The only setup is `npm install`.
- Never use other video tools or skills (hyperframes, media-use, HeyGen, Remotion skills). Only the commands below.
- Never edit files in `my-video/` or `tools/`. You only write `specs/<slug>.json`.
- Never use photos, other TTS, or music. Never turn captions off.
- Never chain commands with `&&` (PowerShell). Run one command at a time, from the repo root.

## Steps

0. **Facts first, only if needed.** If the video needs facts you aren't sure of (recent events, dates, numbers,
   names, "latest", "2026", prices, releases) and the user didn't give them, use your web search tool once or twice
   before writing. Use only what you found; never invent numbers. Skip this when the user gave the facts or the topic
   is timeless (e.g. "why the sea is salty"). No web search tool? Write only what you are sure of.
1. Create the spec (pick `9:16` or `16:9`, and the length in seconds; 12 minutes = `--seconds 720`).
   This is always the first command. It also moves old specs out of the way (finished videos stay put, their links keep working).
   ```
   npm run new -- "dogs" --aspect 9:16 --seconds 45
   ```
2. Open `specs/<slug>.json` and replace **every** value that starts with `WRITE`:
   - `say`: ONE spoken sentence, under 28 words. Every scene has one.
   - `query` (stock scenes): 2-4 plain words for a Pexels video, e.g. `"dog running beach"`.
   - `headline` (text / end), `value` + `label` (metric): short on-screen text.
   - Keep the scene types and their order. They set the rhythm.
   - Long video (more than 30 scenes)? Fill 20 scenes, run step 3, fix, then the next 20. Never rewrite the whole file at once.
3. Check it:
   ```
   npm run check -- specs/<slug>.json
   ```
   If it prints `SPEC ERRORS`, fix each numbered line in the file and run check again. Repeat until `SPEC OK`.
4. Make the video:
   ```
   npm run make -- specs/<slug>.json
   ```
   It checks the spec, then **starts the render in the background and returns in a few seconds** with
   `RENDERING STARTED ... about N min`. (`FAILED: ...` instead? Do what it says, run the same command again.)
   Then **your turn is over**: tell the user the line it gives you ("Rendering in the background, about N min -
   you'll get a notification with the video when it's ready") and STOP.
   Do NOT run anything else: no status checks, no reading files in `outputs/`, no sleeping, no waiting loops.
   The user sees a "Video render" window with the current step and time left, and gets a desktop
   notification when the video is ready (clicking it opens the video). That window is for the user, not you.
5. Only if you can see images, and only after the user says the video is done: `npm run preview -- <slug>`.
   If a Pexels shot doesn't match its sentence: `npm run swap -- <slug> <scene-id>` (or add `--query "new words"`).
6. When the user asks for the video: run `npm run status` once and paste its `VIDEO LINK:` line exactly as printed.

## When the user asks "how long?", "progress?", "status?", "sup?"

Only when the user asks: run `npm run status` ONCE and tell them its line in plain words,
e.g. "45% done, about 2 min left (recording voice 12/27)". Then stop again. Never repeat it on your own
(asking again within a minute just makes it wait).
Don't guess. If it says DONE, paste the `VIDEO LINK:` line. If it says stuck or FAILED, do what it says.

## Scene types

| type | shows | needs |
|---|---|---|
| `stock` | full-screen Pexels video | `say`, `query` (optional `kicker`, `headline`) |
| `photo` | a REAL photo of a specific person, event, place, game or object | `say`, `photo`: what it shows, with names/years, e.g. `"Omaha beach landing 1944"` |
| `text` | CSS design screen with a big statement | `say`, `headline` (optional `kicker`, `sub`) |
| `metric` | CSS design screen with a counting number | `say`, `value`, `label` |
| `panel` | CSS card with rows | `say`, `panelTitle`, `rows: [{"label","value"}]` |
| `split` | CSS before / after columns | `say`, `left` + `right`: `{"title","items":[...]}` |
| `end` | CSS closing card (shows the brand logo if the spec has a `brand`) | `say`, `headline` |
| `block` | ready-made animated layout, you only fill data (see below) | `say`, `block`, + that block's fields |
| `html` | YOUR own design: HTML + CSS animations (only if you can write good CSS) | `say`, `html` + `css`, or `"file": "specs/scenes/<id>.html"` |

Rules the checker enforces: max 4 footage scenes (`stock`/`photo`) in a row, then a CSS screen (`text`/`metric`/`panel`/`split`).

**stock or photo?** Generic visuals (ocean, city, people working) → `stock`. Specific real things Pexels can't have
(WW2, a famous person, a named game like GTA 6, a historic place) → change that scene's type to `photo`.
If a `stock` query finds no Pexels video, `make` uses a real photo automatically. Want to see what photos exist first?
`npm run images -- "Omaha beach landing 1944"` prints a text list (size, licence, description) - no vision needed.

## Making it look good (optional — defaults already vary)

- Colour (top level), pick ONE that fits the topic:
  - `"look"`: `midnight`, `ember`, `forest`, `royal`, `sunset`, `gold`, `ocean`, `mono`, `crimson`, `rust`, `teal`, `olive`, `sand`, `slate`, `mint`, `plum`
    (e.g. `olive` or `sand` for war/history, `crimson` for danger, `teal` for health, `mono` for serious).
  - or `"accent": "#D9772B"`: any colour you like. The engine builds the whole palette from it and tones down neon.
- CSS screens rotate their designs automatically. To choose one yourself, add to that scene:
  - `"style"`: `grid`, `rings`, `stripes`, `dots`, `blocks`, `orbit`, `ghost` (giant outline word)
  - `"motion"` (headline animation): `rise`, `slide`, `type` (typewriter), `pop`
- Highlight a key word of a `headline` in the accent colour with stars: `"headline": "Sleep is *medicine*"`.

## Promoting a product / SaaS (blocks, html, brand)

1. Get the real brand first: `npm run brand -- https://their-site.com` → then put `"brand": "<name>"` at the top of the spec.
   It prints the files it saved (logo, `brand/<name>/desktop.png`, `mobile.png`, `tall.png`) and the colours/fonts.
2. Use **blocks** (safe, any model). `"block"` + fields:
   - `browser`: `"image": "brand/<name>/desktop.png"`, `"url"`, optional `"clicks": [{"x":0.3,"y":0.6,"at":1.2}]` (x/y 0-1, at = seconds)
   - `phone`: `"image": "brand/<name>/mobile.png"` (or `"query"` for a Pexels video inside the phone)
   - `features`: `"items": [{"title","text"}]` (2-4) · `pricing`: `"plans": [{"name","price","period","features":[],"highlight":true}]`
   - `toast`: `"items": [{"title","text"}]` · `search`: `"text"`, `"results": []` · `chart`: `"bars": [{"label","value"}]`, `"unit"`
   - `testimonial`: `"quote"`, `"author"`, `"role"` · `kinetic`: `"words": ["Ship", "*faster*"]`
   - all blocks also take `"headline"` and `"kicker"`.
3. Only if you write good CSS: **html** scenes. Rules:
   - Animate with CSS `@keyframes` (they are synced to the video automatically). No `transition`, no `<script>`.
   - Optional GSAP: `"timeline": "tl.from(q('.card'), {y: 80, opacity: 0, duration: 0.6});"` (`tl`, `q(selector)`, `gsap`, `root` are given).
   - Colours/fonts: `var(--accent)`, `var(--fg)`, `var(--bg)`, `var(--muted)`, `var(--surface)`, `var(--font)`; `var(--p)` = scene progress 0-1.
   - Images: `{{logo}}`, `{{asset:brand/<name>/desktop.png}}`, `{{media}}` (the scene's `"photo"`). Add `"query"` to put a Pexels video behind it.
   - Keep text in the top 2/3 of the frame (captions sit lower). `npm run check` renders each html scene and lists
     problems as text (off-screen, cut off, empty, under captions). Fix every `LAYOUT ERRORS` line and check again.
   - Can see images? `npm run frame -- <slug> <scene-id> 1.5` saves one PNG of that scene at 1.5 s (after a make).

## Something broken?

Run `npm run doctor`. Every FAIL line says the fix (usually `npm install`).
