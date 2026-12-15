"""Offline 3:4 editorial cards. No web views, downloads or channel access."""
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import re
import sys

from PIL import Image, ImageDraw, ImageFont, ImageOps

ASSETS = Path(__file__).resolve().parents[1] / "assets"
LOCAL_FONTS = ASSETS / "fonts"
FONTS = Path(os.environ.get("NORI_CJK_FONTS", LOCAL_FONTS if LOCAL_FONTS.is_dir() else "/usr/share/fonts/opentype/noto"))
INK, PAPER, TEAL = "#0b2a30", "#f9f7ee", "#00705d"
MINT, PEACH = "#7effd7", "#ffad80"
W, H = 2160, 2880


@lru_cache(maxsize=12)
def font(size, bold=False):
    style = "Bold" if bold else "Regular"
    return ImageFont.truetype(str(FONTS / f"NotoSansCJK-{style}.ttc"), size, index=2,
                              layout_engine=ImageFont.Layout.BASIC)


def wrap(text, face, width):
    """Keep numbers, Latin words and closing punctuation with their neighbours."""
    tokens = re.findall(r"[A-Za-z0-9]+(?:[.,’'/-][A-Za-z0-9]+)*%?|.", text)
    lines, line = [], ""
    for token in tokens:
        if face.getlength(line + token) > width:
            if token in "，。、！？：；）”’.,!?:;)" and len(line) > 1:
                head, tail = line[:-1], line[-1]
                if tail.isascii():
                    head, _, tail = line.rpartition(" ")
                if head:
                    lines.append(head.rstrip())
                    line = tail
            if face.getlength(line + token) > width and line.strip():
                lines.append(line.rstrip())
                line = ""
        for c in token:
            if face.getlength(line + c) > width:
                lines.append(line.rstrip())
                line = ""
            line = (line + c).lstrip()
    return lines + ([line] if line else [])


def block(text, width, size, bold, leading):
    face = font(size, bold)
    # Noto CJK gives curly apostrophes full-width spacing, even within English words.
    text = text.replace("’", "'")
    lines = wrap(text, face, width)
    if bold and len(lines) == 2:
        # Prefer complete clauses and word boundaries over a single trailing character.
        breaks = re.finditer(r"(?<=[，,：:？?！!])|\s+|(?=最|为何|为什么|如何|谁|能否|是否)", text)
        pairs = [(text[:m.start()].strip(), text[m.end():].strip()) for m in breaks]
        fits = [pair for pair in pairs if all(line and face.getlength(line) <= width for line in pair)]
        if fits:
            lines = min(fits, key=lambda pair: abs(face.getlength(pair[0]) - face.getlength(pair[1])))
    return face, lines, round(leading * size)


def height(spec):
    return len(spec[1]) * spec[2]


