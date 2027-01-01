# Pictures that move

> Status: active (2027-01-01). Implementation: see [Where this is implemented](#where-this-is-implemented).

Flowers sway, water glitters, a fire burns. **The movement belongs to the picture**: it is said once on the sheet, and
then every cell of the ground, every thing, every state of a thing and every picture in a hand that shows it moves.
Nobody has to name an animation in a cell.

## On the sheet

```jsonc
// A ready-made way, by its name:
{ "id": 180, "col": 12, "row": 7, "name": "Sunflower", "moves": { "way": "sways", "speed": "slow" } }
// Steps somebody drew, which are pictures of the same sheet:
{ "id": 301, "col": 13, "row": 9, "name": "Shiny nail",
  "moves": { "frames": [{ "spriteId": 301, "duration": 3600 }, { "spriteId": 305, "duration": 200 }] } }
```

- **A ready-made way is kept as what was chosen**, and its steps are on no sheet, see
  [below](#why-the-steps-of-a-ready-made-way-are-on-no-sheet). `speed` is `slow`, `usual` (also when absent) or
  `fast`. A picture of several tiles says it on its first one, for all of them.
- **Steps somebody drew are pictures of the same sheet**, so they can be drawn on, and whoever gets the game gets them
  as well. `neighbours` belongs to them; a ready-made way knows its own.
- **The picture itself is the one that stands still**: for somebody who wants no motion, from afar, and in an app that
  does not know the field. It is one of the steps only where `frames` names it.
- **`neighbours`** says how the same picture in the next cell goes along: `apart` (each begins elsewhere, as flames do;
  this is what an absent field means), `wind` (one after the other, so that it goes over a meadow), `together` (water
  that flows from one cell into the next).
- **A picture of several tiles** begins as one, by the corner of the block (`SpriteSetData.pieces`). Drawn steps are
  said for each of its tiles.
- **What cannot be read stands still**, also a way that a newer app made up, and a picture with more than 64 steps. A step that is not on the sheet is left out, and a picture without any stays
  as it is, with a warning on the console. The sheet stays usable and the field stays in the file.

A cell or a thing may still name an animation of its sheet (`animationId`, `SpriteSetData.animations`). That one wins
over `moves`. No page of the maker makes such a cell, so it is for games that have them; an animation costs an object
and a live cell each.

## One object, one clock

`SpriteSetResource.sprites` holds a `MovingSprite` for such a picture. It is a `Sprite`, so whoever shows one needs to
know nothing of it, and whoever looks into it (walls, colours, previews) sees the picture that stands still. All cells
share the one object: **where it is drawn says which step it is at**. A thing is drawn in a place of its own, so it is
told its cell once (`applyPlacementGraphic`), and keeps its beginning when it is carried away.

The steps of a ready-made way are worked out when a picture is first baked or drawn (`ReadySteps`), onto one canvas for
all pictures of a sheet (`SharedCanvas`: each canvas is a texture, and a graphics card draws at once only what comes from
a few of them; [the numbers](../design/excalibur-1.md)), and kept as long as the picture has the same pixels. So a stroke on one picture costs
one picture, and a pond nobody looks at costs nothing. A tile in which nothing moves, like the foot of a stem, is baked
with the ground.

The time comes from one clock per screen (`pictureClockOf`), which `MapScene.draw` turns. It stands in a pause, and
says that nothing moves for somebody who wants no motion. Each device has its own: two friends need not see the same
step, and nothing of it goes over the line.

**Neighbours begin whole steps apart**, never a part of one. With steps of the same length all pictures on the map
then change in the same moments, and the maker, which draws only when something changes, rests in between
(`untilNextPicture`). So a shorter step costs more at rest than more flowers do.

## What is drawn in each frame

The ground is baked in chunks ([the numbers](../design/excalibur-1.md)). Of a cell with a picture that moves, what lies
below it is baked as ever, and only that picture and what lies over it is drawn live, if it is in sight. Below zoom 1
pictures that move are baked too: from so far off nobody sees it, and there are thousands of cells. § 6.8 of the same
page has the measurements.

## Ready-made ways

`movedBy(drawing, way)` in `packages/drawing` makes the steps of a picture, and how long each stays, out of the picture
alone. It answers `null` where nothing in it can move that way. `waysToMove(drawing)` are all ways a picture can move,
the one that moves most of it first. `glitters` and `bobs` come last, because nearly everything can do them.

**No way is offered that nobody would believe of a picture.** There is no more to go by than colours and shapes:

| Way | Where it is offered | Taken for it before |
|---|---|---|
| `sways` | a good part is leaf green, and it is no ground (covers a whole side of its picture) and nothing large with straight edges | door mats, books, glass walls, moss |
| `flows` | the blue or turquoise of water, neither as light as a pane nor as red as blue cloth, and no light around it | windows, houses, beds, watering cans |
| `flickers` | a coloured light around something of the same colour, or red up to the tip with yellow in it | bread, coins, carpets, trees with a shadow |

These rules were tried on all pictures of `games/harvest` and the starter sheets. Green cloth still sways, as it may in
the wind. Where a rule is in doubt it offers less: a pane that flows looks like a mistake of the maker, and a flame that
is not known can have steps of its own.

| Way | What it moves | What it leaves alone |
|---|---|---|
| `sways` (wind) | each flower and blade by itself, above the thinnest place of its stem; what hangs, from the top; on a bush or in a tub the spots between the leaves | the pot and the trunk, and the outline of a bush |
| `flows` (together) | light marks on water: those that lie glide to and fro, those that stand fall and come in again at the top; drops in the air | the bank, and water without light on it gets one glint |
| `flickers` (apart) | a large flame in tongues, the tip of a small one, the light around it | the candle, the lamp: of a lamp only the light breathes |
| `glitters` (apart) | a star on the lightest places, still for most of the time | the edge |
| `bobs` (apart) | what floats, by a pixel; several things fly in small circles | whatever fills its picture |

- **No step has less outline than the picture.** A sunflower as wide as its picture has no room to lean, so its head
  nods and the narrower upper part turns (`moved-by.spec.ts` counts the edge for every way).
- **The rooted part is found by colour**: what is not green at the foot, three rows or more, is a pot or a trunk.
- **All lengths are multiples of one beat** (`BEAT_MS`: 200 ms, 400 for slow and 100 for fast), so ways that are
  different change in the same moments: of a whole map at rest something is different five times a second. With `wind`
  all steps are equally long, because one step is what the next cell is behind.
- **A step that looks like another is that one**: a picture is on the sheet once.

`games/harvest` has all of them, and most of it still stands: sunflowers, tufts, night flowers, reeds and flower tubs
sway, ponds, stream, waterfall and fountain flow, the fires and candles flicker, the coins, the nail and the glitter on
the floors glitter, fireflies fly. Its well has steps of its own, drawn as letters with the assistant's tools: a drop
falls from the bucket, and a ring goes over the water.

## Two people, older apps

- `moves` is a part of the sheet and goes the way of every edit of one (`__project/spriteset.update`). An open map takes
  it at once (`SpriteSetResource.takeMovement`).
- **How a picture moves is one value.** Of two who choose in the same moment the later one wins as a whole, and nobody
  gets half of each (`ONE_VALUE` in `utils/json-edit.ts`).
- An app from before it shows the picture standing still and keeps the field when it writes the sheet. It cannot build
  or play together with one that knows it (`PROJECT_SNAPSHOT_VERSION` 17, for ways by their name 19; `LINE_VERSION` 8 and 10).
- Taking pictures off a sheet leaves those another picture needs as a step (`withoutUnusedPictures`).
- A copy of a picture moves in the same ready-made way. With drawn steps it stands still: they would go on showing the
  one it is a copy of.

## Why the steps of a ready-made way are on no sheet

The first version put them on the sheet, 380 tiles in `games/harvest`. Each of them would have had to be marked as
nobody's picture, hidden in the palette, every picker, the Library, the search and the assistant's lists, and drawn
anew after each stroke, each Undo and each stroke of a friend. Two people who choose at once would both have added
rows to one picture file. Kept by name there is nothing to hide, nothing to follow and nothing to collide, and the
sheets are as small as before (the forest: 14 kB for 21).

What it costs:

- **Time**, in ms, for all that moves on a sheet, worked out in one go for the first time. A map only does it for what
  is in sight.

  | | GJS | Firefox | WebKitGTK | Firefox with a fifth of one core |
  |---|---|---|---|---|
  | forest (57 pictures, 169 steps) | 40 | 31 | 50 | 114 |
  | garden (52 pictures, 105 steps) | 46 | 24 | 39 | 609 |

  The last column stands for a slow phone. The garden comes first there, so it also pays for starting up; the second
  time it takes 115. No real phone was measured. The pixels are there already, since the ground is baked from them.
- **The engine needs `packages/drawing`**, in an exported game too: 22 kB of 1.8 MB, 8 kB packed. That package knows
  neither the engine nor GTK, so nothing goes in a circle.
- **A way that gets better changes old games.** That is meant: a way says how something moves and not which pixels.
  Whoever wants these very steps draws them. Two friends may see another step, as they may anyway, for each screen has
  its own clock.

## What comes next

| Step | Status |
|---|---|
| The field, the engine, the editor at rest, two people | **landed** |
| Ready-made ways (sways, flows, flickers, glitters, bobs) in `packages/drawing`, and some of them in `games/harvest` | **landed** |
| A ready-made way is kept by its name; its steps follow a stroke on the picture, and a copy has its own | **landed** |
| No way is offered that nobody would believe of a picture | **landed** |
| "Moves" on the drawing page | planned |
| Steps of one's own on that page; they belong to their picture and are in no list | planned |
| The same for the assistant | planned |

## Open questions

- The drawn steps (the well and the nail of `games/harvest`) lie among the other pictures of a sheet, in the last rows
  of the palette, where nobody needs them. To be settled with steps of one's own.
- The pictures in the Library and in the palette stand still (`GdkSpriteSetResource`).

## Where this is implemented

- `packages/engine/src/types/data/PictureMovement.ts`, `utils/picture-movement.ts`
- `packages/engine/src/services/picture-steps.ts` (which step, when the next one), `picture-clock.ts`, `moving-sprite.ts`,
  `ready-steps.ts` (those of a ready-made way), `shared-canvas.ts`, `pixel-words.ts`,
  `baked-chunks.ts`, `next-picture.ts`
- `packages/engine/src/resource/spriteset-graphics.ts` (`withMovement`), `SpriteSetResource.ts`
- `packages/drawing/src/moved-by.ts` (`movedBy`, `waysToMove`), `movement.ts` (beats, neighbours), one file for each way, `pixel-map.ts`,
  `colour-kinds.ts`
- Specs: `packages/drawing/src/moved-by.spec.ts`, `services/picture-steps.spec.ts`, `services/moving-sprite.spec.ts`, `services/ready-steps.spec.ts`, `services/shared-canvas.spec.ts`, `resource/sprite-set-picture.spec.ts`,
  `scenes/paused-run.spec.ts` (the clock)
- `scripts/bench/make-large-map.mjs --flowers 400 --moving picture`, `frame-bench.py … near`
