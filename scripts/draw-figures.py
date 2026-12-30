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
GAMES = ["blank-starter", "harvest"]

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

# As long as he is, and a bit crooked. The lowest comes first; from the front and from behind one sees the ends.
PLANKS = {
    "left": [(1, 15, "lllmllllmlll"), (3, 16, "llmlllllllml"), (2, 14, "lllllmllll")],
    "down": [(3, 13, "lllmmlll"), (4, 14, "llllmmll"), (2, 12, "llmmllll")],
    "up": [(3, 13, "llmmllll"), (2, 12, "lllllmml"), (4, 14, "lmmlllll")],
}

# Where they are in the drawing; from behind the planks are nearer than they.
FEELERS = {
    "left": [(x, y) for y in (4, 5, 6) for x in (1, 2)],
    "down": [(x, y) for y in (4, 5) for x in (3, 4, 11, 12)],
    "up": [],
}


def carrying(figure, count):
    """The beetle with planks on his back. His feelers stay in front of them."""
    loaded = figure | {"colours": figure["colours"] | {"k": (74, 42, 38), "m": (184, 116, 68), "l": (223, 164, 99)}}
    for way, planks in PLANKS.items():
        rows = [list(row) for row in figure[way]]
        feelers = [(x, y) for x, y in FEELERS[way] if rows[y][x] == "o"]
        for i, (x0, x1, grain) in enumerate(planks[:count]):
            y = 6 - 2 * i
            for x in range(x0, x1):
                rows[y + 1][x] = "k"
                rows[y - 1][x] = "k"
                rows[y][x] = "k" if x in (x0, x1 - 1) else grain[x - x0 - 1]
        for x, y in feelers:
            rows[y][x] = "o"
        loaded[way] = ["".join(row) for row in rows]
    return loaded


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

# A top hat and a white moustache. Has a square to look after.
MAYOR = {
    "colours": {
        "o": (34, 26, 62),
        "h": (72, 74, 140),  # hat
        "l": (116, 122, 196),  # light on it
        "r": (204, 54, 76),  # its band
        "f": (246, 204, 168),
        "w": (255, 255, 255),  # hair and moustache
        "s": (200, 200, 220),  # its shade
        "c": (142, 72, 142),  # coat
        "d": (100, 46, 108),  # its shade
        "v": (250, 232, 196),  # waistcoat
        "g": (248, 200, 50),  # chain
    },
    "down": [
        "....oooooooo....",
        "....ollhhhho....",
        "....olhhhhho....",
        "....orrrrrro....",
        "..oooooooooooo..",
        "..ollhhhhhhhho..",
        "...ooffffffoo...",
        "...offoffoffo...",
        "...offoffoffo...",
        "...owwwwwwwso...",
        "..oowwoffowsoo..",
        ".occgvvvvvvgcdo.",
        ".occcggvvggcddo.",
        ".offovvggvvoffo.",
        "..ooovvvvvvooo..",
    ],
    "up": [
        "....oooooooo....",
        "....ollhhhho....",
        "....olhhhhho....",
        "....orrrrrro....",
        "..oooooooooooo..",
        "..ollhhhhhhhho..",
        "...oowwwwwwoo...",
        "...owwwwwwwso...",
        "...owwwwwwsso...",
        "...oosssssooo...",
        "..ooccccccccoo..",
        ".occcccccccccdo.",
        ".occcccoccccddo.",
        ".offccccocccffo.",
        "..oocccdodccoo..",
    ],
    "left": [
        "....oooooooo....",
        "....ollhhhho....",
        "....olhhhhho....",
        "....orrrrrro....",
        "..oooooooooooo..",
        "..ollhhhhhhhho..",
        "...offfffwwoo...",
        "...offoffwwso...",
        "..offfoffwwso...",
        "..owwwwwfwso....",
        "..owwwwoffoo....",
        "..oovgcccccdo...",
        ".ovvvgccccccdo..",
        ".ovvvvgcffccdo..",
        "..ovvvvcffcdo...",
    ],
    "feet": ["....ooo..ooo....", "....ooo.........", ".........ooo...."],
}

