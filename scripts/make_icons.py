"""Generate the extension icons (no third-party imaging dependencies).

Usage: python scripts/make_icons.py
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "extension" / "icons"
SCALE = 4

BACKGROUND = (24, 24, 27)
ACCENT = (37, 99, 235)
GLYPH = (250, 250, 250)


def _rounded_rect(x: float, y: float, width: float, height: float, radius: float) -> bool:
    if x < radius and y < radius:
        return (radius - x) ** 2 + (radius - y) ** 2 <= radius * radius
    if x > width - radius and y < radius:
        return (x - (width - radius)) ** 2 + (radius - y) ** 2 <= radius * radius
    if x < radius and y > height - radius:
        return (radius - x) ** 2 + (y - (height - radius)) ** 2 <= radius * radius
    if x > width - radius and y > height - radius:
        return (x - (width - radius)) ** 2 + (y - (height - radius)) ** 2 <= radius * radius
    return 0 <= x <= width and 0 <= y <= height


def _segment(x: float, y: float, ax: float, ay: float, bx: float, by: float) -> float:
    length_sq = (bx - ax) ** 2 + (by - ay) ** 2
    if length_sq == 0:
        return ((x - ax) ** 2 + (y - ay) ** 2) ** 0.5
    t = max(0.0, min(1.0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length_sq))
    px = ax + t * (bx - ax)
    py = ay + t * (by - ay)
    return ((x - px) ** 2 + (y - py) ** 2) ** 0.5


def render(size: int) -> list[list[tuple[int, int, int, int]]]:
    big = size * SCALE
    unit = big - 1

    def color_at(px: float, py: float):
        x = px / unit
        y = py / unit
        if not _rounded_rect(x * 1.0, y * 1.0, 1.0, 1.0, 0.22):
            return (0, 0, 0, 0)
        stroke = 0.085
        chevron = min(
            _segment(x, y, 0.27, 0.31, 0.45, 0.5),
            _segment(x, y, 0.45, 0.5, 0.27, 0.69),
        )
        if chevron <= stroke:
            return GLYPH + (255,)
        if 0.54 <= x <= 0.75 and 0.64 <= y <= 0.72:
            return GLYPH + (255,)
        if x < 0.045 or y < 0.045 or x > 0.955 or y > 0.955:
            if _rounded_rect(x, y, 1.0, 1.0, 0.22):
                return ACCENT + (255,)
        return BACKGROUND + (255,)

    rows: list[list[tuple[int, int, int, int]]] = []
    for oy in range(size):
        row = []
        for ox in range(size):
            total = [0, 0, 0, 0]
            for sy in range(SCALE):
                for sx in range(SCALE):
                    pixel = color_at(ox * SCALE + sx + 0.5, oy * SCALE + sy + 0.5)
                    for index in range(4):
                        total[index] += pixel[index]
            row.append(
                (
                    total[0] // (SCALE * SCALE),
                    total[1] // (SCALE * SCALE),
                    total[2] // (SCALE * SCALE),
                    total[3] // (SCALE * SCALE),
                )
            )
        rows.append(row)
    return rows


def write_png(path: Path, rows: list[list[tuple[int, int, int, int]]]) -> None:
    height = len(rows)
    width = len(rows[0])
    raw = bytearray()
    for row in rows:
        raw.append(0)
        for pixel in row:
            raw.extend(pixel)

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(png)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (16, 48, 128):
        write_png(OUT / f"icon{size}.png", render(size))
        print(f"wrote {OUT / f'icon{size}.png'}")


if __name__ == "__main__":
    main()
