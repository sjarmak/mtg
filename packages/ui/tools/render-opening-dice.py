"""Regenerate the bundled d20 numeral font subset with Pillow and fontTools.

Run: uv run --with pillow --with fonttools --with brotli python packages/ui/tools/render-opening-dice.py
The opening d20 faces themselves are rendered live in 3D by
packages/ui/src/routes/play/d20-renderer.ts using this bundled digit font.
"""

from pathlib import Path

from fontTools import subset
from PIL import ImageFont


FONT = ImageFont.truetype("DejaVuSansMono-Bold.ttf", 140)
OUTPUT = Path(__file__).resolve().parents[1] / "src" / "routes" / "play"


def render_numeral_font():
    """Subset DejaVu Sans Mono Bold digits for consistent d20 face rendering, including on iOS."""
    options = subset.Options()
    options.flavor = "woff2"
    font = subset.load_font(FONT.path, options)
    digits = subset.Subsetter(options=options)
    digits.populate(text="0123456789")
    digits.subset(font)
    subset.save_font(font, str(OUTPUT / "d20-numerals.woff2"), options)


if __name__ == "__main__":
    render_numeral_font()