# Bald and as broad as a door, with a red beard. Keeps the inn.
INNKEEPER = {
    "colours": {
        "o": (66, 26, 24),
        "f": (244, 190, 150),
        "e": (216, 148, 112),  # its shade
        "b": (206, 92, 44),  # beard
        "n": (160, 60, 34),  # its shade
        "g": (72, 158, 92),  # shirt
        "k": (44, 112, 74),  # its shade
        "a": (250, 244, 226),  # apron
        "s": (214, 200, 178),  # its shade
    },
    "down": [
        "................",
        ".....oooooo.....",
        "....offfffeo....",
        "...offfffffeo...",
        "...offoffoffo...",
        "...offoffoffo...",
        "..obffffffffbo..",
        ".oobbbbffbbbnoo.",
        "oggobbboobbnogko",
        "ogggobbbbbnoggko",
        "oggoaobbbnosoggo",
        "oggoaaooooasogko",
        "offoaaaaaaasoffo",
        ".oooaaaaaassooo.",
        "...oaaaaaasso...",
    ],
    "up": [
        "................",
        ".....oooooo.....",
        "....offfffeo....",
        "...offfffffeo...",
        "...offfffffeo...",
        "...offffffeeo...",
        "..obfffffeeebo..",
        ".oobbbeeeebbnoo.",
        "ogggooooooooggko",
        "ogggggsggsggggko",
        "oggogggssgggoggo",
        "oggoggsggskgogko",
        "offosssssssskffo",
        ".oooggggggkkooo.",
        "...oggggggkko...",
    ],
    "left": [
        "................",
        ".....oooooo.....",
        "....offfffeo....",
        "...offfffffeo...",
        "...offoffffeo...",
        "..offfoffffeo...",
        "..offfffbffeo...",
        "..obbbbbbbeoo...",
        "..obbbbbbnoggo..",
        "..oobbbbnogggko.",
        "..oaobbnoggggko.",
        ".oaaaoooggggkko.",
        ".oaaaaasofffoko.",
        ".oaaaaasofffoo..",
        "..oaaaaaoooso...",
    ],
    "feet": ["....ooo..ooo....", "....ooo.........", ".........ooo...."],
}

# Small, a cap with a long feather, the flute always at the mouth.
FLUTE_BOY = {
    "colours": {
        "o": (32, 44, 34),
        "g": (96, 178, 82),  # cap and tunic
        "l": (160, 218, 116),
        "d": (58, 126, 66),
        "r": (232, 70, 66),  # feather
        "h": (244, 204, 92),  # hair
        "f": (248, 208, 172),
        "w": (255, 236, 176),  # flute
        "t": (198, 130, 60),  # its shade, and the belt
        "p": (120, 76, 60),  # trousers
    },
    "down": [
        "................",
        "............oo..",
        "...........oro..",
        "....oooooooorro.",
        "...olllggggoro..",
        "..ollgggggggro..",
        ".oggggggggggddo.",
        "..oohhhhhhhhoo..",
        "...ohffffffho...",
        "...offoffoffo...",
        "...offoffoffo...",
        "oooooffffffo....",
        "owwwwwwtffoo....",
        ".ooofftggggdo...",
        "...otttttttto...",
    ],
    "up": [
        "................",
        "..oo............",
        "..oro...........",
        ".orrooooooooo...",
        "..orollgggggdo..",
        "..orlggggggggdo.",
        ".oggggggggggddo.",
        "..oohhhhhhhhoo..",
        "...ohhhhhhhho...",
        "...ohhhhhhhho...",
        "...ohhhhhhhho...",
        "....oohhhhoo....",
        "...ogggggggdo...",
        "..ofoggggggdofo.",
        "...otttttttto...",
    ],
    "left": [
        "................",
        "............ooo.",
        "...........orro.",
        ".....ooooooorro.",
        "....ollggggoro..",
        "..oolggggggdro..",
        ".oggggggggggdo..",
        "..ooohhhhhhho...",
        "...offhhhhhho...",
        "...offoffhhho...",
        "...offoffhhho...",
        "...offfffhoo....",
        "..owwoggggdo....",
        ".owtofffggdo....",
        "owtoootttto.....",
    ],
    "feet": ["....ooo.ooo.....", "....ooo.........", "........ooo....."],
}

