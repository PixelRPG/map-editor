#!/usr/bin/env python3
"""Draw the end of the example game "Runaway Harvest": the King's hall, the feast, the big King and the title picture.

usage: scripts/draw-feast.py        (needs Pillow; run `draw-figures.py` and `draw-garden.py` first)

Writes hall.*, big-king.* and big-king-wobbly.* in games/harvest/spritesets, and
games/harvest/title/picture.png. Our own drawings, CC0, made of the shapes and
colours of `draw-garden.py`. The same input gives the same bytes.
"""
import importlib.util
import json
import os
import random

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("garden", os.path.join(HERE, "draw-garden.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

T, FOLDER = g.T, g.FOLDER
layer, solid, dots, paste, rgba = g.layer, g.solid, g.dots, g.paste, g.rgba
VIOLET, GOLD, RED, STONE, WOOD, PUMPKIN, LEAF, CLOTH, PALE, CHINA, CAKE, QUILT, ROOF, CABBAGE, STRAW, WHITE = (
    g.VIOLET, g.GOLD, g.RED, g.STONE, g.WOOD, g.PUMPKIN, g.LEAF, g.CLOTH, g.PALE, g.CHINA, g.CAKE, g.QUILT, g.ROOF,
    g.CABBAGE, g.STRAW, g.WHITE,
)
MARBLE = ["#e3d6ea", "#c6b4d4", "#f3ebf5", "#b49fc6"]
VELVET = ["#2f1a48", "#5a3880", "#7a50a4", "#a47ccc"]


# --- the hall


def carpet_deco(tile, rnd):
    x, y = rnd.randint(4, 10), rnd.randint(5, 11)
    yield from (((x + a, y + b), GOLD[2]) for a, b in ((0, -1), (-1, 0), (0, 0), (1, 0), (0, 1)))


g.GROUNDS["hall-wall"] = (VELVET[1], VELVET[0], VELVET[3], lambda tile, rnd: ())
g.GROUNDS["carpet"] = (RED[2], GOLD[1], RED[3], carpet_deco)


def marble(kind):
    """Big squares, one light and one dark, as somebody lays them who wants to look rich."""
    image = Image.new("RGBA", (T, T), rgba(MARBLE[0]))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 7, 7), fill=rgba(MARBLE[1]))
    draw.rectangle((8, 8, 15, 15), fill=rgba(MARBLE[1]))
    for x, y in ((8, 0), (0, 8)):
        draw.line((x, y, x + 7, y), fill=rgba(MARBLE[2]))
        draw.line((x, y, x, y + 7), fill=rgba(MARBLE[2]))
    if kind == 1:
        dots(image, [(11, 3), (12, 4), (12, 5), (3, 11), (4, 12)], MARBLE[3])
    if kind == 2:
        paste(image, g.glitter(16, [(12, 4), (3, 12)]))
    return image


def wall_panel(kind):
    """Wallpaper with little crowns over a golden rail."""
    image = Image.new("RGBA", (16, 32), rgba(VELVET[2]))
    draw = ImageDraw.Draw(image)
    draw.line((0, 0, 15, 0), fill=rgba(VELVET[0]))
    draw.line((0, 1, 15, 1), fill=rgba(VELVET[3]))
    x, y = (3, 6) if kind else (8, 12)
    dots(image, [(x, y), (x + 2, y), (x + 4, y), *((x + i, y + 1) for i in range(5)), *((x + i, y + 2) for i in range(5))], VELVET[3])
    draw.rectangle((0, 21, 15, 31), fill=rgba(WOOD[1]))
    for row, colour in ((20, GOLD[0]), (21, GOLD[3]), (22, GOLD[1]), (23, WOOD[0]), (30, WOOD[0]), (31, VELVET[0])):
        draw.line((0, row, 15, row), fill=rgba(colour))
    draw.rectangle((3, 25, 12, 28), outline=rgba(WOOD[2]))
    return image


