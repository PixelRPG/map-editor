# Pictures that move

> Status: active (2027-01-01). Implementation: see [Where this is implemented](#where-this-is-implemented).

Flowers sway, water glitters, a fire burns. **The movement belongs to the picture**: it is said once on the sheet, and
then every cell of the ground, every thing, every state of a thing and every picture in a hand that shows it moves.
Nobody has to name an animation in a cell.

## On the sheet

```jsonc
{ "id": 180, "col": 12, "row": 7, "name": "Sunflower",
  "moves": {
    "frames": [{ "spriteId": 180, "duration": 500 }, { "spriteId": 402, "duration": 250 }],
    "neighbours": "wind" } }
```

- **The steps are pictures of the same sheet**, so they can be drawn on, and whoever gets the game gets them as well.
- **The picture itself is the one that stands still**: for somebody who wants no motion, from afar, and in an app that
  does not know the field. It is one of the steps only where `frames` names it.
- **`neighbours`** says how the same picture in the next cell goes along: `apart` (each begins elsewhere, as flames do;
  this is what an absent field means), `wind` (one after the other, so that it goes over a meadow), `together` (water
  that flows from one cell into the next).
- **A picture of several tiles** has steps for each of its tiles, and all of them begin as one, by the corner of the
  block (`SpriteSetData.pieces`).
- **What cannot be read stands still**, and so does a picture with more than 64 steps. A step that is not on the sheet is left out, and a picture without any stays
  as it is, with a warning on the console. The sheet stays usable and the field stays in the file.

A cell or a thing may still name an animation of its sheet (`animationId`, `SpriteSetData.animations`). That one wins
over `moves`. No page of the maker makes such a cell, so it is for games that have them; an animation costs an object
and a live cell each.

## One object, one clock

`SpriteSetResource.sprites` holds a `MovingSprite` for such a picture. It is a `Sprite`, so whoever shows one needs to
know nothing of it, and whoever looks into it (walls, colours, previews) sees the picture that stands still. All cells
share the one object: **where it is drawn says which step it is at**. A thing is drawn in a place of its own, so it is
told its cell once (`applyPlacementGraphic`), and keeps its beginning when it is carried away.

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
alone. It answers `null` where nothing in it can move that way, so nobody is offered a stone that flows.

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
- An app from before it shows the picture standing still and keeps the field when it writes the sheet. It cannot build
  or play together with one that knows it (`PROJECT_SNAPSHOT_VERSION` 17, `LINE_VERSION` 8).
- Taking pictures off a sheet leaves those another picture needs as a step (`withoutUnusedPictures`).
- A copy of a picture that moves stands still: its steps would go on showing the one it is a copy of.

## What comes next

| Step | Status |
|---|---|
| The field, the engine, the editor at rest, two people | **landed** |
| Ready-made ways (sways, flows, flickers, glitters, bobs) in `packages/drawing`, and some of them in `games/harvest` | **landed** |
| "Moves" on the drawing page; steps of one's own; the steps follow a stroke on the picture, and a copy gets its own | planned |
| The same for the assistant | planned |

## Open questions

- Two people who change how a picture moves in the same moment: both lists of steps are joined, as lists without ids
  are, and nobody chose what comes out (of two who let it move for the first time, the later one wins). To be settled
  with "Moves", which is the first place to choose one.
- The steps lie among the other pictures of a sheet, in the last rows of the palette, where nobody needs them. To be
  settled with "Moves", which shows them beside the picture they belong to.
- The pictures in the Library and in the palette stand still (`GdkSpriteSetResource`).

## Where this is implemented

- `packages/engine/src/types/data/PictureMovement.ts`, `utils/picture-movement.ts`
- `packages/engine/src/services/picture-steps.ts` (which step, when the next one), `picture-clock.ts`, `moving-sprite.ts`,
  `baked-chunks.ts`, `next-picture.ts`
- `packages/engine/src/resource/spriteset-graphics.ts` (`withMovement`), `SpriteSetResource.ts`
- `packages/drawing/src/moved-by.ts`, `movement.ts` (beats, neighbours), one file for each way, `pixel-map.ts`,
  `colour-kinds.ts`
- Specs: `packages/drawing/src/moved-by.spec.ts`, `services/picture-steps.spec.ts`, `services/moving-sprite.spec.ts`, `resource/sprite-set-picture.spec.ts`,
  `scenes/paused-run.spec.ts` (the clock)
- `scripts/bench/make-large-map.mjs --flowers 400 --moving picture`, `frame-bench.py … near`