# Thin, with a tuft like a feather duster. Sings, and hides better than anybody.
CARROT = {
    "colours": {
        "o": (120, 48, 24),
        "p": (242, 134, 40),
        "h": (255, 190, 96),
        "s": (206, 92, 30),
        "w": (255, 255, 255),
        "l": (132, 208, 86),  # greens
        "d": (72, 152, 66),  # their shade
        "g": (30, 82, 50),  # their outline
    },
    "down": [
        "...gg..gg..gg...",
        "..glgggllggdlg..",
        "...gllgllgldg...",
        "....glllldddg...",
        ".....gglldgg....",
        "....oohhpooo....",
        "...ohhpppppso...",
        "...ohpppppsso...",
        "...oppoppposo...",
        "...opwoppwoso...",
        "...oppppppsso...",
        "....oppoopso....",
        "....oppppsso....",
        ".....oppsso.....",
        "......oooo......",
    ],
    "up": [
        "...gg..gg..gg...",
        "..glgggllggdlg..",
        "...gllgllgldg...",
        "....glllldddg...",
        ".....gglldgg....",
        "....oohhpooo....",
        "...ohhpppppso...",
        "...ohpppppsso...",
        "...oppppppsso...",
        "...oosspppsso...",
        "...oppppppsso...",
        "....oppposso....",
        "....oppppsso....",
        ".....oppsso.....",
        "......oooo......",
    ],
    "left": [
        "....gg..gg..gg..",
        "...glgggllggdlg.",
        "....gllgllgldg..",
        "....glllldddg...",
        ".....gglldgg....",
        "....oohhpooo....",
        "...ohhpppppso...",
        "...ohpppppsso...",
        "...oopppopsso...",
        "...owoppwopso...",
        "...oppppppsso...",
        "....ooppppso....",
        "....oppppsso....",
        ".....oppsso.....",
        "......oooo......",
    ],
    "feet": [".....oo..oo.....", ".....oo.........", ".........oo....."],
}

# Two ears, two eyes like lamps: nobody else in the forest is that shape.
OWL_FEET = ["....gg....gg....", "....gg..........", "..........gg...."]
OWL = {
    "colours": {
        "o": (58, 36, 44),
        "b": (158, 108, 74),
        "d": (116, 74, 58),  # shade and wings
        "l": (240, 216, 172),  # breast
        "s": (198, 156, 112),  # its feathers
        "w": (255, 240, 168),  # eyes
        "g": (244, 160, 44),  # beak and feet
    },
    "down": [
        "................",
        "..o..........o..",
        "..oo........oo..",
        "..oboooooooobo..",
        "..obbbbbbbbbbo..",
        "..obwwwbbwwwbo..",
        "..owwowbbwowwo..",
        "..owwowggwowwo..",
        "..obwwwggwwwbo..",
        ".oobbbbbbbbbboo.",
        ".obdbllllllbdbo.",
        ".obdblsllslbdbo.",
        ".obddlsllslddbo.",
        "..oddllllllddo..",
        "...oooooooooo...",
    ],
    "up": [
        "................",
        "..o..........o..",
        "..oo........oo..",
        "..oboooooooobo..",
        "..obbbbbbbbbbo..",
        "..obbbbbbbbbbo..",
        "..obbdbbbbdbbo..",
        "..obbbbddbbbbo..",
        "..obbbbbbbbbdo..",
        ".oobdbbbbbbdboo.",
        ".obddbbddbbddbo.",
        ".obddbbbbbbddbo.",
        ".obddbdbbdbddbo.",
        "..oddbbbbbbddo..",
        "...oooooooooo...",
    ],
    "left": [
        "................",
        "...o......o.....",
        "...oo....oo.....",
        "...oboooobo.....",
        "..obbbbbbbbo....",
        "..obwwwbbbbo....",
        ".ggwowwbbbbo....",
        ".ggwowwbbbbo....",
        "..obwwwbbbdo....",
        "..olbbbbbbbboo..",
        "..olllbbddbbbdo.",
        "..olsllbdddbbdo.",
        "..ollsllbdddddo.",
        "...olllllbddoo..",
        "....oooooooo....",
    ],
    "feet": OWL_FEET,
}