def portrait(size):
    """The King as he likes to be seen: each time a little bigger than the frame before."""
    image = layer(32, 32)
    solid(image, lambda d: d.rounded_rectangle((3, 1, 28, 27), 2, fill=255), GOLD)
    draw = ImageDraw.Draw(image)
    draw.rectangle((6, 4, 25, 24), fill=rgba(CLOTH[1]))

    half, top = ((4, 15), (7, 11), (11, 7))[size]
    body = layer(32, 32)
    solid(body, lambda d: d.ellipse((16 - half, top, 15 + half, 26), fill=255), PUMPKIN)
    y = top + (26 - top) // 2 - 1
    for x in (16 - half // 2 - 1, 15 + half // 2 + 1):
        dots(body, [(x, y), (x, y + 1)], PUMPKIN[0])
    crown = [(16 - half // 2 - 1, top + 2), (15 - half // 2, top - 3), (16 - 1, top), (16, top), (16 + half // 2, top - 3), (16 + half // 2, top + 2)]
    solid(body, lambda d: d.polygon(crown, fill=255), GOLD, False)
    image.alpha_composite(body.crop((6, 4, 26, 25)), (6, 4))
    draw.rectangle((5, 3, 26, 25), outline=rgba(GOLD[0]))
    return image


def night_window():
    """It is already dark outside; tonight is the feast."""
    image = layer(32, 32)
    solid(image, lambda d: (d.rectangle((4, 9, 27, 26), fill=255), d.pieslice((4, 0, 27, 20), 180, 360, fill=255)), GOLD)
    draw = ImageDraw.Draw(image)
    draw.rectangle((7, 11, 24, 23), fill=rgba("#2d3a78"))
    draw.pieslice((7, 3, 24, 19), 180, 360, fill=rgba("#2d3a78"))
    draw.rectangle((7, 18, 24, 23), fill=rgba("#4a5aa0"))
    draw.ellipse((17, 7, 21, 11), fill=rgba("#fff6c8"))
    dots(image, [(10, 9), (13, 13), (20, 15), (9, 16), (14, 6)], WHITE)
    draw.line((15, 3, 15, 23), fill=rgba(GOLD[1]))
    draw.line((16, 3, 16, 23), fill=rgba(GOLD[0]))
    draw.line((7, 14, 24, 14), fill=rgba(GOLD[1]))
    return image


def throne():
    """Much too big for whoever sits in it: there is a stool to climb up."""
    image = layer(32, 48)
    solid(image, lambda d: (d.rectangle((3, 10, 28, 43), fill=255), d.pieslice((3, 1, 28, 22), 180, 360, fill=255)), GOLD)
    solid(image, lambda d: (d.rectangle((7, 12, 24, 30), fill=255), d.pieslice((7, 5, 24, 20), 180, 360, fill=255)), RED)
    dots(image, [(x, y) for x, y in ((11, 13), (20, 13), (15, 18), (16, 18), (11, 23), (20, 23))], RED[0])
    for x in (1, 25):
        solid(image, lambda d, x=x: d.rounded_rectangle((x, 24, x + 5, 44), 2, fill=255), GOLD)
    solid(image, lambda d: d.rounded_rectangle((6, 28, 25, 37), 2, fill=255), RED)
    solid(image, lambda d: d.rectangle((9, 40, 22, 46), fill=255), WOOD)
    for x in (4, 14, 25):
        solid(image, lambda d, x=x: d.ellipse((x, 0, x + 3, 4), fill=255), GOLD)
    return image


def candlestick():
    image = layer(16, 32)
    halo = ImageDraw.Draw(image)
    for grow, alpha in ((7, 60), (5, 100)):
        halo.ellipse((7 - grow, 7 - grow, 8 + grow, 8 + grow), fill=(255, 236, 150, alpha))
    solid(image, lambda d: (d.rectangle((6, 14, 9, 30), fill=255), d.rectangle((3, 28, 12, 31), fill=255), d.rectangle((2, 12, 13, 15), fill=255)), GOLD)
    for x in (2, 6, 10):
        top = 6 if x == 6 else 8
        draw = ImageDraw.Draw(image)
        draw.rectangle((x + 1, top, x + 2, 12), fill=rgba(PALE[2]))
        draw.line((x + 2, top, x + 2, 12), fill=rgba(PALE[1]))
        dots(image, [(x + 1, top - 1), (x + 2, top - 1), (x + 1, top - 2), (x + 2, top - 2)], GOLD[2])
        dots(image, [(x + 1, top - 3)], GOLD[3])
    return image


def flower_pot(image, x, y, wide=14, high=11, shades=ROOF):
    """One pot upside down, as he piles them up."""
    solid(image, lambda d: d.polygon([(x + 2, y), (x + wide - 3, y), (x + wide - 1, y + high - 4), (x, y + high - 4)], fill=255), shades)
    solid(image, lambda d: d.rectangle((x - 1, y + high - 5, x + wide, y + high - 1), fill=255), shades)


def pile_of_pots():
    image = layer(16, 32)
    for y in (21, 13, 5):
        flower_pot(image, 2 if y == 13 else 1, y, 13)
    return image


def fallen_pots():
    """What the biggest King of all was made of."""
    image = layer(48, 32)
    solid(image, lambda d: d.polygon([(2, 21), (12, 12), (28, 11), (44, 19), (46, 29), (30, 31), (8, 30)], fill=255), VELVET)
    draw = ImageDraw.Draw(image)
    for a, b in (((12, 15), (8, 27)), ((25, 14), (24, 29)), ((37, 18), (40, 27))):
        draw.line((*a, *b), fill=rgba(VELVET[1]))
    for i in range(4, 45, 4):
        dots(image, [(i, 29 if i < 32 else 28)], GOLD[2])
    flower_pot(image, 6, 4)
    flower_pot(image, 28, 17)
    tipped = layer(16, 16)
    flower_pot(tipped, 1, 2, 13)
    paste(image, tipped.rotate(90), 17, 7)
    return image


def big_crown():
    """It never was his size."""
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(1, 13), (0, 3), (5, 8), (7, 1), (8, 1), (10, 8), (15, 3), (14, 13)], fill=255), GOLD)
    dots(image, [(4, 11), (11, 11)], RED[2])
    dots(image, [(7, 11), (8, 11)], CLOTH[2])
    return image


