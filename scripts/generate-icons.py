"""Generate simple RGBA PNG icons (16x16, 48x48, 128x128) for ABDEXamin4tor."""

from __future__ import annotations

import math
import os
import struct
import zlib


def make_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    crc = zlib.crc32(chunk) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", crc)


def encode_png(width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> bytes:
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0 (None)
        row_start = y * width
        for x in range(width):
            r, g, b, a = pixels[row_start + x]
            raw.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + make_chunk(b"IHDR", ihdr)
        + make_chunk(b"IDAT", idat)
        + make_chunk(b"IEND", b"")
    )


def clamp_byte(v: float) -> int:
    return max(0, min(255, int(round(v))))


def blend(
    dst: tuple[int, int, int, int],
    src: tuple[int, int, int, int],
    coverage: float,
) -> tuple[int, int, int, int]:
    cov = max(0.0, min(1.0, coverage)) * (src[3] / 255.0)
    if cov <= 0.0:
        return dst
    da = dst[3] / 255.0
    out_a = cov + da * (1.0 - cov)
    if out_a <= 0.0:
        return (0, 0, 0, 0)
    out_r = (src[0] * cov + dst[0] * da * (1.0 - cov)) / out_a
    out_g = (src[1] * cov + dst[1] * da * (1.0 - cov)) / out_a
    out_b = (src[2] * cov + dst[2] * da * (1.0 - cov)) / out_a
    return (clamp_byte(out_r), clamp_byte(out_g), clamp_byte(out_b), clamp_byte(out_a * 255.0))


def sd_rounded_box(px: float, py: float, cx: float, cy: float, half_w: float, half_h: float, radius: float) -> float:
    dx = abs(px - cx) - (half_w - radius)
    dy = abs(py - cy) - (half_h - radius)
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - radius


def render_icon(size: int) -> list[tuple[int, int, int, int]]:
    pixels: list[tuple[int, int, int, int]] = [(0, 0, 0, 0)] * (size * size)
    aa = 1.0 / max(1.0, size * 0.03)

    def cov_from_sd(sd: float) -> float:
        return max(0.0, min(1.0, 0.5 - sd * size * 0.5 / max(0.75, aa * 0.08)))

    for y in range(size):
        ny = (y + 0.5) / size
        for x in range(size):
            nx = (x + 0.5) / size
            col = (0, 0, 0, 0)

            # Outer rounded-square badge
            sd_bg = sd_rounded_box(nx, ny, 0.5, 0.5, 0.45, 0.45, 0.21)
            bg_cov = max(0.0, min(1.0, 0.5 - sd_bg * size))
            if bg_cov > 0.0:
                # Vertical slate gradient (#1e293b -> #0f172a)
                t = ny
                bg_r = clamp_byte(30 * (1 - t) + 15 * t)
                bg_g = clamp_byte(41 * (1 - t) + 23 * t)
                bg_b = clamp_byte(59 * (1 - t) + 42 * t)
                col = blend(col, (bg_r, bg_g, bg_b, 255), bg_cov)

                # Subtle inner border highlight
                if -0.045 < sd_bg < 0.0:
                    border_cov = max(0.0, min(1.0, 1.0 - abs(sd_bg + 0.015) * size * 0.8))
                    col = blend(col, (148, 163, 184, 70), border_cov * bg_cov)

            # Three parallel consensus bars: blue (#3b82f6), purple (#a855f7), teal (#14b8a6)
            bars = [
                (0.32, 0.22, 0.52, (59, 130, 246, 255)),
                (0.50, 0.22, 0.62, (168, 85, 247, 255)),
                (0.68, 0.22, 0.44, (20, 184, 166, 255)),
            ]
            bar_half_h = 0.055 if size >= 32 else 0.065
            for cy, left, width_frac, bar_color in bars:
                cx = left + width_frac * 0.5
                sd_bar = sd_rounded_box(nx, ny, cx, cy, width_frac * 0.5, bar_half_h, bar_half_h)
                bar_cov = max(0.0, min(1.0, 0.5 - sd_bar * size))
                if bar_cov > 0.0:
                    col = blend(col, bar_color, bar_cov)

            # Emerald consensus dot (#22c55e) at top-right
            dot_dist = math.hypot(nx - 0.77, ny - 0.25) - (0.095 if size >= 32 else 0.11)
            dot_cov = max(0.0, min(1.0, 0.5 - dot_dist * size))
            if dot_cov > 0.0:
                col = blend(col, (34, 197, 94, 255), dot_cov)

            pixels[y * size + x] = col

    return pixels


def main() -> None:
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in (16, 48, 128):
        path = os.path.join(out_dir, f"icon-{size}.png")
        png_bytes = encode_png(size, size, render_icon(size))
        with open(path, "wb") as f:
            f.write(png_bytes)
        print(f"Generated {path} ({len(png_bytes)} bytes)")


if __name__ == "__main__":
    main()