# A cap with dots and a face on the stem. Polite, not poisonous.
MUSHROOM_CAP = [
    "................",
    ".....oooooo.....",
    "...oorrwwrroo...",
    "..orwwrrrrrrro..",
    ".orrwwrrrwwrrro.",
    ".orrrrrrrwwrrdo.",
    ".orwrrrrrrrrddo.",
    "..oddddddddddo..",
    "...oossssssoo...",
]
MUSHROOM = {
    "colours": {
        "o": (84, 24, 48),
        "r": (226, 78, 84),
        "d": (174, 46, 70),
        "w": (255, 255, 255),
        "s": (212, 180, 148),  # under the cap
        "c": (252, 236, 206),
        "p": (246, 160, 160),
    },
    "down": [
        *MUSHROOM_CAP,
        "....occcccco....",
        "....ococcoco....",
        "....ococcoco....",
        "....opccccpo....",
        "....occoocso....",
        ".....oooooo.....",
    ],
    "up": [
        *MUSHROOM_CAP,
        "....occcccco....",
        "....occcccso....",
        "....occcccso....",
        "....occcccso....",
        "....occccsso....",
        ".....oooooo.....",
    ],
    "left": [
        *MUSHROOM_CAP,
        "....occcccco....",
        "....ocococso....",
        "....ocococso....",
        "....opccpcso....",
        "....oocccsso....",
        ".....oooooo.....",
    ],
    "feet": [".....oo..oo.....", ".....oo.........", ".........oo....."],
}

# The guards of the glasshouse: grumpy with brows, and awake without them.
def awake(figure, faces):
    """The same figure with other rows for its face, by direction and row."""
    rows = {way: [faces.get(way, {}).get(i, row) for i, row in enumerate(figure[way])] for way in ("down", "left")}
    return figure | rows


CHILLI = {
    "colours": {
        "o": (92, 20, 40),
        "r": (226, 58, 58),
        "h": (255, 142, 112),
        "d": (178, 36, 58),
        "w": (255, 255, 255),
        "b": (62, 16, 34),  # brows, eyes and mouth
        "g": (30, 82, 50),  # cap
        "l": (110, 188, 78),
    },
    "down": [
        "........gg......",
        ".......glg......",
        ".......glg......",
        "....ggggllggg...",
        "...gllllllllg...",
        "...oggrggrggo...",
        "...obbhrrrbbo...",
        "...ohbbrrbbdo...",
        "...orwbrrbwdo...",
        "...orwbrrbwdo...",
        "....orrrrrdo....",
        "....orbbbbdo....",
        "....obrrddo.....",
        ".....orrddo.....",
        "......ooooo.....",
    ],
    "up": [
        "........gg......",
        ".......glg......",
        ".......glg......",
        "....ggggllggg...",
        "...gllllllllg...",
        "...oggrggrggo...",
        "...ohhrrrrrdo...",
        "...ohrrrrrrdo...",
        "...ohrrrrrddo...",
        "...orrrrrrddo...",
        "....orrrrddo....",
        "....orrrrddo....",
        "....orrrddo.....",
        ".....orrddo.....",
        "......ooooo.....",
    ],
    "left": [
        ".........gg.....",
        "........glg.....",
        ".......glg......",
        "....ggggllgg....",
        "...gllllllllg...",
        "...ogrggrgggo...",
        "...bbhrrrrrdo...",
        "...obbrrrrrdo...",
        "...owbrrrrddo...",
        "...owbrrrrddo...",
        "...orrrrrddo....",
        "...obbrrrddo....",
        "....orrrrddo....",
        ".....orrrddoo...",
        "......ooooooo...",
    ],
    "feet": [".....oo..oo.....", ".....oo.........", ".........oo....."],
}
CHILLI_AWAKE = awake(
    CHILLI,
    {
        "down": {
            6: "...ohhrrrrrdo...",
            7: "...ohrrrrrrdo...",
            10: "....obrrrbdo....",
            12: "....orrrddo.....",
        },
        "left": {6: "...ohhrrrrrdo...", 7: "...ohrrrrrrdo...", 10: "...orbrrrddo...."},
    },
)