def floor_lamp():
    """It stands behind the throne and makes shadows big."""
    image = layer(16, 16)
    ImageDraw.Draw(image).ellipse((0, 0, 15, 12), fill=(255, 236, 150, 90))
    solid(image, lambda d: d.rectangle((4, 11, 11, 15), fill=255), WOOD)
    solid(image, lambda d: d.ellipse((3, 1, 12, 11), fill=255), GOLD)
    dots(image, [(6, 4), (7, 4), (6, 5), (7, 5), (8, 5)], WHITE)
    return image


def giant_shadow(is_waving):
    """Of whoever stands before the lamp, up to the ceiling. Soft, so that nobody is afraid of it."""
    mask = Image.new("L", (48, 48), 0)
    draw = ImageDraw.Draw(mask)
    # A round head, round ears, a crown with a ball on every point: nobody to be afraid of.
    draw.ellipse((12, 12, 35, 32), fill=255)
    for x in (10, 34):
        draw.ellipse((x, 20, x + 4, 25), fill=255)
    draw.polygon([(16, 14), (15, 6), (19, 10), (23, 5), (24, 5), (28, 10), (32, 6), (31, 14)], fill=255)
    for x, y in ((14, 4), (22, 2), (31, 4)):
        draw.ellipse((x, y, x + 3, y + 3), fill=255)
    draw.rounded_rectangle((15, 30, 32, 60), 6, fill=255)
    waving = [(30, 35), (39, 31), (41, 21)]
    for arm in ([(17, 35), (9, 42)], waving if is_waving else [(30, 35), (38, 42)]):
        draw.line(arm, fill=255, width=5, joint="curve")
        x, y = arm[-1]
        draw.ellipse((x - 3, y - 3, x + 3, y + 3), fill=255)
    image = layer(48, 48)
    # The light of the lamp around it: on a dark wall one sees no shadow without it.
    light = ImageDraw.Draw(image)
    for inset, strength in ((0, 70), (4, 110), (8, 150)):
        light.ellipse((inset, inset, 47 - inset, 60 - inset), fill=(255, 226, 140, strength))
    image.paste((52, 30, 88, 215), (0, 0, 48, 48), mask.point(lambda value: 255 if value > 127 else 0))
    return image


