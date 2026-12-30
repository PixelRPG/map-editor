#!/usr/bin/env python3
"""Draw the tile sheets of the example game "Runaway Harvest" and write their sprite sets.

usage: scripts/draw-garden.py        (needs Pillow; writes garden.*, kitchen.*, village.*, forest.* and glasshouse.* in games/harvest/spritesets)

Our own drawings, CC0. Everything is made of shapes in one material each: four
shades, light from the upper left, the outline a dark tone of the same colour.
The same input gives the same bytes, so a change here is a change of the picture
and of nothing else. The figures are in `draw-figures.py`.
"""
import json
import os
import random

from PIL import Image, ImageDraw

FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "games", "harvest", "spritesets")
T = 16

# One row of shades per material: outline, dark, middle, light.
LEAF = ["#1d4a35", "#2f7d3f", "#4da843", "#8fd05a"]
PINE = ["#17403a", "#256b4a", "#3a8f4f", "#6fbf5e"]
LIME = ["#3a5a22", "#5f9a34", "#86c244", "#c2e66e"]
WOOD = ["#4a2a26", "#8a4f32", "#b87444", "#dfa463"]
ROOF = ["#5a1f33", "#a8324a", "#d2504f", "#f08a62"]
WALL = ["#6b4a3a", "#d9b382", "#f3dcae", "#fff3d2"]
PALE = ["#6b4a3a", "#e6cfa6", "#fff3d2", "#ffffff"]
STONE = ["#3d3f58", "#75799a", "#a3a9c2", "#d3d9e6"]
PUMPKIN = ["#6b2a1c", "#d0601f", "#f08a2c", "#ffbe55"]
SOIL = ["#4e2d2b", "#75452f", "#8f5a3a", "#a9714a"]
GOLD = ["#6b3a1c", "#d99a1f", "#f8c832", "#ffe98a"]
RED = ["#5a1730", "#b32a45", "#e0484f", "#ff8a7a"]
CLOTH = ["#27305e", "#3b5fb0", "#5a8ad6", "#93bdf0"]
CABBAGE = ["#1f5a4a", "#5fae6a", "#93d17a", "#d2f0a8"]
GRASS = ["#6fb552", "#7dc25a", "#5fa34b", "#9ad66c"]
FLOOR = ["#c08a58", "#d3a06a", "#e2b47e", "#efc997"]
QUILT = ["#5b2a5e", "#a2548f", "#cf7fae", "#f3b3cd"]
CHINA = ["#3d4a78", "#a9c2e6", "#dcebfb", "#ffffff"]
SACK = ["#6b4a3a", "#cda97a", "#ecd3a4", "#fff0cf"]
CAKE = ["#6b2f22", "#c97a3a", "#eeb05c", "#ffd98c"]
SLATE = ["#27305e", "#3f62a8", "#5a8ad6", "#93bdf0"]
VIOLET = ["#3f2558", "#6f4a94", "#9468b8", "#c3a0dc"]
STRAW = ["#7a5224", "#c9922f", "#e8bd4c", "#ffe08a"]
FIR = ["#12313a", "#1f5548", "#2f7550", "#55a05c"]
OAK = ["#1c3a34", "#2f6a40", "#468a45", "#7ab552"]
BARK = ["#33222c", "#5e4038", "#80584a", "#ab7f62"]
ROCK = ["#2f3450", "#5b6384", "#8088a6", "#b3bcd0"]
GLOW = ["#1d5a72", "#3fb0c0", "#7be4dc", "#dcfff4"]
WOODS = ["#569650", "#64a457", "#488446", "#84bd66"]
COPPER = ["#5a2a2a", "#a8583a", "#d58a52", "#f7c48a"]
PANE = ["#3a6a78", "#7fc4c0", "#a8e2d4", "#dcfbee"]
TILES = ["#dba678", "#c48a60", "#e8ba8c", "#f3cfa4"]
GLASS, DEEP, WATER, WHITE = "#8fdcea", "#27305e", "#3f8fd0", "#ffffff"


def rgba(colour):
    return (*(int(colour[i : i + 2], 16) for i in (1, 3, 5)), 255)


def layer(width, height):
    return Image.new("RGBA", (width, height), (0, 0, 0, 0))


def shape(width, height, draw):
    """A mask: what `draw` fills."""
    mask = Image.new("L", (width, height), 0)
    draw(ImageDraw.Draw(mask))
    return mask


