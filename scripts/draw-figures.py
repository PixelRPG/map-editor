#!/usr/bin/env python3
"""Draw the people and enemies a new game starts with, and write their sprite sets.

usage: scripts/draw-figures.py        (needs Pillow; writes into the games)

Our own drawings, CC0. The rows below ARE the pictures: change a letter, run it
again. One 16x16 cell per picture, three per direction (standing, left foot,
right foot), with the walking roles of the hero's sheet. The figures differ in
outline and in brightness, not in hue alone, so everybody can tell them apart.
"""
import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GAMES = ["blank-starter", "zelda-like", "harvest"]

# Round. Runs after the hero.
PLUM_LEAF = ["................", "........ggg.....", ".......glllg...."]
PLUM_BOTTOM = ["....ooooooooo..."]
PLUM = {
    "colours": {
        "o": (74, 32, 64),  # outline
        "p": (168, 82, 143),
        "h": (208, 134, 186),  # light from the top left
        "s": (134, 58, 112),  # shade
        "w": (255, 255, 255),
        "l": (122, 184, 58),  # leaf
        "g": (46, 84, 34),  # outline of the leaf
    },
    "down": [
        *PLUM_LEAF,
        ".....ogllgoo....",
        "...oohhggpppo...",
        "..ohhhpppppppo..",
        "..ohppppppppsso.",
        "..oppopppppopso.",
        "..oppwopppowpso.",
        "..oppwopppowpso.",
        "..opppopppopsso.",
        "..oppppooopssso.",
        "...opppppsssso..",
        "....oosssssoo...",
        *PLUM_BOTTOM,
    ],
    "up": [
        *PLUM_LEAF,
        ".....ogllgoo....",
        "...oohhggpppo...",
        "..ohhhpppppppo..",
        "..ohhpppppppsso.",
        "..ohppppppppsso.",
        "..opppppppppsso.",
        "..opppppppppsso.",
        "..opppppppppsso.",
        "..oppppppppssso.",
        "...opppppsssso..",
        "....oosssssoo...",
        *PLUM_BOTTOM,
    ],
    "left": [
        *PLUM_LEAF,
        ".....ogllgoo....",
        "...oohhggpppo...",
        "..ohhhpppppppo..",
        "..ohpppppppppso.",
        "..oooppooppppso.",
        "..oowppowppppso.",
        "..oowppowppppso.",
        "..opppppppppsso.",
        "..oooopppppssso.",
        "...opppppsssso..",
        "....oosssssoo...",
        *PLUM_BOTTOM,
    ],
    "feet": ["....oo.....oo...", "....oo..........", "...........oo..."],
}

# Tall. Guards a place.
CORN = {
    "colours": {
        "o": (88, 50, 22),
        "y": (250, 204, 52),
        "h": (255, 240, 150),
        "s": (222, 150, 32),
        "w": (255, 255, 255),
        "l": (122, 184, 58),  # husk
        "d": (78, 138, 50),  # its shade
        "g": (36, 70, 32),
    },
    "down": [
        "................",
        "......oooo......",
        ".....ohhyyo.....",
        "....ohhyysyo....",
        "....ohyyyyso....",
        "....oyysyyso....",
        "....oyyyyyso....",
        "....owoyyowo....",
        "....owoyyowo....",
        "....oyyyyyso....",
        "...goyyooysog...",
        "...glgyyysglg...",
        "...gllgyygldg...",
        "...glllgglldg...",
        "....gggggggg....",
    ],
    "up": [
        "................",
        "......oooo......",
        ".....ohhyyo.....",
        "....ohhyysyo....",
        "....ohyyyyso....",
        "....oyysyyso....",
        "....oyyggyso....",
        "....oygllgso....",
        "....oygllgso....",
        "....ogllldgo....",
        "...gogllldgog...",
        "...glgllldglg...",
        "...glgllldgdg...",
        "...gllglldgdg...",
        "....gggggggg....",
    ],
    "left": [
        "................",
        ".......oooo.....",
        "......ohyyyo....",
        ".....ohhyysso...",
        "....ohhyyyyso...",
        "....ohyyysyso...",
        "....oyyyyyyso...",
        "....oowyowyso...",
        "....oowyowyso...",
        "....oyyyyyysgg..",
        "....oooyyysglg..",
        "....oyyyysglldg.",
        "....gggysgllldg.",
        "....gllgglllddg.",
        ".....ggggggggg..",
    ],
    "feet": [".....oo..oo.....", ".....oo.........", ".........oo....."],
}