# Round, with a tuft and dry skin in stripes.
ONION = {
    "colours": {
        "o": (104, 52, 38),
        "y": (232, 172, 92),
        "h": (255, 224, 164),
        "d": (196, 122, 62),
        "w": (255, 255, 255),
        "b": (66, 30, 34),
        "g": (52, 104, 58),  # tuft
        "l": (150, 206, 96),
    },
    "down": [
        ".....g..g..g....",
        "......glglg.....",
        ".......lgl......",
        ".......oyo......",
        ".....oohyyoo....",
        "....ohhyydyyo...",
        "..oohyyyyydyyoo.",
        "..obbhyyydybbdo.",
        "..ohbbyyyybbydo.",
        "..oywbyyyybwydo.",
        "..oywbyyyybwydo.",
        "..oyyyybbyyyddo.",
        "..odyybyybydddo.",
        "...oodyyyydddo..",
        ".....ooooooo....",
    ],
    "up": [
        ".....g..g..g....",
        "......glglg.....",
        ".......lgl......",
        ".......oyo......",
        ".....oohyyoo....",
        "....ohhyydyyo...",
        "..oohhyyyydyyoo.",
        "..ohhyyyyyydydo.",
        "..ohydyyyyydydo.",
        "..oyydyyyyydddo.",
        "..oyydyyyyydddo.",
        "..oyyydyyydyddo.",
        "..odyydyyydydoo.",
        "...oodydydddoo..",
        ".....ooooooo....",
    ],
    "left": [
        "....g..g..g.....",
        ".....glglg......",
        ".......lgl......",
        ".......oyo......",
        "....oohhyyoo....",
        "...ohhyyyydyo...",
        ".oohyyyyyyydyoo.",
        ".bbhyyyydyyydyo.",
        ".obbyyyyydyydyo.",
        ".owbyyyyydyyddo.",
        ".owbyyyyydyyddo.",
        ".oyyyyyyydyyddo.",
        ".obbyyyydyyyddo.",
        "..oodyyydydddo..",
        "....ooooooooo...",
    ],
    "feet": ["....oo....oo....", "....oo..........", "..........oo...."],
}
ONION_AWAKE = awake(
    ONION,
    {
        "down": {
            7: "..ohhhyyydyyydo.",
            8: "..ohyyyyyydyydo.",
            11: "..oyybyyyybyddo.",
            12: "..odyybbbbydddo.",
        },
        "left": {7: ".ohhyyyydyyydyo.", 8: ".ohyyyyyydyydyo.", 11: ".oyybyyyydyyddo."},
    },
)

# A tall white hat, white arms, and a red scarf. Has the ovens of the village.
BAKER = {
    "colours": {
        "o": (84, 52, 62),
        "w": (255, 255, 255),  # hat and coat
        "s": (222, 214, 226),  # its shade
        "f": (250, 206, 168),
        "p": (242, 150, 132),  # cheeks
        "e": (62, 34, 42),
        "h": (232, 160, 66),  # hair
        "r": (222, 66, 70),  # scarf
        "d": (172, 42, 62),  # its shade
    },
    "down": [
        "....ooo.ooo.....",
        "...owwwowwwo....",
        "..owwwwwwwwso...",
        "..owwwwwwwwso...",
        "...owwwwwwso....",
        "...ossssssso....",
        "..ohffffffffho..",
        "..ohfeffffefho..",
        "..offeffffeffo..",
        "..ofppffffppfo..",
        "...offfeefffo...",
        "..oorrrrrrrdoo..",
        ".owwwrrrdwwwsso.",
        ".owwowwddwwosso.",
        "..offwwwwwwffo..",
    ],
    "up": [
        "....ooo.ooo.....",
        "...owwwowwwo....",
        "..owwwwwwwwso...",
        "..owwwwwwwwso...",
        "...owwwwwwso....",
        "...ossssssso....",
        "..ohhhhhhhhhho..",
        "..ohhhhhhhhhho..",
        "..offhhhhhhffo..",
        "..offhhhhhhffo..",
        "...offffffffo...",
        "..oorrrrrrrdoo..",
        ".owwwwwwwwwwsso.",
        ".owwowwwwwwosso.",
        "..offwwwwwsffo..",
    ],
    "left": [
        "....ooo.ooo.....",
        "...owwwowwwo....",
        "..owwwwwwwwso...",
        "..owwwwwwwwso...",
        "...owwwwwwso....",
        "...ossssssso....",
        "...offffffhho...",
        "...offeffhhho...",
        "..offfeffhhho...",
        "..offfppffhho...",
        "...offffffffo...",
        "...orrrrrrdo....",
        "...owwrrwwwso...",
        "...owwwowwwso...",
        "...owwoffowso...",
    ],
    "feet": ["....ooo..ooo....", "....ooo.........", ".........ooo...."],
}