def heart_cookie():
    image = layer(16, 16)
    heart = lambda d: (d.ellipse((2, 3, 8, 9), fill=255), d.ellipse((7, 3, 13, 9), fill=255), d.polygon([(2, 7), (13, 7), (8, 14), (7, 14)], fill=255))
    solid(image, heart, CAKE)
    dots(image, [(5, 5), (10, 5), (7, 8), (5, 8), (10, 8), (8, 11)], RED[2])
    return image


def open_king_door():
    """The same door, folded back; warm light comes out."""
    image = layer(48, 48)
    solid(image, lambda d: (d.rectangle((2, 14, 45, 47), fill=255), d.pieslice((2, 0, 45, 30), 180, 360, fill=255)), STONE)
    solid(image, lambda d: (d.rectangle((7, 18, 40, 47), fill=255), d.pieslice((7, 5, 40, 32), 180, 360, fill=255)), VELVET)
    draw = ImageDraw.Draw(image)
    draw.rectangle((13, 19, 34, 47), fill=rgba("#ffdf9a"))
    draw.pieslice((13, 9, 34, 30), 180, 360, fill=rgba("#ffdf9a"))
    draw.polygon([(18, 28), (29, 28), (33, 47), (14, 47)], fill=rgba(RED[2]))
    draw.line((18, 28, 14, 47), fill=rgba(GOLD[1]))
    draw.line((29, 28, 33, 47), fill=rgba(GOLD[1]))
    for x in (7, 35):
        solid(image, lambda d, x=x: d.rectangle((x, 16, x + 5, 47), fill=255), VIOLET)
    return image


# --- the feast