# Flat and wide. Walks its round.
BEETLE = {
    "colours": {
        "o": (24, 34, 78),
        "b": (52, 120, 220),
        "h": (136, 192, 252),
        "d": (34, 80, 164),
        "c": (250, 222, 176),  # face
        "w": (255, 255, 255),
    },
    "down": [
        "................",
        "................",
        "................",
        "................",
        "...o........o...",
        "....o......o....",
        "...oooooooooo...",
        ".oohhhboobbbboo.",
        "ohhbboooooobbbdo",
        "ohbboccccccobbdo",
        "obbocwoccowcobdo",
        "obbocwoccowcobdo",
        "oddocccoocccoddo",
        ".ooooccccccoooo.",
        "..oooooooooooo..",
    ],
    "up": [
        "................",
        "................",
        "................",
        "................",
        "...o........o...",
        "....oooooooo....",
        "...occcccccco...",
        ".oohhhboobbbboo.",
        "ohhbbbboobbbbbdo",
        "ohbbbbboobbbbbdo",
        "obbbbbboobbbbbdo",
        "obbbbbboobbbbddo",
        "oddbbbboobbbdddo",
        ".oodddboobdddoo.",
        "..oooooooooooo..",
    ],
    "left": [
        "................",
        "................",
        "................",
        "................",
        ".o..............",
        "..o.............",
        "..o...oooooo....",
        ".oooohhhbbbboo..",
        "occccohhbbbbbbo.",
        "occowcobbbbbbbdo",
        "occowcobbbbbbbdo",
        "occcccobbbbbbddo",
        "ooocccobbbbbdddo",
        ".ooooooddddddoo.",
        "..oooooooooooo..",
    ],
    "feet": ["..oo........oo..", "..oo............", "............oo.."],
}

# Broad, ribbed and with a smile. Not dangerous to anybody.
PUMPKIN_TOP = ["................", "........gg......", ".......glg......", "....oooggooo....", "..oohhphhpppoo.."]
PUMPKIN_BOTTOM = ["...oddddddddo...", "....oooooooo...."]
PUMPKIN = {
    "colours": {
        "o": (107, 42, 28),
        "p": (240, 138, 44),
        "h": (255, 190, 85),
        "d": (208, 96, 31),  # shade, and the ribs
        "w": (255, 255, 255),
        "l": (47, 125, 63),  # stalk
        "g": (29, 74, 53),
    },
    "down": [
        *PUMPKIN_TOP,
        ".ohhhdhhpppdpdo.",
        ".ohhdhhppppdpdo.",
        ".ohpdppppppdpdo.",
        ".ohpdowppwodpdo.",
        ".ohpdowppwodpdo.",
        ".oppdppppppdpdo.",
        ".oppdpoppopdddo.",
        "..oppdpoopdddo..",
        *PUMPKIN_BOTTOM,
    ],
    "up": [
        *PUMPKIN_TOP,
        ".ohhdhhhppppddo.",
        ".ohdhhhdppppddo.",
        ".ohdhppdpppdpdo.",
        ".ohdpppdpppdpdo.",
        ".ohdpppdpppdpdo.",
        ".opdpppdpppdpdo.",
        ".oppdppdppdpddo.",
        "..oppdpdpdpddo..",
        *PUMPKIN_BOTTOM,
    ],
    "left": [
        *PUMPKIN_TOP,
        ".ohhhhhppdppddo.",
        ".ohhhhpppdppddo.",
        ".ohpppppppdpddo.",
        ".oowpowpppdpddo.",
        ".oowpowpppdpddo.",
        ".opppppppddpddo.",
        ".ooopppppdppddo.",
        "..oppppppdpddo..",
        *PUMPKIN_BOTTOM,
    ],
    "feet": ["....oo....oo....", "....oo..........", "..........oo...."],
}

