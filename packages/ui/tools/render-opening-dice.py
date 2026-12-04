"""Regenerate the opening-roll filmstrips with Pillow and DejaVu Sans Mono Bold.

Run: python3 packages/ui/tools/render-opening-dice.py
The original d20's vertices, face ordering, and camera distance are retained.
The last frame leaves its front face unlabeled for the game's actual result.
"""

from itertools import combinations, product
from math import cos, pi, sin, sqrt
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


FRAMES = 37
TILE = 160
SIZE = TILE * 2
PHI = (1 + sqrt(5)) / 2
FONT = ImageFont.truetype("DejaVuSansMono-Bold.ttf", 52)


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def plus(a, b):
    return tuple(x + y for x, y in zip(a, b))


def scale(p, k):
    return tuple(x * k for x in p)


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def unit(p):
    return scale(p, 1 / sqrt(dot(p, p)))


def cross(a, b):
    x, y, z = a
    u, v, w = b
    return (y * w - z * v, z * u - x * w, x * v - y * u)


def faces():
    vertices = [v for a, b in product((-1, 1), repeat=2)
                for v in ((0, a, b * PHI), (a, b * PHI, 0), (a * PHI, 0, b))]
    triangles = sorted(
        (tuple(sum(axis) / 3 for axis in zip(*corners)), corners)
        for corners in combinations(vertices, 3)
        if all(abs(dot(sub(a, b), sub(a, b)) - 4) < 1e-9 for a, b in combinations(corners, 2))
    )
    values = {}
    for center, _ in triangles:
        if center not in values:
            value = len(values) // 2 + 1
            values[center] = value
            values[scale(center, -1)] = 21 - value
    return [(center, corners, values[center]) for center, corners in triangles]


FACES = faces()
FRONT, CORNERS, FRONT_VALUE = FACES[0]
NORMAL = unit(FRONT)
DOWN = unit(sub(FRONT, CORNERS[0]))
REST = (cross(DOWN, NORMAL), DOWN, NORMAL)
CAMERA = (0, 0, 14)
LIGHT = unit((-0.45, -0.65, 0.7))


def rotate(p, angles):
    x, y, z = (dot(p, axis) for axis in REST)
    a, b, c = angles
    y, z = y * cos(a) - z * sin(a), y * sin(a) + z * cos(a)
    x, z = x * cos(b) + z * sin(b), -x * sin(b) + z * cos(b)
    return (x * cos(c) - y * sin(c), x * sin(c) + y * cos(c), z)


def project(p):
    x, y, z = p
    factor = SIZE * 0.215 * CAMERA[2] / (CAMERA[2] - z)
    return (SIZE / 2 + x * factor, SIZE / 2 + y * factor)


def stamp(image, label, center, down, right):
    """Project the face's numeral with the same basis as its triangle."""
    x, y = project(center)
    u, v = sub(project(plus(center, scale(right, 0.014))), (x, y))
    s, t = sub(project(plus(center, scale(down, 0.014))), (x, y))
    det = u * t - v * s
    if abs(det) < 0.1:
        return
    a, b, d, e = (t / det, -s / det, -v / det, u / det)
    glyph = Image.new("L", (100, 80))
    ImageDraw.Draw(glyph).text((50, 40), str(label), font=FONT, fill=255, anchor="mm")
    mask = glyph.transform(image.size, Image.Transform.AFFINE,
                           (a, b, 50 - a * x - b * y, d, e, 40 - d * x - e * y),
                           Image.Resampling.BICUBIC)
    image.paste((255, 250, 255, 255), (0, 0), mask)


def draw_frame(angles, palette, blank_front):
    image = Image.new("RGBA", (SIZE, SIZE))
    visible = []
    for center, corners, value in FACES:
        p = rotate(center, angles)
        normal = unit(p)
        if dot(normal, sub(CAMERA, p)) > 0:
            visible.append((p, normal, [rotate(v, angles) for v in corners], value))
    draw = ImageDraw.Draw(image)
    for center, normal, corners, value in sorted(visible, key=lambda face: face[0][2]):
        light = 0.76 + 0.31 * max(0, dot(normal, LIGHT))
        fill = tuple(min(255, round(channel * light)) for channel in palette)
        edge = tuple(round(channel * .55 + 255 * .45) for channel in fill)
        draw.polygon([project(p) for p in corners], fill=fill, outline=edge, width=2)
        if not (blank_front and value == FRONT_VALUE):
            down = unit(sub(center, corners[0]))
            stamp(image, value, center, down, cross(down, normal))
    return image.resize((TILE, TILE), Image.Resampling.LANCZOS)


def render(tint, palette, turns, tilt):
    atlas = Image.new("RGBA", (TILE * FRAMES, TILE))
    for frame in range(FRAMES):
        remaining = 1 - frame / (FRAMES - 1)
        angles = tuple(2 * pi * spin * remaining ** 1.8 + start * remaining
                       for spin, start in zip(turns, tilt))
        atlas.paste(draw_frame(angles, palette, blank_front=frame >= FRAMES - 3), (TILE * frame, 0))
    path = Path(__file__).resolve().parents[1] / "src" / "routes" / "play" / f"d20-{tint}.webp"
    atlas.save(path, quality=88, method=6)


if __name__ == "__main__":
    render("pink", (245, 112, 183), (1, -2, 1), (0.56, 0.43, -0.19))
    render("purple", (174, 127, 243), (-1, 2, -1), (-0.44, 0.63, 0.22))
