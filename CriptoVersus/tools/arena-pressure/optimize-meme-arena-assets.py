"""
Optimize illustrated raw inputs into runtime WebP assets for Arena Pressure: Dynamic Meme Arena.

Usage:
    python CriptoVersus/tools/arena-pressure/optimize-meme-arena-assets.py \
        --bg-raw path/to/meme-arena-bg-raw.png \
        --crowd-raw path/to/meme-crowd-sheet-raw.png \
        --out-dir CriptoVersus/wwwroot/games/arena-pressure/assets/meme-arena

Outputs (total budget target <= 500 KB):
    - meme-arena-bg.webp (1280x720, selective stand DoF blur + center contrast control)
    - meme-arena-bg-soft.webp (960x540, stronger pre-calculated stand blur for DoF slider)
    - meme-crowd-atlas.webp (1024x512, 4x2 grid of 256x256 RGBA sprites)
    - meme-flag-cloth.webp (256x160, woven stadium banner fabric shading map)
"""

from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter


MAX_BUDGET_BYTES = 500 * 1024


def generate_flag_cloth(out_path: Path) -> int:
    width, height = 256, 160
    img = Image.new("RGBA", (width, height))
    px = img.load()
    for y in range(height):
        for x in range(width):
            # Subtle woven nylon checkerboard + gentle vertical shading
            weave = ((x * 3 + y) % 4 == 0) * 6 - ((x + y * 3) % 4 == 0) * 5
            diag = ((x ^ y) & 3) == 0
            base = 128 + weave + (3 if diag else -2)
            # Darken top & bottom stitched hems slightly
            if y < 6 or y >= height - 6:
                base -= 18
            elif y < 9 or y >= height - 9:
                # Stitch dash
                if (x // 6) % 2 == 0:
                    base += 14
            if x < 5 or x >= width - 5:
                base -= 14
            val = max(60, min(210, base))
            px[x, y] = (val, val, val, 255)

    # Top grommets
    draw = ImageDraw.Draw(img)
    for gx in (18, 92, 164, 238):
        draw.ellipse((gx - 5, 3, gx + 5, 13), fill=(195, 202, 212, 255), outline=(65, 72, 84, 255), width=2)
        draw.ellipse((gx - 2, 6, gx + 2, 10), fill=(42, 48, 58, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="WEBP", quality=85, method=6)
    return out_path.stat().st_size


def _resize_cover_16_9(img: Image.Image, target_w: int, target_h: int) -> Image.Image:
    src_w, src_h = img.size
    target_ratio = target_w / target_h
    src_ratio = src_w / src_h
    if src_ratio > target_ratio:
        crop_w = int(round(src_h * target_ratio))
        left = (src_w - crop_w) // 2
        cropped = img.crop((left, 0, left + crop_w, src_h))
    elif src_ratio < target_ratio:
        crop_h = int(round(src_w / target_ratio))
        top = (src_h - crop_h) // 2
        cropped = img.crop((0, top, src_w, top + crop_h))
    else:
        cropped = img
    return cropped.convert("RGB").resize((target_w, target_h), Image.Resampling.LANCZOS)


def _apply_stand_dof_and_center_falloff(
    img: Image.Image,
    blur_radius: float,
    stand_cutoff: float,
    center_darken: float,
) -> Image.Image:
    w, h = img.size
    blurred = img.filter(ImageFilter.GaussianBlur(radius=blur_radius))

    # Build vertical mask: 255 in upper stands, tapering smoothly to 0 on floor
    mask = Image.new("L", (w, h), 0)
    mask_px = mask.load()
    fade_start = int(h * (stand_cutoff - 0.14))
    fade_end = int(h * stand_cutoff)
    for y in range(h):
        if y <= fade_start:
            alpha = 255
        elif y >= fade_end:
            alpha = 0
        else:
            t = (y - fade_start) / max(1, fade_end - fade_start)
            alpha = int(round(255 * (1.0 - t * t * (3.0 - 2.0 * t))))
        for x in range(w):
            mask_px[x, y] = alpha

    composed = Image.composite(blurred, img, mask)

    if center_darken > 0:
        px = composed.load()
        cx = w * 0.5
        cy = h * 0.49
        rx = w * 0.29
        ry = h * 0.36
        for y in range(h):
            dy = (y - cy) / ry
            dy2 = dy * dy
            for x in range(w):
                dx = (x - cx) / rx
                dist2 = dx * dx + dy2
                if dist2 < 1.0:
                    falloff = (1.0 - dist2) ** 1.4
                    factor = 1.0 - center_darken * falloff
                    r, g, b = px[x, y]
                    px[x, y] = (int(r * factor), int(g * factor), int(b * factor))

    return composed


def optimize_backgrounds(bg_raw: Path, out_dir: Path) -> tuple[int, int]:
    src = Image.open(bg_raw)
    src_w, src_h = src.size
    # Preserve native resolution up to 1280x720 without artificial upscaling
    primary_w = min(1280, src_w) if src_w >= 960 else 1280
    primary_h = int(round(primary_w * 9 / 16))
    base_primary = _resize_cover_16_9(src, primary_w, primary_h)
    primary = _apply_stand_dof_and_center_falloff(
        base_primary,
        blur_radius=0.8,
        stand_cutoff=0.64,
        center_darken=0.14,
    )
    primary_path = out_dir / "meme-arena-bg.webp"
    primary.save(primary_path, format="WEBP", quality=82, method=6)

    base_960 = _resize_cover_16_9(src, 960, 540)
    soft = _apply_stand_dof_and_center_falloff(
        base_960,
        blur_radius=4.5,
        stand_cutoff=0.66,
        center_darken=0.18,
    )
    soft_path = out_dir / "meme-arena-bg-soft.webp"
    soft.save(soft_path, format="WEBP", quality=76, method=6)

    return primary_path.stat().st_size, soft_path.stat().st_size


def _remove_border_white(cell: Image.Image, threshold: int = 236, feather_band: int = 18) -> Image.Image:
    rgba = cell.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    visited = [[False] * w for _ in range(h)]
    queue: deque[tuple[int, int]] = deque()

    def is_bg(r: int, g: int, b: int) -> bool:
        return r >= threshold and g >= threshold and b >= threshold and max(r, g, b) - min(r, g, b) <= 22

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                visited[y][x] = True
                queue.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x]:
                r, g, b, _ = px[x, y]
                if is_bg(r, g, b):
                    visited[y][x] = True
                    queue.append((x, y))

    while queue:
        cx, cy = queue.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_bg(r, g, b):
                    visited[ny][nx] = True
                    queue.append((nx, ny))

    # Gentle alpha feather on fringe pixels adjacent to transparent background
    soft_min = threshold - feather_band
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if any(px[nx, ny][3] == 0 for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))):
                luma = (r + g + b) / 3.0
                if luma > soft_min and max(r, g, b) - min(r, g, b) <= 26:
                    ratio = max(0.0, min(1.0, (threshold - luma) / max(1, feather_band)))
                    px[x, y] = (r, g, b, int(round(255 * ratio)))

    return rgba