def blob(mask, shades, is_round=True):
    """A shape in one material: outline, light from the upper left, shade at the lower right."""
    width, height = mask.size
    m = mask.load()
    out = layer(width, height)
    o = out.load()
    outline, dark, middle, light = map(rgba, shades)

    def inside(x, y):
        return 0 <= x < width and 0 <= y < height and m[x, y] > 0

    for y in range(height):
        for x in range(width):
            if not inside(x, y):
                continue
            if not all(inside(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                o[x, y] = outline
                continue
            shaded = not inside(x + 2, y + 2) or not inside(x, y + 3) or not inside(x + 1, y + 3)
            lit = not inside(x - 2, y - 2) or not inside(x, y - 2)
            o[x, y] = dark if shaded and is_round else light if lit else middle
    return out


def paste(image, other, x=0, y=0):
    image.alpha_composite(other, (x, y))


def solid(image, draw, shades, is_round=True):
    """Draw one shape of one material on the whole of `image`."""
    paste(image, blob(shape(*image.size, draw), shades, is_round))


def dots(image, points, colour):
    for at in points:
        image.putpixel(at, rgba(colour))


def shadow(image, x0, y0, x1, y1):
    """What a thing darkens right under itself, never more."""
    under = layer(*image.size)
    ImageDraw.Draw(under).ellipse((x0, y0, x1, y1), fill=(20, 50, 40, 70))
    under.alpha_composite(image)
    image.paste(under)


# --- the grounds

N, NE, E, SE, S, SW, W, NW = (1 << i for i in range(8))
AROUND = {N: (0, -1), NE: (1, -1), E: (1, 0), SE: (1, 1), S: (0, 1), SW: (-1, 1), W: (-1, 0), NW: (-1, -1)}


def normalised(mask):
    """A corner says something only between two sides that go on, as in `resource/terrain.ts`."""
    for corner, sides in ((NE, N | E), (SE, S | E), (SW, S | W), (NW, N | W)):
        if mask & sides != sides:
            mask &= ~corner
    return mask


# The preset `blob-47` of the engine: every piece there can be, rising.
MASKS = sorted({normalised(mask) for mask in range(256)})


def path_deco(tile, rnd):
    for _ in range(3):
        x, y = rnd.randint(3, 11), rnd.randint(5, 12)
        yield from (((x, y), "#d1a468"), ((x + 1, y), "#d1a468"))


def pond_deco(tile, rnd):
    x, y = rnd.randint(3, 9), rnd.randint(5, 12)
    yield from (((x + i, y), "#a5e6f5") for i in range(4))


def soil_deco(tile, rnd):
    for y in (3, 8, 13):
        for x in range(1, 15):
            yield (x, y), SOIL[1]
            yield (x, y - 1), SOIL[3]


def cobble_deco(tile, rnd):
    """Round stones in rows of four, each second row half a stone further."""
    for y in range(T):
        for x in range(T):
            along = (x + (4 if y // 4 % 2 else 0)) % 8
            is_corner = y % 4 != 1 and along in (0, 6)
            if y % 4 == 3 or along == 7 or is_corner:
                yield (x, y), "#ab9fa3"
            elif y % 4 == 0 and along < 4:
                yield (x, y), "#e0d8d2"
    x, y = 8 * rnd.randint(0, 1), 8 * rnd.randint(0, 1)
    yield from (((x + a, y + b), "#bcb0b0") for a in range(1, 6) for b in (1, 2))


def moss_deco(tile, rnd):
    for _ in range(4):
        x, y = rnd.randint(2, 12), rnd.randint(4, 12)
        yield from (((x, y), "#a6c95c"), ((x + 1, y), "#a6c95c"), ((x + 1, y + 1), "#6f9c40"))


def stream_deco(tile, rnd):
    """Foam in the way of the water: one sees that it is too fast to swim."""
    for _ in range(3):
        x, y = rnd.randint(2, 13), rnd.randint(4, 9)
        yield from (((x, y + i), "#c9f0fa" if i < 3 else "#7cc6ec") for i in range(5))


# Base, edge, the shade below the upper edge, what lies on it.
def gravel_deco(tile, rnd):
    for _ in range(5):
        x, y = rnd.randint(1, 13), rnd.randint(2, 13)
        yield from (((x, y), "#d3bb8a"), ((x + 1, y), "#d3bb8a"), ((x, y - 1), "#fff6dc"))


def bed_deco(tile, rnd):
    for _ in range(3):
        x, y = rnd.randint(2, 11), rnd.randint(4, 12)
        yield from (((x + i, y), SOIL[2]) for i in range(3))
        yield (x + 1, y + 1), SOIL[0]


GROUNDS = {
    "path": ("#e6c184", "#a9764a", "#f3d9a0", path_deco),
    "pond": ("#4aa8e0", "#e9dca4", "#2f7fc4", pond_deco),
    "soil": (SOIL[2], SOIL[0], SOIL[1], soil_deco),
    "cobbles": ("#cdc3c0", "#7b6c78", "#e6dfd8", cobble_deco),
    "moss": ("#86b04c", "#4c7c3c", "#97bf58", moss_deco),
    "trail": ("#d3b07c", "#7d5a42", "#e4c896", path_deco),
    "stream": ("#4595d8", "#6a7a72", "#2b62ac", stream_deco),
    "gravel": ("#eedcb0", "#b08a5e", "#f8ecc8", gravel_deco),
    "bed": (SOIL[1], STONE[0], STONE[2], bed_deco),
    "wall-top": ("#7d5140", "#4a2a26", "#9a6a50", lambda tile, rnd: ()),
}


def ground(name, mask, seed):
    """One tile of a ground with these neighbours: rounded corners, and nothing where the grass shows."""
    base, edge, upper, deco = GROUNDS[name]
    cells = {(0, 0)} | {at for bit, at in AROUND.items() if mask & bit}

    def inside(x, y):
        cell = (x // T, y // T)
        if cell not in cells:
            return False
        dx, dy = x % T, y % T
        for sx, a in ((-1, dx), (1, T - 1 - dx)):
            for sy, b in ((-1, dy), (1, T - 1 - dy)):
                is_corner = (cell[0] + sx, cell[1]) not in cells and (cell[0], cell[1] + sy) not in cells
                # Of the cells around only the side towards this tile is known.
                if cell == (0, 0) and is_corner and a + b < 4:
                    return False
        return True

    tile = layer(T, T)
    plain = set()
    for y in range(T):
        for x in range(T):
            if not inside(x, y):
                continue
            around = ((a, b) for a in (-1, 0, 1) for b in (-1, 0, 1))
            if not all(inside(x + a, y + b) for a, b in around):
                tile.putpixel((x, y), rgba(edge))
            elif not inside(x, y - 2) or not inside(x, y - 3):
                tile.putpixel((x, y), rgba(upper))
            else:
                tile.putpixel((x, y), rgba(base))
                plain.add((x, y))
    # A number, not a text: Python salts the hash of a text anew each time.
    for at, colour in deco(tile, random.Random(seed)):
        if at in plain:
            dots(tile, [at], colour)
    return tile


def grass(kind, shades=GRASS):
    tile = Image.new("RGBA", (T, T), rgba(shades[0]))
    if kind == 1:
        dots(tile, [(4, 6), (5, 5), (6, 6), (11, 11), (12, 10), (13, 11)], shades[3])
        dots(tile, [(5, 6), (12, 11)], shades[2])
    if kind == 2:
        dots(tile, [(3, 11), (4, 10), (10, 4), (11, 3), (12, 4)], shades[2])
    if kind == 3:
        for (x, y), colour in (((4, 4), WHITE), ((11, 10), "#ffd84d")):
            dots(tile, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], colour)
            dots(tile, [(x, y)], "#f08a2c")
            dots(tile, [(x, y + 2)], shades[2])
    return tile


# --- the things


def tree(shades, fruit=None):
    image = layer(32, 48)
    solid(image, lambda d: (d.rectangle((12, 33, 19, 45), fill=255), d.rectangle((10, 43, 21, 46), fill=255)), WOOD)
    crown = ((6, 8, 25, 25), (0, 16, 17, 34), (14, 16, 31, 34), (6, 20, 25, 38))
    solid(image, lambda d: [d.ellipse(e, fill=255) for e in crown], shades)
    for x, y in ((9, 21), (17, 14), (22, 22), (14, 27)):
        dots(image, [(x, y), (x + 1, y), (x + 2, y), (x - 1, y + 1)], shades[3])
    for x, y in ((11, 32), (20, 31), (25, 28)):
        dots(image, [(x, y), (x + 1, y), (x + 2, y - 1)], shades[1])
    if fruit:
        for x, y in ((7, 24), (18, 18), (23, 27), (13, 31)):
            paste(image, blob(shape(5, 5, lambda d: d.ellipse((0, 0, 4, 4), fill=255)), fruit), x, y)
            dots(image, [(x + 1, y + 1)], fruit[3])
    shadow(image, 4, 43, 27, 47)
    return image


def apple(x, y):
    """One apple of the tree, for itself: it can fall."""
    image = layer(16, 16)
    paste(image, blob(shape(6, 6, lambda d: d.ellipse((0, 0, 5, 5), fill=255)), RED), x, y)
    dots(image, [(x + 1, y + 1), (x + 2, y + 1)], RED[3])
    dots(image, [(x + 3, y - 1)], WOOD[1])
    dots(image, [(x + 4, y - 1)], LEAF[3])
    return image


def apple_stalk():
    """Where the apple hung."""
    image = layer(16, 16)
    dots(image, [(9, 3), (10, 4)], LEAF[3])
    dots(image, [(10, 3), (9, 4)], LEAF[1])
    return image


def tuft():
    image = layer(16, 16)
    dots(image, [(8, 11), (9, 12), (10, 13), (11, 12), (11, 10), (11, 11), (13, 11), (12, 12), (12, 13), (14, 10)], LEAF[2])
    dots(image, [(8, 10), (11, 9), (14, 9)], LEAF[3])
    dots(image, [(9, 13), (11, 13), (13, 12), (13, 13)], LEAF[1])
    return image


def pine():
    """A fir: another outline, so one tells it from the round ones in grey too."""
    image = layer(32, 48)
    solid(image, lambda d: d.rectangle((13, 36, 18, 46), fill=255), WOOD)
    for top, bottom, half in ((22, 40, 14), (13, 30, 12), (4, 20, 9)):

        def skirt(d, top=top, bottom=bottom, half=half):
            d.polygon([(15, top), (16, top), (16 + half, bottom - 3), (15 - half, bottom - 3)], fill=255)
            d.ellipse((15 - half, bottom - 7, 16 + half, bottom), fill=255)

        solid(image, skirt, PINE)
    for x, y in ((12, 12), (10, 22), (18, 25), (8, 33), (15, 32), (21, 34)):
        dots(image, [(x, y), (x + 1, y), (x - 1, y + 1)], PINE[3])
    shadow(image, 5, 43, 26, 47)
    return image


def bush():
    image = layer(16, 16)
    solid(image, lambda d: [d.ellipse(e, fill=255) for e in ((2, 1, 13, 12), (0, 5, 8, 15), (7, 5, 15, 15))], LEAF)
    dots(image, [(5, 5), (6, 5), (4, 6), (10, 8), (11, 8)], LEAF[3])
    dots(image, [(6, 11), (7, 11), (11, 12)], LEAF[1])
    return image


def pumpkin():
    image = layer(16, 16)
    ribs = ((0, 4, 9, 15), (6, 4, 15, 15), (3, 3, 12, 15))
    solid(image, lambda d: [d.ellipse(e, fill=255) for e in ribs], PUMPKIN)
    dots(image, [(5, 6), (4, 7), (4, 8), (4, 9), (4, 10), (10, 6), (11, 7), (11, 8), (11, 9), (11, 10)], PUMPKIN[1])
    dots(image, [(7, 1), (8, 1), (7, 2), (8, 2), (9, 1)], LEAF[1])
    dots(image, [(7, 3), (8, 3)], LEAF[0])
    return image


def sprout():
    image = layer(16, 16)
    dots(image, [(7, 9), (8, 9), (7, 10), (8, 10), (7, 11)], LEAF[2])
    dots(image, [(5, 7), (6, 8), (9, 8), (10, 7), (5, 8), (10, 8)], LEAF[3])
    dots(image, [(6, 9), (9, 9)], LEAF[1])
    return image


def cabbage():
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((1, 3, 14, 14), fill=255), CABBAGE)
    dots(image, [(7, 6), (8, 6), (6, 8), (9, 8), (5, 10), (10, 10), (7, 9), (8, 9)], CABBAGE[1])
    return image


def carrot():
    image = layer(16, 16)
    greens = [(5, 3), (6, 4), (7, 5), (9, 3), (9, 4), (8, 5), (11, 4), (10, 5), (8, 2), (8, 3)]
    dots(image, greens, LEAF[2])
    dots(image, [(6, 3), (10, 4)], LEAF[3])
    solid(image, lambda d: d.polygon([(4, 6), (12, 6), (12, 9), (8, 14), (4, 9)], fill=255), PUMPKIN)
    return image


def carrot_hole(is_front=False):
    """Where a carrot sat until it ran away. The front is the earth that hides its feet once it is back."""
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((0, 5, 15, 15), fill=255), [SOIL[0], SOIL[1], SOIL[3], "#c98f66"])
    inside = shape(16, 16, lambda d: d.ellipse((3, 6, 12, 12), fill=255))
    paste(image, Image.composite(Image.new("RGBA", image.size, rgba(SOIL[0])), layer(16, 16), inside))
    dots(image, [(x, 7) for x in range(6, 10)], "#33191c")
    dots(image, [(3, 12), (6, 13), (12, 12)], SOIL[1])
    if is_front:
        above = shape(16, 16, lambda d: (d.rectangle((0, 0, 15, 11), fill=255), d.ellipse((3, 6, 12, 12), fill=255)))
        image.paste((0, 0, 0, 0), (0, 0), above)
    return image


def fence(mask):
    """White boards: from the front where it goes sideways, a narrow row of posts where it goes up."""
    image = layer(16, 16)
    left, right, up, down = (mask & side for side in (W, E, N, S))
    if up or down:
        top, bottom = 0 if up else 4, 15 if down else 14
        for x in (6, 8):
            solid(image, lambda d, x=x: d.rectangle((x - 1, top - 2, x + 2, bottom + 2), fill=255), WALL, False)
    if left or right:
        ends = (0 if left else 5, 15 if right else 10)
        # Two pixels too long, so that no outline closes it where the next tile goes on.
        a, b = ends[0] - (2 if left else 0), ends[1] + (2 if right else 0)
        rails = lambda d: [d.rectangle((a, y, b, y + 2), fill=255) for y in (6, 11)]
        solid(image, rails, WALL, False)
    posts = (1, 9) if left and right else (5,)
    for x in posts:
        board = [(x, 4), (x + 2, 1), (x + 3, 1), (x + 5, 4), (x + 5, 15), (x, 15)]
        if down and not (left and right):
            board[-2:] = [(x + 5, 15), (x, 15)]
        solid(image, lambda d, board=board: d.polygon(board, fill=255), PALE)
    return image


# The house: its wall, its roof, and a door two tiles high in a column of its own.
HOUSE_DOOR = 4


def door(image, x, y, is_open=False):
    """16 wide and 32 high, with a round top."""

    def whole(d):
        d.rectangle((x, y + 9, x + 15, y + 31), fill=255)
        d.ellipse((x, y, x + 15, y + 18), fill=255)

    solid(image, whole, WOOD)
    if is_open:

        def gap(d):
            d.rectangle((x + 3, y + 10, x + 12, y + 31), fill=255)
            d.ellipse((x + 3, y + 3, x + 12, y + 14), fill=255)

        solid(image, gap, ["#2e1a22", "#3f2530", "#3f2530", "#3f2530"])
        return
    draw = ImageDraw.Draw(image)
    for at in (x + 5, x + 10):
        draw.line((at, y + 4, at, y + 30), fill=rgba(WOOD[1]))
    dots(image, [(x + 12, y + 18), (x + 12, y + 19), (x + 13, y + 18)], GOLD[3])


def walls(image):
    solid(image, lambda d: d.rectangle((8, 40, 87, 95), fill=255), WALL, False)
    draw = ImageDraw.Draw(image)
    for y in range(88, 95):
        for x in range(9, 87):
            image.putpixel((x, y), rgba(STONE[2] if (x // 8 + y // 4) % 2 else STONE[1]))
    for x in (9, 46, 82):
        draw.rectangle((x, 46, x + 4, 94), fill=rgba(WOOD[1]))
        draw.line((x, 46, x, 94), fill=rgba(WOOD[2]))


def house_front(windows, is_open=False):
    """Walls, windows and the door; the roof comes last, over all of it."""
    image = layer(96, 96)
    walls(image)
    draw = ImageDraw.Draw(image)
    draw.rectangle((9, 63, 86, 65), fill=rgba(WOOD[1]))
    draw.line((9, 63, 86, 63), fill=rgba(WOOD[2]))
    for x, y, high in windows:
        draw.rectangle((x, y, x + 18, y + high), fill=rgba(WOOD[0]))
        draw.rectangle((x + 1, y + 1, x + 17, y + high - 1), fill=rgba(GLASS))
        draw.line((x + 9, y, x + 9, y + high), fill=rgba(WOOD[0]))
        draw.line((x + 3, y + 5, x + 6, y + 2), fill=rgba(WHITE))
    door(image, HOUSE_DOOR * T, 64, is_open)
    return image


def lit(image, left, top, wide, high):
    """The glass in a part of a house front as light shines through it, and nothing else of the house."""
    out = layer(wide, high)
    for y in range(high):
        for x in range(wide):
            colour = image.getpixel((left + x, top + y))
            if colour == rgba(GLASS):
                out.putpixel((x, y), rgba(GOLD[3] if (top + y) % 16 < 10 else GOLD[2]))
            elif colour == rgba(WHITE):
                out.putpixel((x, y), rgba(PALE[2]))
    return out


def house():
    image = house_front(((20, 69, 15), (20, 49, 12), (60, 49, 12)))
    solid(image, lambda d: d.rectangle((17, 85, 42, 91), fill=255), WOOD)
    for i, x in enumerate(range(19, 41, 4)):
        dots(image, [(x, 84), (x + 1, 84), (x, 83), (x + 1, 83)], (RED[2], GOLD[2], WHITE)[i % 3])
        dots(image, [(x + 2, 84)], LEAF[2])
    solid(image, lambda d: d.rectangle((68, 2, 80, 24), fill=255), STONE)
    roof(image)
    return image


def roof(image, shades=ROOF):
    """Round shingles, every second row half a shingle further."""
    mask = shape(96, 96, lambda d: d.polygon([(18, 8), (77, 8), (95, 44), (95, 49), (0, 49), (0, 44)], fill=255))
    paste(image, blob(mask, shades))
    m = mask.load()
    for row, y in enumerate(range(13, 48, 6)):
        for x in range(1, 95):
            k = (x + (4 if row % 2 else 0)) % 8
            low = y + (0 if k in (0, 7) else 1 if k in (1, 6) else 2)
            if low < 48 and m[x, low] and m[x - 1, low] and m[x + 1, low]:
                image.putpixel((x, low), rgba(shades[1]))
            if k == 0:
                for up in range(4):
                    if y - up > 9 and m[x, y - up] and x > 1 and m[x - 2, y - up]:
                        image.putpixel((x, y - up), rgba(shades[1]))


def open_door():
    """The doorway of the house, open, in the wall it stands in."""
    image = layer(96, 96)
    walls(image)
    door(image, HOUSE_DOOR * T, 64, is_open=True)
    return image.crop((HOUSE_DOOR * T, 64, HOUSE_DOOR * T + T, 96))


def well():
    image = layer(32, 48)
    solid(image, lambda d: (d.rectangle((3, 18, 6, 36), fill=255), d.rectangle((25, 18, 28, 36), fill=255)), WOOD)

    def ring(d):
        d.rectangle((1, 34, 30, 42), fill=255)
        d.ellipse((1, 28, 30, 40), fill=255)
        d.ellipse((1, 36, 30, 47), fill=255)

    solid(image, ring, STONE)
    draw = ImageDraw.Draw(image)
    draw.ellipse((5, 30, 26, 38), fill=rgba(DEEP))
    draw.ellipse((7, 33, 24, 38), fill=rgba(WATER))
    for x, y in ((6, 42), (14, 44), (22, 42), (10, 40), (18, 41)):
        draw.line((x, y, x + 4, y), fill=rgba(STONE[1]))
    solid(image, lambda d: d.polygon([(16, 8), (31, 18), (31, 21), (0, 21), (0, 18)], fill=255), ROOF)
    return image


def sunflower():
    image = layer(16, 32)
    draw = ImageDraw.Draw(image)
    draw.line((7, 12, 7, 31), fill=rgba(LEAF[1]))
    draw.line((8, 12, 8, 31), fill=rgba(LEAF[2]))
    for x, y in ((2, 19), (9, 23)):
        paste(image, blob(shape(6, 5, lambda d: d.ellipse((0, 0, 5, 4), fill=255)), LEAF), x, y)
    petals = ((4, 0, 11, 5), (4, 10, 11, 15), (0, 4, 5, 11), (10, 4, 15, 11), (2, 2, 13, 13))
    solid(image, lambda d: [d.ellipse(e, fill=255) for e in petals], GOLD)
    solid(image, lambda d: d.ellipse((4, 4, 11, 11), fill=255), WOOD)
    return image


def scarecrow():
    image = layer(32, 32)
    solid(image, lambda d: (d.rectangle((14, 12, 17, 31), fill=255), d.rectangle((5, 15, 26, 17), fill=255)), WOOD)
    shirt = [(8, 13), (23, 13), (23, 18), (20, 18), (21, 26), (10, 26), (11, 18), (8, 18)]
    solid(image, lambda d: d.polygon(shirt, fill=255), CLOTH)
    dots(image, [(13, 20), (14, 20), (13, 21), (14, 21)], RED[2])
    dots(image, [(5, 17), (6, 18), (5, 19), (26, 17), (25, 18), (26, 19)], GOLD[2])
    solid(image, lambda d: d.ellipse((10, 3, 21, 14), fill=255), WALL)
    dots(image, [(13, 8), (13, 9), (18, 8), (18, 9), (14, 11), (15, 12), (16, 12), (17, 11)], WOOD[0])
    solid(image, lambda d: (d.rectangle((7, 4, 24, 6), fill=255), d.rectangle((11, 0, 20, 5), fill=255)), GOLD)
    return image


def sign():
    image = layer(16, 16)
    solid(image, lambda d: d.rectangle((6, 8, 9, 15), fill=255), WOOD)
    solid(image, lambda d: d.rectangle((0, 1, 15, 10), fill=255), WOOD)
    dots(image, [(x, 4) for x in range(3, 12)] + [(x, 7) for x in range(3, 9)], WOOD[0])
    return image


def chest(is_open):
    image = layer(16, 16)
    if is_open:
        solid(image, lambda d: d.rounded_rectangle((1, 0, 14, 8), 3, fill=255), WOOD)
        ImageDraw.Draw(image).rectangle((3, 4, 12, 9), fill=rgba("#2e1a22"))
        solid(image, lambda d: d.rectangle((1, 8, 14, 15), fill=255), WOOD)
        dots(image, [(7, 9), (8, 9), (7, 10), (8, 10)], GOLD[1])
        return image
    solid(image, lambda d: (d.rectangle((1, 6, 14, 15), fill=255), d.ellipse((1, 2, 14, 12), fill=255)), WOOD)
    dots(image, [(x, 8) for x in range(2, 14)], WOOD[0])
    dots(image, [(7, 7), (8, 7), (7, 8), (8, 8), (7, 9), (8, 9)], GOLD[2])
    dots(image, [(7, 10), (8, 10)], GOLD[0])
    return image


def spoon():
    """A big wooden spoon to stir a cake with."""
    image = layer(16, 16)

    def whole(d):
        d.ellipse((1, 1, 8, 8), fill=255)
        d.polygon([(6, 8), (8, 6), (14, 12), (14, 14), (12, 14)], fill=255)

    solid(image, whole, WOOD)
    dots(image, [(4, 4), (5, 4), (4, 5)], WOOD[1])
    return image


def cookie():
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((2, 2, 13, 13), fill=255), ["#6b4a2a", "#c98f4e", "#e6b56c", "#f8d592"])
    for x, y in ((5, 5), (9, 4), (10, 8), (6, 9), (8, 11)):
        dots(image, [(x, y), (x + 1, y), (x, y + 1)], WOOD[0])
    return image


# --- the kitchen


def planks(kind):
    """Boards lying sideways, eight high, each row with its joint somewhere else."""
    tile = Image.new("RGBA", (T, T), rgba(FLOOR[2]))
    draw = ImageDraw.Draw(tile)
    for y, joint in ((0, 5), (8, 12)):
        draw.line((0, y, 15, y), fill=rgba(FLOOR[3]))
        draw.line((0, y + 7, 15, y + 7), fill=rgba(FLOOR[0]))
        if kind != 1:
            draw.line((joint, y, joint, y + 6), fill=rgba(FLOOR[1]))
    if kind == 1:
        dots(tile, [(3, 3), (4, 3), (5, 3), (9, 12), (10, 12)], FLOOR[1])
    if kind == 2:
        dots(tile, [(9, 3), (10, 3), (9, 4), (10, 4), (8, 4), (11, 3)], FLOOR[1])
    return tile


def wall_face(kind):
    """The wall one looks at: paper above, boards below."""
    image = Image.new("RGBA", (16, 32), rgba(WALL[2]))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 15, 1), fill=rgba(WALL[0]))
    draw.rectangle((0, 2, 15, 3), fill=rgba(WALL[1]))
    for x in (3, 11):
        draw.line((x, 4, x, 21), fill=rgba("#ecd09c"))
    if kind == "flowers":
        for x, y in ((7, 9), (14, 16)):
            dots(image, [(x, y - 1), (x - 1, y), (x + 1, y), (x, y + 1)], RED[3])
            dots(image, [(x, y)], GOLD[2])
    draw.rectangle((0, 21, 15, 31), fill=rgba(WOOD[2]))
    draw.line((0, 21, 15, 21), fill=rgba(WOOD[0]))
    draw.line((0, 22, 15, 22), fill=rgba(WOOD[3]))
    for x in (0, 8):
        draw.line((x, 23, x, 30), fill=rgba(WOOD[1]))
    draw.line((0, 31, 15, 31), fill=rgba(WOOD[0]))
    return image


def window():
    image = layer(32, 32)
    solid(image, lambda d: d.rectangle((4, 4, 27, 20), fill=255), WOOD, False)
    draw = ImageDraw.Draw(image)
    draw.rectangle((7, 7, 24, 17), fill=rgba(GLASS))
    draw.rectangle((7, 14, 24, 17), fill=rgba(LEAF[3]))
    draw.line((15, 7, 15, 17), fill=rgba(WOOD[1]))
    draw.line((16, 7, 16, 17), fill=rgba(WOOD[1]))
    for x in (9, 19):
        draw.line((x, 11, x + 3, 8), fill=rgba(WHITE))
    for left, right in ((2, 9), (22, 29)):
        curtain = [(left, 3), (right, 3), (right if left < 9 else right - 1, 12), (left + 4, 19), (left, 19)]
        if left > 9:
            curtain = [(left, 3), (right, 3), (right, 19), (right - 4, 19), (left, 12)]
        solid(image, lambda d, curtain=curtain: d.polygon(curtain, fill=255), RED)
    solid(image, lambda d: d.rectangle((0, 1, 31, 4), fill=255), WOOD)
    return image


def shelf():
    """Two boards on the wall, full of jars."""
    image = layer(32, 32)
    jars = ((RED, 1), (GOLD, 8), (CABBAGE, 15), (QUILT, 22), (PUMPKIN, 4), (CHINA, 12), (RED, 19))
    for i, (shades, x) in enumerate(jars):
        y = 3 if i < 4 else 15

        def jar(d, x=x, y=y):
            d.rounded_rectangle((x + 1, y + 1, x + 7, y + 8), 2, fill=255)

        solid(image, jar, shades)
        ImageDraw.Draw(image).rectangle((x + 2, y, x + 6, y + 1), fill=rgba(WOOD[1]))
        dots(image, [(x + 3, y + 4)], WHITE)
    for y in (11, 23):
        solid(image, lambda d, y=y: d.rectangle((0, y, 31, y + 3), fill=255), WOOD, False)
    return image


def oven(is_lit=True):
    """A brick oven, with its fire in it or with cold logs; the chimney goes up the wall."""
    image = layer(32, 48)
    solid(image, lambda d: d.rectangle((9, 0, 22, 20), fill=255), STONE)
    solid(image, lambda d: d.rounded_rectangle((1, 14, 30, 47), 5, fill=255), STONE)
    draw = ImageDraw.Draw(image)
    for row, y in enumerate(range(18, 45, 5)):
        draw.line((3, y, 28, y), fill=rgba(STONE[1]))
        for x in range(7 if row % 2 else 11, 28, 8):
            draw.line((x, y, x, y + 4), fill=rgba(STONE[1]))
    for y, x in ((5, 13), (10, 17)):
        draw.line((x - 2, y, x + 3, y), fill=rgba(STONE[1]))

    def mouth(d):
        d.rectangle((7, 32, 24, 43), fill=255)
        d.ellipse((7, 23, 24, 40), fill=255)

    if is_lit:
        solid(image, mouth, ["#3d2230", "#7a2430", "#7a2430", "#7a2430"])
        for box, colour in (((9, 31, 22, 42), RED[2]), ((11, 33, 20, 42), PUMPKIN[2]), ((13, 36, 18, 42), GOLD[3])):
            draw.ellipse(box, fill=rgba(colour))
        dots(image, [(11, 30), (12, 29), (17, 28), (17, 29), (20, 31)], PUMPKIN[3])
    else:
        solid(image, mouth, ["#3d2230", "#2b1a26", "#33202c", "#33202c"])
        for box in ((9, 37, 16, 42), (15, 37, 22, 42), (12, 33, 19, 38)):
            solid(image, lambda d, box=box: d.ellipse(box, fill=255), WOOD)
    solid(image, lambda d: d.rectangle((3, 42, 28, 46), fill=255), STONE)
    return image


def oven_fire():
    """Only what the fire changes about the cold oven, to lay over it."""
    lit, cold = oven(), oven(False)
    for y in range(lit.height):
        for x in range(lit.width):
            if lit.getpixel((x, y)) == cold.getpixel((x, y)):
                lit.putpixel((x, y), (0, 0, 0, 0))
    return lit.crop((0, 16, 32, 48))


def table():
    image = layer(32, 32)
    for x in (3, 24):
        solid(image, lambda d, x=x: d.rectangle((x, 20, x + 4, 30), fill=255), WOOD)
    solid(image, lambda d: d.rounded_rectangle((0, 1, 31, 24), 3, fill=255), WOOD)
    draw = ImageDraw.Draw(image)
    draw.line((2, 20, 29, 20), fill=rgba(WOOD[0]))
    for y in (8, 14):
        draw.line((4, y, 27, y), fill=rgba(WOOD[1]))
    return image


def bed():
    image = layer(32, 32)
    solid(image, lambda d: d.rounded_rectangle((1, 0, 30, 31), 3, fill=255), WOOD)
    solid(image, lambda d: d.rounded_rectangle((3, 4, 28, 28), 2, fill=255), PALE)
    solid(image, lambda d: d.rounded_rectangle((7, 5, 24, 13), 3, fill=255), CHINA)
    solid(image, lambda d: d.rounded_rectangle((3, 13, 28, 29), 2, fill=255), QUILT)
    draw = ImageDraw.Draw(image)
    draw.rectangle((4, 14, 27, 16), fill=rgba(QUILT[3]))
    for x, y in ((8, 20), (15, 23), (22, 20), (9, 26), (22, 26)):
        dots(image, [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)], GOLD[3])
    return image


def rug():
    image = layer(48, 32)
    solid(image, lambda d: d.rounded_rectangle((1, 2, 46, 29), 6, fill=255), RED, False)
    solid(image, lambda d: d.rounded_rectangle((5, 6, 42, 25), 4, fill=255), WALL, False)
    solid(image, lambda d: d.rounded_rectangle((8, 9, 39, 22), 3, fill=255), CLOTH, False)
    for x in (15, 24, 33):
        dots(image, [(x, 14), (x - 1, 15), (x, 15), (x + 1, 15), (x, 16)], GOLD[3])
    return image


def plant():
    image = layer(16, 32)
    for box in ((1, 6, 9, 16), (6, 4, 14, 15), (3, 1, 11, 11), (3, 11, 13, 20)):
        solid(image, lambda d, box=box: d.ellipse(box, fill=255), LEAF)
    for x, y in ((6, 5), (11, 9), (4, 11)):
        dots(image, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], RED[3])
        dots(image, [(x, y)], GOLD[3])
    solid(image, lambda d: d.polygon([(2, 19), (13, 19), (12, 30), (3, 30)], fill=255), PUMPKIN)
    solid(image, lambda d: d.rectangle((1, 18, 14, 21), fill=255), PUMPKIN)
    return image


