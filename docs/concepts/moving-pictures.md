# Pictures that move

> Status: active (2027-01-02). Implementation: see [Where this is implemented](#where-this-is-implemented).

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
// Steps somebody drew on the picture itself:
{ "id": 42, "col": 2, "row": 5, "name": "Lantern",
  "moves": { "steps": [
    { "id": "picture", "duration": 900 },
    { "id": "k3v9-4", "duration": 200, "x": -3, "y": 1, "colours": { "a": "#fff2b0" }, "rows": [".a.", "a-a"] } ] } }
```

- **A ready-made way is kept as what was chosen**, and its steps are on no sheet, see
  [below](#why-the-steps-of-a-ready-made-way-are-on-no-sheet). `speed` is `slow`, `usual` (also when absent) or
  `fast`. A picture of several tiles says it on its first one, for all of them.
- **Steps somebody drew on the picture itself** say only what in them is different from it, in letters as the
  assistant draws: `.` is as the picture, `-` is clear, `x` and `y` are where the box begins. The steps are in no
  list, and a stroke on the picture goes along into all of them, except where a step has a pixel of its own. The first
  step is the picture itself, and its id is always `picture`. A picture of several tiles says it on its first one, for
  all of them. Each step has colours of its own: two people who draw on two steps may need one letter for two colours.
- **`x` counts from the middle of the picture**, as the columns of a stroke do: a wider picture on the same sheet
  makes all cells wider, by as much on both sides (`grownSheet`), and then nothing has to be put right. Only a picture
  of several tiles is torn apart by that, whether it moves or not.
- **Steps can also be pictures of the same sheet** (`frames`), as the well and the nail of `games/harvest` have them.
  `neighbours` is for drawn steps of both kinds; a ready-made way knows its own.
- **The picture itself is the one that stands still**: for somebody who wants no motion, from afar, and in an app that
  does not know the field. It is one of the steps only where `frames` names it.
- **`neighbours`** says how the same picture in the next cell goes along: `apart` (each begins elsewhere, as flames do;
  this is what an absent field means), `wind` (one after the other, so that it goes over a meadow), `together` (water
  that flows from one cell into the next).
- **A picture of several tiles** begins as one, by the corner of the block (`SpriteSetData.pieces`). Drawn steps are
  said for each of its tiles.
- **What cannot be read stands still**, also a way that a newer app made up, a picture with more than 64 steps, and
  one larger than 256 px with a ready-made way or steps drawn on it. A step that is not on the sheet is left out, and
  a picture without any stays as it is, with a warning on the console. The sheet stays usable and the field stays in
  the file.

A cell or a thing may still name an animation of its sheet (`animationId`, `SpriteSetData.animations`). That one wins
over `moves`. No page of the maker makes such a cell, so it is for games that have them; an animation costs an object
and a live cell each.

## One object, one clock

`SpriteSetResource.sprites` holds a `MovingSprite` for such a picture. It is a `Sprite`, so whoever shows one needs to
know nothing of it, and whoever looks into it (walls, colours, previews) sees the picture that stands still. All cells
share the one object: **where it is drawn says which step it is at**. A thing is drawn in a place of its own, so it is
told its cell once (`applyPlacementGraphic`), and keeps its beginning when it is carried away.

The steps of a ready-made way, and those somebody drew on the picture, are worked out when a picture is first baked or
drawn (`ReadySteps`), onto one canvas for all pictures of a sheet (`SharedCanvas`: each canvas is a texture, and a
graphics card draws at once only what comes from a few of them; [the numbers](../design/excalibur-1.md)), and kept as
long as the picture has the same pixels. So a stroke on one picture costs one picture, and a pond nobody looks at
costs nothing. A tile in which nothing moves, like the foot of a stem, is baked with the ground.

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
| `sways` | a good part is leaf green, it is no ground (covers a whole side of its picture) and nothing large with straight edges, and something in it is thin enough to bend or lies loose on its leaves | door mats, books, glass walls, moss, banners, a tent, thick cacti |
| `flows` | the blue or turquoise of water, neither as light as a pane nor as red as blue cloth, and no light around it | windows, houses, beds, watering cans |
| `flickers` | a coloured light around something of the same colour, or red up to the tip with yellow in it | bread, coins, carpets, trees with a shadow |

These rules were tried on all pictures of `games/harvest` and the starter sheets. Where a rule is in doubt it offers
less: a pane that flows looks like a mistake of the maker, and a flame that is not known can have steps of its own.

**Lava flows as water does, half as fast, and is offered only on a ground somebody drew in the app** (`mayMove`, the
sheet "Own grounds"). Red, orange and gold are also the colours of the garden path, the gravel and the red carpet of
`games/harvest`, and no rule about colours tells them apart. Who drew the ground knows what it is: the price is a card
too many on a red carpet of their own. The cards, the whole ground and the assistant's `moves` ask the same question;
a picture that says `flows` already is played, whatever it is. There is no usual speed for each way, so the steps
themselves are longer.

| Way | What it moves | What it leaves alone |
|---|---|---|
| `sways` (wind) | each flower and blade by itself: leaves, stem and head; what hangs, from the top; on a bush or in a tub the spots between the leaves, and a flower that sits among its leaves | the pot and the trunk, the outline of a bush, and whatever is thick |
| `flows` (together) | light marks on water: those that lie glide to and fro, those that stand fall and come in again at the top; drops in the air | the bank, and water without light on it gets one glint |
| `flickers` (apart) | a large flame in tongues, the tip of a small one, the light around it | the candle, the lamp: of a lamp only the light breathes |
| `glitters` (apart) | a star on the lightest places, still for most of the time | the edge |
| `bobs` (apart) | what floats, by a pixel; several things fly in small circles | whatever fills its picture |

- **A head is one piece and never tears.** What belongs to a flower goes by the same amount in one step, and a bend goes
  only through something at most three pixels wide (`THIN`). Where the wished pose would tear something, cover its edge,
  leave the picture or run into the neighbour, a simpler one is taken, and in the end it stands (`fits` in
  `sway-poses.ts`). `tornIn` looks at the finished steps alone, and a spec asks it about every picture of our sheets.
- **The wind comes from below and goes up** (`wind.ts`): the leaves lift, the stem gives way, the head rises a little,
  leans out, and comes back by way of the other side. A head as wide as its picture nods instead. Blades beside each
  other do not go in the same beat.
- **Something in front of leaves moves over them**: what it covers on one side comes out on the other, so no hole is
  left behind it and no edge is lost.
- **No step has less outline than the picture** (`moved-by.spec.ts` counts the edge for every way).
- **The rooted part is found by colour**: what is not green at the foot, three rows or more, is a pot or a trunk.
- **All lengths are multiples of one beat** (`BEAT_MS`: 200 ms, 400 for slow and 100 for fast), so ways that are
  different change in the same moments: of a whole map at rest something is different five times a second. With `wind`
  all steps are equally long, because one step is what the next cell is behind.
- **A step that looks like another is that one**: a picture is on the sheet once.

`games/harvest` has all of them, and most of it still stands: sunflowers, tufts, night flowers, reeds and flower tubs
sway, ponds, stream, waterfall and fountain flow, the fires and candles flicker, the coins, the nail and the glitter on
the floors glitter, fireflies fly. Its well has steps of its own, drawn as letters with the assistant's tools: a drop
falls from the bucket, and a ring goes over the water.

## On the drawing page

A button beside the small view of the game says how the picture moves: a leaf in the wind on a phone, with the word
next to the heading in a large window. It opens **the picture itself in each way it can move**, on the ground of the
game, from below on a phone, over the page on a tablet and beside the column in a large window (`moves-button.ts`, `movement-choice.ts`).

- **"Stands still" comes first, then what `waysToMove` believes of this picture**, the likeliest first. What the
  picture does now is always among them, also where a stroke since has taken away what moved.
- **A tap is the whole choice.** It is in the game at once, the small view plays it, and the sheet stays open for the
  next try. Slow, normal and fast are below.
- **A card begins with the movement and rests 0.6 s at most** (`forCard`): nobody waits for the next breath of wind to
  see what "sways" means. The small view of the game keeps the true times.
- **For whoever wants less motion** each card shows the first step that looks different, and the small view waits for
  a tap.
- **One choice is one step**, in one row with the strokes on that picture: the same Undo, also the next time the page is
  opened (`PictureEdits.addStep`). Undo takes back only what is still as one left it. What a friend chose since is theirs.
- **A piece of a ground speaks for the whole ground** (`whole-ground.ts`). A pond is up to 50 pictures made with one
  brush, and whoever lets one of them flow means the pond. So a choice goes to all of them, "stands still" too, without
  a question before it, and a switch below the speeds says so: "The whole ground", and what it is called. Switched off it
  is "Only this tile", and the others do again what they did before they went along.
  - **It is one step**: one Undo brings all of it back, on the page of any of these pictures.
  - **What cannot move like that stands still**, as the sand around a pond, also where it swayed before: half a pond that
    flows and half that sways is what nobody chose. The line then says how many do ("Pond, 3 tiles stand still"). Steps
    somebody drew on another tile stay there.
  - **The cards show a small pond**, three by three tiles as the brush lays them. It stands there at once, and then one
    card after the other begins to move: nine pictures in every way are 70 ms of work, and a page that opens waits for
    none of it.
  - **The switch begins as the ground is**: off where this tile does something else than most of those that move.
  - Own steps belong to the one tile they were drawn on, so there the switch rests.
- **"Only here"** is asked before the page opens, as for a stroke, and the copy then moves in its own way.
- **"Own steps"** is a card where somebody drew steps, as for the well. They come back with a tap on it for as long as
  the page is open, and by Undo after that.
- **The movement belongs to the picture in the game.** An earlier version or a proposal on the paper plays in the small
  view in the ready-made way of today; drawn steps show the picture of today, so it stands there. Whoever opens the
  choice has their own picture on the paper and on the cards again, as at the first touch of a stroke. To take an
  [earlier version](drawing-page.md#how-it-used-to-be) brings back the picture alone, and it moves as it did a moment ago.
- **Away** for figures and clothes, for some tiles of a larger picture, which moves as a whole, and for a new picture
  that is not in the game yet.

It costs the picture no height: on a phone the button stands in the row with Undo, and in a large window in the line
of the heading. `moves-button.probe.spec.ts` holds that for each size of the page, with the clock and large letters too.

### Steps of one's own there

"Draw the steps" below the ways makes steps to draw on, for a picture of up to 256 pixels (`stepsOn`). They begin as the
picture moves at that moment, and with one copy where it stands still. Steps that are pictures of the sheet, as those of
the well, become steps to draw on as well; the pictures stay on the sheet, for something else may show them. All of it is one Undo.

- **The row above the picture shows the picture first and its steps behind it** (`own-steps-row.ts`), with words in a large window.
  The one before a step lies faintly below it. Page Up and Page Down go through them.
- **A stroke on the picture is in every step**, except where the step has a pixel of its own. One on a step is there
  alone. "Start over" on a step gives it the picture again.
- **"+" puts a copy behind the one on the page.** There are eight at most, the picture counted: so many stand beside
  each other on a phone, each wide enough for a finger.
- **One more tap on a step opens its menu** (`step-menu.ts`): how long it is seen (0.2, 0.4 or 1 s), earlier, later,
  delete. So do a right click, Enter and the menu key. The picture itself stays the first and has only the time.
- **Undo is the one row of the picture**, for strokes, steps and choices. Whoever takes back the beginning is on the
  picture again. A ready-made way takes the place of the steps, and the card "Own steps" leads back.
- **Whoever draws stays at their step** (`steps-beside.ts`), also while a friend adds or moves others. Is it deleted,
  the page goes to the one before, and what the hand does until it goes up belongs to nothing.
- **A proposal and the earlier versions are about the picture**: the proposal is away while a step is on the page, and
  the clock leads back to the picture.
- **A friend's pen and growing stroke are seen at their step only** ([friends](drawing-page.md#friends-at-one-picture)),
  and a dot in their colour says in the row which one that is.

On a phone the row costs the picture its height, 52 pixels. On a phone on its side it takes the place of the name
and nothing of the picture. `own-steps.probe.spec.ts` holds that, and the size of every button.

## In the Library and the palette

What moves in the game moves where the app lists it: on a sheet (Library and brush), in the palette of things, in the
rows of the Library and in the preview of a tile. The steps are those of the map, also the ones somebody drew. A
movement that is chosen is seen there at once.

- **One clock for all of them** (`stepsClock`). It wakes when the next picture in sight takes a step, at most every
  80 ms. So all pictures with steps of the same length are drawn in one frame, and each still begins at a time of its
  own, by its place on the sheet, as on a map.
- **Only what is seen** (`Sight`): not what is scrolled away, on a page that is not shown, below a dialog or in a window
  nobody sees. When nothing is left the clock does not wake at all. Steps are worked out when a picture is first seen,
  8 ms in one go, so no page opens later for it.
- **For whoever wants less motion** all of them stand still, from one moment to the next. Only what somebody taps on
  moves then, too: the walk on the drawing page (`isAskedFor`).
- **The drawing page and the animation picker go by it as well** (`whileSeen`): the cards of a movement, the figure that
  walks in the view of the game, and the rows of animations.
- **Under a search and under "Show walls" a sheet stands still.** A search is about what is pale, and the walls are one
  large drawing that would be painted anew for each step: 4.7 % of a core, where the pictures alone take 0.9.
- **All in sight move, not just the one under the pointer.** That was to be the way out above 3 % of a core:

  | One core, with a graphics card | moving | standing still |
  |---|---|---|
  | Brush, the pond of the garden, 35 tiles in sight | 0.9 % | 0.4 % |
  | Library, the sheet of the garden, 51 tiles in sight | 1.2 % | 0.5 % |
  | Brush on a phone, 20 tiles in sight | 0.9 % | 0.4 % |
  | Palette of things, 16 pictures in sight | 2.0 % | 1.0 % |
  | Any of them, scrolled away or covered | 0.0 % | |

- The picture of a whole sheet on its card, the brushes for a ground, the houses and the last brushes stand still:
  they say which one it is, and a dozen of them around the sheet would take the eye off it.

## Two people, older apps

- `moves` is a part of the sheet and goes the way of every edit of one (`__project/spriteset.update`). An open map takes
  it at once (`SpriteSetResource.takeMovement`).
- **A choice rides alone**, `__project/spriteset.moves` with the one before it, and not with the whole sheet twice, which
  is 70 KB for the garden. A whole ground is one message with all its tiles, written once into the file, and yet **each
  tile counts by itself**: who chose for one of them in that moment keeps it, and Undo leaves it alone. What is drawn in a step goes with it only when the step is new.
- **How a picture moves is one value.** Of two who choose in the same moment the later one wins as a whole, and nobody
  gets half of each (`ONE_VALUE` in `utils/json-edit.ts`). **Two lists of drawn steps are merged** instead, by the id of
  each step: both new steps are there, and a new time and a new order hold together.
- **A stroke on a step** is a `__project/spriteset.pixels` with the id of the `step`, and has a history of its own
  (`StepEdits`). Two people draw on two steps, or on one, and both keep their pixels
  ([how](collaboration-and-multiplayer.md#project-op-channel--project-level-edits-no-scene)). A pixel
  painted as the picture is there is the picture's again.
- **Nobody loses a stroke to a deleted step.** Whoever drew on it in that moment is told, the stroke is kept with what
  was in the step, and the Undo of the deletion brings back both.
- **Undo of a change of the steps** is refused once somebody changed the list since. A stroke is no such change.
- An app from before it shows the picture standing still and keeps the field when it writes the sheet. It cannot build
  or play together with one that knows it (`PROJECT_SNAPSHOT_VERSION` 17, for ways by their name 19, for steps drawn
  on a picture 23, for a whole ground at once 24; `LINE_VERSION` 8, 10, 11 and 13).
- Taking pictures off a sheet leaves those another picture needs as a step (`withoutUnusedPictures`).
- A copy of a picture moves in the same way, with steps of its own. Where the steps are pictures of the sheet it stands
  still: they would go on showing the one it is a copy of.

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
| "Moves" on the drawing page: the ready-made ways, and the way back to steps somebody drew | **landed** |
| Steps drawn on the picture itself: the file, the engine and the exported game, two people at them, Undo (`steps-in-game.ts`) | **landed** |
| Steps of one's own for any picture on that page: begin with those of a ready-made way and draw on each; they belong to their picture and are in no list | **landed** |
| The ready-made ways for the assistant: a field of `build`, and the steps in words and in a picture ([Pictures that move](assistant-tools.md#pictures-that-move)) | **landed** |
| What moves, moves in the Library and the palette as well | **landed** |
| A whole ground moves with one choice on the drawing page | **landed** |
| Steps of one's own for the assistant, also while the game is open in the maker, with a message and its Undo there (`keep_picture` with `steps_of`, `keep-steps.ts`, `services/steps-step.ts`) | **landed** |

## Open questions

- The drawn steps (the well and the nail of `games/harvest`) lie among the other pictures of a sheet, in the last rows
  of the palette, where nobody needs them. "Draw the steps" makes them steps of their picture; nothing takes the old ones away.
- A new picture can only move once it is in the game.

## Where this is implemented

- `packages/engine/src/types/data/PictureMovement.ts`, `utils/picture-movement.ts`
- `packages/engine/src/services/picture-steps.ts` (which step, when the next one), `picture-clock.ts`, `moving-sprite.ts`,
  `ready-steps.ts` (those of a ready-made way or drawn on the picture), `shared-canvas.ts`, `pixel-words.ts`,
  `baked-chunks.ts`, `next-picture.ts`
- `packages/engine/src/resource/spriteset-graphics.ts` (`withMovement`), `SpriteSetResource.ts`
- `packages/drawing/src/moved-by.ts` (`movedBy`, `waysToMove`), `movement.ts` (beats, neighbours), one file for each way, `pixel-map.ts`,
  for `sways` also `plant.ts` (what is head, stem, leaf and blade), `wind.ts` (the gust), `sway-poses.ts`, `sway-spots.ts`,
  `colour-kinds.ts`, `step-pixels.ts` (what is drawn in a step), `step-remarks.ts` and `cut-in-two.ts` (steps that flash, jump, slide or break)
- Between two people: `packages/engine/src/sync/project-ops/sheets.ts` (`SpriteSetMovesOp`, `SpriteSetPixelsOp.step`),
  `apps/maker-gjs/src/services/step-edits.ts` (strokes), `steps-in-game.ts` (the list)
- On the drawing page: `packages/gjs/src/widgets/picture/` (`moves-button.ts`, `movement-choice.ts`, `moving-card.ts`, `piece-of-ground.ts`, `picture-moves.ts`;
  `steps-beside.ts`, `own-steps-row.ts`, `step-menu.ts` for steps of one's own),
  `apps/maker-gjs/src/services/moves-in-game.ts`, `whole-ground.ts`, `draw-on-picture.ts` (`stepsOn`), `SheetEdits.setMovement`
- In the Library and the palette: `packages/gjs/src/sprite/moving/` (`steps-clock.ts`, `sight.ts`, `while-seen.ts`, `in-turn.ts`, `picture-in-steps.ts`; `letMove`
  for a single picture), `packages/gjs/src/widgets/editor/moving-tiles.ts` (the tiles of a sheet)
- For the assistant: `apps/maker-gjs/src/assistant/building/picture-moves.ts`, `assistant/movement-words.ts`
- Specs: `packages/drawing/src/moved-by.spec.ts`, `sways.spec.ts`, `packages/gjs/src/widgets/picture/pictures-that-sway.spec.ts` (all sheets), `services/picture-steps.spec.ts`, `services/moving-sprite.spec.ts`, `services/ready-steps.spec.ts`, `services/shared-canvas.spec.ts`, `resource/sprite-set-picture.spec.ts`,
  `scenes/paused-run.spec.ts` (the clock of a run), `steps-clock.spec.ts` (that of the lists), `small-pictures.probe.spec.ts` (drawing page and animation picker), `moving-tiles.probe.spec.ts`, `moving-pictures.probe.spec.ts`, `packages/drawing/src/step-pixels.spec.ts`, `apps/maker-gjs/src/services/steps-in-game.gjs.spec.ts` (two people)
- `scripts/bench/make-large-map.mjs --flowers 400 --moving picture`, `frame-bench.py … near`