def draw_block(draw, spec, x, y):
    face, lines, step = spec
    for line in lines:
        draw.text((x, y + step // 2), line, font=face, anchor="lm", fill=INK)
        y += step


def label(draw, xy, text, size, width, color, anchor="lm"):
    text = text.replace("’", "'")
    for n in range(size, 35, -2):
        face = font(n, True)
        if face.getlength(text) <= width:
            draw.text(xy, text, font=face, anchor=anchor, fill=color)
            return
    raise ValueError("shorten poster label")


def tiles(draw, x, y, value, warm):
    # Ten rows of ten tiles. No inference from unrelated numbers in an article.
    if type(value) is not int or not 0 <= value <= 100:
        raise ValueError("invalid percentage")
    colors = (PEACH, "#bc6049", "#ef855e") if warm else (MINT, "#1b907f", "#40c6a4")
    for i in range(100):
        row, col = divmod(i, 10)
        a = x + (col - row) * 42
        b = y + (row + col) * 19
        top, left, right = colors if i < value else ("#39565d", "#172f38", "#274149")
        rise = 60 if i < value else 12
        draw.polygon([(a-38,b-rise), (a,b+18-rise), (a,b+18), (a-38,b)], left)
        draw.polygon([(a+38,b-rise), (a,b+18-rise), (a,b+18), (a+38,b)], right)
        draw.polygon([(a,b-18-rise), (a+38,b-rise), (a,b+18-rise), (a-38,b-rise)], top)


def illustration(draw, y, chart, lang):
    if chart:
        draw.rectangle((0, y, W, y+920), INK)
        label(draw, (1080, y+86), chart[lang]["caption"], 60, 1910, PAPER, "mm")
        draw.line((1080, y+182, 1080, y+832), "#48666a", 3)
        for i, value in enumerate(chart["values"]):
            x = 550 + i * 1060
            color = PEACH if i else MINT
            label(draw, (x, y+248), f"{value}%", 186, 850, color, "mm")
            label(draw, (x, y+385), chart[lang]["labels"][i], 56, 852, color, "mm")
            tiles(draw, x, y+528, value, i)
    else:
        draw.rectangle((0, y, W, y+620), INK)
        draw.ellipse((1220, y+52, 1710, y+542), PEACH)
        for i in range(41):
            points = [(x, y+int(219 + i*6 + 148*math.sin(x/262 + i*.038))) for x in range(0, W+1, 6)]
            if not i:
                draw.polygon(points + [(W, y+620), (0, y+620)], INK)
            draw.line(points, MINT, 3)


def render(item, lang, target):
    zh, copy, chart = lang == "zh", item[lang], item.get("chart")
    art_height = 920 if chart else 620
    for scale in range(100, 37, -2):
        title = block(copy["title"], 1900, round((1.61 if zh else 1.54)*scale), True, 1.22)
        summary = block(copy["summary"], 1900, round(.77*scale), False, 1.45 if zh else 1.36)
        comment = block(copy["comment"], 1550, round(.72*scale), False, 1.44 if zh else 1.36)
        opinion = max(300, height(comment) + 110)
        spare = H - 224 - 155 - art_height - height(title) - height(summary) - opinion
        if spare >= 236:
            break
    else:
        raise ValueError("shorten poster copy")
    image = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(image)
    for n in range(4):
        dx, dy = 48*math.cos(n*math.pi/4), 48*math.sin(n*math.pi/4)
        draw.line((178-dx, 119-dy, 178+dx, 119+dy), TEAL, 16)
    label(draw, (252, 112), "Nori", 102, 282, INK)
    draw.line((528, 76, 528, 168), INK, 3)
    label(draw, (570, 120), "AI 日报" if zh else "AI DAILY", 55, 600, INK)
    label(draw, (2030, 120), item["date"].replace("-", " . "), 56, 700, INK, "rm")
    draw.line((130, 219, 2030, 219), INK, 6)
    gap = spare // 5
    y = 224 + gap
    draw_block(draw, title, 130, y)
    y += height(title) + min(54, gap)
    draw_block(draw, summary, 130, y)
    y += height(summary) + gap
    illustration(draw, y, chart, lang)
    y += art_height + (H - 155 - y - art_height - opinion) // 2
    avatar = ASSETS / "nori.png"
    if not avatar.exists():
        avatar = ASSETS.parents[3] / "assets/brand/nori/nori.png"
    badge = Image.new("RGB", (290, 290), PEACH)
    if avatar.exists():
        with Image.open(avatar) as source:
            face = ImageOps.fit(source.convert("RGBA"), badge.size)
            badge.paste(face, mask=face.getchannel("A"))
    else:
        label(ImageDraw.Draw(badge), (145, 136), "N", 164, 240, INK, "mm")
    mask = Image.new("L", badge.size)
    ImageDraw.Draw(mask).ellipse((0, 0, 289, 289), 255)
    image.paste(badge, (130, y + (opinion-290)//2), mask)
    label(draw, (480, y+40), "Nori 点评" if zh else "Nori’s take", 63, 1100, TEAL)
    draw_block(draw, comment, 480, y+110)
    draw.line((130, H-155, 2030, H-155), INK, 3)
    label(draw, (130, H-88), ("来源" if zh else "Source") + " · " + item["source"], 48, 1170, INK)
    label(draw, (2030, H-88), "Rein Protocol Foundation", 46, 700, "#415d5d", "rm")
    image.save(target, "PNG")
    with Image.open(target) as saved:
        saved.load()
        if saved.size != (W, H):
            raise ValueError("invalid output size")


if __name__ == "__main__":
    article = json.load(sys.stdin)
    for language in sys.argv[2:] or ["zh", "en"]:
        if language not in ("zh", "en"):
            raise ValueError("expected zh or en")
        render(article, language, Path(sys.argv[1]) / (language + ".png"))