def door_mat():
    image = layer(16, 16)
    solid(image, lambda d: d.rounded_rectangle((0, 3, 15, 13), 2, fill=255), LEAF, False)
    dots(image, [(x, y) for y in (6, 10) for x in range(3, 13, 2)], LEAF[1])
    return image


def chair():
    image = layer(16, 16)
    solid(image, lambda d: (d.rectangle((2, 9, 4, 15), fill=255), d.rectangle((11, 9, 13, 15), fill=255)), WOOD)
    solid(image, lambda d: d.rounded_rectangle((2, 0, 13, 8), 2, fill=255), WOOD)
    solid(image, lambda d: d.rounded_rectangle((1, 7, 14, 12), 2, fill=255), RED)
    return image


def bowl(inside=None):
    """As big as Granny needs it."""
    image = layer(16, 16)
    solid(image, lambda d: (d.pieslice((0, -3, 15, 14), 0, 180, fill=255), d.rectangle((5, 12, 10, 15), fill=255)), CHINA)
    solid(image, lambda d: d.ellipse((0, 1, 15, 9), fill=255), CHINA, False)
    ImageDraw.Draw(image).ellipse((2, 3, 13, 7), fill=rgba(inside[2] if inside else CHINA[1]))
    if inside:
        dots(image, [(5, 4), (6, 4), (7, 5), (8, 5)], inside[3])
        dots(image, [(9, 6), (10, 6), (5, 6)], inside[1])
    dots(image, [(4, 11), (7, 12), (10, 11)], CLOTH[1])
    return image


def cake():
    """Three floors, with icing, and a little pumpkin on top."""
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((0, 11, 15, 15), fill=255), CHINA)
    solid(image, lambda d: d.rounded_rectangle((1, 8, 14, 13), 2, fill=255), CAKE)
    solid(image, lambda d: d.rounded_rectangle((3, 4, 12, 9), 2, fill=255), CAKE)
    dots(image, [(x, 9) for x in range(2, 14)] + [(4, 10), (8, 10), (12, 10)], WHITE)
    dots(image, [(x, 5) for x in range(4, 12)] + [(5, 6), (10, 6)], WHITE)
    solid(image, lambda d: d.ellipse((5, 1, 10, 5), fill=255), PUMPKIN)
    dots(image, [(7, 0), (8, 0)], LEAF[1])
    return image


def flour():
    image = layer(16, 16)
    solid(image, lambda d: d.rounded_rectangle((2, 5, 13, 15), 3, fill=255), SACK)
    solid(image, lambda d: d.polygon([(4, 1), (11, 1), (9, 6), (6, 6)], fill=255), SACK)
    dots(image, [(x, 5) for x in range(6, 10)], RED[1])
    dots(image, [(7, 8), (7, 9), (7, 10), (7, 11), (7, 12), (6, 9), (8, 9), (6, 11), (8, 11)], WOOD[1])
    return image


def sugar():
    """Three lumps: a bowl would look like the big one."""
    image = layer(16, 16)
    for x, y in ((0, 8), (8, 8), (4, 1)):
        solid(image, lambda d, x=x, y=y: d.rectangle((x, y, x + 7, y + 7), fill=255), CHINA)
        dots(image, [(x + 2, y + 2), (x + 3, y + 2), (x + 2, y + 3)], WHITE)
    return image


def lantern():
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    draw.arc((4, 0, 11, 7), 180, 360, fill=rgba(STONE[0]))
    solid(image, lambda d: d.rectangle((3, 6, 12, 14), fill=255), GOLD, False)
    dots(image, [(7, 8), (7, 9), (8, 9), (7, 10), (8, 10), (7, 11), (8, 11)], PUMPKIN[2])
    dots(image, [(7, 12), (8, 12)], RED[2])
    solid(image, lambda d: d.polygon([(6, 2), (9, 2), (13, 6), (2, 6)], fill=255), STONE)
    solid(image, lambda d: d.rectangle((2, 13, 13, 15), fill=255), STONE)
    return image


# --- the village


def bakery():
    """A shop: a wide window full of bread under an awning."""
    image = house_front(((20, 49, 12), (60, 49, 12)), is_open=True)
    draw = ImageDraw.Draw(image)
    draw.rectangle((15, 70, 59, 88), fill=rgba(WOOD[0]))
    draw.rectangle((16, 71, 58, 87), fill=rgba(GLASS))
    for x in (30, 44):
        draw.line((x, 71, x, 87), fill=rgba(WOOD[0]))
    for x, wide in ((18, 10), (33, 9), (47, 10)):
        solid(image, lambda d, x=x, wide=wide: d.ellipse((x, 80, x + wide, 87), fill=255), CAKE)
        dots(image, [(x + 3, 82), (x + 6, 82)], CAKE[3])
    solid(image, lambda d: d.rectangle((13, 87, 61, 91), fill=255), WOOD)
    awning(image, 12, 65, 51, RED)
    solid(image, lambda d: d.rectangle((18, 2, 30, 24), fill=255), STONE)
    roof(image, SLATE)
    return image