# The people: a drawing down to the shoulders, and under it the arms and legs of
# each step. A step has a row more, because it lifts the shoulders by one pixel.

# White above, dark below, and a stick. Walks her round.
GRANNY = {
    "colours": {
        "o": (62, 32, 52),
        "w": (250, 248, 250),  # hair
        "v": (200, 198, 216),  # its shade
        "f": (248, 208, 172),
        "c": (232, 150, 132),  # cheeks
        "s": (240, 196, 112),  # shawl
        "t": (206, 148, 74),  # its shade
        "r": (188, 52, 72),  # dress
        "d": (136, 32, 62),  # its shade
        "k": (150, 92, 48),  # stick
    },
    "down": [
        "................",
        "......oooo......",
        ".....owwvvo.....",
        "....oowwwwoo....",
        "...owwwwwwwvo...",
        "...owwffffwvo...",
        "...owfoffofvo...",
        "...owfoffofvo...",
        "...oocffffcoo...",
    ],
    "up": [
        "................",
        "......oooo......",
        ".....owwvvo.....",
        "....oowvvwoo....",
        "...owwwwwwwvo...",
        "...owwwwwwvvo...",
        "...owwwwwwvvo...",
        "...owwwwwvvvo...",
        "...oovvvvvvoo...",
    ],
    "left": [
        "................",
        "........oooo....",
        ".......owwvvo...",
        "....ooooowwoo...",
        "...owwwwwwwvo...",
        "...offfwwwwvo...",
        "...offoffwwvo...",
        "...offoffwvvo...",
        "...offffcvvoo...",
    ],
    "legs": {
        "down": [
            [
                "...ossffffsso...",
                "..ossssssssto.k.",
                "..orossssttorfk.",
                "..ofrrrssrrdo.k.",
                "..orrrrrrrddo.k.",
                "..orrrrrrrddo.k.",
                "...oooooooooo.k.",
            ],
            [
                "...ossffffsso.k.",
                "..ossssssssto.k.",
                "..orossssttorfk.",
                "..ofrrrssrrdo.k.",
                "..orrrrrrrddo.k.",
                "..orrrrrrrddo.k.",
                "...oooooooooo...",
                "....ooo.........",
            ],
            [
                "...ossffffsso...",
                "..ossssssssto...",
                "..orossssttor.k.",
                "..ofrrrssrrdofk.",
                "..orrrrrrrddo.k.",
                "..orrrrrrrddo.k.",
                "...oooooooooo.k.",
                ".........ooo..k.",
            ],
        ],
        "up": [
            [
                "...osssssstto...",
                ".k.osssssstto...",
                ".kfrosssstorro..",
                ".k.orrosstorro..",
                ".k.orrrrrrrddo..",
                ".k.orrrrrrrddo..",
                ".k.oooooooooo...",
            ],
            [
                ".k.osssssstto...",
                ".k.osssssstto...",
                ".kfrosssstorro..",
                ".k.orrosstorro..",
                ".k.orrrrrrrddo..",
                ".k.orrrrrrrddo..",
                "...oooooooooo...",
                "....ooo.........",
            ],
            [
                "...osssssstto...",
                "...osssssstto...",
                ".k.rosssstorro..",
                ".kforrosstorro..",
                ".k.orrrrrrrddo..",
                ".k.orrrrrrrddo..",
                ".k.oooooooooo...",
                ".k.......ooo....",
            ],
        ],
        "left": [
            [
                "....ossssstto...",
                ".k.ossssssstto..",
                ".kffrrrostttdo..",
                ".k..orrrorrddo..",
                ".k.orrrrrrrddo..",
                ".k.orrrrrrrddo..",
                ".k.oooooooooo...",
            ],
            [
                "k...ossssstto...",
                "k..ossssssstto..",
                "kfffrrrostttdo..",
                "k...orrrorrddo..",
                "k..orrrrrrrddo..",
                "k..orrrrrrrddo..",
                "k..oooooooooo...",
                "...ooo...oo.....",
            ],
            [
                "....ossssstto...",
                "..kossssssstto..",
                "..kfrrrostttdo..",
                "..k.orrrorrddo..",
                "..korrrrrrrddo..",
                "..korrrrrrrddo..",
                "..koooooooooo...",
                "..k...ooo.......",
            ],
        ],
    },
}

