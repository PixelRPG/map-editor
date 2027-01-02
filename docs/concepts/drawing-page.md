# The drawing page

> Status: active (2027-01-02), several steps are landed. Implementation:
> `packages/gjs/src/widgets/picture/` (page, canvas),
> `apps/maker-gjs/src/services/{draw-picture,draw-on-picture,draw-on-ground,draw-new-ground,own-grounds,ground-follows,drawing-around,proposals,own-drawings,own-pieces,whole-picture,earlier-pictures,picture-keeper,friends-at-picture,stroke-frames,draw-to-paint,unfinished-drawing,draw-clothes,draw-figure,draw-new-figure,figure-draft,figure-ways}.ts`
> (the way into the game),
> on top of `packages/drawing` (pictures, changes, places of a shape, tools, shapes, what a rough stroke looks like, a part in the hand, strokes, colours, a picture of several tiles).

Where a person draws a picture of the game, pixel by pixel. For a child who never used a paint program,
and still quick for somebody who draws every day. The words a child reads say "dot", not "pixel".

There is one core for people and for language models, `packages/drawing`: what a picture is, what a
change to it is (single pixels, before and after), which places a line or a fill covers, what each tool
reaches (`drawing-tool.ts`), where a line, a box or a circle lies (`shapes.ts`, made of the same functions as the
assistant's `shape-words.ts`), what one step back is (`strokes.ts`), which colours fit a game
(`colour-ramps.ts`). The page adds hands and eyes to it and has no arithmetic of its own for these.

For whoever draws by words there is more in it, which the page may use later: a body or clumps in a
material of four shades (`material.ts`, shapes written as in `shape-words.ts`), the twelve pictures of a
walk from three standing ones (`walk.ts`), all 47 pieces of a ground from two pictures (`ground.ts`), or from one tile and the look of its edge (`ground-edge.ts`), a
picture that shows through from underneath (`enlarged.ts`, `rulers.ts`), and hints at what may be wrong
(`checks.ts`). The hints are measured on the figures of our games: four of five have none.

## The way in, and the way out

"Draw it yourself" stands beside "Picture from a file…" where the look of a thing or an item is chosen
(`ComponentRefOptions.drawPicture`, `picture-picker-dialog.ts`). It is in the simple view.

**For painting a map** it stands first in the row of the tilesets on the Brush page, and in "Add graphics", which "More"
and the Library open (`win.draw-tiles`, `draw-to-paint.ts`). On a phone "Walls" makes room for it: the view menu has the
same switch. Only there the page has a row of sizes: 1 × 1, 2 × 1, 1 × 2, 2 × 2, 3 × 3 and 5 × 4 tiles. The first is on the
page at once, so one tile needs no extra tap. The last two are for a hut: a door in its middle needs an odd width,
and it can be [pulled larger](editor-architecture.md#houses-of-any-size) afterwards. Each size has a page, steps and an unfinished picture of its own, so
looking at another one loses nothing, and all that was drawn is kept. The last one is in the hand as the brush, or
seen in the Library.

**After "Done" the next tap lays it** (`HandOnMap.drawnPictureTaken`): the pencil is taken, the sheet of a phone makes way, and
a message says where to tap, as with a figure. It goes with the first stroke. Nothing says that the picture is on the map before
it is. Its sheet is put on the map without a word; whoever does not want it there takes it off under "More". Where the picture may be a
house, that question stands first and alone, and the words come once nobody took the offer.

The look of a thing or an item stays one tile, for that is what a thing shows. So there is no such choice there.

Another page can ask for a certain picture: `drawPicture(store, parent, onDrawn, wish)` takes a size, a
name that stands above the page, and `keep`, which puts the picture elsewhere than described below.

It can also ask for **several pictures that belong together** (`DrawingsWish.pictures`), a hat from the
front, the side and the back. They stand in a row above the page, each small and with its name, and there
is one "Done" for all. Each has steps of its own to take back, so Undo never changes one that is out of
sight. `keep` gets one entry for each: `null` for one that is as it was at the beginning, an empty picture
for one that was wiped. When none changed, it is not asked at all.

The first to ask for several is the form of an item: clothes for a hero ([game systems](game-systems.md), "Drawing them").

- **`below` lies faintly under a picture**, the figure a hat is for. It is there for the eye alone: no
  colour is picked from it, a fill does not stop at it, and it is never stored. In the small picture and in
  the game beside it one sees the two as they will be, one worn by the other.
- **`start`** is a picture to go on with. "Start over" empties it, too.

**The page is a dialog over the form that asked**, as large as the window gives, and not a page of
`root_stack`: the form below may hold words that are not stored yet, the engine of an open map stays as
it is, and "Done" leads straight back to where the picture is wanted.

**Every way out is "Done"**: the button, Escape, swiping the sheet away. Nothing is lost by leaving, and
no question is asked. With nothing on the page, nothing comes into the game.

**A crash loses nothing.** After each stroke the picture is written beside the game (`UnfinishedDrawing`,
in the folder `KeptGames` has for it, not in the game itself). It is thrown away when the picture is in
the game, or when it is as it was at the beginning. The page begins with it the next time and says so. What
was asked for with `pictures` comes back only there (`DrawingsWish.id` and the names), or a hat would turn
up among the boots.

## Where a picture goes

All drawings of one size share a sheet, "Own drawings" (`own-drawings.ts`, id `own-drawings`, eight in a
row). So they are found together, and a map can be painted with them. The first drawing makes the sheet
(`ComingSheets.import`), each other one is added behind the last (`sheets.addPictures`). Both are
operations that exist, so a friend gets a drawing like any imported picture, and the file format knows
nothing new. A picture is as large as a tile of the start map, 64 px at most.

A picture of several tiles goes to "Own large drawings" (`own-pieces.ts`), eight tiles in a row, too, and is one of
its `pieces`, so the palette takes it whole. In a session everybody has such a sheet of their own: a block needs free
places side by side, and two people could take the same ones in the same moment.

Nobody has to know that these are two sheets or more: on the Brush page they are one chip, "Own drawings", the first in the
row (`withDrawnFirst` in `listed-sheets.ts`). The page shows them below each other (`SheetsBeside`), the small pictures first,
always in the same order, and the last picture drawn stands for a sheet, on its chip and in "New map" (`coverOfDrawn`). One of them is the sheet that is painted with, and a tap on a picture of another one changes that
(`MapBrushes.takeBeside`). A search goes through all of them: the hits are counted and gone through with Enter as on one
sheet, and a sheet without any makes room.

Every other list shows them as one entry, too, the first one (`drawn-sheets.ts`), with the last picture drawn on it:

- **The card in the Library** counts drawings, not tiles, for a tree of six tiles is one picture. Its page has the sheets below
  each other, and what somebody does on one is done to that one (`TilesView._openBeside`). Deleting the card deletes all of
  them, with one Undo, and not as long as one is in use. Nobody should lose all drawings for one they dislike, so the
  menu says "Delete all pictures" and the question how many there are. Only the sheet of the small pictures can be renamed.
- **"Delete this picture"** (`delete-drawing.ts`) is the last button of a chosen drawing. It takes the whole picture, with
  all its tiles and its steps, without a question, for one Undo brings it back in its place. As long as a map, a thing, an
  item, a scene or a ground brush shows a part of it, it stays, and the app says where that is. A step of a picture that
  moves has no such button. The sheet goes with its last picture, and the page stays open as long as there is a drawing; on a phone
  only the sheet about the tile closes.
- **"New map"** gives the map all of them. As a floor it offers the small pictures, the newest first: a tile of a large one is a
  piece of a tree. It begins with a tileset and not with the drawings, unless the open map paints with them.
- **"More" on the Brush page** puts all of them on the map with one tap and takes them off again with one, as long as no tile
  of any lies there (`offeredSheets`, `listedSheets`). "Show me" goes to one that has tiles there.
- **The pictures for a thing** have them as one set, drawn below each other (`PictureShelf`). The app says with `group` which
  sets belong together (`appearanceOptions`), and the picture dialog knows nothing of drawings.

In the file they stay what they are, and it does not know when a picture was drawn: within a sheet the last one is the newest,
and between the small and the large ones nobody can tell, so the small ones come first.

What is two tiles high begins with
its upper row above the hero and its lower one as a wall, as with a picture somebody marks on a sheet.

## A ground of one's own

"+ Own ground" begins the row of the ground brushes (`win.draw-ground`, `draw-new-ground.ts`): what is always there keeps its
place, and the buildings and the button for a larger picture come behind it on a phone. It has its words there, too, for a plus
alone says nothing of a ground; the second ground is a swipe away for that. On a phone this row and the one above have no
bar: it lay across the words and took the taps, and a finger drags the rows themselves. In a narrow window the wheel of a
mouse moves them (`letWheelMoveRow`) and gives way to the page at either end; with the keys a row follows what has the focus. One tile is drawn. It lies three by
three beside the paper from the first stroke on (`GameAround.isGround`), on the ground of the game.

"Done" asks once (`new-ground-dialog.ts`): a name, and one of three edges, each seen on a patch of the ground itself. Soft
is chosen already. A tap on an edge only chooses it, "Done" and Enter in the name finish, so whoever types a name or
nothing at all is done as well. Whoever closes the question is back at the drawing. Then the brush is in the hand, and the sheet of a phone makes way.

- **The app makes the 47 pieces** (`ground-edge.ts`). More edges, a mix of two or other colours are left out: whoever
  wants one draws on a piece.
- **All of them share a sheet**, "Own grounds" (`own-grounds.ts`, id `own-grounds`), a block of eight by six places for
  each, or each would be a tab of its own over a map. The assistant's `keep_picture` puts a ground there, too. In a
  session everybody has such a sheet, for the same reason as with large drawings. Two of one name would be one in
  "Ground of the map…", so the second gets a number.
- **They are brushes on every tab** (`own-ground-brushes.ts`), behind those of its sheet, the newest first. So path and
  pond stay beside the one just drawn, whose tab is not opened. Each brush names its sheet (`GroundBrush`), in the hand,
  for the brushes used last and for the pipette, since two sheets may call a ground the same. Where the map does not have
  its sheet yet, a tap brings it along; opening a map does not, and has another brush in the hand then. The bar
  of the row has room of its own below beside a map.
- **The edges follow when the tile is drawn on later** (`ground-follows.ts`), on every map, in one step with one Undo,
  for friends as well. A piece somebody drew on by hand stays. This is seen from the pictures, and nothing new is stored.
  A ground with an edge of its own, as those of the packs, changes in its one tile as before.
- A tile with holes stays one with holes: over a meadow one sees the meadow through it.

## Drawing on a picture that is there

A pencil stands beside a picture wherever one is chosen: in the row "Picture" of a form, in the chooser for the
one the thing has now, and on the page of a tile in the Library (`ComponentRefOptions.drawOnPicture`,
`draw-on-picture.ts`). It is the same page as for a new picture, with four differences:

- **Each stroke is in the game at once**, with one Undo for each, also the next time the page is opened. So there is
  no draft beside the game, and "Done" only closes. "Cancel" in the form below does not take strokes back: the
  picture belongs to the game, not to the form.
- **Below the name it says where the picture is seen**, "On 2 maps, 38 times" (`pictureUse`, `picture-use-words.ts`).
  It changes at all of these places.
- **Several things on a map that look like one of the Library count as several**, three hay bales for example: the pencil
  in the form of one of them asks, for a stroke would change all three. In the Library itself it is one thing, and nobody
  is asked. "Only here" gives this one thing a picture of its own.
- **Whoever comes from one of several that show it is asked first**: "Change it everywhere, or only here?", with the
  reason below, "This picture is on this map 3 times." (`whyAsked`; for clothes who wears them). The answers are two
  little maps to tap (`where-dialog.ts`): what changes is pink there, all nine or the one in the middle. A stroke over
  it looked as if it was crossed out. "Only here" puts a copy behind the others on the same sheet, with its walls and words
  (`copyPicture`), and gives it to that one thing or item. From the sheet in the Library nobody is asked, for there
  the picture itself is meant.
- **What was there when the page was opened lies faintly below**, so one sees what one rubbed out. The game beside it
  shows only what is really there.
- **A friend who draws on it as well** is seen while one draws. The stroke in the hand stays on top (`StrokesInGame`
  in `packages/drawing`). See [friends at one picture](#friends-at-one-picture).

**From a map**, a right click on the ground opens a menu with "Draw on this picture" (`GROUND_CONTEXT_REQUESTED`,
`draw-on-ground.ts`). So does the menu key, and a finger that holds a cell with Select and lifts there; with a
painting tool in the hand such a finger takes the tile, as ever. It is about the picture one sees on top, on
whatever layer. A locked layer has no such menu, nor has a cell with a thing on it, whose own form has the pencil.

- **"Only here" is one step of the map**: the copy goes to the sheet, and the cell shows it instead, with its wall and
  over the same ground (`ground-cell.ts`). The strokes on it have an Undo each on the page, laying it has one on the
  map. A cell that something else was painted on meanwhile is left alone.
- An animated tile stands still there from then on: its animation would go on showing the pictures it always had.
  So does the copy of a [picture that moves](moving-pictures.md). And a ground brush does not know the copy, so one
  that is painted along the place lays its own piece again.
- A map numbers the tiles of all its sheets in one row, and a sheet that grows may meet the next one:
  [Collaboration](collaboration-and-multiplayer.md) says how each keeps its number (`tileNumbers`).

**Clothes** are drawn on in the same way, from the front, the side and the back at once (`draw-clothes.ts`,
[game systems](game-systems.md), "Drawing them").

**How it moves by itself** is chosen here as well, with the same Undo: [moving pictures](moving-pictures.md#on-the-drawing-page).
There one can [draw the steps](moving-pictures.md#steps-of-ones-own-there), too.

### Friends at one picture

Somebody else who has the picture open has a disc in the header, and a frame in their colour where their pen is
(`friends-here.ts`, `friend-pens.ts`; who it is comes from `friends-at-picture.ts`).

- **One sees their stroke grow**, about ten times a second, and it is theirs when their hand goes up. Until then it is
  only shown: it lies on the canvas alone (`FriendsHere.over`), not in the picture, the small view or any Undo, no
  colour is taken from it, and our own stroke stays on top. The finished one comes as the edit it always was and
  takes its place. One that is broken off leaves nothing behind: dropped, the page closed, the friend gone, or
  nobody spoke of it for two and a half seconds.
- **Not every stroke is seen early:** a fill is done at once, and a shape or a part with more in it than one message
  holds (`MOST_LETTERS`, for example a box larger than 64 pixels) comes when it is done. So do the other steps of a
  figure, which a stroke goes along into.
- **Their name stands at the frame while it moves**, and goes after three seconds: it lies over the picture one draws
  on. The frame stays. A finger that was lifted is still where it drew, a mouse that left the picture is nowhere.
- **Three discs at most**: a fourth would push "Done" out of the header of a small phone with very large letters. The
  tooltip and the screen reader name everybody.
- **The small view shows their strokes like ours**: where the picture moves, from its next step on.
- **Whoever has the whole tree open and whoever has one tile of it meet**, for what is told is the tile. At another
  side of the same figure a friend has a disc here, and no frame. So has one at another step of a picture that moves, and
  a dot in their colour at that step. The place they tell names the step: nothing of it is ever seen on the standing picture.
- **Undo takes back one's own strokes only**, and leaves what a friend drew over them.
- **A proposal or an earlier version that a friend takes is one of their strokes**, over everything that was there
  when they took it, also over ours; only they can take it back. A stroke in our hand stays on top of it.
- **What one only looks at goes when a friend draws**: a proposal or an earlier version shown on the paper was
  compared with a picture that is another one now. One tap shows it again.

### A picture of several tiles

A tree or a roof opens whole, wherever one of its tiles is asked for: from the map and from the Library
(`wholePicture`, from `SpriteSetData.pieces`). Just the one tile comes the same way as just one tile for the brush: on
the sheet in the Library by the right button, the menu key or a held finger. The menu of the map has a second line for
it. The form of a thing opens the one tile it shows.

- **The page knows nothing of tiles.** It has one large picture, so a line, a fill and "Both sides" go over the
  borders. `tiled-picture.ts` puts the tiles together and says which pixel of a stroke belongs to which of them.
- **One stroke has one name in all its tiles**, is written into the file once and is one Undo, also for whoever has just one
  of the tiles before them (`OwnSteps`). It rides the op there was, once for each tile it touched.
- **"Only here"** copies the whole picture and lays it as one step of the map. Its tiles are looked for on all
  layers, because trunk and crown are often on two. Where only a part stands, the question and the page say so, and
  that part is what changes on the map; the copy in the palette is whole. It goes to "Own large drawings", without the
  line of the credits, which stays with the sheet it is from.
- **Up to 128 pixels a side** (`LARGEST_WHOLE`). A picture of 48 has 7 device independent pixels for each dot on a
  phone of 360, one of 96 has 3: fingers bring it nearer, and the lens shows what one draws on. A larger one opens
  tile by tile.

There is no pencil for pictures of more than 64 px. A figure has one on its own page, for all its pictures together:
[a stroke on a figure](#a-stroke-on-a-figure).

**A picture from a starter pack** is the game's own as soon as the pack is in the game: `ComingSheets.addPack` copies the
sheet. So drawing changes this game alone, not the pack in the app and no other game. The line in the credits stays
as it is, for the sheet is still the work of whoever drew it, also with some pixels of somebody else. Our packs are
CC0 and ask for nothing; whoever wants to be named, too, writes a line of their own in Game › About. Undo leads back
to the untouched pictures as long as the game is open, and after that [how it used to be](#how-it-used-to-be) does.

`ProjectStore.pictures` (`picture-edits.ts`) is the one way in, for the page, for a friend's strokes and for a proposal of the
assistant that somebody takes: `read(place)`, `change(place, change)`, `undo(place)`, `redo(place)`, with
`{ spriteSetId, spriteId }` for a place. One change is one step with one Undo. It is in the file and with the
friends at once, and Undo is still there when the page is opened again. The sheet in memory follows a moment
later, so whatever copies a picture, begins with one or asks once what is on it takes it from the file: `pictures.read`
for the pixels, `sheetNow` (`services/sheet-now.ts`) for a sheet to show. `loadPictureSheet` is for what is drawn again
when `picture-changed` comes.

`pixel-history.ts` in `packages/drawing` knows who drew which pixel. How two people at one picture come to the
same one is in [Collaboration](collaboration-and-multiplayer.md#project-op-channel--project-level-edits-no-scene).

## Tools, colours, keys

| | Key |
|---|---|
| Pencil, eraser, fill, pick (as on a map) | `B` `E` `G` `I` |
| Shapes: line, box, full box, circle, full circle; pressed again the next one | `U` |
| Begin a shape, move its end, done; drop it; all sides equally long | `Space`, arrows, `Space`; `Escape`; hold `Shift` |
| Choose a part with a frame, in the same way as a shape | `V` |
| Move the part; a copy of it; clear it; mirror it; put it down | arrows; `Ctrl+D`; `Delete`; `M`; `Escape`, `Space`, `Enter` |
| Both sides at once: a switch, not a tool, so it goes with each of them | `M` |
| Shades of the colour in hand; darker, lighter; the colour before | `1` to `5`; `,` `.`; `X` |
| Where the keys are; use the tool there | arrows; `Space`, `Enter` |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y` |
| Nearer, farther, all of it | `+` `-` `0` |
| To the next of several pictures and back | `Page Down`, `Page Up` |

- **Colours come in ramps** of five, dark to light (`colour-ramps.ts`), always the same ten in the same
  order. They are made of the colours the game's own pictures use most, so a new picture fits to the
  others; where a game has few of a kind, usual ones fill the ramp. Any other colour can be chosen, and
  brings a ramp of its own.
- **Beside the picture stands how it looks in the game**: in its real size next to the hero, on the
  game's own ground (`in-game-view.ts`). A tile of ground, one that nothing shines through or that is to be one, lies three by three beside
  and below itself instead, so one sees whether its edges fit. And a picture for one place of a map stands in that place, with what
  is really around it.
- **Fingers**: one draws; two move and zoom (`attachPinchZoom`, shared with the map) and take back what
  the first had drawn meanwhile; a tap of two undoes, of three redoes, as on a map. The canvas claims the
  drag, or a phone would pull the dialog down.
- **A shape goes from where the finger comes down to where it lifts** (`shapePlaces`). Until then it is shown in the
  picture, but it is no step and nothing of it is in the game. Lifted it is one step, like any stroke. The mirror, a
  shade or `Shift` count for it at once, also in the middle of it. Another tool, a tap on another picture and every way
  out finish it; only a second finger and `Escape` drop it. The lens shows where it ends.
- **A rough stroke becomes a clean shape when the hand rests.** Whoever draws with the pencil and holds still for 0.6 seconds,
  still down, gets the line, the box or the circle it looks like, in its place at once. Going on from there turns the line
  about its beginning, or pulls the corner next to the hand; what was even stays even. Lifting takes it, Escape and a second finger drop it.
  - **Nothing where it is not sure** (`shape-meant.ts`): a wrong guess takes away a drawing, a missed one costs a second try.
    So letters, leaves, hearts, spirals and all that is small stay. What these strokes look like is in
    `strokes-by-hand.fixture.ts`; add one there before you change a limit. A stroke that is as clean already stays a stroke, so who draws dot
    by dot can rest at a corner.
  - **A hand trembles on the screen**, not in the picture: a finger that rests may move 12 pixels, a mouse or a pen 6 (`resting-hand.ts`).
  - Boxes and circles are full if the shape taken last was a full one.
  - **One Undo gives the picture before the stroke**, not the rough one: that was never in the game, nor was it seen as done.
  - It is told once, after the first stroke that would have fitted (`clean-shape` in the list of tips), and not at all to who found it alone.
- **The shapes stand behind one button** (`shape-choice.ts`), with a small corner that says so, and the button shows the
  one in hand. So every tool stays in sight, the one that picks a colour as well. The mirror, which is no tool but a
  switch, is the last one beside them.
- **A part is chosen with a frame and moved by dragging inside of it** (`part-in-hand.ts`). It lies over the picture
  until it is put down: the place it came from is clear, and what is below it is still there. All its moves until then
  are one step with one Undo, and nothing of them is in the game before. A tap beside the frame puts it down, and so do
  another tool, Undo, another picture and every way out, so it is never lost. Where nothing is drawn in the part one
  sees what lies below. What hangs over the edge is cut off when it is put down, not before.
- **Two buttons stand beside the frame** (`part-buttons.ts`), never on the part, and gone while a hand moves it. Where the edge of
  the picture is near they stand beside the whole of it and cover nothing, else on the side with most room: "Once more" and "Clear". The copy lies one tile beside, or as far as fits, and is in the hand at once;
  the original stays. Clearing a copy leaves the original alone. Where no side has room, for a frame around the whole
  picture, the picture moves aside, and only if that is not enough it gets smaller (`viewWithSpot`), until the part is put
  down. Whoever zoomed so near that the part fills the canvas sees no buttons before they zoom out; the keys do it all.
- **The mirror button mirrors the part** while there is one, and only that. It stays the switch it was.
- **What a finger hides is shown above it** (`finger-lens.ts`): five by five pixels in a round lens, the one
  it draws on framed in the middle; beside the finger where there is no room above. It comes after 120 ms, so
  a tap does not make it flicker, and not at all once a pixel is as large as a fingertip. A pen and a mouse hide
  nothing and get none. Zooming alone was looked at as well: a pixel as large as a fingertip leaves half of
  the picture outside, and a child would have to move it with two fingers before the first stroke.
- **A finger that stays takes the colour below it**, with the pencil and on something drawn. Between 0.4 and
  1 second a ring in that colour closes around the lens, so one sees it coming; whoever only presses slowly
  lifts the finger, and the dot stays. The dot it began with goes again and is no step to undo. With
  animations switched off the ring closes in three steps.
- **An empty page has one line of invitation.** It goes with the first stroke. There is no tour.
- **A screen reader** hears row, column and colour of the pixel the keys are on.

Undo of a new picture lives as long as the page. What the picker does afterwards is seen in the form, like any other pick.

## What the assistant proposes

An assistant may propose other pixels for a picture of a thing or a tile, or for a whole figure
([its tools](assistant-tools.md#a-proposal-for-a-picture-there-is)). They stand on a card on the same page (`proposal-card.ts`,
`proposal-beside.ts`): beside the picture in a wide window, above it on a phone. It comes while the page is open, too.

- **Nothing changes without a yes.** "Take" is one step with one Undo, and one draws on from there. After the Undo the
  card is there again. With a part marked the button says "Take this part", and the rest can still be taken.
- **Only what the assistant changed is taken** (`leftToTake`), so what one drew elsewhere meanwhile stays, and the card
  shows just what one gets.
- **A tap on the small picture lays it on the paper**, another tap or the first touch of the paper puts one's own back.
  That touch draws nothing.
- **"Different…"** asks for one line. It waits in a file until the assistant asks, with the part that is marked.
- **"No, thanks"** is the × in the corner: as a third button it took a row of its own on a phone. What it means is said
  at once, by one line with "Show again". An answer is over when the page is closed.
- **The paper may get smaller beside the card** (`PixelCanvas.setBeside`), only where very large letters leave no room.
- `ProposalInHand` in `packages/drawing` knows what was taken; it looks at the picture, so Undo needs to know nothing of it.

**For a figure** the card shows the side or the step that is on the page, and is not there beside one the proposal leaves
as it is. The page opens on the first one it changes. One sees one side and changes all, so the card says so before:
"Changes all sides and steps.", or which sides. "Take" is one edit over all pictures of the sheet
(`PictureEdits.changeAll`), and one Undo on any of them takes all of it back. A marked part is taken as a stroke: it goes
along from a side into its steps, and the other sides can still be taken.

**For clothes** it is about an item on a figure, not about a sheet (`Proposal.clothes`): nobody may have drawn that hat on
the child yet, and somebody may choose other clothes for the item before they answer. So each look reads anew what the
item wears there (`clothes-now.ts`), and empty paper is what it begins with where there is nothing. "Take" goes to all
three sides in one step: in the game as for a figure, on empty paper as one step of all papers (`putTogether`). From the
line and the list there is no form to save, so "Done" gives the clothes to the item at once; from the form of the item
they go with it as ever. What is there changes for everybody who wears it, and the line below the title says who.

**"Only here" brings the proposal along to the copy**, of a picture as of a figure. What the person says goes for that
copy alone (`ProposalAnswer.place`), and the old picture stays as it was. Nothing waits any more then: the line and the
list are silent. Whoever opens the old picture, or wants a second place of its own, still finds the proposal beside it. A
second answer takes the place of the first, for the assistant hears one.

### How one hears of it

`services/proposal-line.ts` says it in one line at the bottom of the window, "The assistant has a proposal for “Child”.",
and "Show me" opens the page with the picture, without the question where it is to change.

- **Once for each proposal**, also over a restart (`told.json` beside them): a line that comes again and again is one
  nobody reads. It stays 10 seconds. After that the proposal is on the page of its picture as before.
- **Never over a game or a dialog.** It waits until the game stops or the dialog is closed. Who has the page of that
  picture open sees the card, so nothing is said.
- **By the name the person knows.** A sheet has its names in one language, so the thing or the item of the Library that
  looks like the picture gives its name, in the language of the app when it has one there (`services/picture-name.ts`).
  Then come the names of the sheets we ship, which the app translates, and last what the sheet says. The list, the title
  of the page and "Seen on" ask the same.
- **Several are one line** that says how many, and it leads to the list.

**The list** (`proposals-dialog.ts`) has all that wait, each with its picture, its name and what the assistant says to it.
A row opens the page above the list, and "Done" leads back to it, so one goes through them one after the other. It is in
the main menu of every page and in that of the map, "Proposals of the assistant", and only as long as something waits (`win.show-proposals`).

## How it used to be

A clock beside Undo and Redo leads to the earlier versions of what is on the page. They are a row of small pictures,
the newest first: "Today, 14:05", "Yesterday", "Monday", "At first". One tap lays a version on the paper, and nothing
has changed yet; the first touch of the paper puts one's own picture back. "Take" is one step with one Undo, goes to the
friends like any stroke, and the version one left stands first in the row as "Just now". With a part marked only
that part comes back. A figure and clothes come back whole, and a figure brings the steps along that are on no paper;
where the side one sees was no different, the page goes to one that was. By keys: arrows lay one down, Enter takes it,
Escape closes the row. How the picture [moves by itself](moving-pictures.md#on-the-drawing-page) stays as it is: that is a
choice and no drawing, and has an Undo of its own.

On a phone the row lies in the place of the tools and the colours, and whoever draws on has them again. On a wide page it
is the column a proposal has, in a low one the column beside the paper. A proposal waits until the row is closed.

Three places have them (`services/earlier-pictures.ts`), and of several that look the same one is there:

- **Our starter packs**, as long as the app has the pack (`shippedSheetOf`). Nothing is stored for it.
- **The days** somebody built, which are kept with all files anyway (`EarlierDays`).
- **The sheet before the first stroke** since the game was opened (`PictureKeeper`, `EarlierDays.keepSheet`): for who
  comes back on the same day. The whole sheet and no picture alone, because its content is in the same store as
  the days, where each is there once.

Kept is 30 days, together with the days within 300 MB, the oldest first. It lies on the device beside the game, is not
shared with it, and there is none for a game outside the folder of the app. A version counts only when the sheet had
the same id, the same size of a tile and every picture of the page.

**The page does not open slower for it.** Which pictures were ever drawn on is in one small file (`drawn-on.json`,
`DrawnPictures`), and that alone says whether the clock is there: about 0.3 ms. The sheets are read when somebody
presses it. So the clock can be there with nothing different to show, after an Undo for instance; then the row says that it
has always looked like this. What was drawn before there was such a file is not in it until the next stroke.

Left out: a name for a version, a version for each stroke (that is Undo), deleted pictures.

## At every size

The picture gets all the room the size gives it; the rest goes where that leaves some
(`picture-page.blp`, three layouts of the same parts).

| Page | Layout |
|---|---|
| A phone upright | The picture over the whole width, below it steps, the preview, one ramp and the tools. "All colours" opens the ten ramps. |
| A phone on its side, a low window (wider than high) | The picture over the whole height, all else in one column beside it. No header: its two buttons and the name stand in the column. |
| A tablet held upright | As on a phone, with words under the tools. |
| From 860sp x 540sp, wider than high | Tools with words, the picture, and all ramps. |

`picture-page.probe.spec.ts` holds, for each of them, in the style and the font of the app and with large letters, how large a pixel is and that
no button is out of sight, with a row of three pictures too. `proposal-beside.probe.spec.ts` holds the same with a proposal;
on a phone on its side the column goes on below then. On a phone on its side that row has only the
names: with the small pictures the column would take the picture a quarter of its size. The six tools cost it one
point for each dot there, so that all of them stay in sight. The window of the app itself asks for a height of 480
(`application-window.blp`), so
on a phone on its side it is cut off, whatever the page does.

## A stroke on a figure

The pencil on the picture of a figure in the Library opens it (`draw-figure.ts`). The row of pictures is two groups then
(`paper-rows.ts`): where the figure looks, and standing or a step there. `figureWays` says which pictures these are.

- **The other side has no picture of its own in the row**, unless it is really another one: then it is Left and Right.
- **The picture before lies faintly below a step**, as it is now, so one sees what moves.
- **Everybody with that look changes**, and "Seen on: …" below the name says who. Where there are several, the person is
  asked first: "Change it everywhere, or only here?". "Only here" gives this one a copy of the whole sheet with its name
  (`giveOwnSheet`, `own-figure.ts`), and the page opens on that. Clothes are drawn for a look, so each item that was drawn for
  the old one is told to look the same on the copy.
- **"A figure like this one, but my own"** is therefore "Copy" in the menu of the figure, then the pencil and "Only here".
- **A stroke in the top row stays on the standing picture**, where a step has no room for it. One line says so, once
  each time the page is opened.
- **The walk plays in the view of the game** (`walk-button.ts`), with every step the game shows, and new after each
  stroke: the pictures are read when the next one is due. A tap lets the figure stand, and then it is the picture one
  draws on. With animations switched off in the system it stands until somebody taps.
- **No sign lies on a figure.** A walk that plays has none, unless somebody points at it or comes with the keys; one that
  stands has the sign to play beside it. Whoever is alone there, as the hero is, has the middle.
- Words stand beside the small pictures only on a desk with room for them; a screen reader says them everywhere.

Nobody draws twelve pictures. What somebody draws on the standing one goes along into its steps, and from the side
into the other side: `alongBetween` finds how the other picture shows the figure (a step is the same a pixel higher),
`changeAlong` says what a stroke is there. Both are in `packages/drawing` and know neither the page nor a sheet.

- A pixel goes along where the other picture showed the same, so what was drawn on a step by hand stays. Where the hand
  drew the very colour the standing one has, nobody can tell, and it goes along.
- In the legs only what is drawn there gets another colour; a new pixel beside them would hang in the air.
- Pictures less than three quarters the same, above the legs, are left alone.
- A step has no room for what is drawn in the top row; `isCut` says so.

It is one edit in all these pictures (`FigurePlace`), so one Undo takes it back in each of them, also when a friend drew
on one of them in between, whose pixels stay. For the friends it is one op for each picture, as for one of several tiles.

## A new figure

"Draw it yourself" stands beside "Picture from a file…" in the windows "New character" and "New thing" (`draw-new-look.ts`). The
page opens over the window, and "Done" makes what was drawn at once (`drawAndMake`, `own-look.ts`), with what the window says
by then: beside a map it is in the hand, in the Library its page opens. Whoever typed no name gets the one that stood there,
"Person" or "Person 2". Name and everything else can be changed there, so the window asks nothing that could not wait. With nothing drawn it leads back to the window. A figure gets a sheet with its name, the picture of a thing
goes to the other drawings. An Undo of the new thing takes the drawing out again and back onto the page, unless something else shows
it by now. Another drawing that was begun since is not written over. Whoever walks is drawn as a figure in both windows, everything else as one tile. Something to pick up has a row
for its picture, and the page is there.

For a figure:

- **The paper is empty, and the look that is picked lies faintly on it** (`PaperStart.guide`), from the same side. It gives
  the size and shows where head and feet go. In the small pictures it is only while
  nothing is drawn there, or nobody could tell the sides apart on a phone; it is never in the game. A copy would only be
  recoloured; whoever wants that copies a figure and takes the pencil there.
- **Each stroke is kept beside the game** (`figure-draft.ts`), as one file for all pictures, until the figure is made. One
  for a game, whoever it will be, and one for each kind of thing. It keeps its size and how tall it is in the game
  (`worldHeight`, in a note beside the picture), also when another look is picked the next time.
- **Each picture has an Undo of its own.** Whoever empties a step gets the one that is made for them again.

Somebody draws a figure standing, from the front, the side and the back, and one of these is enough. `figurePictures`
makes the twelve pictures of a walk from that, and `figureSheet` the sheet.

- **The steps are made anew after each stroke** on the standing picture, with one row of feet (`walkingPicturesCut`).
  What somebody drew or wiped on a step by hand is kept beside it as a change and lies on top. One cannot find it out
  afterwards: where the hand and the made step happen to have the same colour, it would be gone.
- **A figure may begin in the top row.** Then a step loses that row. The assistant's `make_set` refuses such a figure
  instead, for whoever draws by words can leave the row free.
- **A side nobody drew shows the front**, also from behind, or else the side, or else the back. A clear picture shows the
  first one of its side that has something on it. So nobody vanishes when they turn or walk.
- **What cannot walk stands still in its steps**: something one row high, as a first dot is, and more colours than
  `drawingOf` has letters for.

## Left out on purpose

Layers, blend modes, transparency in part, brushes wider than a pixel, text, filters. A picture is so
small that each of its pixels is a decision.

## What comes next

| Step | Status |
|---|---|
| A new picture of one tile for a thing or an item | **landed** |
| A project op in single pixels, so two people keep both their pixels; Undo that lasts as long as the game is open | **landed** |
| The page on a picture that is there; where the picture is used | **landed** |
| From a map: "everywhere" or "only here"; a tile shown three by three | **landed** |
| Pictures of several tiles, old ones and new ones to paint with | **landed** |
| A picture of several tiles as the look of a thing | open question, [`TODO.md`](../../TODO.md) |
| Line, box, circle | **landed** |
| Select and move | **landed** |
| A rough stroke becomes a clean shape | **landed** |
| A pen's other end | planned |
| Clothes for a figure, from the front, the side and the back | **landed** |
| What is drawn on a standing figure goes along into its steps (`goes-along.ts`, `FigurePlace`) | **landed** |
| A figure that is there: its sides and steps, the step before shown pale | **landed** |
| The walk plays beside it, with a pause | **landed** |
| A new figure drawn by hand | **landed** |
| Friends at one picture: who is there, and their pen | landed |
| Friends at one picture: their strokes as they grow, before the hand goes up | landed |
| The assistant proposes beside the picture of a thing or a tile, and nothing changes without a yes | **landed** |
| Asking the assistant for something different, with a mark and a few words | **landed** |
| The same for a figure with its sides and steps; a line that says there is a proposal | **landed** |
| A list of all proposals that wait; "only here" brings one along to the copy | **landed** |
| Earlier versions, and the beginning of a picture of our packs | **landed** |
| Steps of one's own for a picture that moves | **landed** |

## Related

- [Entity and appearance model](entity-and-appearance-model.md): what a look is and where it is chosen.
- [Collaboration](collaboration-and-multiplayer.md): project ops.
- [Responsive chrome](responsive-chrome.md): the two-finger gesture.