# A lump with more eyes than anybody needs. Sits where it sits.
POTATO = {
    "colours": {
        "o": (88, 54, 42),
        "y": (206, 160, 104),
        "h": (238, 204, 148),
        "d": (168, 118, 74),
        "e": (124, 80, 54),  # the other eyes
        "w": (255, 255, 255),
        "b": (58, 32, 32),
    },
    "down": [
        "................",
        ".....oooooo.....",
        "...oohhhyyyoo...",
        "..ohhhyyyyeyyo..",
        "..ohhyyyyyyyydo.",
        ".ohheyyyyyyyydo.",
        ".ohbbyyyyybbydo.",
        ".oyybbyyybbyydo.",
        ".oyywbyyybwyydo.",
        ".oyywbyyybwyydo.",
        ".oyeyyyyyyyyydo.",
        ".oyyyybbbbyyeddo",
        ".oyyybyyyybydddo",
        "..odyyyeyyydddo.",
        "...oooddddddoo..",
    ],
    "up": [
        "................",
        ".....oooooo.....",
        "...oohhhyyyoo...",
        "..ohhhyyyyyyyo..",
        "..ohhyyeyyyyydo.",
        ".ohhyyyyyyyyydo.",
        ".ohyyyyyyyyeydo.",
        ".oyyyyyyyyyyydo.",
        ".oyyeyyyyyyyydo.",
        ".oyyyyyyyyyyydo.",
        ".oyyyyyyeyyyydo.",
        ".oyyyyyyyyyyyddo",
        ".oyyeyyyyyyydddo",
        "..odyyyyyyydddo.",
        "...oooddddddoo..",
    ],
    "left": [
        "................",
        "......ooooo.....",
        "....oohhhyyoo...",
        "...ohhhyyyyyyo..",
        "..ohhyyyyyeyydo.",
        "..ohyyyyyyyyydo.",
        "..obbyyyyyyyydo.",
        "..oybbyyyyyyydo.",
        "..owbyyyyyeyydo.",
        "..owbyyyyyyyydo.",
        "..oyyyyyyyyyydo.",
        ".oyyyyyyyyyyyddo",
        ".obbbyyyyeyydddo",
        "..odyyyyyyydddo.",
        "...oooddddddoo..",
    ],
    "feet": ["....oo....oo....", "....oo..........", "..........oo...."],
}
POTATO_AWAKE = awake(
    POTATO,
    {
        "down": {
            6: ".ohyyyyyyyyyydo.",
            7: ".oyyybyyybyyydo.",
            11: ".oyyybyyyybyeddo",
            12: ".oyyyybbbbyydddo",
        },
        "left": {6: "..ohyyyyyyyyydo.", 7: "..oybyyyyyyyydo.", 11: ".obyyyyyyyyyyddo", 12: ".oybbyyyyeyydddo"},
    },
)

# As big as a tile lets anybody be.
CABBAGE = {
    "colours": {
        "o": (24, 78, 66),
        "c": (138, 208, 118),
        "h": (218, 246, 178),
        "d": (84, 162, 98),
        "w": (255, 255, 255),
        "b": (20, 50, 50),
    },
    "down": [
        "....oooooooo....",
        "..oohhchhccdoo..",
        ".ohhcchccccdddo.",
        ".ohccohcccocddo.",
        "ohhccohcccocccdo",
        "ohccccohcoccccdo",
        "ohcbbccoocccbbdo",
        "occcbbccccbbccdo",
        "occcwbccccbwccdo",
        "ooccwbccccbwccoo",
        "ohocccccccccdodo",
        "occoccbbbbccoddo",
        "occcobccccbocddo",
        ".oodccoooocddoo.",
        "..oooo....oooo..",
    ],
    "up": [
        "....oooooooo....",
        "..oohhchhccdoo..",
        ".ohhcchccccdddo.",
        ".ohcchhccccccdo.",
        "ohhcchccccccccdo",
        "ohccohcccccoccdo",
        "ohccohcccccoccdo",
        "occccohcccocccdo",
        "occccohcccoccddo",
        "ooccccohcocccdoo",
        "ohoccccoocccdodo",
        "occocccoocccoddo",
        "occcoccooccocddo",
        ".oodccoooocddoo.",
        "..oooo....oooo..",
    ],
    "left": [
        "....oooooooo....",
        "..oohhchhccdoo..",
        ".ohhcchccccdddo.",
        ".ohccccohcccddo.",
        "ohccccccohcccddo",
        "ohccccccohccccdo",
        "bbccccccohccccdo",
        "obbcccccohccccdo",
        "owbccccohcccccdo",
        "owbcccohccccddoo",
        "occcccccccccdodo",
        "obbbccccccccoddo",
        "occcobccccoocddo",
        ".oodccoooocddoo.",
        "..oooo....oooo..",
    ],
    "feet": ["...ooo....ooo...", "...ooo..........", "..........ooo..."],
}
CABBAGE_AWAKE = awake(
    CABBAGE,
    {
        "down": {
            6: "ohccccccccccccdo",
            7: "occccccccccccddo",
            11: "occocbccccbcoddo",
            12: "occcocbbbbcocddo",
        },
        "left": {6: "ohccccccohccccdo", 7: "occcccccohccccdo", 10: "occbccccccccdodo"},
    },
)