def _clean_existing_alpha(rgba: Image.Image) -> Image.Image:
    """Remove low-alpha background haze and bright neutral edge halos without clipping sprites."""
    w, h = rgba.size
    px = rgba.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a <= 16:
                px[x, y] = (0, 0, 0, 0)
                continue
            if a < 48:
                a = int(round(((a - 16) / 32.0) * a))
                if a == 0:
                    px[x, y] = (0, 0, 0, 0)
                    continue
            if a < 180 and r > 210 and g > 210 and b > 210 and (max(r, g, b) - min(r, g, b)) < 25:
                r = int(round(r * 0.72))
                g = int(round(g * 0.72))
                b = int(round(b * 0.72))
                a = int(round(a * 0.75))
                if a == 0:
                    px[x, y] = (0, 0, 0, 0)
                    continue
            px[x, y] = (r, g, b, a)
    return rgba


def _moderate_crowd_optics(rgba: Image.Image) -> Image.Image:
    """Apply subtle stadium DoF softness and luminance/saturation moderation on RGB while keeping alpha clean."""
    r_ch, g_ch, b_ch, a_ch = rgba.split()
    rgb = Image.merge("RGB", (r_ch, g_ch, b_ch))
    rgb = ImageEnhance.Brightness(rgb).enhance(0.86)
    rgb = ImageEnhance.Color(rgb).enhance(0.88)
    rgb = rgb.filter(ImageFilter.GaussianBlur(radius=0.75))
    r2, g2, b2 = rgb.split()
    out = Image.merge("RGBA", (r2, g2, b2, a_ch))
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                px[x, y] = (0, 0, 0, 0)
    return out


