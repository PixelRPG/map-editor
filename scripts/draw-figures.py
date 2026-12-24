#!/usr/bin/env python3
"""Draw the enemies a new game starts with, and write their sprite sets.

usage: scripts/draw-figures.py        (needs Pillow; writes into both games)

Our own drawings, CC0. The rows below ARE the pictures: change a letter, run it
again. One 16x16 cell per picture, three per direction (standing, left foot,
right foot), with the walking roles of the hero's sheet. The three differ in
outline and in brightness, not in hue alone, so everybody can tell them apart.
"""
import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GAMES = ["blank-starter", "zelda-like"]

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

FIGURES = {"plum": ("Plum", PLUM), "corn": ("Corn", CORN), "beetle": ("Beetle", BEETLE)}


def cell(figure, direction, step):
    # A step lifts the body by one pixel: without it the feet seem to slide.
    body = figure[direction][1 if step else 0 :]
    lines = body + [figure["feet"][step]] * (16 - len(body))
    assert all(len(line) == 16 for line in lines), (direction, [line for line in lines if len(line) != 16])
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
    for set_id, (name, figure) in FIGURES.items():
        sheet, data = draw(set_id, name, figure)
        for game in GAMES:
            folder = os.path.join(ROOT, "games", game, "spritesets")
            sheet.save(os.path.join(folder, f"{set_id}.png"), optimize=True)
            with open(os.path.join(folder, f"{set_id}.json"), "w") as f:
                json.dump(data, f, indent=2)
                f.write("\n")


if __name__ == "__main__":
    main()