def awning(image, x, y, wide, shades):
    """Striped cloth with a scalloped edge."""

    def cloth(d):
        d.rectangle((x, y, x + wide - 1, y + 6), fill=255)
        for at in range(x, x + wide - 5, 6):
            d.ellipse((at, y + 2, at + 6, y + 10), fill=255)

    mask = shape(*image.size, cloth)
    red, white = blob(mask, shades), blob(mask, PALE)
    for at in range(x, x + wide):
        stripe = (red if (at - x) // 6 % 2 == 0 else white).crop((at, y, at + 1, y + 12))
        paste(image, stripe, at, y)


def inn():
    """The door stands open, and a sign with a moon hangs beside it."""
    image = house_front(((20, 49, 12), (60, 49, 12), (14, 69, 15)), is_open=True)
    solid(image, lambda d: d.rectangle((40, 67, 60, 69), fill=255), WOOD)
    dots(image, [(44, 70), (57, 70)], STONE[0])
    solid(image, lambda d: d.rounded_rectangle((41, 71, 60, 87), 2, fill=255), WOOD)
    ImageDraw.Draw(image).rectangle((43, 73, 58, 85), fill=rgba(SLATE[0]))
    # A moon says "sleep here", also to somebody who cannot read yet.
    moon = shape(*image.size, lambda d: (d.ellipse((45, 74, 55, 84), fill=255), d.ellipse((49, 72, 58, 81), fill=0)))
    paste(image, Image.composite(Image.new("RGBA", image.size, rgba(GOLD[3])), layer(*image.size), moon))
    dots(image, [(54, 75), (56, 78), (53, 77)], WHITE)
    solid(image, lambda d: d.rectangle((68, 2, 80, 24), fill=255), STONE)
    roof(image, PINE)
    return image


def town_hall():
    """A clock in the middle of the roof, and a flag."""
    image = house_front(((20, 49, 12), (60, 49, 12), (20, 69, 17), (40, 69, 17)), is_open=True)
    roof(image, VIOLET)
    solid(image, lambda d: d.polygon([(48, 6), (66, 24), (66, 47), (30, 47), (30, 24)], fill=255), WALL)
    solid(image, lambda d: d.polygon([(48, 0), (70, 22), (70, 27), (48, 6), (26, 27), (26, 22)], fill=255), VIOLET)
    solid(image, lambda d: d.ellipse((38, 20, 57, 39), fill=255), GOLD)
    solid(image, lambda d: d.ellipse((40, 22, 55, 37), fill=255), PALE, False)
    draw = ImageDraw.Draw(image)
    draw.line((47, 25, 47, 30), fill=rgba(WOOD[0]))
    draw.line((47, 30, 51, 32), fill=rgba(WOOD[0]))
    return image


def roof_clock(hour):
    """The face of the clock on the town hall with another time on it: two by two cells over the old one."""
    image = layer(32, 32)
    solid(image, lambda d: d.ellipse((8, 6, 23, 21), fill=255), PALE, False)
    draw = ImageDraw.Draw(image)
    draw.line((15, 9, 15, 14), fill=rgba(WOOD[0]))
    draw.line((15, 14, *{7: (13, 18), 9: (11, 14)}[hour]), fill=rgba(WOOD[0]))
    return image


def fountain():
    image = layer(48, 48)

    def basin(d):
        d.rectangle((1, 30, 46, 40), fill=255)
        d.ellipse((1, 19, 46, 41), fill=255)
        d.ellipse((1, 29, 46, 47), fill=255)

    solid(image, basin, STONE)
    draw = ImageDraw.Draw(image)
    draw.ellipse((5, 22, 42, 38), fill=rgba(DEEP))
    draw.ellipse((6, 24, 41, 38), fill=rgba("#4aa8e0"))
    for x, y in ((9, 31), (31, 32), (14, 35), (27, 28)):
        draw.line((x, y, x + 5, y), fill=rgba("#a5e6f5"))
    for x, y in ((6, 42), (15, 44), (26, 44), (36, 42), (20, 41), (31, 41)):
        draw.line((x, y, x + 5, y), fill=rgba(STONE[1]))
    solid(image, lambda d: d.rectangle((20, 14, 27, 32), fill=255), STONE)
    solid(image, lambda d: d.ellipse((12, 10, 35, 18), fill=255), STONE)
    draw = ImageDraw.Draw(image)
    draw.ellipse((15, 11, 32, 15), fill=rgba("#4aa8e0"))
    for side in (-1, 1):
        at = 24 if side > 0 else 23
        water = ((0, 2), (0, 3), (1, 1), (2, 1), (3, 2), (4, 3), (4, 4), (5, 5), (5, 6), (6, 7), (6, 8), (6, 9))
        dots(image, [(at + side * x, y + 1) for x, y in water], "#a5e6f5")
        dots(image, [(at + side * 13, y) for y in range(16, 27, 2)] + [(at + side * 12, 14)], "#a5e6f5")
    dots(image, [(23, 1), (24, 1), (23, 0), (24, 5), (23, 8)], WHITE)
    return image


def coins(places):
    """Coins on the ground of the fountain, seen through the water."""
    image = layer(16, 16)
    for x, y in places:
        dots(image, [(x, y), (x + 1, y), (x + 2, y), (x + 3, y)], GOLD[2])
        dots(image, [(x + 1, y - 1), (x + 2, y - 1)], GOLD[3])
        dots(image, [(x + 1, y + 1), (x + 2, y + 1)], GOLD[1])
    return image


def stall():
    """A market stall: cloth on four posts, and what there is to buy."""
    image = layer(48, 48)
    for x in (3, 42):
        solid(image, lambda d, x=x: d.rectangle((x, 12, x + 2, 46), fill=255), WOOD)
    solid(image, lambda d: d.rectangle((1, 30, 46, 46), fill=255), WOOD)
    draw = ImageDraw.Draw(image)
    draw.line((3, 35, 44, 35), fill=rgba(WOOD[0]))
    for x in (16, 31):
        draw.line((x, 36, x, 45), fill=rgba(WOOD[1]))
    for x, shades in ((7, CHINA), (18, QUILT), (29, GOLD)):
        solid(image, lambda d, x=x: d.rounded_rectangle((x, 24, x + 8, 31), 2, fill=255), shades)
    for x in (39, 40):
        dots(image, [(x, y) for y in range(24, 31)], CHINA[2] if x == 39 else CHINA[1])
    dots(image, [(39, 22), (40, 23), (39, 23)], GOLD[2])
    solid(image, lambda d: d.polygon([(6, 1), (41, 1), (47, 13), (0, 13)], fill=255), GOLD)
    awning(image, 0, 9, 48, RED)
    for x in (12, 24, 35):
        draw.line((x, 2, x + (x - 24) // 5, 8), fill=rgba(GOLD[1]))
    return image


def barrel(greens=False):
    image = layer(16, 16)
    solid(image, lambda d: (d.rounded_rectangle((1, 3, 14, 15), 3, fill=255), d.rectangle((3, 2, 12, 15), fill=255)), WOOD)
    solid(image, lambda d: d.ellipse((2, 0, 13, 6), fill=255), WOOD, False)
    draw = ImageDraw.Draw(image)
    draw.ellipse((4, 1, 11, 5), fill=rgba("#2e1a22"))
    for y in (8, 13):
        draw.line((2, y, 13, y), fill=rgba(STONE[1]))
        dots(image, [(3, y), (4, y)], STONE[2])
    if greens:
        dots(image, [(5, 0), (6, 1), (6, 2), (7, 2), (7, 3), (8, 1), (8, 0), (9, 2), (10, 1), (10, 0)], LEAF[3])
        dots(image, [(6, 3), (8, 2), (8, 3), (9, 3), (9, 1)], LEAF[1])
        dots(image, [(7, 4), (8, 4)], PUMPKIN[2])
    return image


def crate():
    """Apples in a box."""
    image = layer(16, 16)
    for x, y in ((2, 1), (6, 0), (10, 1), (4, 3), (8, 3)):
        solid(image, lambda d, x=x, y=y: d.ellipse((x, y, x + 5, y + 5), fill=255), RED)
        dots(image, [(x + 1, y + 1)], RED[3])
    solid(image, lambda d: d.rectangle((0, 6, 15, 15), fill=255), WOOD)
    ImageDraw.Draw(image).line((2, 10, 13, 10), fill=rgba(WOOD[0]))
    return image


def hay_bale():
    image = layer(16, 16)
    solid(image, lambda d: d.rounded_rectangle((0, 3, 15, 15), 3, fill=255), STRAW)
    draw = ImageDraw.Draw(image)
    for x in (4, 11):
        draw.line((x, 4, x, 14), fill=rgba(RED[1]))
    for x, y in ((2, 7), (6, 6), (7, 11), (12, 8), (6, 14), (1, 12)):
        draw.line((x, y, x + 1, y), fill=rgba(STRAW[1]))
    dots(image, [(3, 2), (9, 2), (13, 2), (8, 1)], STRAW[2])
    return image


def flower_tub(has_carrot=False):
    """One of the flowers may be no flower at all."""
    image = layer(16, 16)
    for x, y in ((1, 3), (5, 5), (9, 3), (6, 1)):
        solid(image, lambda d, x=x, y=y: d.ellipse((x, y, x + 6, y + 6), fill=255), LEAF)
    for (x, y), colour in zip(((3, 4), (12, 4), (5, 8), (11, 8)), (RED[3], WHITE, GOLD[3], RED[3])):
        dots(image, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], colour)
        dots(image, [(x, y)], GOLD[1])
    if has_carrot:
        solid(image, lambda d: d.rounded_rectangle((5, 4, 10, 12), 2, fill=255), PUMPKIN)
        dots(image, [(6, 7), (9, 7)], WOOD[0])
        dots(image, [(5, 0), (6, 1), (7, 2), (8, 2), (9, 1), (10, 0), (7, 0), (8, 0), (7, 1)], LEAF[3])
        dots(image, [(6, 2), (6, 3), (7, 3), (8, 3), (9, 3), (9, 2)], LEAF[1])
    solid(image, lambda d: d.polygon([(1, 9), (14, 9), (12, 15), (3, 15)], fill=255), WOOD)
    ImageDraw.Draw(image).line((3, 12, 12, 12), fill=rgba(STONE[1]))
    return image


def bench():
    image = layer(32, 16)
    for x in (3, 26):
        solid(image, lambda d, x=x: d.rectangle((x, 8, x + 2, 15), fill=255), STONE)
    solid(image, lambda d: d.rounded_rectangle((0, 1, 31, 6), 1, fill=255), WOOD)
    solid(image, lambda d: d.rounded_rectangle((0, 7, 31, 12), 1, fill=255), WOOD)
    return image


def lamp_post(is_lit=False):
    """A light of its own colour around it, so one sees in the evening that it is on."""
    image = layer(16, 32)
    if is_lit:
        halo = ImageDraw.Draw(image)
        for grow, alpha in ((7, 70), (5, 110)):
            halo.ellipse((7 - grow, 7 - grow, 8 + grow, 8 + grow), fill=(255, 236, 150, alpha))
    solid(image, lambda d: (d.rectangle((6, 12, 9, 30), fill=255), d.rectangle((4, 28, 11, 31), fill=255)), STONE)
    solid(image, lambda d: d.polygon([(4, 4), (11, 4), (10, 13), (5, 13)], fill=255), GOLD if is_lit else STONE, False)
    draw = ImageDraw.Draw(image)
    draw.rectangle((6, 6, 9, 11), fill=rgba("#fff6c8" if is_lit else CLOTH[1]))
    if not is_lit:
        dots(image, [(6, 7), (7, 6)], CLOTH[3])
    solid(image, lambda d: d.polygon([(7, 0), (8, 0), (13, 5), (2, 5)], fill=255), STONE)
    return image


def garland(kind):
    """One bow of a string of little flags; it goes on in the next tile."""
    image = layer(16, 16)
    for x in range(16):
        y = 2 + round(3 * (1 - ((x - 7.5) / 8) ** 2))
        dots(image, [(x, y)], WOOD[0])
    pairs = ((RED, GOLD), (CLOTH, LEAF))[kind]
    for (x, y), shades in zip(((1, 4), (9, 5)), pairs):
        flag = [(x, y), (x + 5, y), (x + 3, y + 7), (x + 2, y + 7)]
        solid(image, lambda d, flag=flag: d.polygon(flag, fill=255), shades)
    return image


def gate(is_open=False):
    """An arch of stone; leaves of the forest already hang over it."""
    image = layer(48, 48)

    def arch(d):
        d.rectangle((1, 18, 46, 47), fill=255)
        d.ellipse((1, 2, 46, 36), fill=255)

    solid(image, arch, STONE)
    draw = ImageDraw.Draw(image)
    for y in range(16, 46, 6):
        for x in (2, 39):
            draw.line((x, y, x + 6, y), fill=rgba(STONE[1]))
    for x, y in ((14, 6), (23, 3), (32, 6), (9, 11), (38, 11)):
        draw.line((x, y, x + 1, y + 4), fill=rgba(STONE[1]))

    def doors(d):
        d.rectangle((9, 23, 38, 47), fill=255)
        d.ellipse((9, 9, 38, 36), fill=255)

    if is_open:
        solid(image, doors, FIR)
        draw = ImageDraw.Draw(image)
        draw.polygon([(19, 26), (28, 26), (36, 46), (11, 46)], fill=rgba("#d3b07c"))
        # The two doors, folded back against the arch.
        for x in (9, 34):
            solid(image, lambda d, x=x: d.rectangle((x, 20, x + 4, 47), fill=255), WOOD)
        gate_leaves(image)
        return image

    solid(image, doors, WOOD)
    draw = ImageDraw.Draw(image)
    draw.line((23, 10, 23, 46), fill=rgba(WOOD[0]))
    draw.line((24, 10, 24, 46), fill=rgba(WOOD[0]))
    for x in (14, 18, 29, 33):
        draw.line((x, 14, x, 45), fill=rgba(WOOD[1]))
    for y in (22, 40):
        draw.line((10, y, 20, y), fill=rgba(STONE[0]))
        draw.line((27, y, 37, y), fill=rgba(STONE[0]))
    solid(image, lambda d: d.rounded_rectangle((20, 28, 27, 35), 2, fill=255), GOLD)
    dots(image, [(23, 31), (24, 31), (23, 32), (24, 32), (23, 33), (24, 33)], WOOD[0])
    gate_leaves(image)
    return image


def gate_leaves(image):
    for box in ((0, 3, 10, 11), (36, 1, 47, 10), (30, 0, 39, 6)):
        solid(image, lambda d, box=box: d.ellipse(box, fill=255), PINE)


def candle():
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((2, 10, 13, 15), fill=255), STONE)
    solid(image, lambda d: d.rectangle((5, 6, 10, 13), fill=255), PALE)
    solid(image, lambda d: d.polygon([(7, 0), (8, 0), (10, 4), (8, 6), (7, 6), (5, 4)], fill=255), PUMPKIN)
    dots(image, [(7, 3), (8, 3), (7, 4), (8, 4)], GOLD[3])
    return image


def soap_bubbles():
    image = layer(16, 16)
    solid(image, lambda d: d.rounded_rectangle((1, 8, 8, 15), 2, fill=255), QUILT)
    solid(image, lambda d: d.rectangle((2, 6, 7, 8), fill=255), PALE)
    draw = ImageDraw.Draw(image)
    for x, y, wide in ((8, 1, 7), (4, 1, 3), (11, 10, 3)):
        draw.ellipse((x, y, x + wide, y + wide), fill=rgba("#c9f0fa"), outline=rgba(CLOTH[1]))
        dots(image, [(x + 1 + wide // 4, y + 1 + wide // 4)], WHITE)
    return image


def broom():
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(11, 0), (14, 0), (9, 10), (6, 10)], fill=255), WOOD)
    solid(image, lambda d: d.polygon([(4, 8), (10, 9), (10, 15), (0, 15)], fill=255), STRAW)
    dots(image, [(3, 13), (5, 13), (7, 13), (5, 11), (8, 11)], STRAW[1])
    dots(image, [(5, 9), (6, 9), (7, 9), (8, 9)], RED[2])
    return image


# --- the bakery and the town hall


def crumbs(kind):
    """What is left on the floor when guests eat cookies."""
    image = layer(16, 16)
    big = [((3, 5), (11, 9), (6, 11)), ((10, 4), (4, 9), (11, 12))][kind]
    for x, y in big:
        dots(image, [(x, y), (x + 1, y), (x, y + 1)], CAKE[1])
        dots(image, [(x, y - 1), (x + 1, y - 1)], CAKE[3])
        dots(image, [(x + 1, y + 1), (x + 2, y + 1), (x + 2, y)], CAKE[0])
    dots(image, [[(8, 3), (13, 5), (3, 9), (9, 13)], [(5, 5), (8, 7), (13, 8), (7, 13)]][kind], CAKE[1])
    dots(image, [[(7, 7), (12, 13)], [(7, 3), (2, 13)]][kind], CAKE[0])
    return image


def big_clock(is_awake):
    """As tall as the mayor with his hat. It has a face, and what it does shows on it."""
    image = layer(16, 48)
    solid(image, lambda d: d.rectangle((3, 14, 12, 42), fill=255), WOOD)
    solid(image, lambda d: d.rectangle((1, 40, 14, 47), fill=255), WOOD)
    draw = ImageDraw.Draw(image)
    draw.rectangle((5, 20, 10, 37), fill=rgba(WOOD[0]))
    swing = 9 if is_awake else 7
    draw.line((7, 20, swing, 32), fill=rgba(GOLD[1]))
    solid(image, lambda d: d.ellipse((swing - 2, 31, swing + 2, 35), fill=255), GOLD)
    solid(image, lambda d: d.ellipse((0, 1, 15, 17), fill=255), WOOD)
    draw.ellipse((2, 3, 13, 15), fill=rgba(PALE[2]))
    draw.arc((2, 3, 13, 15), 0, 360, fill=rgba(GOLD[1]))
    dark = WOOD[0]
    if is_awake:
        dots(image, [(5, 7), (5, 8), (10, 7), (10, 8), (5, 11), (10, 11), *((x, 12) for x in range(6, 10))], dark)
        dots(image, [(4, 10), (11, 10)], RED[3])
    else:
        dots(image, [(4, 8), (5, 9), (6, 8), (9, 8), (10, 9), (11, 8), (7, 12), (8, 12)], dark)
    return image


def slide():
    """A hole in the wall with a wooden slide in it. Bread goes down here."""
    image = layer(32, 32)
    solid(image, lambda d: (d.rectangle((3, 10, 28, 30), fill=255), d.ellipse((3, 0, 28, 22), fill=255)), STONE)
    dark = ["#2e1a22", "#3f2530", "#3f2530", "#3f2530"]
    solid(image, lambda d: (d.rectangle((7, 12, 24, 28), fill=255), d.ellipse((7, 4, 24, 20), fill=255)), dark)
    solid(image, lambda d: d.polygon([(12, 13), (19, 13), (25, 31), (6, 31)], fill=255), WOOD)
    draw = ImageDraw.Draw(image)
    draw.polygon([(13, 15), (18, 15), (21, 30), (10, 30)], fill=rgba(WOOD[3]))
    for a, b in (((15, 16), (13, 29)), ((17, 18), (18, 29))):
        draw.line((*a, *b), fill=rgba(PALE[2]))
    return image


def bread_shelf():
    image = layer(32, 32)
    for y, loaves in ((4, ((1, 9), (12, 7), (21, 9))), (17, ((2, 12), (17, 12)))):
        for x, wide in loaves:
            solid(image, lambda d, x=x, y=y, wide=wide: d.ellipse((x, y, x + wide, y + 8), fill=255), CAKE)
            dots(image, [(x + 3, y + 3), (x + 4, y + 2), (x + 6, y + 3)], CAKE[3])
        solid(image, lambda d, y=y: d.rectangle((0, y + 7, 31, y + 10), fill=255), WOOD, False)
    return image


def counter(has_dough=True):
    """Where the baker works: a board, dough, and a rolling pin."""
    image = layer(48, 32)
    solid(image, lambda d: d.rectangle((2, 12, 45, 30), fill=255), WOOD)
    draw = ImageDraw.Draw(image)
    for x in (16, 31):
        draw.line((x, 16, x, 29), fill=rgba(WOOD[0]))
    solid(image, lambda d: d.rounded_rectangle((0, 3, 47, 16), 2, fill=255), PALE, False)
    draw.line((2, 14, 45, 14), fill=rgba(PALE[1]))
    if has_dough:
        solid(image, lambda d: d.ellipse((5, 2, 19, 11), fill=255), SACK)
    solid(image, lambda d: d.rounded_rectangle((26, 6, 40, 10), 2, fill=255), CAKE)
    dots(image, [(24, 8), (25, 8), (41, 8), (42, 8)], WOOD[1])
    return image


def book_stand():
    """Everybody in the village has written in it."""
    image = layer(16, 32)
    solid(image, lambda d: (d.rectangle((6, 17, 9, 29), fill=255), d.rectangle((3, 28, 12, 31), fill=255)), WOOD)
    solid(image, lambda d: d.polygon([(0, 12), (15, 12), (13, 20), (2, 20)], fill=255), WOOD)
    solid(image, lambda d: (d.rectangle((1, 7, 7, 16), fill=255), d.rectangle((8, 7, 14, 16), fill=255)), PALE, False)
    draw = ImageDraw.Draw(image)
    for y in (10, 12, 14):
        draw.line((3, y, 5, y), fill=rgba(CLOTH[1]))
        if y < 14:
            draw.line((10, y, 12, y), fill=rgba(CLOTH[1]))
    draw.line((12, 6, 14, 1), fill=rgba(CLOTH[2]))
    dots(image, [(13, 2), (14, 2), (13, 3)], WHITE)
    return image


def spilled_flour():
    image = layer(16, 16)
    solid(image, lambda d: (d.ellipse((1, 5, 12, 13), fill=255), d.ellipse((6, 3, 14, 10), fill=255)), PALE, False)
    dots(image, [(2, 3), (14, 12), (13, 13), (3, 14)], PALE[2])
    return image


def white_steps():
    """Two shoes full of flour, seen from above. They fit every way somebody goes."""
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    for x, y in ((3, 7), (9, 2)):
        for row, (left, right) in enumerate(((1, 2), (0, 3), (0, 3), (0, 3), (1, 2), (0, 2), (0, 2))):
            draw.line((x + left, y + row, x + right, y + row), fill=(255, 255, 255, 235))
        dots(image, [(x + 3, y + 3), (x + 2, y + 6)], PALE[2])
    return image


def apron():
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    draw.arc((5, 0, 10, 6), 180, 360, fill=rgba(RED[1]))
    solid(image, lambda d: d.polygon([(5, 3), (10, 3), (11, 7), (14, 9), (13, 15), (2, 15), (1, 9), (4, 7)], fill=255), PALE)
    solid(image, lambda d: d.rectangle((5, 9, 10, 12), fill=255), RED)
    return image


def clock_key():
    """To wind up a clock, so it has wings and no teeth."""
    image = layer(16, 16)
    solid(image, lambda d: (d.ellipse((1, 1, 7, 8), fill=255), d.ellipse((8, 1, 14, 8), fill=255)), GOLD)
    dots(image, [(4, 4), (4, 5), (11, 4), (11, 5)], GOLD[0])
    solid(image, lambda d: d.rectangle((6, 5, 9, 15), fill=255), GOLD)
    return image


def bread(kind):
    image = layer(16, 16)
    outlines = {
        "crown": lambda d: d.polygon([(1, 13), (0, 4), (4, 8), (7, 2), (8, 2), (11, 8), (15, 4), (14, 13)], fill=255),
        "heart": lambda d: (
            d.ellipse((1, 2, 8, 9), fill=255),
            d.ellipse((7, 2, 14, 9), fill=255),
            d.polygon([(1, 7), (14, 7), (8, 14), (7, 14)], fill=255),
        ),
        "star": lambda d: d.polygon(
            [(7, 0), (8, 0), (10, 5), (15, 6), (11, 9), (13, 15), (8, 12), (7, 12), (2, 15), (4, 9), (0, 6), (5, 5)],
            fill=255,
        ),
    }
    solid(image, outlines[kind], CAKE)
    dots(image, [(6, 8), (9, 9), (7, 10)], WHITE)
    return image


def bread_on_counter(kind):
    """The left part of the counter once the dough is a bread."""
    image = counter(has_dough=False).crop((0, 0, 32, 16))
    paste(image, bread(kind), 4, -2)
    return image


def cobweb():
    """In the upper left corner of a room."""
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    thread = (238, 240, 250, 190)
    for end in ((15, 1), (12, 8), (8, 12), (1, 15)):
        draw.line((0, 0, *end), fill=thread)
    for a in (5, 10):
        draw.line([(a, 0), (a - 1, a // 2 + 1), (a // 2 + 1, a - 1), (0, a)], fill=thread)
    return image


# --- the forest


def old_tree(shades, is_hollow=False):
    """Three tiles wide and four high: one walks behind all of it but its foot."""
    image = layer(48, 64)

    def trunk(d):
        d.rectangle((15, 36, 32, 58), fill=255)
        d.polygon([(15, 50), (32, 50), (38, 62), (9, 62)], fill=255)

    solid(image, trunk, BARK)
    draw = ImageDraw.Draw(image)
    for x, y, high in ((19, 46, 9), (28, 48, 11), (13, 58, 3), (34, 57, 4)):
        draw.line((x, y, x, y + high), fill=rgba(BARK[1]))
    if is_hollow:
        hole = lambda d: (d.ellipse((17, 43, 31, 60), fill=255), d.rectangle((17, 52, 31, 62), fill=255))
        solid(image, hole, ["#1c1420", "#2a1c28", "#2a1c28", "#2a1c28"])
    crown = ((10, 1, 36, 24), (0, 11, 22, 34), (25, 10, 47, 33), (4, 20, 28, 43), (21, 20, 44, 43), (12, 12, 36, 38))
    solid(image, lambda d: [d.ellipse(e, fill=255) for e in crown], shades)
    for x, y in ((16, 7), (25, 5), (6, 18), (32, 15), (15, 19), (25, 22), (10, 27), (35, 26), (20, 31)):
        dots(image, [(x, y), (x + 1, y), (x + 2, y), (x + 3, y + 1), (x - 1, y + 1)], shades[3])
    for x, y in ((12, 15), (28, 14), (20, 26), (8, 35), (30, 34), (39, 29), (18, 38)):
        dots(image, [(x, y), (x + 1, y + 1), (x + 2, y + 1), (x + 3, y)], shades[1])
    shadow(image, 4, 57, 43, 63)
    return image


def waterfall():
    """A wall of rock, and the stream that comes over it."""
    image = layer(80, 48)
    solid(image, lambda d: d.rectangle((0, 2, 79, 50), fill=255), ROCK, False)
    draw = ImageDraw.Draw(image)
    for x, y in ((2, 12), (6, 26), (1, 38), (66, 9), (70, 22), (65, 35), (72, 42)):
        draw.line((x, y, x + 5, y), fill=rgba(ROCK[1]))
        draw.line((x + 5, y, x + 5, y + 5), fill=rgba(ROCK[1]))
    for box in ((0, 0, 13, 6), (66, 0, 79, 6)):
        solid(image, lambda d, box=box: d.ellipse(box, fill=255), OAK)
    paste(image, falling_water(48, 48, is_top=True), 16, 0)
    return image


def falling_water(width, height, is_top=False):
    image = Image.new("RGBA", (width, height), rgba("#5aa9e6"))
    draw = ImageDraw.Draw(image)
    rnd = random.Random(7)
    for x in range(1, width, 3):
        y = rnd.randint(-6, 2)
        while y < height:
            high = rnd.randint(5, 11)
            draw.line((x, y, x, y + high), fill=rgba("#c9f0fa" if rnd.random() < 0.5 else "#8fd0f4"))
            y += high + rnd.randint(3, 7)
    for x in (0, width - 1):
        draw.line((x, 0, x, height), fill=rgba("#2b62ac"))
    if is_top:
        draw.rectangle((0, 0, width, 3), fill=rgba("#2b62ac"))
    else:
        for x in range(0, width, 5):
            draw.ellipse((x - 1, height - 5, x + 5, height), fill=rgba(WHITE))
    return image


def ledge():
    """The dry floor behind the waterfall."""
    tile = Image.new("RGBA", (T, T), rgba(ROCK[1]))
    dots(tile, [(3, 5), (4, 5), (5, 5), (10, 10), (11, 10), (6, 13)], ROCK[2])
    dots(tile, [(3, 6), (4, 6), (10, 11), (11, 11)], ROCK[0])
    return tile


def bridge():
    image = layer(80, 32)
    draw = ImageDraw.Draw(image)
    for x in range(0, 80, 5):
        draw.rectangle((x, 3, x + 4, 28), fill=rgba(WOOD[2]))
        draw.line((x, 3, x, 28), fill=rgba(WOOD[3]))
        draw.line((x + 4, 3, x + 4, 28), fill=rgba(WOOD[1]))
    for y in (1, 27):
        solid(image, lambda d, y=y: d.rectangle((-2, y, 82, y + 3), fill=255), WOOD, False)
    for x in (0, 74):
        for y in (0, 24):
            solid(image, lambda d, x=x, y=y: d.rectangle((x, y, x + 5, y + 7), fill=255), WOOD)
    return image


def bridge_plank(number):
    """The first or the second new plank over the gap, a part of the whole bridge."""
    left, right = ((0, 11), (11, 21))[number]
    image = layer(32, 32)
    paste(image, bridge().crop((32 + left, 0, 32 + right, 32)), left)
    # So one sees where it ends as long as the next one is missing.
    ImageDraw.Draw(image).line((right - 1, 2, right - 1, 29), fill=rgba(WOOD[0]))
    return image


def bridge_gap():
    """Where the planks are gone: the water, and what is left of the wood at both ends."""
    image = Image.new("RGBA", (32, 32), rgba("#4595d8"))
    draw = ImageDraw.Draw(image)
    for x, y in ((9, 4), (20, 8), (14, 15), (23, 19), (10, 22), (18, 25)):
        draw.line((x, y, x, y + 4), fill=rgba("#c9f0fa"))
    for y, left, right in ((3, 3, 4), (8, 6, 2), (13, 2, 5), (18, 5, 3), (23, 3, 6)):
        for box in ((0, y, left, y + 3), (31 - right, y, 31, y + 3)):
            draw.rectangle(box, fill=rgba(WOOD[2]))
            draw.line((box[0], y + 3, box[2], y + 3), fill=rgba(WOOD[0]))
    # The rail hangs down on both sides.
    for x, side in ((0, 1), (31, -1)):
        for i in range(8):
            dots(image, [(x + side * i, min(31, y + i // 2)) for y in (1, 2, 27, 28)], WOOD[i // 4])
    return image


def stepping_stone():
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((1, 3, 14, 14), fill=255), ROCK)
    dots(image, [(5, 6), (6, 6), (7, 6)], ROCK[3])
    dots(image, [(1, 14), (2, 15), (13, 15), (14, 14), (0, 11), (15, 11)], "#c9f0fa")
    return image


def boulder():
    image = layer(32, 32)
    solid(image, lambda d: (d.ellipse((1, 5, 30, 30), fill=255), d.ellipse((5, 1, 24, 20), fill=255)), ROCK)
    dots(image, [(9, 8), (10, 7), (11, 7), (12, 6), (8, 9)], ROCK[3])
    dots(image, [(18, 14), (19, 15), (19, 16), (20, 17), (20, 18), (9, 21), (10, 22), (11, 22)], ROCK[1])
    for x, y in ((5, 26), (9, 27), (22, 26)):
        dots(image, [(x, y), (x + 1, y), (x + 2, y), (x + 1, y - 1)], "#97bf58")
    return image


def rock():
    image = layer(16, 16)
    solid(image, lambda d: (d.ellipse((1, 5, 14, 15), fill=255), d.ellipse((3, 2, 11, 11), fill=255)), ROCK)
    dots(image, [(9, 8), (10, 9), (10, 10)], ROCK[1])
    return image


def toadstool(shades, spots=WHITE, halo=None):
    image = layer(16, 16)
    if halo:
        ring = ImageDraw.Draw(image)
        for grow, alpha in ((0, 60), (2, 95)):
            ring.ellipse((grow, grow, 15 - grow, 13 - grow), fill=(*rgba(halo)[:3], alpha))
    solid(image, lambda d: d.rectangle((6, 8, 9, 15), fill=255), PALE)
    solid(image, lambda d: d.pieslice((2, 1, 13, 15), 180, 360, fill=255), shades)
    dots(image, [(5, 5), (8, 3), (10, 6)], spots)
    return image


def small_mushrooms():
    """What the ring is made of; one can step between them."""
    image = layer(16, 16)
    for x, y in ((2, 5), (8, 7)):
        solid(image, lambda d, x=x, y=y: d.rectangle((x + 2, y + 3, x + 3, y + 7), fill=255), PALE)
        solid(image, lambda d, x=x, y=y: d.pieslice((x, y, x + 5, y + 7), 180, 360, fill=255), QUILT)
        dots(image, [(x + 2, y + 1)], WHITE)
    return image


def fern():
    image = layer(16, 16)
    for side in (-1, 1):
        for reach, y in ((6, 6), (7, 10), (3, 3)):
            for i in range(reach):
                at = (7 + side * i + (side > 0), min(15, y + i * i // 9 + i // 3))
                dots(image, [at], OAK[2])
                if i % 2:
                    dots(image, [(at[0], at[1] - 1)], OAK[3])
                    dots(image, [(at[0], min(15, at[1] + 1))], OAK[1])
    dots(image, [(7, y) for y in range(4, 15)] + [(8, y) for y in range(5, 15)], OAK[1])
    return image


def reeds(kind):
    """Thick enough at the foot to hide something small."""
    rnd = random.Random(40 + kind)
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    for shade, tops in ((LEAF[0], (6, 9)), (LEAF[1], (5, 9)), (LEAF[2], (8, 12))):
        for x in range(1, 15, 1 if shade == LEAF[0] else 2):
            lean = rnd.choice((-1, 0, 0, 1))
            draw.line((x, 15, min(15, max(0, x + lean)), rnd.randint(*tops)), fill=rgba(shade))
    dots(image, [(x, rnd.randint(11, 14)) for x in range(2, 14, 3)], LEAF[3])
    for x, top in ((1, 5), (14, 3)) if kind else ((2, 1), (6, 4), (13, 3)):
        draw.line((x, top + 4, x, 14), fill=rgba(LEAF[1]))
        draw.rectangle((x - 1, top, x + 1, top + 5), fill=rgba(WOOD[0]))
        draw.line((x, top + 1, x, top + 4), fill=rgba(WOOD[2]))
    return image


def stump():
    image = layer(16, 16)
    solid(image, lambda d: (d.rectangle((2, 5, 13, 14), fill=255), d.rectangle((1, 12, 14, 15), fill=255)), BARK)
    solid(image, lambda d: d.ellipse((2, 1, 13, 9), fill=255), WOOD, False)
    ImageDraw.Draw(image).ellipse((5, 3, 10, 7), outline=rgba(WOOD[1]))
    return image


def fallen_log():
    image = layer(48, 16)
    solid(image, lambda d: d.rounded_rectangle((3, 3, 47, 14), 4, fill=255), BARK)
    draw = ImageDraw.Draw(image)
    for x, y, wide in ((14, 7, 9), (27, 9, 7), (36, 6, 6), (18, 11, 12)):
        draw.line((x, y, x + wide, y), fill=rgba(BARK[1]))
    for x in (15, 22, 31, 39):
        dots(image, [(x, 3), (x + 1, 3), (x + 2, 3), (x + 1, 4), (x + 3, 4)], "#97bf58")
    solid(image, lambda d: d.ellipse((0, 2, 9, 15), fill=255), WOOD, False)
    draw.ellipse((3, 5, 6, 12), outline=rgba(WOOD[1]))
    return image


def night_flowers():
    image = layer(16, 16)
    for x, y, colour in ((4, 5, "#c9d6ff"), (11, 8, "#ffe98a"), (6, 12, "#f3b3cd")):
        dots(image, [(x, y + 2), (x, y + 3)], OAK[1])
        dots(image, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], colour)
        dots(image, [(x, y)], WHITE)
    return image


def fireflies(kind):
    image = layer(16, 16)
    places = ((3, 4), (11, 7), (6, 12)) if kind else ((9, 3), (3, 9), (12, 12))
    halo = ImageDraw.Draw(image)
    for x, y in places:
        halo.ellipse((x - 2, y - 2, x + 2, y + 2), fill=(255, 236, 130, 90))
        dots(image, [(x, y), (x + 1, y), (x, y + 1)], "#fff6a8")
    return image


def loose_planks():
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(0, 9), (13, 3), (15, 6), (2, 13)], fill=255), WOOD)
    solid(image, lambda d: d.rectangle((1, 9, 14, 13), fill=255), WOOD)
    dots(image, [(3, 11), (12, 11)], WOOD[0])
    return image


def hedge(goes_on_up=False):
    """Cut straight, and as thick as a wall."""
    image = Image.new("RGBA", (T, T), rgba(FIR[2]))
    rnd = random.Random(4)
    for _ in range(9):
        x, y = rnd.randint(0, 13), rnd.randint(3, 12)
        dots(image, [(x, y), (x + 1, y), (x + 2, y + 1)], FIR[rnd.choice((1, 3))])
    draw = ImageDraw.Draw(image)
    if goes_on_up:
        for x, shade in ((0, 0), (1, 3), (14, 1), (15, 0)):
            draw.line((x, 0, x, 15), fill=rgba(FIR[shade]))
        return image
    for y, shade in ((0, 0), (1, 3), (14, 1), (15, 0)):
        draw.line((0, y, 15, y), fill=rgba(FIR[shade]))
    return image


def glass_gate(is_open=False):
    """Bars one can look through, a lock, and a crown on top. Open, they are folded to both sides."""
    image = layer(32, 32)
    for x in (0, 3, 26, 29) if is_open else range(1, 32, 5):
        solid(image, lambda d, x=x: d.rectangle((x, 8, x + 2, 31), fill=255), ROCK)
    for y in (8,) if is_open else (11, 26):
        solid(image, lambda d, y=y: d.rectangle((0, y, 31, y + 2), fill=255), ROCK)
    crown = [(9, 8), (9, 1), (12, 4), (15, 0), (16, 0), (19, 4), (22, 1), (22, 8)]
    solid(image, lambda d: d.polygon(crown, fill=255), GOLD)
    if is_open:
        return image
    solid(image, lambda d: d.rounded_rectangle((12, 16, 19, 23), 2, fill=255), GOLD)
    dots(image, [(15, 19), (16, 19), (15, 20), (16, 20), (15, 21), (16, 21)], WOOD[0])
    return image


def glasshouse():
    """Lit from inside, with big leaves behind the panes."""
    image = layer(96, 80)
    house = [(6, 34), (47, 4), (48, 4), (89, 34), (89, 78), (6, 78)]
    mask = shape(96, 80, lambda d: d.polygon(house, fill=255))
    inside = Image.new("RGBA", (96, 80), rgba("#bdf0dc"))
    draw = ImageDraw.Draw(inside)
    for x, y, wide in ((8, 52, 22), (26, 44, 18), (62, 46, 24), (50, 58, 14)):
        draw.ellipse((x, y, x + wide, y + 34), fill=rgba("#5fbf7a"))
        draw.ellipse((x + 3, y + 4, x + wide // 2, y + 20), fill=rgba("#8fe08a"))
    paste(image, Image.composite(inside, layer(96, 80), mask))
    solid(image, lambda d: d.polygon([(0, 36), (47, 1), (48, 1), (95, 36), (95, 39), (89, 39), (48, 9), (47, 9), (6, 39), (0, 39)], fill=255), ROCK)
    for x in (6, 22, 38, 54, 70, 86):
        solid(image, lambda d, x=x: d.rectangle((x, 36, x + 3, 79), fill=255), ROCK)
    draw = ImageDraw.Draw(image)
    for a, b in (((26, 21), (26, 38)), ((40, 12), (40, 38)), ((55, 12), (55, 38)), ((69, 21), (69, 38))):
        draw.line((*a, *b), fill=rgba(ROCK[1]))
    for y in (37, 56, 76):
        solid(image, lambda d, y=y: d.rectangle((4, y, 91, y + 3), fill=255), ROCK)
    for x, y in ((14, 45), (31, 30), (46, 24), (62, 32), (80, 47), (47, 50), (30, 63), (66, 66)):
        dots(image, [(x, y), (x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], GOLD[3])
        dots(image, [(x, y)], WHITE)
    return image


def honey():
    image = layer(16, 16)
    solid(image, lambda d: d.rounded_rectangle((2, 4, 13, 15), 3, fill=255), GOLD)
    solid(image, lambda d: d.rectangle((3, 1, 12, 5), fill=255), RED)
    solid(image, lambda d: d.rectangle((4, 8, 11, 12), fill=255), PALE, False)
    dots(image, [(6, 10), (7, 10), (8, 10), (9, 10)], PUMPKIN[1])
    return image


def mushroom_hat():
    image = layer(16, 16)
    solid(image, lambda d: d.pieslice((0, 1, 15, 19), 180, 360, fill=255), RED)
    solid(image, lambda d: d.rectangle((1, 10, 14, 13), fill=255), SACK)
    for x, y in ((4, 5), (9, 3), (11, 7), (7, 7)):
        dots(image, [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)], WHITE)
    return image


def purse():
    image = layer(16, 16)
    solid(image, lambda d: (d.ellipse((1, 5, 14, 15), fill=255), d.polygon([(4, 1), (11, 1), (9, 6), (6, 6)], fill=255)), WOOD)
    dots(image, [(x, 5) for x in range(5, 11)], RED[2])
    solid(image, lambda d: d.ellipse((5, 8, 10, 13), fill=255), GOLD)
    return image


# --- the glasshouse


def floor_tile(kind):
    """Warm tiles, four to a cell. Some are worn, and in one gap something green has come up."""
    image = Image.new("RGBA", (T, T), rgba(TILES[0]))
    draw = ImageDraw.Draw(image)
    for x, y in ((0, 0), (8, 0), (0, 8), (8, 8)):
        if kind and (x + y) // 8 == kind % 3:
            draw.rectangle((x, y, x + 7, y + 7), fill=rgba(TILES[2]))
        draw.line((x, y, x + 6, y), fill=rgba(TILES[3 if kind == 2 else 2]))
    for i in (7, 15):
        draw.line((0, i, 15, i), fill=rgba(TILES[1]))
        draw.line((i, 0, i, 15), fill=rgba(TILES[1]))
    if kind == 3:
        dots(image, [(7, 6), (6, 5), (8, 5), (7, 7), (9, 7)], LEAF[2])
        dots(image, [(6, 4), (9, 6)], LEAF[3])
    return image


def panes(width, height, mullions, rails, green):
    """Glass between iron bars, with what grows behind it as a soft shape."""
    image = Image.new("RGBA", (width, height), rgba(PANE[1]))
    draw = ImageDraw.Draw(image)
    for x, y, wide, high in green:
        draw.ellipse((x, y, x + wide, y + high), fill=rgba("#62b38a"))
        draw.ellipse((x + 2, y + 2, x + wide // 2, y + high // 2), fill=rgba("#86cc9c"))
    # The light falls in stripes from the upper left.
    for i in range(-height, width, 22):
        for wide in (0, 1, 2, 5):
            draw.line((i + wide + height, 0, i + wide, height), fill=rgba(PANE[2]))
    for x in mullions:
        draw.line((x, 0, x, height), fill=rgba(ROCK[2]))
        draw.line((x + 1, 0, x + 1, height), fill=rgba(ROCK[0]))
    for y in rails:
        draw.line((0, y, width, y), fill=rgba(ROCK[3]))
        draw.line((0, y + 1, width, y + 1), fill=rgba(ROCK[1]))
        draw.line((0, y + 2, width, y + 2), fill=rgba(ROCK[0]))
    return image


def north_wall(kind):
    """Two rows of glass on a foot of stone."""
    green = (((-6, 14, 18, 30),), ((4, 8, 16, 34),), ((8, 20, 20, 24), (-8, 24, 14, 20)))[kind]
    image = panes(16, 48, (0,), (0, 20), green)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 40, 15, 47), fill=rgba(STONE[1]))
    draw.line((0, 39, 15, 39), fill=rgba(ROCK[0]))
    draw.line((0, 40, 15, 40), fill=rgba(STONE[3]))
    draw.line((0, 47, 15, 47), fill=rgba(STONE[0]))
    dots(image, [(3 + 5 * kind, y) for y in range(41, 47)], STONE[0])
    return image


def glass_wall(mask):
    """From the front a pane between iron rails where it goes sideways, a narrow rail where it goes up."""
    image = layer(16, 16)
    left, right, up, down = (mask & side for side in (W, E, N, S))
    draw = ImageDraw.Draw(image)
    if up or down or not (left or right):
        top, bottom = 0 if up else 3, 15 if down else 14
        for x, colour in ((5, ROCK[0]), (6, ROCK[3]), (7, PANE[2]), (8, PANE[1]), (9, ROCK[1]), (10, ROCK[0])):
            draw.line((x, top, x, bottom), fill=rgba(colour))
    if left or right:
        a, b = 0 if left else 5, 15 if right else 10
        draw.rectangle((a, 0, b, 12), fill=rgba(PANE[1]))
        for i in (2, 3, 6):
            for y in range(0, 13):
                if a <= i + 11 - y <= b:
                    dots(image, [(i + 11 - y, y)], PANE[2])
        draw.rectangle((a, 11, b, 15), fill=rgba(STONE[1]))
        draw.line((a, 11, b, 11), fill=rgba(STONE[3]))
        draw.line((a, 15, b, 15), fill=rgba(STONE[0]))
        posts = [x for x, there in ((0, left), (15, right)) if not there]
        for x in posts or [7]:
            x = {0: 5, 15: 9}.get(x, x)
            draw.line((x, 0, x, 15), fill=rgba(ROCK[2]))
            draw.line((x + 1, 0, x + 1, 15), fill=rgba(ROCK[0]))
    return image


def pane_top():
    """The upper half of a wall, over whoever stands behind it, so one can look through."""
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 8, 15, 15), fill=(168, 226, 212, 120))
    for i in range(3):
        draw.line((4 + i, 15, 11 + i, 8), fill=(220, 251, 238, 170))
    for y, colour in ((5, ROCK[0]), (6, ROCK[3]), (7, ROCK[1])):
        draw.line((0, y, 15, y), fill=rgba(colour))
    return image


def pipe(mask):
    """Copper, on the floor. One steps over it."""
    image = layer(16, 16)
    left, right, up, down = (mask & side for side in (W, E, N, S))
    if up or down:
        top, bottom = 0 if up else 6, 15 if down else 9
        solid(image, lambda d: d.rectangle((6, top - 2, 9, bottom + 2), fill=255), COPPER, False)
    if left or right:
        a, b = 0 if left else 6, 15 if right else 9
        solid(image, lambda d: d.rectangle((a - 2, 6, b + 2, 9), fill=255), COPPER, False)
    if mask not in (N | S, W | E):
        solid(image, lambda d: d.rounded_rectangle((4, 4, 11, 11), 1, fill=255), COPPER)
    return image


def big_leaf(image, x, y, dx, dy, wide, shades):
    """One leaf from its stem at (x, y) to its tip, with a rib and cuts in the edge."""
    tip = (x + dx, y + dy)
    middle = (x + dx * 0.45, y + dy * 0.45)
    length = max(1, (dx * dx + dy * dy) ** 0.5)
    side = (-dy / length * wide, dx / length * wide)
    a, b = ((middle[0] + k * side[0], middle[1] + k * side[1]) for k in (1, -1))
    solid(image, lambda d: d.polygon([(x, y), a, tip, b], fill=255), shades)
    draw = ImageDraw.Draw(image)
    draw.line((x, y, x + dx * 0.8, y + dy * 0.8), fill=rgba(shades[1]))
    for part in (0.35, 0.6):
        at = (x + dx * part, y + dy * part)
        for k in (0.55, -0.55):
            end = (at[0] + k * side[0] + dx * 0.12, at[1] + k * side[1] + dy * 0.12)
            draw.line((*at, *end), fill=rgba(shades[1]))


def giant_plant(shades, in_pot=False):
    image = layer(48, 48)
    for dx, dy, wide in ((-20, -14, 8), (20, -14, 8), (-10, -28, 7), (11, -28, 7), (-21, 4, 7), (21, 4, 7), (0, -20, 8)):
        big_leaf(image, 24, 33, dx, dy, wide, shades)
    if in_pot:
        solid(image, lambda d: d.polygon([(16, 35), (31, 35), (29, 47), (18, 47)], fill=255), ROOF)
        solid(image, lambda d: d.rectangle((14, 33, 33, 37), fill=255), ROOF)
    else:
        solid(image, lambda d: d.polygon([(21, 32), (26, 32), (29, 47), (18, 47)], fill=255), LEAF)
    return image


def leaf_gate(is_open):
    """A plant as big as a door. With water it stands up, and thirsty it hangs into the way."""
    image = layer(16, 48)
    if is_open:
        for dx, dy, wide in ((-5, -26, 4), (5, -26, 4), (0, -30, 4)):
            big_leaf(image, 8, 32, dx, dy, wide, LIME)
        return image
    for x, y, dx, dy, wide in ((8, 4, -6, 38, 6), (8, 4, 6, 40, 6), (8, 2, 0, 44, 6), (8, 2, -5, 18, 5), (8, 2, 5, 20, 5)):
        big_leaf(image, x, y, dx, dy, wide, CABBAGE)
    return image


def lamp_gate(is_open=False):
    """Two wings of iron, and over each a lamp of its own."""
    image = layer(32, 32)
    for x in (0, 3, 26, 29) if is_open else (0, 4, 8, 12, 17, 21, 25, 29):
        solid(image, lambda d, x=x: d.rectangle((x, 9, x + 2, 31), fill=255), ROCK)
    for y in (9,) if is_open else (9, 18, 28):
        solid(image, lambda d, y=y: d.rectangle((0, y, 31, y + 2), fill=255), ROCK)
    solid(image, lambda d: d.rounded_rectangle((1, 0, 30, 9), 2, fill=255), STONE)
    return image


def bulb(is_lit):
    """Small enough for its place over the gate."""
    image = layer(16, 16)
    if is_lit:
        ImageDraw.Draw(image).ellipse((1, 0, 14, 10), fill=(255, 236, 130, 110))
    solid(image, lambda d: d.ellipse((4, 1, 11, 8), fill=255), GOLD if is_lit else SLATE)
    if is_lit:
        dots(image, [(6, 3), (7, 3), (6, 4)], WHITE)
    return image


def tulip_lamp(is_lit):
    """A lamp like a flower on an iron stem, with the switch at its foot."""
    image = layer(16, 32)
    if is_lit:
        halo = ImageDraw.Draw(image)
        halo.ellipse((0, 0, 15, 17), fill=(255, 236, 130, 110))
    solid(image, lambda d: d.rectangle((6, 14, 9, 29), fill=255), ROCK)
    solid(image, lambda d: d.rounded_rectangle((3, 26, 12, 31), 1, fill=255), ROCK)
    flower = [(3, 3), (5, 6), (7, 1), (8, 1), (10, 6), (12, 3), (12, 11), (9, 15), (6, 15), (3, 11)]
    solid(image, lambda d: d.polygon(flower, fill=255), GOLD if is_lit else SLATE)
    if is_lit:
        dots(image, [(6, 8), (7, 8), (6, 9), (7, 7)], WHITE)
    dots(image, [(5, 28), (6, 28)], GOLD[2] if is_lit else ROCK[0])
    return image


def wheel():
    """The wheel that sends the water left or right."""
    image = layer(32, 32)
    solid(image, lambda d: d.rectangle((13, 18, 18, 31), fill=255), COPPER)
    solid(image, lambda d: d.rounded_rectangle((8, 27, 23, 31), 1, fill=255), COPPER)
    ring = lambda d: (d.ellipse((3, 0, 28, 24), fill=255), d.ellipse((8, 5, 23, 19), fill=0))
    solid(image, lambda d: (d.rectangle((14, 3, 17, 21), fill=255), d.rectangle((6, 10, 25, 13), fill=255)), RED)
    solid(image, ring, RED)
    solid(image, lambda d: d.ellipse((12, 8, 19, 15), fill=255), GOLD)
    return image


def tank():
    """The big glass of the pump, with a golden valve. What glitters in it is a thing of its own."""
    image = layer(48, 48)
    solid(image, lambda d: d.rounded_rectangle((3, 4, 44, 46), 6, fill=255), ROCK)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((7, 8, 40, 34), 4, fill=rgba(PANE[2]))
    draw.rectangle((7, 14, 40, 34), fill=rgba("#5aa9d8"))
    draw.line((7, 14, 40, 14), fill=rgba("#a5e6f5"))
    for x in (18, 29):
        draw.line((x, 8, x, 34), fill=rgba(ROCK[1]))
    draw.line((10, 11, 10, 28), fill=rgba(WHITE))
    solid(image, lambda d: d.rounded_rectangle((8, 0, 39, 6), 2, fill=255), COPPER)
    solid(image, lambda d: d.ellipse((14, 28, 33, 47), fill=255), GOLD)
    solid(image, lambda d: d.ellipse((20, 34, 27, 41), fill=255), RED)
    for x, y in ((23, 30), (23, 44), (16, 37), (30, 37)):
        dots(image, [(x, y), (x + 1, y)], GOLD[0])
    return image


def glitter(width, points):
    """Stars of light, on water that is not quite water."""
    image = layer(width, 16)
    for i, (x, y) in enumerate(points):
        colour = ("#ffe98a", "#ffffff", "#f3b3cd", "#a5f6e5")[i % 4]
        dots(image, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], colour)
        dots(image, [(x, y)], WHITE)
    return image


def puddle(width):
    image = layer(width, 16)
    solid(image, lambda d: d.ellipse((1, 4, width - 2, 14), fill=255), GLOW)
    draw = ImageDraw.Draw(image)
    draw.line((5, 7, width // 2, 7), fill=rgba(GLOW[3]))
    points = [(5, 10), (11, 6), (10, 12)] if width == 16 else [(6, 10), (14, 6), (20, 11), (26, 8)]
    paste(image, glitter(width, points))
    return image


def seedling_table():
    image = layer(32, 16)
    for x in (2, 27):
        solid(image, lambda d, x=x: d.rectangle((x, 9, x + 2, 15), fill=255), WOOD)
    solid(image, lambda d: d.rectangle((0, 5, 31, 12), fill=255), WOOD)
    for i, shades in enumerate((LEAF, LIME, LEAF, CABBAGE)):
        x = 2 + i * 7
        solid(image, lambda d, x=x: d.rectangle((x, 5, x + 5, 9), fill=255), ROOF)
        dots(image, [(x + 2, 4), (x + 2, 3), (x + 1, 2), (x + 3, 1), (x + 3, 2)], shades[2])
        dots(image, [(x + 1, 1), (x + 4, 1)], shades[3])
    return image


def sown():
    """A little heap of earth: something waits in it for water."""
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((3, 8, 12, 14), fill=255), [SOIL[0], SOIL[1], SOIL[3], "#c98f66"])
    return image


def bloom(shades, kind):
    """What comes of a sprout that has water and light."""
    image = layer(16, 16)
    dots(image, [(7, y) for y in range(8, 15)], LEAF[1])
    dots(image, [(8, y) for y in range(8, 15)], LEAF[2])
    dots(image, [(3, 10), (4, 11), (5, 12), (6, 12), (12, 10), (11, 11), (10, 12), (9, 12)], LEAF[3])
    dots(image, [(3, 11), (4, 12), (5, 13), (6, 13), (12, 11), (11, 12), (10, 13), (9, 13)], LEAF[1])
    if kind == "tulip":
        solid(image, lambda d: d.polygon([(3, 1), (6, 3), (8, 0), (10, 3), (12, 1), (12, 7), (9, 9), (6, 9), (3, 7)], fill=255), shades)
    else:
        petals = ((5, 0, 10, 5), (2, 2, 7, 7), (8, 2, 13, 7), (3, 5, 8, 10), (7, 5, 12, 10))
        solid(image, lambda d: [d.ellipse(petal, fill=255) for petal in petals], shades)
        dots(image, [(7, 5), (8, 5), (7, 6), (8, 6)], GOLD[2] if shades is not GOLD else WOOD[1])
    return image


def pot(kind):
    image = layer(16, 16)
    if kind == 0:
        for x, y, colour in ((4, 3, 0), (11, 3, 2), (7, 1, 1)):
            draw = ImageDraw.Draw(image)
            draw.line((x, y + 2, 7, 9), fill=rgba(LEAF[1]))
            petals = (QUILT[2], GOLD[2], RED[2])[colour]
            dots(image, [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], petals)
            dots(image, [(x, y)], WHITE)
    if kind == 1:
        solid(image, lambda d: d.rounded_rectangle((5, 0, 10, 10), 2, fill=255), PINE)
        solid(image, lambda d: (d.rectangle((2, 3, 4, 7), fill=255), d.rectangle((11, 2, 13, 6), fill=255)), PINE)
        dots(image, [(7, 0), (8, 0)], QUILT[3])
    if kind == 2:
        solid(image, lambda d: (d.ellipse((1, 2, 8, 9), fill=255), d.ellipse((7, 0, 14, 9), fill=255)), LIME)
    solid(image, lambda d: d.polygon([(3, 9), (12, 9), (11, 15), (4, 15)], fill=255), ROOF if kind != 1 else CLOTH)
    solid(image, lambda d: d.rectangle((2, 8, 13, 10), fill=255), ROOF if kind != 1 else CLOTH)
    return image


def lemon_tree():
    image = layer(16, 32)
    solid(image, lambda d: d.rectangle((6, 12, 9, 24), fill=255), BARK)
    solid(image, lambda d: (d.ellipse((0, 0, 11, 13), fill=255), d.ellipse((4, 3, 15, 16), fill=255)), LEAF)
    for x, y in ((3, 7), (9, 5), (7, 11), (12, 10)):
        dots(image, [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)], GOLD[2])
        dots(image, [(x, y)], GOLD[3])
    solid(image, lambda d: d.polygon([(2, 23), (13, 23), (12, 31), (3, 31)], fill=255), ROOF)
    solid(image, lambda d: d.rectangle((1, 21, 14, 24), fill=255), ROOF)
    return image


def vine(kind):
    """Hangs from the roof, over everybody."""
    image = layer(16, 32)
    for x, long in ((3, 26), (9, 17), (13, 22)) if kind else ((2, 14), (7, 28), (12, 19)):
        for y in range(long):
            at = x + (1 if y // 4 % 2 else 0)
            dots(image, [(at, y)], LEAF[1])
            if y % 5 == 3:
                left = at - 2 if y % 2 else at + 1
                dots(image, [(left, y), (left + 1, y), (left, y + 1), (left + 1, y + 1)], LEAF[2])
                dots(image, [(left, y)], LEAF[3])
        if kind:
            dots(image, [(x, long), (x + 1, long), (x, long + 1)], QUILT[2])
    return image


def watering_can(shades):
    image = layer(16, 16)
    solid(image, lambda d: (d.arc((5, 0, 13, 10), 180, 360, fill=255, width=2), d.rectangle((12, 5, 14, 11), fill=255)), shades)
    solid(image, lambda d: d.polygon([(0, 3), (3, 3), (8, 10), (8, 13)], fill=255), shades)
    solid(image, lambda d: d.rounded_rectangle((5, 6, 13, 15), 1, fill=255), shades)
    solid(image, lambda d: d.rectangle((0, 2, 3, 4), fill=255), shades)
    return image


def king_door():
    """Too big for a kitchen, and far too golden."""
    image = layer(48, 48)
    solid(image, lambda d: (d.rectangle((2, 14, 45, 47), fill=255), d.pieslice((2, 0, 45, 30), 180, 360, fill=255)), STONE)
    solid(image, lambda d: (d.rectangle((7, 18, 40, 47), fill=255), d.pieslice((7, 5, 40, 32), 180, 360, fill=255)), VIOLET)
    draw = ImageDraw.Draw(image)
    draw.line((23, 6, 23, 47), fill=rgba(VIOLET[0]))
    draw.line((24, 6, 24, 47), fill=rgba(VIOLET[3]))
    for x in (11, 28):
        draw.rectangle((x, 32, x + 8, 43), outline=rgba(GOLD[1]))
    crown = [(15, 25), (14, 14), (19, 19), (23, 12), (24, 12), (28, 19), (33, 14), (32, 25)]
    solid(image, lambda d: d.polygon(crown, fill=255), GOLD)
    dots(image, [(19, 22), (28, 22)], RED[2])
    dots(image, [(23, 21), (24, 21), (23, 22), (24, 22)], CLOTH[2])
    for x in (20, 25):
        solid(image, lambda d, x=x: d.ellipse((x, 34, x + 3, 38), fill=255), GOLD)
    return image


def king_shadow():
    """As big as a lamp behind him makes him."""
    image = layer(32, 48)
    draw = ImageDraw.Draw(image)
    dim = (40, 40, 84, 120)
    draw.polygon([(6, 16), (5, 3), (10, 9), (15, 1), (16, 1), (21, 9), (26, 3), (25, 16)], fill=dim)
    draw.ellipse((4, 17, 27, 38), fill=dim)
    return image


def radish():
    image = layer(16, 16)
    solid(image, lambda d: d.ellipse((3, 6, 12, 14), fill=255), QUILT)
    dots(image, [(7, 15), (8, 15)], QUILT[3])
    for x, y in ((4, 1), (7, 0), (10, 1)):
        draw = ImageDraw.Draw(image)
        draw.line((x, y, 7, 7), fill=rgba(LEAF[1]), width=2)
        dots(image, [(x, y), (x, y + 1)], LEAF[3])
    return image


def crown_key():
    image = layer(16, 16)
    solid(image, lambda d: (d.rectangle((7, 6, 9, 15), fill=255), d.rectangle((9, 11, 12, 14), fill=255)), GOLD)
    solid(image, lambda d: d.polygon([(3, 7), (2, 1), (5, 3), (8, 0), (11, 3), (14, 1), (13, 7)], fill=255), GOLD)
    return image


def shiny_nail(glint=0):
    """A flat head, a straight shaft and a point. `glint`: how far a star of light on its head has opened."""
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(6, 5), (9, 5), (9, 11), (8, 15), (7, 15), (6, 11)], fill=255), STONE)
    dots(image, [(7, y) for y in range(7, 13)], STONE[3])
    solid(image, lambda d: d.rounded_rectangle((2, 2, 13, 6), 2, fill=255), STONE)
    dots(image, [(x, 3) for x in range(4, 11)] + [(3, 4), (4, 4)], STONE[3])
    if glint:
        dots(image, [(5 + i, 3) for i in range(-glint, glint + 1)] + [(5, 3 + i) for i in range(-glint, glint + 1)], WHITE)
    return image


def tiny_pot():
    """For somebody very small, with a crown painted on it."""
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(4, 9), (11, 9), (10, 15), (5, 15)], fill=255), CLOTH)
    solid(image, lambda d: d.rectangle((3, 7, 12, 9), fill=255), CLOTH)
    dots(image, [(6, 11), (8, 11), (9, 11), (6, 12), (7, 12), (8, 12), (9, 12), (7, 11)], GOLD[2])
    return image