# Whoever the King calls when he is in trouble: as small as he is.
PEA = {
    "colours": {
        "o": (28, 78, 48),
        "p": (112, 190, 84),
        "h": (190, 232, 128),
        "d": (72, 148, 72),
        "w": (255, 255, 255),
        "b": (18, 48, 40),  # brows, eyes and mouth
        "l": (150, 214, 96),
    },
    "down": [
        *["................"] * 3,
        ".......oo.......",
        "......olloo.....",
        ".....oooolo.....",
        "....oohhppoo....",
        "...ohhhpppppo...",
        "..ohhpppppppdo..",
        "..obbpppppbbdo..",
        "..ohwbpppbwpdo..",
        "..oppbpppbppdo..",
        "..opppbbbppddo..",
        "...opbpppbddo...",
        "....oodddooo....",
    ],
    "up": [
        *["................"] * 3,
        ".......oo.......",
        "......olloo.....",
        ".....oooolo.....",
        "....oohhppoo....",
        "...ohhhpppppo...",
        "..ohhpppppppdo..",
        "..ohppppppppdo..",
        "..ohppppppppdo..",
        "..opppppppppdo..",
        "..oppppppppddo..",
        "...oppppppddo...",
        "....oodddooo....",
    ],
    "left": [
        *["................"] * 3,
        ".......oo.......",
        "......olloo.....",
        ".....oooolo.....",
        "....oohhppoo....",
        "...ohhhpppppo...",
        "..obbppppppddo..",
        "..owbppppppddo..",
        "..owbppppppddo..",
        "..opppppppppdo..",
        "..obbbpppppddo..",
        "...opppppdddo...",
        "....oodddooo....",
    ],
    "feet": ["....ooo..ooo....", "....ooo.........", ".........ooo...."],
}
PEA_AWAKE = awake(
    PEA,
    {
        "down": {9: "..ohbpppppbpdo..", 10: "..ohbpppppbpdo..", 11: "..oppppppppddo..", 12: "..oppbpppbpddo..", 13: "...oppbbbdddo..."},
        "left": {8: "..ohpppppppddo..", 9: "..obppppppdddo..", 10: "..obppppppdddo..", 12: "..obbppppppddo.."},
    },
)

# The biggest King of all, without his flower pots.
SMALL_TOP = [*["................"] * 5, "........gg......", ".......gl.......", "....oooggooo...."]
SMALL_KING = {
    "colours": PUMPKIN["colours"] | {"b": (74, 26, 20), "r": (255, 214, 200), "y": (248, 200, 50), "n": (255, 233, 138), "c": (107, 58, 28)},
    "down": [
        *SMALL_TOP,
        "...ohhphpppdo...",
        "..ohhdhppdpddo..",
        "..ohbwhppbwpdo..",
        "..ohbbdppbbpdo..",
        "..orrppbbpprro..",
        "...oppdppdddo...",
        "....oooooooo....",
    ],
    "up": [
        *SMALL_TOP,
        "...ohhphpppdo...",
        "..ohhdhpppdpdo..",
        "..ohdhhppppddo..",
        "..ohdpppppdpdo..",
        "..opdpppppdpdo..",
        "...opdppppddo...",
        "....oooooooo....",
    ],
    "left": [
        *SMALL_TOP,
        "...ohhhppdpdo...",
        "..ohhhpppdpddo..",
        "..obwppppdpddo..",
        "..obbppppdpddo..",
        "..orrppppdpddo..",
        "...obppppdddo...",
        "....oooooooo....",
    ],
    "feet": [".....oo..oo.....", ".....oo.........", ".........oo....."],
}
PAPER_CROWN = {
    3: "...cc..cc..cc...",
    4: "...cyccyyccyc...",
    5: "...cnyyyyyyyc...",
    6: "...cyyryyryyc...",
    7: "....cccccccc....",
}
SMALL_KING_CROWNED = SMALL_KING | {
    way: [PAPER_CROWN.get(i, row) for i, row in enumerate(SMALL_KING[way])] for way in ("down", "up", "left")
}

