# Arena Pressure — Dynamic Meme Arena Assets Specification

This document specifies the visual assets required by `CriptoVersus/wwwroot/js/arena-pressure/arena-environment.ts` when external image generation (`image-generator` / `gemini-3.1-flash-image`) is unavailable during build time.

> **Fallback behavior:** Until `meme-arena-bg.webp`, `meme-arena-bg-soft.webp`, and `meme-crowd-atlas.webp` are placed in `CriptoVersus/wwwroot/games/arena-pressure/assets/meme-arena/`, `ArenaPressureGameHost.razor` detects their presence via `IWebHostEnvironment.WebRootFileProvider` and automatically passes `availableAssets` flags so the engine degrades gracefully per layer (classic background fallback + procedural dynamic flags, volumetric lime/teal lighting, Fear & Greed grading, and pooled effects remain active with zero 404 errors). Dropping the WebP files into the target folder enables the full illustrated layers automatically with no code changes.

## 1. Required Runtime Assets & Budget (`<= 500 KB` total)

Destination directory: `CriptoVersus/wwwroot/games/arena-pressure/assets/meme-arena/`

| File | Dimensions | Format | Actual Weight | Status | Role |
|---|---|---|---|---|---|
| `meme-arena-bg.webp` | `1024×576` (16:9) | WebP RGB (q 82) | `30.634 bytes` (~30 KB) | **Generated & active** | Camada A — Primary stadium stands, distant blurred coin crowd, dark reflective floor |
| `meme-arena-bg-soft.webp` | `960×540` (16:9) | WebP RGB (q 76) | `17.056 bytes` (~17 KB) | **Generated & active** | Camada A — Pre-blurred stand variant (`radius=4.5`) for zero-cost DoF slider |
| `meme-crowd-atlas.webp` | `1024×512` (`4×2` grid of `256×256` RGBA cells) | WebP RGBA (q 82) | `77.404 bytes` (~76 KB) | **Generated & active** | Camada B — 8 reusable anthropomorphic coin spectator expressions (`fan-0`..`fan-7`) |
| `meme-flag-cloth.webp` | `256×160` | WebP RGBA (q 85) | `1.536 bytes` (~1.5 KB) | **Generated & active** | Camada C — Woven banner cloth texture & stitched border shading |

Total combined weight: **`126.630 bytes` (`~123,7 KB`)**, well below the `500 KB` budget.

---

## 2. Crowd Sprite Sheet Layout (`meme-crowd-atlas.webp`, `1024×512`)

The engine slices `meme-crowd-atlas` into 8 frames (`256×256` each, row-major):

| Frame Key | Grid `(col, row)` | Expression / Prop | Primary Usage |
|---|---|---|---|
| `fan-0` | `(0, 0)` | Cheerful smiling coin (`FRAME_CHEER`) | Balanced / Advantage / Greed |
| `fan-1` | `(1, 0)` | Confident coin with dark sunglasses (`FRAME_COOL`) | Balanced / Advantage / Draw |
| `fan-2` | `(2, 0)` | Scared panicked coin (`FRAME_SCARED`) | Pressed / Dominant / Extreme Fear |
| `fan-3` | `(3, 0)` | Sad disappointed coin (`FRAME_DISAPPOINTED`) | Pressed / Fear / Defeat |
| `fan-4` | `(0, 1)` | Euphoric coin cheering with raised arms (`FRAME_EUPHORIC`) | Dominant / Extreme / Extreme Greed / Victory |
| `fan-5` | `(1, 1)` | Angry outraged coin (`FRAME_ANGRY`) | Dominant / Extreme Disadvantage / Defeat |
| `fan-6` | `(2, 1)` | Spectator coin with 3D glasses & popcorn (`FRAME_POPCORN`) | Balanced / Neutral / Draw |
| `fan-7` | `(3, 1)` | Crowned champion coin celebrating (`FRAME_CHAMPION`) | Official Victory / Extreme Dominance / Extreme Greed |

---

## 3. Generation Prompts (Section 2 & 8 Art Direction)

### A. Stadium Background (`meme-arena-bg-raw.png`, `16:9`)

**Positive Prompt:**
> Cinematic futuristic crypto esports indoor arena interior viewed straight-on in symmetrical wide perspective, framed for a 960x540 2D game stage. Upper and side curved stadium stands filled with a softly blurred out-of-focus bokeh crowd of stylized funny cartoon crypto coins cheering in tiered seating behind dark metallic railings. Volumetric lime-green (#84cc16 / #a3e635) spotlights and rim lighting illuminating the LEFT stadium stands and ceiling beams. Volumetric petrol-blue / teal (#0d9488 / #14b8a6) spotlights and rim lighting illuminating the RIGHT stadium stands and ceiling beams. Dark atmospheric center background and curved dark metallic arena trusses overhead. Dark sleek reflective stadium floor in the lower third with subtle lime-green floor reflections on the left and petrol-blue reflections on the right. Professional videogame esports stadium quality, rich depth of field, controlled contrast and saturation so foreground characters pop cleanly.

**Negative Constraints:**
> Completely empty center arena floor and center mid-ground. NO central wheel, NO machine, NO tug-of-war characters, NO candles, NO ropes, NO flags or banners, NO text, NO words, NO logos, NO BTC/ETH symbols, NO HUD or UI overlays anywhere.

### B. Cartoon Coin Spectator Sheet (`meme-crowd-sheet-raw.png`, `16:9` or `2:1`)

**Positive Prompt:**
> Clean, crisp 4-column by 2-row grid sprite sheet (8 distinct sprites total, evenly spaced with wide margins and ZERO overlap between cells) on a SOLID FLAT PURE WHITE (#FFFFFF) background with NO floor shadows, NO cast shadows, NO grid lines, NO text, and NO numbers. Each cell shows one expressive, stylized 3D-shaded cartoon metallic-gold crypto-coin mascot spectator (round golden coin body with rim edge, expressive cartoon eyes, eyebrows, expressive mouth, and small gloved cartoon arms/hands; polished modern esports videogame mascot style, not childish):
> - Row 1: (1) Cheerful grinning fan cheering with raised fists; (2) Euphoric celebrating fan with starry excited eyes and open laughing mouth; (3) Cool confident fan wearing dark black sunglasses with smug grin; (4) Entertained fan holding a red-and-white striped popcorn bucket.
> - Row 2: (1) Surprised shocked fan with wide eyes, O-mouth, hands on cheeks; (2) Worried nervous fan with furrowed brows and sweat drop; (3) Scared panicked fan with terrified eyes and hands on head; (4) Disappointed slumped fan with droopy sad eyes and pout.

---

## 4. Optimization Command

Once raw images are generated/exported, run:

```powershell
python CriptoVersus/tools/arena-pressure/optimize-meme-arena-assets.py `
  --bg-raw path/to/meme-arena-bg-raw.png `
  --crowd-raw path/to/meme-crowd-sheet-raw.png `
  --out-dir CriptoVersus/wwwroot/games/arena-pressure/assets/meme-arena
```