def tiny_crown():
    image = layer(16, 16)
    solid(image, lambda d: d.polygon([(3, 12), (2, 4), (6, 8), (8, 3), (10, 8), (13, 4), (12, 12)], fill=255), GOLD)
    dots(image, [(5, 10), (10, 10)], RED[2])
    dots(image, [(7, 10), (8, 10)], CLOTH[2])
    return image


def asleep():
    """The letters over somebody who sleeps."""
    image = layer(16, 16)
    draw = ImageDraw.Draw(image)
    for x, y, size in ((2, 9, 4), (7, 5, 5), (11, 0, 4)):
        for dx, dy, colour in ((1, 1, DEEP), (0, 0, WHITE)):
            a, b = x + dx, y + dy
            draw.line([(a, b), (a + size - 1, b), (a, b + size - 1), (a + size - 1, b + size - 1)], fill=rgba(colour))
    return image


# --- the sheet


class Sheet:
    def __init__(self, id, name, columns, rows):
        self.id, self.name, self.columns, self.rows = id, name, columns, rows
        self.image = layer(columns * T, rows * T)
        self.sprites = [{"id": i, "col": i % columns, "row": i // columns} for i in range(columns * rows)]
        self.terrains = []
        self.pieces = []
        self.animations = []

    def put(self, col, row, image, name, tags, stops="", above=0, surface=None, **more):
        """Lay `image` at a cell. `above` rows of it are over the hero, `stops` are the others that block:
        "all", or "" for none. What is above never stops anybody."""
        paste(self.image, image, col * T, row * T)
        columns, rows = image.width // T, image.height // T
        for r in range(rows):
            for c in range(columns):
                if not image.crop((c * T, r * T, c * T + T, r * T + T)).getbbox():
                    continue
                sprite = self.sprites[(row + r) * self.columns + col + c]
                sprite["name"] = name
                sprite["tags"] = tags
                if stops and r >= above:
                    sprite["solid"] = True
                properties = ({"surface": surface} if surface else {}) | more
                if properties:
                    sprite["tileProperties"] = properties
        if columns * rows > 1:
            piece = {"col": col, "row": row, "columns": columns, "rows": rows}
            self.pieces.append(piece | ({"above": above} if above else {}))

    def ground(self, name, title, col, tags, spare, stops="", **properties):
        """A ground with all its 47 pieces, and more pictures of some so that a road is not the same at every step."""
        tiles = {}
        for i, mask in enumerate(MASKS):
            at = (col + i % 8, i // 8)
            tiles[str(mask)] = at[1] * self.columns + at[0]
            self.put(*at, ground(name, mask, i), title, tags, stops, **properties)
        members = []
        for seed, (at, mask) in enumerate(spare):
            self.put(*at, ground(name, mask, 100 + seed), title, tags, stops, **properties)
            members.append(at[1] * self.columns + at[0])
        layout = {"preset": "blob-47", "parts": {"block": {"col": col, "row": 0}}}
        self.terrains.append(
            {"id": name, "name": title, "tiles": tiles, "members": members, "overlay": True, "layout": layout}
        )


def garden():
    sheet = Sheet("garden", "Garden", 24, 16)
    up, down = 124, 199
    path_spare = [((4, 6), 255), ((5, 6), 255), ((6, 6), 255), ((7, 6), up), ((8, 6), up), ((9, 6), down)]
    path_spare += [((10, 6), down)]
    pond_spare = [((11, 6), 255), ((12, 6), 255), ((13, 6), 255)]
    sheet.ground("path", "Path", 0, ["terrain", "path"], path_spare, surface="dirt")
    water = {"stops": "all", "surface": "water", "swimmable": True}
    sheet.ground("pond", "Pond", 8, ["terrain", "water"], pond_spare, **water)
    sheet.ground("soil", "Tilled soil", 16, ["terrain", "dirt"], [], surface="dirt")
    for kind in range(4):
        sheet.put(kind, 6, grass(kind), "Grass", ["floor", "grass"], surface="grass")

    # An apple that hangs lowest on the tree, and what is left of it when it has fallen.
    for i, (name, image, tags) in enumerate(
        (
            ("Low apple", apple(6, 2), ["food", "fruit"]),
            ("Leaf without its apple", apple_stalk(), ["nature", "fruit"]),
            ("Apple in the grass", apple(5, 8), ["food", "fruit"]),
            ("Tuft of grass", tuft(), ["nature", "grass"]),
        )
    ):
        sheet.put(14 + i, 6, image, name, tags)
    trees = (("Tree", tree(LEAF)), ("Light tree", tree(LIME)), ("Fir", pine()), ("Apple tree", tree(LEAF, RED)))
    for i, (name, image) in enumerate(trees):
        tags = ["nature", "tree"] + (["fruit"] if name == "Apple tree" else [])
        sheet.put(i * 2, 7, image, name, tags, "all", above=2)
    sheet.put(8, 7, well(), "Well", ["prop", "well"], "all", above=2)
    sheet.put(10, 7, scarecrow(), "Scarecrow", ["prop", "scarecrow"], "all", above=1)
    sheet.put(12, 7, sunflower(), "Sunflower", ["nature", "flower"], "all", above=1)

    # The preset `path-16`: the number of a cell says which sides go on.
    tiles = {}
    for i in range(16):
        at = (16 + i % 4, 7 + i // 4)
        mask = sum(side for bit, side in enumerate((N, E, S, W)) if i >> bit & 1)
        tiles[str(mask)] = at[1] * sheet.columns + at[0]
        sheet.put(*at, fence(mask), "Fence", ["fence"], "all")
    layout = {"preset": "path-16", "parts": {"block": {"col": 16, "row": 7}}}
    sheet.terrains.append({"id": "fence", "name": "Fence", "tiles": tiles, "overlay": True, "layout": layout})

    small = [
        ("Sign", sign(), ["prop", "sign"], "all"),
        ("Chest", chest(False), ["prop", "chest"], "all"),
        ("Open chest", chest(True), ["prop", "chest"], "all"),
        ("Bush", bush(), ["nature", "bush"], "all"),
        ("Carrot", carrot(), ["nature", "food", "carrot"], "all"),
        ("Sprout", sprout(), ["nature", "sprout"], ""),
        ("Cabbage", cabbage(), ["nature", "food", "cabbage"], "all"),
        ("Pumpkin", pumpkin(), ["nature", "food", "pumpkin"], "all"),
        ("Wooden spoon", spoon(), ["prop", "kitchen"], ""),
        ("Cookie", cookie(), ["food"], ""),
        ("Empty hole", carrot_hole(), ["dirt", "hole"], "all"),
        ("Earth before a hole", carrot_hole(True), ["dirt", "hole"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(20 + i % 4, 7 + i // 4, image, name, tags, stops)

    sheet.put(0, 10, house(), "House", ["building", "house"], "all", above=1)
    for row in (4, 5):
        sprite = sheet.sprites[(10 + row) * sheet.columns + HOUSE_DOOR]
        sprite["name"], sprite["tags"] = "House door", ["building", "door"]
    sheet.put(6, 14, open_door(), "Open house door", ["building", "door"], "all")
    # One walks in through the lower half; the upper one is wall above the head.
    del sheet.sprites[15 * sheet.columns + 6]["solid"]
    return sheet


def kitchen():
    sheet = Sheet("kitchen", "Kitchen", 16, 9)
    sheet.ground("wall-top", "Top of a wall", 0, ["wall"], [], stops="all")
    for i, kind in enumerate(("plain", "flowers")):
        sheet.put(8 + i, 0, wall_face(kind), "Inner wall", ["wall"], "all")
    for kind in range(3):
        sheet.put(8 + kind, 2, planks(kind), "Wooden floor", ["floor", "planks"], surface="wood")
    sheet.put(11, 2, door_mat(), "Door mat", ["rug"], surface="wood")
    sheet.put(10, 0, window(), "Window", ["window"], "all")
    sheet.put(12, 0, shelf(), "Shelf with jars", ["shelf", "kitchen"], "all")
    sheet.put(14, 0, oven(), "Oven", ["fireplace", "kitchen"], "all")
    sheet.put(0, 6, oven(False), "Cold oven", ["fireplace", "kitchen"], "all")
    sheet.put(2, 6, oven_fire(), "Fire in the oven", ["fireplace", "kitchen"])
    sheet.put(8, 3, table(), "Table", ["table"], "all")
    sheet.put(10, 3, bed(), "Bed", ["cot"], "all")
    sheet.put(12, 3, rug(), "Rug", ["rug"], surface="wood")
    sheet.put(15, 3, plant(), "Potted plant", ["bush"], "all", above=1)
    small = [
        ("Chair", chair(), ["chair"], "all"),
        ("Mixing bowl", bowl(), ["bowl", "kitchen"], "all"),
        ("Bowl with dough", bowl(CAKE), ["bowl", "kitchen"], "all"),
        ("Feast cake", cake(), ["food"], ""),
        ("Sack of flour", flour(), ["sack", "food"], ""),
        ("Sugar", sugar(), ["food"], ""),
        ("Lantern", lantern(), ["lamp"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(8 + i, 5, image, name, tags, stops)
    return sheet


def village():
    sheet = Sheet("village", "Village", 32, 10)
    spare = [((0, 6), 255), ((1, 6), 255), ((2, 6), 255)]
    sheet.ground("cobbles", "Cobbles", 0, ["terrain", "path"], spare, surface="stone")
    for i, (name, image) in enumerate((("Bakery", bakery()), ("Inn", inn()), ("Town hall", town_hall()))):
        sheet.put(8 + i * 6, 0, image, name, ["building", "house"], "all", above=1)
        for row in (4, 5):
            sprite = sheet.sprites[row * sheet.columns + 8 + i * 6 + HOUSE_DOOR]
            sprite["name"], sprite["tags"] = f"{name} door", ["building", "door"]
        # One walks into all three, as into the house of the garden.
        del sheet.sprites[5 * sheet.columns + 8 + i * 6 + HOUSE_DOOR]["solid"]
    sheet.put(26, 0, gate(), "Gate", ["building", "gate"], "all", above=1)
    sheet.put(0, 7, gate(True), "Open gate", ["building", "gate"], "all", above=1)
    for row in (2, 9):
        # Whoever stands in the gate walks through it; while it is shut a thing keeps them out.
        del sheet.sprites[row * sheet.columns + (27 if row == 2 else 1)]["solid"]
    sheet.put(29, 0, fountain(), "Fountain", ["prop", "fountain"], "all", above=1)
    sheet.put(26, 3, stall(), "Market stall", ["prop", "stall"], "all", above=1)
    sheet.put(29, 3, lamp_post(), "Lamp post", ["prop", "lamp"], "all", above=1)
    sheet.put(30, 3, lamp_post(True), "Lit lamp post", ["prop", "lamp"], "all", above=1)
    sheet.put(29, 5, bench(), "Bench", ["prop", "bench"], "all")
    small = [
        ("Barrel", barrel(), ["prop", "barrel"], "all"),
        ("Barrel with leaves", barrel(True), ["prop", "barrel"], "all"),
        ("Crate of apples", crate(), ["prop", "crate"], "all"),
        ("Hay bale", hay_bale(), ["prop", "hay"], "all"),
        ("Flower tub", flower_tub(), ["prop", "flower"], "all"),
        ("Flower tub with a guest", flower_tub(True), ["prop", "flower"], "all"),
        ("Red garland", garland(0), ["prop", "garland"], ""),
        ("Blue garland", garland(1), ["prop", "garland"], ""),
        ("Candle", candle(), ["lamp"], ""),
        ("Soap bubbles", soap_bubbles(), ["prop", "toy"], ""),
        ("Broom", broom(), ["prop", "broom"], "all"),
        ("Crumbs", crumbs(0), ["food", "dirt"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(8 + i, 6, image, name, tags, stops)

    # What stands in the bakery and in the town hall.
    sheet.put(3, 7, big_clock(False), "Sleeping clock", ["prop", "clock"], "all", above=1)
    sheet.put(4, 7, big_clock(True), "Clock", ["prop", "clock"], "all", above=1)
    sheet.put(5, 7, slide(), "Bread slide", ["prop", "slide"], "all")
    sheet.put(7, 7, bread_shelf(), "Shelf with bread", ["shelf", "food"], "all")
    sheet.put(9, 7, counter(), "Counter", ["table"], "all")
    for i, kind in enumerate(("crown", "heart", "star")):
        sheet.put(20 + 2 * i, 6, bread_on_counter(kind), f"Bread like a {kind} on the counter", ["table", "food"])
    sheet.put(12, 7, book_stand(), "Book on a stand", ["prop", "book"], "all", above=1)
    small = [
        ("Spilled flour", spilled_flour(), ["prop", "flour"], ""),
        ("Apron", apron(), ["prop", "clothes"], ""),
        ("Clock key", clock_key(), ["prop", "key"], ""),
        ("Bread like a crown", bread("crown"), ["food"], ""),
        ("Bread like a heart", bread("heart"), ["food"], ""),
        ("Bread like a star", bread("star"), ["food"], ""),
        ("Cobweb", cobweb(), ["prop", "cobweb"], ""),
        ("White footprints", white_steps(), ["prop", "flour"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(13 + i, 7, image, name, tags, stops)

    # The evening: the light in the windows, to lay over the houses, and what the clock on the roof shows by then.
    for col, row, left, top, wide, high, front in (
        (21, 7, 16, 48, 64, 16, inn()),
        (25, 7, 0, 64, 32, 32, inn()),
        (27, 7, 16, 64, 48, 32, town_hall()),
        (13, 8, 16, 64, 48, 32, bakery()),
    ):
        sheet.put(col, row, lit(front, left, top, wide, high), "Light in a window", ["lamp", "window"])
    sheet.put(26, 6, crumbs(1), "Crumbs", ["food", "dirt"])
    for i, hour in enumerate((7, 9)):
        sheet.put(21 + 2 * i, 8, roof_clock(hour), f"Roof clock at {hour}", ["prop", "clock"])
    # What was thrown into the fountain: one and two coins for each of its three lower cells.
    for i, places in enumerate((((10, 2), (11, 1)), ((3, 2), (9, 4)), ((2, 1), (4, 3)))):
        for more in (1, 2):
            sheet.put(4 + 2 * i + more, 9, coins(places[:more]), "Coins in the water", ["coin", "water"])
    return sheet


def forest():
    sheet = Sheet("forest", "Forest", 32, 12)
    sheet.ground("moss", "Moss", 0, ["terrain", "grass"], [((0, 6), 255), ((1, 6), 255)], surface="grass")
    spare = [((2, 6), 255), ((3, 6), 255)]
    sheet.ground("trail", "Forest path", 8, ["terrain", "path"], spare, surface="dirt")
    spare = [((4, 6), 255), ((5, 6), 255), ((6, 6), 255)]
    # No "swimmable": it is too fast, so one needs the bridge.
    sheet.ground("stream", "Fast stream", 16, ["terrain", "water"], spare, "all", surface="water")
    for kind in range(4):
        sheet.put(7 + kind, 6, grass(kind, WOODS), "Forest grass", ["floor", "grass"], surface="grass")

    sheet.put(24, 0, glasshouse(), "Glasshouse", ["building", "house"], "all", above=1)
    trees = (("Old oak", old_tree(OAK)), ("Old tree", old_tree(FIR)), ("Hollow tree", old_tree(OAK, True)))
    for i, (name, image) in enumerate(trees):
        sheet.put(i * 3, 7, image, name, ["nature", "tree"], "all", above=3)
    sheet.put(9, 7, waterfall(), "Waterfall", ["nature", "water"], "all")
    sheet.put(14, 7, bridge(), "Bridge", ["bridge"], surface="wood", carries=True)
    sheet.put(14, 9, bridge_gap(), "Gap in the bridge", ["bridge"], "all")
    for number, name in enumerate(("First new plank", "Second new plank")):
        sheet.put(20 + 2 * number, 10, bridge_plank(number), name, ["bridge"], "all")
    sheet.put(16, 9, fallen_log(), "Fallen log", ["nature", "log"], "all")
    sheet.put(19, 7, boulder(), "Boulder", ["nature", "rock"], "all", above=1)
    sheet.put(21, 7, glass_gate(), "Barred gate", ["building", "gate"], "all", above=1)
    sheet.put(23, 7, glass_gate(True), "Open barred gate", ["building", "gate"], "all", above=1)
    sheet.put(9, 10, falling_water(48, 16), "Falling water", ["nature", "water"])
    small = [
        ("Stepping stone", stepping_stone(), ["nature", "rock"], "", {"surface": "stone", "carries": True}),
        ("Ledge", ledge(), ["floor", "rock"], "", {"surface": "stone"}),
        ("Rock", rock(), ["nature", "rock"], "all", {}),
        ("Toadstool", toadstool(RED), ["nature", "mushroom"], "all", {}),
        ("Glowing mushroom", toadstool(GLOW, WHITE, "#7be4dc"), ["nature", "mushroom", "lamp"], "all", {}),
        ("Small mushrooms", small_mushrooms(), ["nature", "mushroom"], "", {}),
        ("Fern", fern(), ["nature", "fern"], "", {}),
        ("Tree stump", stump(), ["nature", "stump"], "all", {}),
        ("Night flowers", night_flowers(), ["nature", "flower"], "", {}),
        ("Fireflies", fireflies(0), ["nature", "lamp"], "", {}),
        ("Fireflies", fireflies(1), ["nature", "lamp"], "", {}),
        ("Loose planks", loose_planks(), ["prop", "planks"], "", {}),
        ("Hedge", hedge(), ["nature", "hedge"], "all", {}),
        ("Jar of honey", honey(), ["food"], "", {}),
        ("Mushroom hat", mushroom_hat(), ["prop", "toy"], "", {}),
        ("Purse", purse(), ["prop", "coin"], "", {}),
        ("Hedge", hedge(True), ["nature", "hedge"], "all", {}),
        ("Reeds", reeds(0), ["nature", "grass"], "", {}),
        ("Reeds", reeds(1), ["nature", "grass"], "", {}),
    ]
    for i, (name, image, tags, stops, more) in enumerate(small):
        sheet.put(11 + i, 6, image, name, tags, stops, **more)
    return sheet


def glasshouse_inside():
    sheet = Sheet("glasshouse", "Glasshouse", 32, 10)
    spare = [((0, 6), 255), ((1, 6), 255), ((2, 6), 255)]
    sheet.ground("gravel", "Gravel", 0, ["terrain", "path"], spare, surface="dirt")
    sheet.ground("bed", "Plant bed", 8, ["terrain", "dirt"], [((3, 6), 255), ((4, 6), 255)], "all", surface="dirt")
    for kind in range(4):
        sheet.put(8 + kind, 6, floor_tile(kind), "Floor tiles", ["floor", "tiles"], surface="stone")
    for id, name, col, draw, stops in (("glass-wall", "Glass wall", 16, glass_wall, "all"), ("pipe", "Pipe", 20, pipe, "")):
        # The preset `path-16`, as for the fence of the garden.
        tiles = {}
        for i in range(16):
            at = (col + i % 4, i // 4)
            mask = sum(side for bit, side in enumerate((N, E, S, W)) if i >> bit & 1)
            tiles[str(mask)] = at[1] * sheet.columns + at[0]
            sheet.put(*at, draw(mask), name, ["wall" if stops else "pipe"], stops)
        layout = {"preset": "path-16", "parts": {"block": {"col": col, "row": 0}}}
        sheet.terrains.append({"id": id, "name": name, "tiles": tiles, "overlay": True, "layout": layout})
    # Once more, for the edge of a map: there a brush would lead the wall out of it.
    for i, mask in enumerate(sorted(sum(side for bit, side in enumerate((N, E, S, W)) if i >> bit & 1) for i in range(16))):
        sheet.put(8 + i, 8, glass_wall(mask), "Glass wall at the edge", ["wall"], "all")
    for kind in range(3):
        sheet.put(24 + kind, 0, north_wall(kind), "Wall of panes", ["wall", "window"], "all")
    sheet.put(27, 0, king_door(), "Golden door", ["building", "door"], "all")
    sheet.put(30, 0, king_shadow(), "Shadow with a crown", ["prop"])
    for i, (name, shades, in_pot) in enumerate(
        (("Giant plant", LEAF, False), ("Light giant plant", LIME, False), ("Giant plant in a pot", LEAF, True))
    ):
        sheet.put(16 + i * 3, 4, giant_plant(shades, in_pot), name, ["nature", "bush"], "all", above=2)
    sheet.put(25, 3, tank(), "Water tank", ["prop", "water"], "all", above=1)
    sheet.put(28, 3, wheel(), "Water wheel", ["prop", "valve"], "all", above=1)
    sheet.put(30, 3, lamp_gate(), "Iron gate", ["building", "gate"], "all", above=1)
    sheet.put(30, 5, lamp_gate(True), "Open iron gate", ["building", "gate"], "all", above=1)
    for i, is_open in enumerate((False, True)):
        name = "Leaf that stands up" if is_open else "Leaf that hangs down"
        sheet.put(28 + i, 5, leaf_gate(is_open), name, ["nature", "gate"])
        sheet.put(25 + i, 6, tulip_lamp(is_open), "Lit flower lamp" if is_open else "Flower lamp", ["prop", "lamp"], "all", above=1)
        sheet.put(i, 7, vine(i), "Hanging vine", ["nature", "vine"])
    sheet.put(2, 7, lemon_tree(), "Lemon tree", ["nature", "tree", "fruit"], "all", above=1)
    sheet.put(3, 7, seedling_table(), "Table with seedlings", ["table", "nature"], "all")
    sheet.put(5, 7, puddle(32), "Glittering puddle", ["water"])
    small = [
        ("Glittering puddle", puddle(16), ["water"], ""),
        ("Glitter", glitter(16, [(3, 5), (9, 10), (13, 3), (6, 13)]), ["water"], ""),
        ("Glitter", glitter(16, [(5, 3), (12, 7), (3, 11)]), ["water"], ""),
        ("Flower pot", pot(0), ["nature", "flower"], "all"),
        ("Cactus", pot(1), ["nature"], "all"),
        ("Pot of herbs", pot(2), ["nature"], "all"),
        ("Watering can", watering_can(CLOTH), ["prop", "tool"], ""),
        ("Red watering can", watering_can(RED), ["prop", "tool"], "all"),
        ("Lit bulb", bulb(True), ["lamp"], ""),
        ("Bulb", bulb(False), ["lamp"], ""),
        ("Upper half of a glass wall", pane_top(), ["wall"], ""),
        ("Radish", radish(), ["food"], ""),
        ("Key with a crown", crown_key(), ["prop", "key"], ""),
        ("Shiny nail", shiny_nail(), ["prop"], ""),
        ("Very small flower pot", tiny_pot(), ["prop"], "all"),
        ("Tiny crown", tiny_crown(), ["prop", "toy"], ""),
        ("Sleeping", asleep(), ["prop"], ""),
        ("Shiny nail", shiny_nail(1), ["prop"], ""),
        ("Shiny nail", shiny_nail(3), ["prop"], ""),
    ]
    for i, (name, image, tags, stops) in enumerate(small):
        sheet.put(i, 9, image, name, tags, stops)
    for i, (name, image) in enumerate(
        (
            ("Sown bed", sown()),
            ("Red tulip", bloom(RED, "tulip")),
            ("Yellow flower", bloom(GOLD, "round")),
            ("Violet flower", bloom(VIOLET, "round")),
        )
    ):
        sheet.put(7 + i, 7, image, name, ["nature", "flower"])
    # Seldom and short: a hint for whoever looks, and nothing that keeps moving.
    nail, opening, star = (9 * sheet.columns + i for i in (13, 17, 18))
    glint = [(nail, 3600), (opening, 90), (star, 160), (opening, 90)]
    sheet.animations.append(
        {
            "id": "nail-glints",
            "name": "The nail glints",
            "frames": [{"spriteId": sprite, "duration": ms} for sprite, ms in glint],
            "strategy": "loop",
        }
    )
    return sheet


def write(sheet, floor):
    data = {
        "version": "1.0.0",
        "id": sheet.id,
        "name": sheet.name,
        "kind": "tileset",
        "image": {"id": "main", "path": f"{sheet.id}.png", "type": "image"},
        "spriteWidth": T,
        "spriteHeight": T,
        "columns": sheet.columns,
        "rows": sheet.rows,
        "margin": 0,
        "spacing": 0,
        "sprites": sheet.sprites,
        "terrains": sheet.terrains,
        "pieces": sheet.pieces,
        **({"animations": sheet.animations} if sheet.animations else {}),
        "floorSpriteId": floor,
        "properties": {"author": "PixelRPG", "license": "CC0-1.0"},
    }
    sheet.image.save(os.path.join(FOLDER, f"{sheet.id}.png"), optimize=True)
    with open(os.path.join(FOLDER, f"{sheet.id}.json"), "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")


def main():
    os.makedirs(FOLDER, exist_ok=True)
    write(garden(), 6 * 24)
    write(kitchen(), 2 * 16 + 8)
    write(village(), 6 * 32)
    write(forest(), 6 * 32 + 7)
    write(glasshouse_inside(), 6 * 32 + 8)


if __name__ == "__main__":
    main()