# Broad: a wide hat and a pack. Stands at a stall.
MERCHANT = {
    "colours": {
        "o": (42, 26, 34),
        "h": (250, 226, 160),  # straw
        "s": (214, 170, 92),  # its shade
        "f": (172, 110, 74),
        "k": (70, 42, 42),  # beard
        "w": (255, 255, 255),
        "c": (56, 146, 164),  # coat
        "d": (34, 102, 126),  # its shade
        "a": (244, 238, 220),  # apron
        "p": (186, 118, 62),  # pack
        "q": (136, 80, 44),  # its shade
    },
    "down": [
        "................",
        ".....oooooo.....",
        "....ohhhhhso....",
        "....occcccdo....",
        ".oooohhhhhsoooo.",
        "ohhhhhhhhhhhssso",
        ".oossssssssssoo.",
        "...okfoffofko...",
        "...okfoffofko...",
        "...okkffffkko...",
    ],
    "up": [
        "................",
        ".....oooooo.....",
        "....ohhhhhso....",
        "....occcccdo....",
        ".oooohhhhhsoooo.",
        "ohhhhhhhhhhhssso",
        ".oossssssssssoo.",
        "...okkkkkkkko...",
        "..oooooooooooo..",
        "..oppppppppqqo..",
    ],
    "left": [
        "................",
        ".....oooooo.....",
        "....ohhhhhso....",
        "....occcccdo....",
        ".oooohhhhhsooo..",
        "ohhhhhhhhhhssso.",
        ".oosssssssssooo.",
        "..offoffkkoppqo.",
        "..offoffkkopppqo",
        "..offfffkkopppqo",
    ],
    "legs": {
        "down": [
            [
                "..ookkkffkkkoo..",
                ".occdokkkkodcdo.",
                ".occaaaaaaaadco.",
                ".offaaaaaaaadffo",
                "..oodaaaaaadoo..",
                "....ooo..ooo....",
            ],
            [
                "..ookkkffkkkoo..",
                ".occdokkkkodcdo.",
                ".occaaaaaaaaffo.",
                ".occaaaaaaaadoo.",
                ".offdaaaaaado...",
                "..ooqqo..oqqo...",
                "....ooo.........",
            ],
            [
                "..ookkkffkkkoo..",
                ".occdokkkkodcdo.",
                ".offaaaaaaaadco.",
                "..ocaaaaaaaadco.",
                "...odaaaaaadffo.",
                "...oqqo..oqqoo..",
                ".........ooo....",
            ],
        ],
        "up": [
            [
                "..oppppppppqqo..",
                ".ooqqqqqqqqqqoo.",
                ".ocppppooppqqdo.",
                ".ofppppppppqqfo.",
                "..oooooooooooo..",
                "....ooo..ooo....",
            ],
            [
                "..oppppppppqqo..",
                ".ooqqqqqqqqqqoo.",
                ".ocppppooppqqfo.",
                ".ocppppppppqqoo.",
                ".ofoooooooooo...",
                "..o.oqqooqqo....",
                "....ooo.........",
            ],
            [
                "..oppppppppqqo..",
                ".ooqqqqqqqqqqoo.",
                ".ofppppooppqqdo.",
                ".ooppppppppqqdo.",
                "...oooooooooofo.",
                "....oqqooqqo.o..",
                ".........ooo....",
            ],
        ],
        "left": [
            [
                "...offkkccopppqo",
                "...occcccoqqqqqo",
                "...oaaccdoppppqo",
                "...oaaffdooqqqo.",
                "...oaaaaddooooo.",
                "....ooo.ooo.....",
            ],
            [
                "...offkkccopppqo",
                "...occcccoqqqqqo",
                "...oaccddoppppqo",
                "..offcddcooqqqo.",
                "...ooaaaddooooo.",
                "...oqqooqqo.....",
                "..ooo....ooo....",
            ],
            [
                "...offkkccopppqo",
                "...occcccoqqqqqo",
                "...oaaaccdopppqo",
                "...oaaacffoqqqo.",
                "...oaaaaddooooo.",
                "....oqqqqo......",
                ".....oooo.......",
            ],
        ],
    },
}

