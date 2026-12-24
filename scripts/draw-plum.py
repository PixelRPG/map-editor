#!/usr/bin/env python3
"""Draw the starter's enemy, a small round plum, and write its sprite set.

usage: scripts/draw-plum.py        (needs Pillow; writes into both games)

Our own drawing, CC0. The rows below ARE the picture: change a letter, run it
again. One 16x16 cell per picture, three per direction (standing, left foot,
right foot), with the walking roles of the hero's sheet.
"""
import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GAMES = ["blank-starter", "zelda-like"]
COLOURS = {
    ".": (0, 0, 0, 0),
    "o": (74, 32, 64, 255),  # outline
    "p": (168, 82, 143, 255),
    "h": (208, 134, 186, 255),  # light from the top left
    "s": (134, 58, 112, 255),  # shade
    "w": (255, 255, 255, 255),
    "l": (122, 184, 58, 255),  # leaf
    "g": (46, 84, 34, 255),  # outline of the leaf
}
LEAF = ["................", "........ggg.....", ".......glllg...."]
FACE_DOWN = [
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
]
BODY_UP = [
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
]
FACE_LEFT = [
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
]
BOTTOM = "....ooooooooo..."
# Standing, then on the left and on the right foot.
FEET = [["....oo.....oo..."], ["....oo.........."] * 2, ["...........oo..."] * 2]


def cell(rows, step):
    body = LEAF + rows
    # A step lifts the body by one pixel: without it the feet seem to slide.
    lines = body[1 if step else 0 :] + [BOTTOM] + FEET[step]
    assert len(lines) == 16 and all(len(line) == 16 for line in lines), [len(line) for line in lines]
    image = Image.new("RGBA", (16, 16))
    image.putdata([COLOURS[letter] for line in lines for letter in line])
    return image


def mirrored(image):
    return image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def main():
    left = [cell(FACE_LEFT, step) for step in range(3)]
    # The order of the hero's sheet.
    directions = {
        "up": [cell(BODY_UP, step) for step in range(3)],
        "down": [cell(FACE_DOWN, step) for step in range(3)],
        "left": left,
        "right": [mirrored(image) for image in left],
    }
    sheet = Image.new("RGBA", (16 * 12, 16))
    animations = []
    for row, (name, cells) in enumerate(directions.items()):
        first = row * 3
        for i, image in enumerate(cells):
            sheet.paste(image, ((first + i) * 16, 0))
        for role, ids in ((f"idle-{name}", [0]), (f"walk-{name}", [1, 0, 2, 0])):
            animations.append({"id": role, "frames": [{"spriteId": first + i, "duration": 200} for i in ids]})
    data = {
        "version": "1.0.0",
        "id": "plum",
        "name": "Plum",
        "kind": "character",
        "image": {"id": "main", "path": "plum.png", "type": "image"},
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
    for game in GAMES:
        folder = os.path.join(ROOT, "games", game, "spritesets")
        sheet.save(os.path.join(folder, "plum.png"), optimize=True)
        with open(os.path.join(folder, "plum.json"), "w") as f:
            json.dump(data, f, indent=2)
            f.write("\n")


if __name__ == "__main__":
    main()