# The second child of the harvest: the same body, so that both walk alike.
CHILD_CURLS = CHILD | {
    "colours": {
        "o": (34, 20, 34),
        "h": (62, 40, 50),  # curls
        "l": (104, 70, 76),
        "k": (250, 212, 90),  # band
        "j": (214, 160, 50),
        "f": (150, 92, 62),
        "c": (110, 44, 48),  # mouth
        "y": (240, 240, 232),  # shirt
        "z": (190, 196, 204),  # its shade
        "p": (196, 74, 66),  # trousers
    },
    "down": [
        "................",
        "................",
        "....oooooooo....",
        "..oohlhhlhhhoo..",
        ".ohlhhhhhhhlhho.",
        ".ohhhhhhhhhhhho.",
        ".okkkkkkkkkkkjo.",
        ".ohhhhhhhhhhhho.",
        ".ohhffffffffhho.",
        ".ohhffoffoffhho.",
        "..ohffoffoffho..",
    ],
    "up": [
        "................",
        "................",
        "....oooooooo....",
        "..oohlhhlhhhoo..",
        ".ohlhhhhhhhlhho.",
        ".ohhhhhhhhhhhho.",
        ".okkkkkkkkkkkjo.",
        ".ohhhlhhhhhhhho.",
        ".ohhhhhhhlhhhho.",
        ".ohhhhhhhhhhhho.",
        "..ohhhhhhhhhho..",
    ],
    "left": [
        "................",
        "................",
        "....oooooooo....",
        "...ohhlhhlhhoo..",
        "..ohlhhhhhhlhho.",
        "..ohhhhhhhhhhho.",
        "..okkkkkkkkkkjo.",
        "..ohhhhhlhhhhho.",
        "..offffhhhhhhho.",
        "..offoffhhhlhho.",
        "..offoffhhhhho..",
    ],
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
FIGURES_OF = {
    "harvest": {
        "beetle-one-plank": ("Beetle with one plank", carrying(BEETLE, 1)),
        "beetle-two-planks": ("Beetle with two planks", carrying(BEETLE, 2)),
        "beetle-three-planks": ("Beetle with three planks", carrying(BEETLE, 3)),
        "pumpkin": ("Pumpkin", PUMPKIN),
        "carrot": ("Carrot", CARROT),
        "people-child-curls": ("Child with curls", CHILD_CURLS),
        "people-mayor": ("Mayor", MAYOR),
        "people-innkeeper": ("Innkeeper", INNKEEPER),
        "people-flute-boy": ("Boy with a flute", FLUTE_BOY),
        "owl": ("Owl", OWL),
        "mushroom": ("Mushroom", MUSHROOM),
        "chilli": ("Chilli", CHILLI),
        "chilli-awake": ("Cheerful chilli", CHILLI_AWAKE),
        "onion": ("Onion", ONION),
        "onion-awake": ("Cheerful onion", ONION_AWAKE),
        "cabbage": ("Cabbage", CABBAGE),
        "cabbage-awake": ("Cheerful cabbage", CABBAGE_AWAKE),
        "pea": ("Pea", PEA),
        "pea-awake": ("Cheerful pea", PEA_AWAKE),
        "people-baker": ("Baker", BAKER),
        "potato": ("Potato", POTATO),
        "potato-awake": ("Cheerful potato", POTATO_AWAKE),
        "small-king": ("The small King", SMALL_KING),
        "small-king-crowned": ("The small King with a paper crown", SMALL_KING_CROWNED),
    }
}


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