# Small, two tufts of dark hair over a bright shirt. Runs about.
CHILD = {
    "colours": {
        "o": (50, 26, 40),
        "h": (118, 68, 60),  # hair
        "l": (172, 110, 84),  # light on it
        "f": (216, 152, 104),
        "c": (190, 84, 78),  # mouth
        "y": (255, 204, 64),  # shirt
        "z": (232, 146, 40),  # its shade
        "p": (84, 126, 200),  # trousers
    },
    "down": [
        "................",
        "................",
        "................",
        "..ooo......ooo..",
        ".olhho.oo.olhho.",
        ".ohhhoohhoohhho.",
        "..ooohllhhhooo..",
        "...ohhhhhhhho...",
        "...ohffffffho...",
        "...offoffoffo...",
        "...offoffoffo...",
    ],
    "up": [
        "................",
        "................",
        "................",
        "..ooo......ooo..",
        ".olhho.oo.olhho.",
        ".ohhhoohhoohhho.",
        "..ooohlhhhhooo..",
        "...ohlhhhhhho...",
        "...ohhhhhhhho...",
        "...ohhhhhhhho...",
        "...ohhhhhhhho...",
    ],
    "left": [
        "................",
        "................",
        "................",
        ".........oooo...",
        "....oooo.olhho..",
        "...ohllhoohhhho.",
        "..ohlhhhhohhhho.",
        "..ohhhhhhhoooo..",
        "..offfhhhhhho...",
        "..offoffhhhho...",
        "..offoffhhhho...",
    ],
    "legs": {
        "down": [
            [
                "....offccffo....",
                "...oyyyyyyyzo...",
                "..ofoyyyyyzofo..",
                "...oopppppppoo..",
                "....ooo..ooo....",
            ],
            [
                "....offccffo....",
                "...oyyyyyyyzfo..",
                "...oyyyyyyzoo...",
                "..ofopppppo.....",
                "...oppo.oppo....",
                "....ooo.........",
            ],
            [
                "....offccffo....",
                "..ofyyyyyyyzo...",
                "...ooyyyyyyzo...",
                ".....opppppofo..",
                "....oppo.oppo...",
                ".........ooo....",
            ],
        ],
        "up": [
            [
                "....oohhhhoo....",
                "...oyyyyyyyzo...",
                "..ofoyyyyyzofo..",
                "...ooppppppoo...",
                "....ooo..ooo....",
            ],
            [
                "....oohhhhoo....",
                "...oyyyyyyyzfo..",
                "...oyyyyyyzoo...",
                "..ofoppppppo....",
                "...ooppo.oppo...",
                "....ooo.........",
            ],
            [
                "....oohhhhoo....",
                "..ofyyyyyyyzo...",
                "...ooyyyyyyzo...",
                "....oppppppofo..",
                "...oppo.oppoo...",
                ".........ooo....",
            ],
        ],
        "left": [
            [
                "...ocfffffoo....",
                "....oyyyyzo.....",
                "....oyyffzo.....",
                "....oppppo......",
                "....ooooo.......",
            ],
            [
                "...ocfffffoo....",
                "....oyyyyzo.....",
                "...ffyyyyzof....",
                "....oppppppo....",
                "...oppo..oppo...",
                "...ooo....ooo...",
            ],
            [
                "...ocfffffoo....",
                "....oyyyyzo.....",
                "....oyffyzo.....",
                "....oppppo......",
                ".....oppo.......",
                "....oooo........",
            ],
        ],
    },
}