def feast_table():
    """Seven tiles long, with a white cloth, and something on every plate."""
    image = layer(112, 32)
    for x in (4, 54, 103):
        solid(image, lambda d, x=x: d.rectangle((x, 22, x + 4, 31), fill=255), WOOD)
    solid(image, lambda d: d.rounded_rectangle((0, 2, 111, 27), 3, fill=255), PALE, False)
    draw = ImageDraw.Draw(image)
    draw.rectangle((2, 19, 109, 25), fill=rgba(PALE[1]))
    draw.line((1, 18, 110, 18), fill=rgba("#cdb48c"))
    for x in range(4, 108, 8):
        draw.polygon([(x, 20), (x + 6, 20), (x + 3, 24)], fill=rgba((RED[2], GOLD[2], LEAF[2], CLOTH[2])[x // 8 % 4]))
    for x, shades in ((6, CABBAGE), (72, PUMPKIN), (94, RED)):
        solid(image, lambda d, x=x: d.ellipse((x, 7, x + 12, 15), fill=255), CHINA)
        for a, b in ((2, 6), (6, 5), (4, 9)):
            solid(image, lambda d, x=x, a=a, b=b: d.ellipse((x + a, b, x + a + 5, b + 5), fill=255), shades)
    for x in (21, 87):
        solid(image, lambda d, x=x: d.rectangle((x, 7, x + 3, 13), fill=255), PALE)
        dots(image, [(x + 1, 5), (x + 2, 5), (x + 1, 6), (x + 2, 6)], GOLD[2])
        dots(image, [(x + 1, 4)], GOLD[3])
    return image


def great_cake():
    """Granny's cake as it stands on the table: with a candle for everybody who ran away."""
    image = layer(32, 32)
    solid(image, lambda d: d.ellipse((1, 22, 30, 31), fill=255), CHINA)
    for box in ((3, 17, 28, 28), (6, 11, 25, 20), (10, 6, 21, 13)):
        solid(image, lambda d, box=box: d.rounded_rectangle(box, 3, fill=255), CAKE)
        x0, y0, x1, _ = box
        dots(image, [(x, y0 + 1) for x in range(x0 + 2, x1 - 1)] + [(x, y0 + 2) for x in range(x0 + 2, x1 - 1, 2)], WHITE)
    for x in (7, 15, 24):
        dots(image, [(x, 24), (x + 1, 24), (x, 25)], RED[2])
    solid(image, lambda d: d.ellipse((12, 1, 19, 7), fill=255), PUMPKIN)
    dots(image, [(15, 0), (16, 0)], LEAF[1])
    for x in (8, 23):
        dots(image, [(x, 10), (x, 9)], PALE[2])
        dots(image, [(x, 8)], GOLD[2])
    return image


def paper_lanterns(kind):
    """A string of them; it goes on in the next tile."""
    image = layer(16, 16)
    for x in range(16):
        dots(image, [(x, 1 + round(2 * (1 - ((x - 7.5) / 8) ** 2)))], WOOD[0])
    ImageDraw.Draw(image).ellipse((1, 2, 14, 15), fill=(255, 226, 140, 90))
    solid(image, lambda d: d.ellipse((3, 4, 12, 13), fill=255), (RED, GOLD)[kind])
    dots(image, [(6, 7), (7, 7), (6, 8), (7, 8)], GOLD[3] if kind == 0 else WHITE)
    return image


def hall():
    sheet = g.Sheet("hall", "Hall and feast", 32, 9)
    sheet.ground("hall-wall", "Wall of the hall", 0, ["terrain", "wall"], [], "all", surface="stone")
    sheet.ground("carpet", "Red carpet", 8, ["terrain", "carpet"], [((0, 6), 255), ((1, 6), 255)], surface="wood")
    for kind in range(3):
        sheet.put(2 + kind, 6, marble(kind), "Marble floor", ["floor", "tiles"], surface="stone")
    for kind in range(2):
        sheet.put(16 + kind, 0, wall_panel(kind), "Wallpaper with crowns", ["wall"], "all")
    for size in range(3):
        sheet.put(18 + size * 2, 0, portrait(size), "Portrait of the King", ["wall", "picture"])
    sheet.put(24, 0, night_window(), "Window at night", ["wall", "window"])
    sheet.put(26, 0, throne(), "Throne", ["prop", "chair"], "all", above=1)
    sheet.put(28, 0, candlestick(), "Candlestick", ["prop", "lamp"], "all", above=1)
    sheet.put(29, 0, open_king_door(), "Open golden door", ["building", "door"])
    sheet.put(16, 2, pile_of_pots(), "Pile of flower pots", ["prop", "pot"], "all", above=1)
    sheet.put(17, 2, fallen_pots(), "Fallen flower pots", ["prop", "pot"], "all")
    sheet.put(20, 2, great_cake(), "Great feast cake", ["food", "cake"], "all")
    sheet.put(10, 6, giant_shadow(False), "Giant shadow", ["prop"])
    sheet.put(13, 6, giant_shadow(True), "Giant shadow that waves", ["prop"])
    sheet.put(16, 4, feast_table(), "Feast table", ["table", "food"], "all")
    small = [
        ("Big crown", big_crown(), ["prop", "crown"], ""),
        ("Lamp on the floor", floor_lamp(), ["prop", "lamp"], "all"),
        ("Heart cookie", heart_cookie(), ["food"], ""),
        ("Red paper lanterns", paper_lanterns(0), ["prop", "lamp"], ""),
        ("Golden paper lanterns", paper_lanterns(1), ["prop", "lamp"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(5 + i, 6, image, name, tags, stops)
    return sheet


# --- the biggest King of all


def big_king(way, step, is_wobbly):
    """Two tiles high. The cloak hides what he stands on; once it slips one sees it."""
    image = layer(32, 32)
    lean = (0, -1, 1)[step] * (2 if is_wobbly else 1)
    if is_wobbly:
        for i, y in enumerate((22, 15)):
            flower_pot(image, 9 + (lean if i else 0), y, 14, 10)
    # The crown, then the face in the hood, then the cloak.
    top = 1 if step else 0
    hem = 21 if is_wobbly else 31
    wide = 3 if is_wobbly else 1
    cloak = [(12 + lean, 9 - top), (19 + lean, 9 - top), (31 - wide, hem - 3), (30 - wide, hem), (1 + wide, hem), (wide, hem - 3)]
    solid(image, lambda d: d.polygon(cloak, fill=255), VELVET)
    draw = ImageDraw.Draw(image)
    for a, b in (((13, 14), (8, hem - 2)), ((18, 14), (23, hem - 2))):
        draw.line((a[0] + lean, a[1], *b), fill=rgba(VELVET[1]))
    for x in range(3 + wide, 29 - wide):
        dots(image, [(x, hem - 1)], WHITE if x % 4 else STONE[0])
    solid(image, lambda d: d.ellipse((8 + lean, 5 - top, 23 + lean, 17 - top), fill=255), VELVET)
    if way != "up":
        x0, x1 = (10, 21) if way == "down" else (8, 17)
        draw = ImageDraw.Draw(image)
        draw.ellipse((x0 + lean, 7 - top, x1 + lean, 16 - top), fill=rgba("#1f1230"))
        eyes = (12, 18) if way == "down" else (9, 14)
        for i, x in enumerate(eyes):
            x += lean
            y = 11 - top
            dots(image, [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)], GOLD[3])
            # Brows: it is hard work to look angry.
            inner = x + 1 if i == 0 else x
            dots(image, [(inner, y - 1)], PUMPKIN[2])
            if is_wobbly:
                dots(image, [(x + i, y + 1)], "#1f1230")
    tilt = 2 if is_wobbly else 0
    crown = [(9, 7 - top), (8, -top + tilt), (12, 3 - top), (15, -top), (16, -top), (19, 3 - top), (23, -top - 0), (22, 7 - top)]
    crown = [(max(0, x + lean), max(0, y)) for x, y in crown]
    solid(image, lambda d: d.polygon(crown, fill=255), GOLD)
    if way != "up":
        dots(image, [(12 + lean, 5 - top), (19 + lean, 5 - top)], RED[2])
        dots(image, [(15 + lean, 5 - top), (16 + lean, 5 - top)], CLOTH[2])
    return image


def write_king(set_id, name, is_wobbly):
    ways = {way: [big_king(way, step, is_wobbly) for step in range(3)] for way in ("up", "down", "left")}
    ways["right"] = [image.transpose(Image.Transpose.FLIP_LEFT_RIGHT) for image in ways["left"]]
    sheet = layer(32 * 12, 32)
    animations = []
    # The order of the hero's sheet, as in `draw-figures.py`.
    for row, (way, cells) in enumerate(ways.items()):
        for i, image in enumerate(cells):
            sheet.paste(image, ((row * 3 + i) * 32, 0))
        for role, ids in ((f"idle-{way}", [0]), (f"walk-{way}", [1, 0, 2, 0])):
            animations.append({"id": role, "frames": [{"spriteId": row * 3 + i, "duration": 260} for i in ids]})
    data = {
        "version": "1.0.0",
        "id": set_id,
        "name": name,
        "kind": "character",
        "image": {"id": "main", "path": f"{set_id}.png", "type": "image"},
        "spriteWidth": 32,
        "spriteHeight": 32,
        "columns": 12,
        "rows": 1,
        "margin": 0,
        "spacing": 0,
        "sprites": [{"id": i, "col": i, "row": 0} for i in range(12)],
        "characterAnimations": animations,
        "properties": {"author": "PixelRPG", "license": "CC0-1.0"},
    }
    sheet.save(os.path.join(FOLDER, f"{set_id}.png"), optimize=True)
    with open(os.path.join(FOLDER, f"{set_id}.json"), "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


# --- the title picture


WIDE, HIGH, ENLARGED = 192, 108, 10


def figure(set_id, way, step):
    sheet = Image.open(os.path.join(FOLDER, f"{set_id}.png")).convert("RGBA")
    return sheet.crop(((way * 3 + step) * T, 0, (way * 3 + step + 1) * T, T))


def title():
    """The garden in the morning: everybody runs, and the child runs behind them.

    The menu stands in the middle and a phone shows the middle only, so the
    runners are in the lower third, and the child is where both can see it.
    """
    rnd = random.Random(8)
    image = Image.new("RGBA", (WIDE, HIGH), rgba("#bfe8f2"))
    draw = ImageDraw.Draw(image)
    for y, colour in ((0, "#8fd0ec"), (12, "#a9dcf0"), (24, "#c9ecf0"), (34, "#fbeccb"), (42, "#ffe0a8")):
        draw.rectangle((0, y, WIDE, HIGH), fill=rgba(colour))
    for grow, colour in ((15, "#fff0c0"), (11, "#ffe98a"), (8, "#fff6c8")):
        draw.ellipse((140 - grow, 40 - grow, 140 + grow, 40 + grow), fill=rgba(colour))
    for x, y, wide in ((14, 10, 26), (62, 5, 18), (106, 14, 24), (160, 8, 22)):
        for a, b, w in ((0, 3, wide), (4, 0, wide // 2), (wide // 3, 1, wide // 2)):
            draw.ellipse((x + a, y + b, x + a + w, y + b + 6), fill=rgba("#f4fbfa"))
    for x, y, wide, colour in ((-20, 44, 110, "#8fc98a"), (60, 48, 120, "#a5d48c"), (130, 43, 100, "#8fc98a")):
        draw.ellipse((x, y, x + wide, y + 60), fill=rgba(colour))
    draw.rectangle((0, 62, WIDE, HIGH), fill=rgba(g.GRASS[0]))
    for x in range(0, WIDE, T):
        for y in range(62, HIGH, T):
            image.paste(g.grass(rnd.choice((0, 0, 1, 2, 3))), (x, y))
    trees = (g.tree(g.LIME), g.pine(), g.tree(LEAF), g.tree(LEAF, RED))
    for x, y, kind in ((62, 26, 1), (78, 24, 0), (94, 27, 2), (110, 24, 1), (150, 25, 0), (166, 22, 3), (178, 27, 1)):
        paste(image, trees[kind], x, y)
    house = g.house()
    paste(image, house.crop((22, 21, 96, 96)), 0, 0)
    # The bed they climbed out of: rows of holes.
    for x in range(70, 134, T):
        paste(image, g.fence(g.E | g.W), x, 56)
    path = layer(WIDE, 26)
    ImageDraw.Draw(path).rounded_rectangle((-8, 0, WIDE + 8, 24), 6, fill=rgba("#a9764a"))
    ImageDraw.Draw(path).rounded_rectangle((-8, 1, WIDE + 8, 23), 6, fill=rgba("#e6c184"))
    ImageDraw.Draw(path).line((0, 2, WIDE, 2), fill=rgba("#f3d9a0"))
    for _ in range(40):
        x, y = rnd.randint(0, WIDE - 3), rnd.randint(4, 20)
        dots(path, [(x, y), (x + 1, y)], "#d1a468")
    paste(image, path, 0, 78)
    for x, y in ((2, 70), (176, 73)):
        paste(image, g.sunflower().crop((0, 0, 16, 32)), x, y - 18)
    # Granny has come to the door to see where her harvest goes.
    paste(image, figure("people-granny", 1, 0), 43, 63)
    runners = (
        ("people-child", 74, 82, 1), ("plum", 95, 78, 2), ("carrot", 112, 84, 1), ("pumpkin", 126, 76, 2),
        ("corn", 144, 82, 1), ("carrot", 158, 77, 2), ("beetle", 172, 85, 1),
    )
    for set_id, x, y, step in sorted(runners, key=lambda r: r[2]):
        # A shadow under a jump, and a puff of dust behind it.
        ImageDraw.Draw(image).ellipse((x + 2, y + 15, x + 13, y + 18), fill=rgba("#c79c62"))
        paste(image, figure(set_id, 3, step), x, y - 1)
        for a, b in ((-4, 13), (-9, 14)):
            ImageDraw.Draw(image).ellipse((x + a, y + b, x + a + (3 if a == -4 else 2), y + b + (3 if a == -4 else 2)), fill=rgba("#f3e2bc"))
    out = image.convert("RGB").resize((WIDE * ENLARGED, HIGH * ENLARGED), Image.Resampling.NEAREST)
    folder = os.path.join(FOLDER, "..", "title")
    os.makedirs(folder, exist_ok=True)
    out.quantize(255, dither=Image.Dither.NONE).save(os.path.join(folder, "picture.png"), optimize=True)


def main():
    g.write(hall(), 6 * 32 + 2)
    write_king("big-king", "The biggest King of all", False)
    write_king("big-king-wobbly", "The wobbly King", True)
    title()


if __name__ == "__main__":
    main()