def optimize_crowd_atlas(crowd_raw: Path, out_dir: Path) -> int:
    src = Image.open(crowd_raw).convert("RGBA")
    src_w, src_h = src.size
    src_px = src.load()
    corner_alphas = (
        src_px[0, 0][3],
        src_px[src_w - 1, 0][3],
        src_px[0, src_h - 1][3],
        src_px[src_w - 1, src_h - 1][3],
    )
    has_real_alpha = min(corner_alphas) == 0

    if has_real_alpha:
        atlas = src if (src_w, src_h) == (1024, 512) else src.resize((1024, 512), Image.Resampling.LANCZOS)
        atlas = _clean_existing_alpha(atlas)
        atlas = _moderate_crowd_optics(atlas)
    else:
        cell_src_w = src_w // 4
        cell_src_h = src_h // 2
        atlas = Image.new("RGBA", (1024, 512), (0, 0, 0, 0))
        for row in range(2):
            for col in range(4):
                left = col * cell_src_w
                top = row * cell_src_h
                raw_cell = src.crop((left, top, left + cell_src_w, top + cell_src_h))
                clean = _remove_border_white(raw_cell)
                bbox = clean.getbbox()
                if bbox:
                    trimmed = clean.crop(bbox)
                    tw, th = trimmed.size
                    target_max = int(256 * 0.82)
                    scale = min(target_max / max(1, tw), target_max / max(1, th))
                    nw = max(1, int(round(tw * scale)))
                    nh = max(1, int(round(th * scale)))
                    resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
                    softened = _moderate_crowd_optics(resized)
                    dest_x = col * 256 + (256 - nw) // 2
                    dest_y = row * 256 + (256 - nh) // 2
                    atlas.paste(softened, (dest_x, dest_y), softened)

    atlas_path = out_dir / "meme-crowd-atlas.webp"
    atlas.save(atlas_path, format="WEBP", quality=82, method=6)
    return atlas_path.stat().st_size


def main() -> None:
    parser = argparse.ArgumentParser(description="Optimize Dynamic Meme Arena runtime assets.")
    parser.add_argument("--bg-raw", type=Path, help="Path to raw 16:9 stadium background PNG/WebP.")
    parser.add_argument("--crowd-raw", type=Path, help="Path to raw 4x2 cartoon coin crowd sheet PNG/WebP.")
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("CriptoVersus/wwwroot/games/arena-pressure/assets/meme-arena"),
        help="Destination folder for optimized WebP assets.",
    )
    args = parser.parse_args()

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    cloth_path = out_dir / "meme-flag-cloth.webp"
    if args.bg_raw is not None or not cloth_path.exists():
        cloth_bytes = generate_flag_cloth(cloth_path)
        print(f"meme-flag-cloth.webp: {cloth_bytes} bytes")

    if args.bg_raw:
        bg_bytes, soft_bytes = optimize_backgrounds(args.bg_raw, out_dir)
        print(f"meme-arena-bg.webp: {bg_bytes} bytes")
        print(f"meme-arena-bg-soft.webp: {soft_bytes} bytes")

    if args.crowd_raw:
        crowd_bytes = optimize_crowd_atlas(args.crowd_raw, out_dir)
        print(f"meme-crowd-atlas.webp: {crowd_bytes} bytes")

    total = sum(p.stat().st_size for p in out_dir.glob("*.webp"))
    print(f"Total directory WebP size: {total} bytes (budget: {MAX_BUDGET_BYTES} bytes)")
    if total > MAX_BUDGET_BYTES:
        raise SystemExit(f"Asset budget exceeded: {total} > {MAX_BUDGET_BYTES}")


if __name__ == "__main__":
    main()