FIGURES = {
    "plum": ("Plum", PLUM),
    "corn": ("Corn", CORN),
    "beetle": ("Beetle", BEETLE),
    # An id of its own kind: somebody's own sheet may well be called "merchant".
    "people-merchant": ("Merchant", MERCHANT),
    "people-granny": ("Granny", GRANNY),
    "people-child": ("Child", CHILD),
}
# Those of one game only; a new game begins without them.
FIGURES_OF = {"harvest": {"pumpkin": ("Pumpkin", PUMPKIN)}}


def cell(figure, direction, step):
    # A step lifts the body by one pixel: without it the feet seem to slide.
    body = figure[direction][1 if step else 0 :]
    legs = figure["legs"][direction][step] if "legs" in figure else [figure["feet"][step]] * (16 - len(body))
    lines = body + legs
    assert [len(line) for line in lines] == [16] * 16, (direction, step, [line for line in lines if len(line) != 16])
    colours = {letter: (*rgb, 255) for letter, rgb in figure["colours"].items()} | {".": (0, 0, 0, 0)}
    image = Image.new("RGBA", (16, 16))
    image.putdata([colours[letter] for line in lines for letter in line])
    return image


def mirrored(image):
    return image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def draw(set_id, name, figure):
    directions = {way: [cell(figure, way, step) for step in range(3)] for way in ("up", "down", "left")}
    directions["right"] = [mirrored(image) for image in directions["left"]]
    sheet = Image.new("RGBA", (16 * 12, 16))
    animations = []
    # The order of the hero's sheet.
    for row, (way, cells) in enumerate(directions.items()):
        first = row * 3
        for i, image in enumerate(cells):
            sheet.paste(image, ((first + i) * 16, 0))
        for role, ids in ((f"idle-{way}", [0]), (f"walk-{way}", [1, 0, 2, 0])):
            animations.append({"id": role, "frames": [{"spriteId": first + i, "duration": 200} for i in ids]})
    data = {
        "version": "1.0.0",
        "id": set_id,
        "name": name,
        "kind": "character",
        "image": {"id": "main", "path": f"{set_id}.png", "type": "image"},
        "spriteWidth": 16,
        "spriteHeight": 16,
        "columns": 12,
        "rows": 1,
        "margin": 0,
        "spacing": 0,
        "sprites": [{"id": i, "col": i, "row": 0} for i in range(12)],
        "characterAnimations": animations,
        "properties": {"author": "PixelRPG", "license": "CC0-1.0"},
    }
    return sheet, data


def main():
    for game in GAMES:
        folder = os.path.join(ROOT, "games", game, "spritesets")
        for set_id, (name, figure) in (FIGURES | FIGURES_OF.get(game, {})).items():
            sheet, data = draw(set_id, name, figure)
            sheet.save(os.path.join(folder, f"{set_id}.png"), optimize=True)
            with open(os.path.join(folder, f"{set_id}.json"), "w") as f:
                json.dump(data, f, indent=2)
                f.write("\n")


if __name__ == "__main__":
    main()
