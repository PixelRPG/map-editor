# The stage: a game played without a window

> Status: see [Where this is implemented](#where-this-is-implemented).

Whoever changes a game without looking at a screen (the assistant, a tool, a test) needs to know how it looks and what happens in it. The **stage** plays the game for them: `openStage(path)` from `@pixelrpg/engine/stage`.

```ts
const stage = await openStage('/home/me/harvest/game-project.json')
await stage.begin({ map: 'village', flags: { 'feast-on': true } }, 2)
await stage.pass(1000)
stage.look()                                    // the screen of a player, RGBA
stage.look({ x: 14, y: 8, columns: 12, rows: 8 }) // a part of the map, nothing over it
stage.look(area, [picture])                     // the same with a picture held onto it that is not in the game, in the light there
await stage.putPicture('village', address)      // from now on that sheet has another picture, on this stage alone
stage.tell()                                    // the same place in letters
```

## The engine as it is

A stage is the real `Engine`, not a second one: loader, scenes, systems, text box, hearts and save files are those of the game. Three things are different, and only because nobody looks:

- **The canvas says it has no WebGL** (`stage-canvas.ts`). Excalibur then draws with its 2D context, which needs no window, no screen and no graphics card.
- **The clock goes on by hand** (`hand-clock.ts`), in frames of 1/60 s. A minute of play takes as long as it takes to work out, some seconds, and the speed of the machine changes nothing.
- **A frame is drawn only when somebody asks for a picture** (`scene-picture.ts`), because drawing is most of its cost.

Since Excalibur draws with another half of its code than on the screen, the two could drift apart. `stage-beside-screen.probe.spec.ts` in `packages/gjs` plays the same second of `harvest` in a real window and on the stage and compares the pictures, square by square.

## A moment of the story

`begin` takes what has come true (`Moment`: map, tile, flags, bag, gold), or a save, or nothing for a new game. A moment becomes a save file (`momentAsSave`) and is loaded like one, so who is there and which gate is open is decided by the same rules as in a game somebody saved. A save can be begun at another `place`: the same moment on another map, for all who play. What does not fit is refused with what there is instead: a save forgives an unknown name, a tool must not.

## A place in letters

`tell` says all that the picture shows, for whoever cannot see it: one letter for each tile, who stands where and what they are, which houses and trees are painted there, where the doors lead, how many hearts an enemy has left, who comes along, what one can lift (`canBeLifted`), what somebody carries and what lies there because it was dropped, the footprints on the floor, what was put there and is not there at this moment, and which ground nobody gets to on foot now. The signs are in `place-signs.ts`: `@` the hero, `D` a door, `#` a wall, `=` one walks behind something, small letters for grounds and capital ones for people and things.

It is data. How it is put into words is up to who asks. `words` says what else is written on the screen: what the button does now, news, a hint.

## Hands

`StageHands` plays on a stage as a child does: they walk to somebody, talk, choose an answer, hit, go through a door. Nothing is done past the game: the hero is led by the walk after a tap (`services/tap-way.ts`, the same for a finger and for these hands), everything else is a key that goes down and comes up. So what one of them cannot do, a child cannot do either, and the other way round.

```ts
const hands = new StageHands(stage)
await hands.use('p-granny')     // walks there and talks
hands.said                      // all that stood in the text box
hands.choice                    // what is asked now, with its answers
await hands.choose(0)
```

- **Texts are read at once, a question waits.** While something waits to be chosen nothing else can be done.
- **What cannot be done is a `StuckError`**, and the run goes on from where it is. `wayTo` says how near one gets, and `inTheWay` what one has to lift or beat to get on.
- **A walk ends at its goal or on another map.** Who is set down elsewhere on the same map goes on from there, eight times; and nobody is on their feet for more than a minute for one deed. Then the error says that the way is open and the hero is always stopped or brought back.
- A tap sees 30 tiles far. A longer way is looked for over the whole map (`way-on-map.ts`) and walked in parts.
- The end of a run and its pages go by the clock on the wall, so the hands wait for that there.
- **With several players one hero after the other is led**: `hands.playerId = stage.players.get(2)`. The walk after a tap leads whichever hero it is put on, and a key goes down on what that player has in the hands (`hand-keys.ts`): the left or the right half of the keyboard, or a gamepad the stage makes up. A real gamepad on the desk plays nobody.
- **Whoever is not led stays where they are**, on a plate or in the light of a lamp, so one after the other is enough and nothing has to go at the same time. A door takes all along, and whoever stands idle is brought once somebody pushes against the edge of the one picture ([the rules](runtime-modes.md#one-picture-for-a-group)). While they hold something down they are not, and the walk of the other one ends with an error that says so.
- **The one whose talk it is reads on and answers** (`hands.answers`), whoever is led. Who has no hearts left cannot be led until they are back (`isOut` of `tell().heroes`).

## What it does not do

- Nothing sounds.
- A cell that names an animation is always in the first of its pictures. [Pictures that move](moving-pictures.md) by themselves go on.
- `outOfReach` is about now. Whether the story opens the way later is what the Checkup asks (`apps/maker-gjs/src/services/reach/`).
- Players at other devices: with several, all sit at this one. So heroes never part onto two maps on a stage.

## Where this is implemented

- `packages/engine/src/stage/`: `stage.ts` (`openStage`, `Stage`), `moment.ts`, `scene-picture.ts`, `scene-letters.ts`, `painted-things.ts`, `place-reach.ts`, `thing-role.ts`, `place-signs.ts`, `stage-canvas.ts`, `hand-clock.ts`, `hand-keys.ts`, `stage-hands.ts`, `way-on-map.ts`
- `BakedChunksComponent.budgetMs`: the ground of a stage is baked at once
- Specs: `stage/stage.spec.ts` (played on `harvest`; GJS, Node has no canvas), `stage/stage-words.spec.ts`, `stage/stage-hands.spec.ts` (plays the whole of `harvest` to its last page), `packages/gjs/src/widgets/engine/stage-beside-screen.probe.spec.ts` (needs a display; `PIXELRPG_STAGE_PNG=<folder>` keeps both pictures)
