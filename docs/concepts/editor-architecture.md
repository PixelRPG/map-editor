# Editor Architecture — GTK View, ECS Model+Controller

> Status: tracked in the [phase table](#where-this-is-implemented) — the single source of truth for what's landed vs planned. The ECS model is also the basis for external control (D-Bus/MCP).

The map editor runs the same Excalibur ECS world that the game runtime uses. Rather than maintaining two parallel state representations — editor state in widget instance fields, runtime state in ECS components — **all session state lives in components on a session-singleton entity in the engine's world**. GTK widgets become thin, subscribing views.

This is the foundation for the runtime-mode flow in [`runtime-modes.md`](runtime-modes.md), and the prerequisite for the future "in-game editor on consoles" port path. It also unblocks Undo/Redo and any future multi-cursor / live-collaborative work without architectural churn.

## Why this exists

Before the migration, the editor's session state was fragmented: `SceneEditorView` owned the active tile/layer in instance fields, `ApplicationWindow` owned project + zoom state, the engine's `MapEditorComponent` held tile-level shadow state, and `TileEditorSystem` pulled editor state through a maker-provided callback. State was duplicated, subscriptions were ad-hoc (GObject signals on individual widgets), and any non-GTK frontend (browser-export editor, future console in-game editor) would have had to reimplement the state plumbing from scratch.

**Goal**: the engine's ECS world is the single source of truth for editor session state. GTK widgets observe, render, and emit "intent" — they don't *own* state.

The engine side of this is shipped (session-singleton, `SessionState` subscription bridge, the editor-state components, the `Command`/undo machinery). Widget adoption is complete: `SceneEditorView` writes the active tile/layer through the engine and reads them back off the components, holding no copy.

## The three-layer split

```
┌─────────────────────────────────────────────────────────┐
│  VIEW       Adwaita widgets, BLP templates, GObject      │
│              signals, Floating-OSDs, Inspector tabs      │
└────────────────┬───────────────────────────────┬────────┘
                 │ subscribe / re-render         │ emit "intent"
                 ▼                               ▼
┌─────────────────────────────────────────────────────────┐
│  MODEL      ECS components on a session-singleton entity │
│              in the engine's Excalibur world             │
└────────────────▲───────────────────────────────┬────────┘
                 │ mutate                        │ query
                 │                               ▼
┌─────────────────────────────────────────────────────────┐
│  CONTROLLER ECS systems (TileEditorSystem,               │
│              SelectionSystem, UndoSystem, …)             │
│              + the kind-specific runtime systems         │
└─────────────────────────────────────────────────────────┘
```

- **View**: stays GTK. Adwaita gives us free theming, accessibility, focus management, keyboard handling, screen-reader support, animations. Replacing that is not worth it for the foreseeable future.
- **Model**: ECS components on a singleton entity named `session-state` in the active scene's world. Add/remove components to toggle state.
- **Controller**: ECS systems read input (via the engine's event bus + Excalibur's pointer/keyboard) + the model components, then mutate the model. They never touch GTK directly.

## What lives where

### In ECS components (the new home)

Editor-state components, all on the session-singleton entity:

| Component | Purpose | Former home (pre-migration) |
|---|---|---|
| `ActiveToolComponent` | `{ tool: 'select' \| 'pencil' \| 'eraser' \| 'eyedropper' \| 'object' }` (see note below) | `engine.setEditorState({ tool })` callback |
| `ActiveTileComponent` | `{ spriteSetId, spriteId }` | `SceneEditorView._activeTileId` field (removed — the view reads the component) |
| `ActiveLayerComponent` | `{ layerId }` | `SceneEditorView._activeLayerId` field (removed — same) |
| `ActiveObjectComponent` | the armed object brush (entity `defId`) | new with the object tool |
| `ActiveZoneComponent` | `{ zoneId }`, present while zones are edited (see [below](#zones-under-the-same-tools)) | new (built ECS-first) |
| `SelectedPlacementsComponent` | selected placement ids | new (built ECS-first) |
| `UndoStackComponent` | `{ commands: Command[], cursor: number }` | new (built ECS-first) |
| `EditorModeComponent` | (marker) | see [`runtime-modes.md`](runtime-modes.md) |
| `RuntimeModeComponent` | (marker) | see [`runtime-modes.md`](runtime-modes.md) |
| `SpawnOverrideComponent` | `{ tileX, tileY }` | see [`runtime-modes.md`](runtime-modes.md) |

The set is intentionally small — anything that doesn't qualify (see below) stays in its natural home.

> **Note on the tool union:** the shipped set is `select | pencil | fill | eraser | eyedropper | object`. `select` is the default — read-only click-to-select that picks the topmost `ObjectPlacement` at the clicked tile (mutating `SelectedPlacementsComponent`) and emits `PLACEMENT_SELECTED` for inspector sync; a click of the `pencil` on a thing one sees in the game does the same; selecting tiles is not planned: `eyedropper` takes a piece of the map as the brush instead (below). `object` stamps the armed object brush (`ActiveObjectComponent`) onto the clicked tile. Rect and event tools remain deferred. A future tool extends the `EditorTool` union in `packages/engine/src/components/active-tool.component.ts` and adds one entry to `TOOLS` in `PixelRpgToolGroup` (`packages/gjs/src/widgets/editor/tool-group.ts`) — an icon in `TOOL_ICONS`, a verb and an accelerator key. The group's `Adw.ToggleGroup` never writes engine state itself: a click activates `win.set-tool`, and the action's change-state handler calls back into `setActiveTool`, so the action stays the single writer.

> **Tiles with holes:** on a layer "Below the hero" a tile whose picture lets something through (`SpriteSetResource.hasHoles`, read from the sheet's alpha) keeps the ground tile under it: the cell holds `[grass, flower]`. A second one replaces the first, a full tile replaces both, and the eraser takes the top one first (`buildPeelCommand`). Pencil, stamp, fill and the programmatic paint share this rule (`layTile` in `services/tile-holes.ts`). It is applied while the command is built, so the payload carries the result and a peer never looks at the picture itself. The other planes replace the cell: the ground lies on a layer of its own there. Maps made earlier keep the cells they have.

### A piece of the map as the brush

"Pick" takes more than one tile: a mouse drag with it, or a finger that holds and then slides with any tool, draws a frame on the map (`systems/piece-framing.ts`, drawn by `services/piece-frame.ts`). What is in the frame becomes the armed stamp, so there is still one brush: `TileStamp.piece` holds, per layer, the stacks of `{ spriteSetId, spriteId }`, and `spriteIds` is the same block seen from above with the ids of the open map (`EditorSession` renews them when another map opens). `services/map-piece.ts` owns the rules:

- **What is taken:** the tiles of every layer that is shown and not locked, at most `MAX_PIECE_SIDE` each way. The signs, doors and people on these layers come along (`MapPiece.things`), all but the player's start: a map has one. The host is told how many (`PIECE_TAKEN`) and offers the piece without them.
- **Where it goes:** on its own map, back to the same layer. On another one by depth: the same plane and the same place in it from below, else the nearest plane. A closed layer takes nothing. An empty cell changes nothing.
- **How it is laid:** one `PaintCellsCommand` whose cells name their layer, planned per layer like every other stroke, so holes, floor and ground brushes behave as with the pencil. One undo step. Each thing is an `object.place` of its own with a new id (`services/piece-things.ts`), joined to that step (`partOf` of `COMMAND_EXECUTED`), so an older peer understands all of it. A copy keeps what "Copy" of one thing keeps, its door's target and its flags too; the stops of a round move with it. One that is there already is not put there twice. `PIECE_LAID` says what could not go where it was taken from.
- **Sheets:** tiles are named by sheet, never by id, so another map cannot show a wrong picture. A sheet the map lacks is asked for with `PIECE_SHEETS_WANTED`; the host attaches it before it returns (`ProjectStore.mapSheets.attach`, sent as `map.spritesets.set` ahead of the tiles). If it cannot, nothing is laid.

The bucket lays a piece, or a block of the sheet, over and over (`buildPatternFill`). The chosen layer says how far the region goes; in it every layer of the piece gets its part. One copy has its top left at the clicked tile, where the pencil's ghost shows it, and a gap in the block leaves what lies there. Things are not repeated: the bucket lays tiles. It is one command, so one undo.

The maker keeps the pieces of the open project in the "last used" strip (`widgets/scene-editor/held-pieces.ts`). They are not saved. A block out of the tileset, dragged or taken whole by a tap, is another thing: it names a place on the sheet (`block:12,9,1x2`, `widgets/scene-editor/sheet-blocks.ts`), stays there like a tile and is saved with the last used brushes.

### Houses of any size

Somebody takes a building from the Brush page, a house, a gable house, a castle, a market stall, a room or a cave, and pulls it on the map as big as they want it. A tap lays the smallest.

- **A plan, not a picture:** `BuildingPlan` (`packages/engine/src/resource/building.ts`) has every column and row of a house once, and says which of them repeat. `buildingStamp` makes a piece of a map of it in any size, pure, so the preview, the map and the assistant get the same one. The door is in the middle, left of it for an even width; windows are the same on both sides. `windows` is also what lies on a counter: several tiles take turns, and `among` counts only some columns, as the wall between the towers of a castle. `mixed` names tiles that take turns, so that the rocks around a cave do not repeat. 
- **The sheet says which buildings it has:** `SpriteSetData.buildings`, each a plan with a name, the words somebody may type for it, and names for its parts and colours (`SheetBuilding` in `packages/engine/src/resource/sheet-building.ts`). So every sheet can have some: the starter's has six, drawn in `scripts/roguelike-buildings.mjs`, and the one of `games/harvest` its red house, which gets wider by two columns with its painted door once. The Brush page and the assistant take them from all sheets of the map, and where two sheets are the starter's, from the first. Somebody says it of a picture they drew (next point), and an assistant of one it draws ([A building somebody draws](assistant-tools.md#a-building-somebody-draws)). Names of the games that come with the app are shown in its language (`services/shipped-building-names.ts`), any other as it was written.
- **A building is one thing:** where its smallest size is a picture of several tiles too (`pictureOfBuilding`), a tap on that picture takes the building, a search finds the two once, and the assistant's palette names only the building. Its door looks as it is drawn: only what is made of the starter's sheet gets the door of the starter (`doorOfBuilding`).
- **What is wrong in the list costs one building**, never the sheet: `isSheetBuilding` says what can be built, the file keeps the rest, and the Checkup names it (`unreadBuildingsOf`). A building whose tile was taken out is not offered, and a colour that lacks one is left out (`planOf`).
- **One made of a picture has the id of that picture** (`buildingOfPicture` in `apps/maker-gjs/src/services/growing-picture.ts`), `picture-` and its first tile, not of its name. The lists of two people are merged by id (`SHEET_LISTS` in `project-operations.ts`): two who make one each in the same moment both keep theirs, and two who make one of the same picture have one, that of whoever came later. An app before `PROJECT_SNAPSHOT_VERSION` 22 would make two of it. A building of before keeps the id it has, and an entry nobody can read stays. Whether its edges fit where it repeats is asked of the picture (`jumpsAtEdges` in `packages/drawing/src/comes-again.ts`).
- **Somebody says it of their own picture** with "Size and colours…" on the Brush page (`win.pull-larger`), which is there while a picture of several tiles, or a plain building, is in the hand (`pictureToPull`). The word "building" is nowhere. The page (`packages/gjs/src/widgets/pull/`, `services/pull-larger.ts`) shows the picture larger already, with a corner to pull, and beside it the drawing with a handle for each column and row: blue ones come again. It begins with a guess (`packages/drawing/src/what-fits.ts`): where the door is, and which columns and rows have no seam when they come twice. A tap on the drawing says where the door is, and it comes once.
  - **Also after drawing:** whoever pressed Done on a picture at least three tiles wide, a new one or one they drew on, gets a message with the same button (`_offerLarger` in `services/map-pictures.ts`). It goes by itself, comes once for each picture while the app is open, and never for one that grows already: it may as well be a tree. A button on the drawing page would stand in the way of everybody who draws a bush, and there the picture is not finished yet.
  - **In the hand only once the map has it:** an open map reads a sheet again by itself after a picture was added. Until then a tap would lay nothing, so `MapPictures.paintWith` waits for it (`Engine.sheetsAreRead`).
  - **Where nothing fits the app paints what is missing**: one piece on each side of the door, or one in the middle, each row of it in the colour that is beside the door, and the page says so. "Paint the pieces yourself" opens the drawing page for them. They lie on the sheet beside the picture and belong to the building; the picture itself is never changed (`services/pulled-picture.ts`, `pull-on-sheet.ts`, `keep-pull.ts`). When somebody draws on the picture later, the pieces the app painted follow, in strokes, so that friends get them; pieces somebody painted stay. Undo takes back building and pieces as one step.
  - **Two people:** whoever has the page open sees what the other one draws, and the guess is made again as long as nothing was tapped. When the picture is deleted the page closes and says why. When both press Done, the later one counts as a whole. Nothing of it needed a new word between two apps.
  - **Houses on maps stay** when the building changes or is given up ("Do not pull it any more"): a map has tiles. So a painted piece that a map shows stays on the sheet.
  - **In other colours** (`services/looks-in-work.ts`, `packages/drawing/src/house-parts.ts`): below the handles stands the house itself in up to six other looks, and somebody taps the ones it comes in as well. "Your own" takes a colour for roof, wall or door. Which part is which the app finds by where each colour is; what it does not find is not offered, and without a door there is no such row, for it may as well be a tree. Nothing is chosen at first, and then the sheet is as if nobody had asked. The one tapped last is on the large picture, has the thicker frame, and is the colour of the house in the hand after Done; the page opens again with the one in the hand. A tap on the one on the large picture takes it out.
    - **One look is the whole house:** in a drawing roof and wall share tiles, so they cannot change one by one. All looks are one part of `SheetBuilding.colours`, with a tile for each tile of the house. The assistant's `colours` counts its tiles the same way (`services/looks-beside.ts`).
    - **A look is a rule and no picture** (`packages/drawing/src/recolour.ts`): which colour becomes which. The page reads it back from the tiles. So pieces the app paints have every colour, and what somebody draws on the house later goes along, a new shade of the roof as well (`MadeOfPicture`). A tile somebody drew on in one look only stays as it is.
    - **A look a map shows stays**, with its tiles, and the page names the map: a house is found on a map by its tiles.
  - **Do the windows come more often, too?** Two pictures ask it below the drawing, only where a window and a plain wall can take turns without a seam (`likelyTurns` in `packages/drawing/src/what-fits.ts`), and "No" is marked, for that is what happens without an answer. "Yes" puts wall and window once more behind the window as a block that only comes in as the house gets wider (`withTurns`). It is made of the tiles the picture has, so every colour and every later stroke is in it, and the sheet needs none more. `BuildingPlan.windows` is for windows that are a tile of their own on a bare wall.
  - **The smallest size is the picture, whatever one taps:** a block may have columns that are in it and others that are not, a painted piece or a wall that takes turns. `columnsOf` in `building.ts` lays the first ones once, and the whole block for each step.
  - **Not for a building with rooms, windows that are tiles of their own or parts with colours of their own**: the page cannot show those, and would lose them (`isPlainPull`).
- **Pulling** (`systems/building-pull.ts`) is a drag of its own (`'build'` in `drag-router.ts`). The size stands above the frame, or below it where a toolbar lies over that place or the screen ends (`labelTop` in `services/piece-frame.ts`), the house shows itself as it will be, and nothing is on the map before it is let go. The frame ends where the map or the part of the canvas one can see ends. A second finger gives the pull up.
- **The corner stays in reach.** As long as nothing else is done, pulling the blue corner changes the same house. That takes the step back first (`STEP_BACK_WANTED`, answered by `CommandHistory` only for the newest step), so it is one step and one undo, however often. Friends see the house gone while it is pulled again. Once a friend has worked on it the corner is gone and the house stays as it is; work of theirs elsewhere on the map does not matter. It survives the "Select" tool, which the maker takes by itself after a door was laid, and looking around; another tool or brush, a tap or any edit ends it. A house that stands for longer is not pulled any more.
- **What is there already** (`services/lay-building.ts`): a picture of several tiles with any part inside the walls goes as a whole, and so does what lies on the other open layers there. What is only behind the ridge, a crown in front of the walls and everything on a locked layer stays. All of it is one step.
- **What is above the hero** is laid open (`solid: false` on the tile of the map): the sheet calls battlements and the cloth of a stall walls, and one walks behind them all the same.
- **Never without its top:** a map without a layer above the hero gets one in the same step, as for a tree (`bringRoof` in `services/map-piece.ts`).
- **The castle** keeps its two towers of three columns, and the wall between them grows. **The market stall** is always three rows high and has no door: between the cloth and the counter somebody can stand, and [sells over it](runtime-modes.md#talking-over-a-counter).
- **In a room and a cave one is inside** (`BuildingPlan.inside`): the lowest drawing is the floor, all over it, and what stands on the floor is a wall. Where the way out is the wall is open, with a door in a room and as a mere gap in a cave (`hasDoor`). Both lie flat, with nothing above the hero, so a map needs no layer for that. The floor makes room like the walls: what lay there goes. A start on the floor stays, and one in the walls goes to the tile inside the way out. They are empty; the furnished rooms are those behind a door, below.
- **Who stands where a house comes steps aside**, in the same step, each to a tile of their own (`whoStepsAside` in `services/lay-building.ts`, `freeArrival` in `services/free-arrival.ts`): a start to the tile before the door or the nearest free one, people, enemies and animals (`isFigure`) to the nearest free one, but not before the door. Inside a wall nobody gets out. A round keeps its stops; one that lies in a wall then is shown as for any other wall, when the round is. Signs and other things under the walls stay where they are.
- **The assistant builds them by name** by the same rules ([Painting a map](assistant-tools.md#painting-a-map)): `roomForBuilding`, `cellsOfPiece` and `whoStepsAside` ask only for a map, not for a scene.
- **Colours:** each part has as many as the sheet has pictures of it: wall, roof, the floor of a room and the rocks of a cave four, the flags of a castle three, the cloth of a stall two. They are on show only while a building is in the hand. The next one with such a part begins with the colour chosen last; that is not saved. The wall of a castle and of a cave is a part of its own and begins grey.
- **Where they are on the page:** in a row of their own below the ground brushes, with the colours below. In the half-open sheet of a phone (360 × 640) such a row would leave one row of tiles of nearly two (with letters 1.25 times as large 0.9 of 1.75), so there they begin the row of the ground brushes, and the colours are in the place of the planes, exactly as tall (`building-strip.ts`). Six pictures would push the grounds out of sight, so there it is the last used building as a picture, and beside it one button, "Buildings", that opens all of them with picture and name. Two grounds stay in sight; with letters 1.25 times as large the second is cut off by a third, for the button for a ground of one's own stands before them. The search finds them by their words, too.

### What belongs to a house

When a house is moved (`services/move-house.ts`), its tiles and the things on it go along. Two things belong to it that name no house, so they are known by where they lie (`services/house-belongings.ts`):

- **An area** goes along if it touches the house and no tile of it is more than one tile from it. So one around the bakery with the tile before its door goes, and one over the whole square stays. It goes as a whole or not at all. At the new place it counts before the area that is there, as if it was painted, and the edge of the map cuts it. On another map it gets another id where that one is taken. `zoneSteps` makes the commands of it.
- **Where the camera looks**: a tile of the house, its roof too, for a scene that shows the roof means the house. The step does not name its map, it is the one its list runs on (`listPlaces` in `format/looks.ts`). So the look goes along only where the list runs on this map alone: of a thing there, of one of the library that stands nowhere else, of a routine only such things call. An item is used anywhere. What is not certain stays.

### Moving a house by hand

With the Select tool, a house or a picture of several tiles like a tree is **marked first and then dragged** (`HouseDrag` in `systems/house-drag.ts`), the same for mouse, finger and keys. A drag on one that is not marked moves the view, as everywhere. Where a thing stands on the house the first tap is for the thing, and a second one on the same place is for the house. "Move" is in the menu of a right click or a long press, and on a phone above the tools; then the next tap says where the tapped tile goes, and the view may be moved in between.

- **While it is held** it is off the map, so its old place is empty with a dashed line, and it is seen through at the new one (`services/house-marks.ts`). `lookAtPlace` (`services/house-place.ts`) says what it would do there, by the rules by which it is then laid: red lines on what goes, with the names of it above the frame (`HOUSE_ROOM_WANTED`, the host knows the words), a red box on signs and other things that would be in its walls and stay, and an arrow where one comes out, red where nobody can. It stops at the edge of the map.
- **The view goes along at its edge**, for a house and for a thing, by mouse, pen and finger (`ViewAtEdge` in `systems/view-at-edge.ts`, the numbers in `services/edge-speed.ts`). It begins in a zone along the edge and gets faster towards it, in pixels of the screen a second, so zoom and frame rate do not matter. What was taken in that zone has to go nearer to the edge first, or leave the zone once. The zone counts from the bars that lie over the map at its top and bottom (`getCoveredAreas`) and from an open sheet. It ends at the edge of the map, on letting go, Escape and a second finger. With the keys the view follows so far that the whole house is seen.
- **Nobody hears of it before it stands.** The house is taken out of its `StrokeSession` and laid by `layHouse`; the tiles are one command, and the things, the area and whoever steps aside are parts of it (`partOf`), so one Undo takes all of it back. A friend sees only the pointer until then. It follows the rules of [a stroke](#a-stroke-in-progress), with one difference: it never becomes a step before somebody lets go. Saving and an edit by the assistant find it where it stood, and the next move of the pointer takes it up again; an edit of a friend goes in below it, and where that changed the house itself, the drag is over and the mark goes.
- **What leads to it or looks at it, on every map**, is the project's and not the map's. The host hears `HOUSE_MOVED` and lets it follow (`services/house-followers.ts` in the maker): on the open map as parts of the step, everywhere else through the project store, back with Undo and there again with Redo (`MadeWithSteps`). What somebody else changed since stays. Where all lists of a game are, and where they run, is in `services/list-owners.ts`; the `move` of the assistant walks over the same ones.
- **A house that makes room as a whole takes along what is a part of it** (`goesWithHouses` in `services/house-goes.ts`), in the same step: what is only seen or read there (its windows at night, a sign, what one sees in the shop window), its door, and its area. People, items, chests and whatever changes something in the game stay, and so does what the rest of the game needs: a scene looks at it, a task asks about it, or one comes in there from elsewhere (`NEEDED_THINGS_WANTED`, `services/needed-things.ts` in the maker). Its door is named first above the frame. The room behind it and its door back stay, and the Checkup says when nothing leads to that map any more. A building that is pulled over a house follows the same rule (`layBuilding`), and so does [the assistant](assistant-tools.md) (`partsOfHouses`). Half a house is still one and keeps everything.
- **Delete and Copy** are where they are for a thing: in the menu, above the tools of a phone, and Delete on its key (`Engine.askOfHouse`, `HOUSE_ASKED`). Neither asks before, since one Undo takes it back.
  - **Delete** takes what is a part of the house by the same rule (`partsOfHouses`), and what somebody painted on it; the ground closes as it does for the assistant's `nothing`. The message names the room its door led to.
  - **A copy** waits for the next tap and shows the same as a move, but for the dashed line: the first stays where it is. It has the parts of the house only (`withPartsOnly`), or people would be there twice and a chest could be emptied twice. Its area gets a number ("Bakery 2"). Its door is a copy like any other: it leads where the first one does, and the maker offers a room of its own where it can make one. What leads to the first or looks at it stays with the first. Escape, or Delete while it hangs on the pointer, gives it up.
- **What it was put down on is not its own.** While it stays marked, moving it on leaves that there. Whoever marks it later means all that is in it.
- **One with a part on a locked layer** can be marked and says why it stays. While its roof is hidden it is no house to a tap.

### Furnished rooms, and what all of them share

A furnished room is a piece of a map in one size (`apps/maker-gjs/src/services/ready-made.ts`). For the rooms and the buildings of any size:

- **Drawn as text:** each is rows of `column,row` in the starter's sheet; the buildings are written into it as numbers of tiles. They are offered where a sheet of the map is a copy of the starter's (`ownCopyOf` in `starter-names.ts`, so in older games too) and still has every tile of them. Whether it is one is asked of its pixels, cell by cell: more than half of them look as they came. A copy from before the sheet said which buildings it has borrows the starter's list, also after somebody drew on it, so `keepBorrowed` does not write it; a list of its own, also an empty one, borrows nothing. So somebody can draw on some tiles, and a house then looks as they drew it, like the houses that stand on a map already. A tile they wiped takes its house from the search until an Undo brings it back. Nothing is written down for it, so two people who have the same sheet are offered the same.
- **Heights:** of a house only the ridge of the roof is above the hero, who walks behind it. All below it is on the ground and solid.
- **The door is a thing of the game:** one of its doors that leads nowhere yet and needs no key, else a new "Door" in its library. That one is made when the house is taken into the hand, because a piece names its things by id, and stays in the library when the house is not laid.

**The rooms behind** (`ROOMS` in `ready-made.ts`, `room-behind.ts`) are drawn the same way, but each becomes a map. The choice of a door's target offers one as "Make a room inside", with a picture: first when the door is one of a house or a cave, below the maps and before "New map" else, also for the doorway of a room, furnished or pulled and in any colour (`drawnColours`), where one mostly wants the way out, and not at all where the houses are not offered or the hero could not come back out.

- **Which room:** the tiles around the door say so (`outside`: words of the sheet, or cells where the sheet calls them something else). A door that stands alone gets the first room.
- **No question and no trip:** the map has its name, its furniture and the door back from the start, so it reaches a friend as one new map. The first door is pointed at it by the same command as any other choice (`ArrivalFlow`, `MapChoice.arrival`), and the person stays on their map.
- **Also found by a search:** "room" and "furniture" on the Brush page find them as pieces, beside the empty room of any size, for a map somebody made before its door. Such a room has a door of the game in its doorway, which leads nowhere until somebody says so.
- **One undo:** a map is no command, so `MadeWithSteps` remembers which step led a door to which room (`roomMade`). When that step is undone the map is deleted, when it is redone the map comes back, both by `GameMaps.removeMap` and its way back. It stays when it is not as it was made, whoever changed it, and when another door leads there or the game begins there (`mapsParting`, `services/step-maps.ts`).
- **One way back is enough:** a map that has a door leading here already gets no second one, whichever door it is (`doorTo` in `services/door-sides.ts`). The list of maps says so on its row, and after the choice a message leads to that door. The switch for a door back stays on, or a new map would get no way out.
- **A pair is deleted as a pair, if one wants:** whoever deletes a door is told that the door on the other map still leads here, with "Delete it too" (`doorLeftBehind`). It is said at the delete and not in the Checkup: later nobody can tell it from a one-way door that was meant so.
- **Eight tiles wide and high**, the most a phone held upright shows whole.
- **One more:** add an entry to `ROOMS`, or to `scripts/roguelike-buildings.mjs` and its tiles to `roguelike.json` as the import writes them; the specs beside them say whether it is closed all around, can be walked and has every tile. Its name needs a German one.

### What is above the hero

One walks behind a tree. A picture of a sheet says how many of its upper rows are above the hero (`SheetPiece.above`), and the pencil lays these on a layer "Above the hero", the rest on the chosen one (`services/tall-piece.ts`). It is a `TileStamp.piece` like a copied piece of the map, with two layers instead of the map's own, so there is one way to lay it: one `PaintCellsCommand` whose cells name their layer, one undo, and a friend's app needs to know nothing about pictures.

- **Which layer:** the lowest shown and open one above the hero. A map without any gets one, called "Above", in the same step. If all of them are closed, the crown is left out and the app says so. With the chosen layer itself above the hero, all of it lies there.
- **What stops the hero:** the trunk. A crown on a layer above the hero is no wall, also when the sheet calls its tile one (`MapResource.isCrown`, `blocked-tiles.ts`): the same tile is a wall where it lies flat.
- **The eraser** takes the whole picture, the frame shows that before. After painting over a trunk its crown stays; one rub takes it.
- **The bucket** fills with the picture on both layers.
- **The starter's sheet** has it for trees, cupboards, mirrors, tall windows, tents, the statue, pillars and roofs. Walls, battlements and banners stay flat: on them it would open a closed house from behind.
- **Older maps** stay as they are. The engine reads only what the game's own file says, and a game that borrows the starter's pictures borrows them without `above`, also once they are written into it.

### The edge of the map

The map has a handle beside each side (`services/edge-handles.ts`), with every tool. One that draws keeps every tile of the map: with it only the part of the handle outside of the map can be taken, so a stroke may begin right at the edge. A drag of one, with the mouse or a finger, shows the size the map would get (`systems/edge-drag.ts`) and ends in `MAP_EDGE_DRAGGED`. The engine changes nothing: the host does it at once when nothing is lost, else it opens the size dialog with these numbers, which names what would go.

New cells go on with the ground that lies at the edge (`continuedGround` in `services/map-continue.ts`): water beside water, a path as a path, with the border tiles the ground brush would lay. Ground is a tile of a terrain or the floor itself. Beside anything else, a bridge or a wall, the next cell along that edge decides, and where none is ground the new cells get the floor.

> **The floor under what is erased:** a map may name the tile its ground is made of, `MapData.floor = { layerId, spriteSetId, spriteId }`. On that layer a cell is never left empty: whatever takes the last tile away puts the floor there instead (`onFloor` in `services/tile-holes.ts`, `buildEraseCommand` in `services/terrain-paint.service.ts`), and erasing the bare floor changes nothing. So "paint, then erase" gives back the meadow for a path or water too, whose own tiles replaced it. The rule is applied while the command is built: the payload carries the floor tile, undo and a peer need to know nothing. A map without `floor` behaves as before. The blank starter and every new map with a floor tile have one. `SetMapFloorCommand` (`map.floor`) names another one for a map that is there; the tiles are an edit of their own. See below.
>
> **Another ground for a whole map** is "Ground of the map…" in the "⋯" over the open map, beside its size, and the assistant's `ground`: one piece of code for both (`services/map-ground.ts` in the maker). It is over the open map alone, because the map is the preview, and not among the brushes, where a tap already means "paint with this". The list (`widgets/world/ground-choice.ts`) shows each ground as it lies, those of the map's own sheets first. What is laid comes in the place of the old ground on every layer of the ground, by name, for a meadow has several pictures; other grounds, paths with their edges, things and people stay. The tiles are one edit, and the floor of the map joins it, so one undo takes both (`stepOnOpenMap` in `own-map-edit.ts`). Nothing is done by halves: a ground with holes, or a layer that is locked or hidden, is said instead. Three things are said because nobody could know them: that one cannot walk on a ground, that a path of the chosen ground can no longer be told apart (a map knows tiles and no more), and which ground keeps its edge because that is drawn with a ground of its own, as the water of the starter. It can be done in a run as well, and the friends in it have the new ground at once.
>
> **A map need not begin at cell (0,0):** `MapData.origin` names the cell at its top left, absent = (0,0). Room added above or on the left gives it negative cells; nothing on the map is renumbered. So doors of other maps, rounds, walks, `camera-look-at`, saves, steps to undo and edits that are on their way between two people all keep meaning the same cell. Whoever asks for the extent of a map uses `services/map-bounds.ts` (`isInBounds`, `mapPixelRect`, …); comparing with `columns` and `rows` alone is wrong for such a map. Tiles of a plane carry the cell of the map as their `x`, `y` (`PlaneTileMap`). On the World page `editorData.atlasX/atlasY` is the place of cell (0,0), so the card reaches further out and what was there stays put (`cardCorner`).
>
> **Where a map ends** is drawn while it is edited (`MapEdgeSystem`): an empty map would look like nothing at all. A map that was just made begins with the hand empty, and one with nothing on it with the fill tool and a hint, so that one tap gives it a ground (`services/new-map-hand.ts` in the maker).

### In ECS systems (controller)

Systems query the singleton instead of accepting state via callbacks:

| System | How it consumes session state |
|---|---|
| `TileEditorSystem` | queries `ActiveTool / ActiveTile / ActiveLayer / ActiveObject` components; hands over to `ZoneEditing` while `ActiveZone` is there. It turns pointer and keys into a `TileHit` (`services/tile-hit.ts`); what a tool does with it is `TileTools` (`systems/tile-tools.ts`), a stroke `BrushStroke` (`systems/brush-stroke.ts`), a question the next tap answers `systems/tap-questions.ts` |
| `CameraControlSystem` | direct pointer events — camera state isn't editor state |
| `ObjectSpawnSystem` | walks placements at activate; no session state |
| `PlayerSystem` | gates runtime behaviour on `isWorldAlive`; spawn resolution prefers `SpawnOverrideComponent` per runtime-modes.md |
| `TriggerSystem` | effects fire only in runtime because its source events come from the `isWorldAlive`-gated `PlayerSystem` |

New systems landing as tools / features grow:

| System | When |
|---|---|
| `SelectionSystem` | when "select" tool gains semantics beyond paint |
| `UndoSystem` | once we have command-shaped operations |
| `BucketFillSystem` | when bucket-fill tool lands |

> `BucketFillSystem` is not shipped: the fill is a command `TileEditorSystem` builds. Nor is a marquee selection of tiles: a piece of the map is taken as a brush instead (above).

### Zones under the same tools

There is no zone tool. While `ActiveZoneComponent` is on the singleton, the known tools work on the map's zones (`systems/zone-editing.ts`), and an overlay shows them (`services/zone-overlay.ts`). Its `zoneId` is the zone they draw, or `null` when none is chosen yet.

| Tool | On zones |
|---|---|
| Paint | adds cells to the armed zone, and takes them from the zone that had them. With none armed a drag pans |
| Erase | takes cells out of every zone |
| Fill | gives the area to the armed zone. The borders of the zones bound it, not the tiles |
| Pick, long press | arms the zone under the finger |
| Select | as always |

- **One question, one answer.** Arming a tile, a terrain or a thing removes the component, in the setters of `EditorSession`. The armed tile stays when a zone is armed, so it is back when zone editing ends.
- **Before the layer.** A zone is on no layer, so the tools ask for zones before they look at the active layer and its lock.
- **A drag changes the map once, at its end.** Until then only the stroke is drawn. On release it becomes one `zone.paint`, worked out from the map as it is then, so what a peer painted during the drag is in its undo. A second finger drops it.
- **The map decides what is armed.** After every command, whoever made it, a zone that is gone leaves `zoneId: null`. The stroke is dropped when its zone goes. For everything else see [a stroke in progress](#a-stroke-in-progress).
- **Session only.** Which zone is armed is never saved and never sent.

#### The Zones page

The third page of the Brush switch (Tiles · Things · Zones) lists the zones of the open map: colour, name, size. A tap arms a zone and picks Paint. "New zone…" asks for a name, creates the zone as one `zone.edit` (`Engine.addZone`) and arms it.

- **The list follows the engine.** Which page of the switch shows and which row is checked are read off `ActiveZoneComponent`, so Pick, a delete, an undo and an armed tile move them like a tap does.
- **Leaving ends zone editing.** Going to the Layers or Selected page, or choosing Tiles or Things, removes the component. A test run swaps the pages by itself and puts them back, so it does not count.
- **A way in by key.** `Z` (`win.edit-zones`) opens the page with the focus on the armed row. The same action arms a zone by id over Control.
- **The brush chip** names the zone and its colour while zones are drawn.
- **Name, music and mood.** The "⋯" on a row opens one zone's dialog (`zone-dialog.ts`, a sheet on a phone). Music counts when picked ("Same as the map" takes the key away), a name on Enter or close, and only one that was typed there, so a peer's rename is not written over. "Delete zone" acts at once and the toast offers Undo. With the `audio` system off the music row is insensitive and says so. The mood row (`mood-picker-row.ts`, the same one as on a map in World) stays usable: it names what the zone has from its map ("Same as the map: Night"), and a mood with a colour switches `atmosphere` on (`services/mood-edit.ts`). Its list shows this very map once per mood, one drawing with the colour of `MOOD_COLOURS` over it.

### The map by keyboard

Somebody without a mouse or a finger builds the map with a **tile cursor**.

| Key | What it does |
|---|---|
| Tab, Shift+Tab | into the map and out again, to Play and the side pages or to the header |
| arrows | the cursor goes one tile; the view goes along, no further than it has to |
| Enter, Space | a tap with the tool in the hand; held down it is still one |
| Shift + arrows | the mouse button held down until Shift is let go: a line with Paint and Erase, a frame with Pick, a thing or a marked house taken along with Select; with the other tools the cursor only moves |
| Menu, Shift+F10 | the menu of the thing below the cursor, or of the ground there, as a right click opens it |

- **One path for both.** `KeyCursor` (`systems/key-cursor.ts`) names tiles, a pointer names places on the screen; `TileEditorSystem` turns both into a `TileHit`, and from there on everything is the same: guards, commands, one undo step for one line, what friends see. It goes by tiles because a place behind the chrome is still a place.
- **`MapCursorComponent`** on the session singleton is where it is and whether it shows. It shows from the first key on and goes when a pointer moves or presses. It is never saved or sent; friends see it as the cursor everybody has (`TILE_HOVERED`).
- **The keys are the host's.** `MapKeys` (`packages/gjs/src/widgets/editor/map-keys.ts`) listens in the window while the map has the focus and nobody plays, and asks `Engine.mapCursor`. In a run it is off, and `RunFocus` has the keys.
- **A screen reader** hears where the cursor rests and what lies there ("3, 4: Water, Sign"), after a tap only what is there now. The word is the tile's own (`firstWord`), the picture is the topmost one shown (`Engine.whatLiesAt`). While zones are drawn it hears the zone too. A tool taken by its letter is said by the tool group. The canvas itself says how to get out.

### Without a mouse

Everything else goes by keys as well, with the keys GNOME's own apps use. `SHORTCUT_SECTIONS` lists them (`Ctrl+?`).

| Key | Where | What it does |
|---|---|---|
| Menu, Shift+F10 | a map, a person or thing, a layer, a card | opens the menu a right click or its "⋯" opens; the keyboard is back where it was when that closes (`onMenuKey`, `returnFocusTo`) |
| Alt + arrows | a layer, a card, a picture of an animation | moves it, and the keyboard goes along |
| arrows, Shift + arrows | the maps in the World | from map to map (`neighbourOf`), and the map itself by one step of the grid |
| arrows, Enter, Shift + arrows | a sheet of tiles (`TileSheet`) | from tile to tile, pick, mark a block that is picked when Shift is let go; the menu key picks just one tile of a larger picture |
| Up, Down, Enter | the grabber of the phone sheet | a detent up or down, or the next one |

- **There is always a place for the keyboard** (`keepKeyboardPlace`). A page that changes, a panel that closes or a run that ends takes the focus with it. Then it goes back to where the last key was pressed, or to what the page names: the map, or the switcher of the pages. Not for a mouse or a finger, not in a run, not after words were typed.
- **Whoever types goes on typing when the window gets lower** (`keepTypingPlace`), as it does under the keyboard of a phone: [`responsive-chrome.md`](responsive-chrome.md#low--a-phone-on-its-side).
- **No field has the keyboard that nobody touched** (`keepOutOfFields`, `utils/calm-focus.ts`, once for the window). Where the widget with the focus goes away, by an Undo or an edit of a friend, GTK gives the focus to the first thing beside it. If that is a field, its page gets the focus instead. Code that knows a better place puts the focus there itself, right after it drew the rows anew (`rememberFocus`, `putKeyboard`).
- **A choice in the menu of a row never ends in the words of another one** (`putKeyboard`). GTK gives the keyboard to the next field, with everything in it marked, and the next letter would write over it. After "Remove" it is on the menu of the row that is there now, after "Move up" on that of the moved one.
- **One stop of Tab for one thing.** A list whose row opens something has `tab-behavior: item`, or Tab would choose every row on its way. A card in a `Gtk.FlowBox` goes in with `appendCard`, or its cell is a stop of its own that does nothing. A grid of a thousand tiles is one stop, and the arrows walk in it.
- **Everything the keyboard reaches has a name.** `names.probe.spec.ts` opens every page and dialog and asks GTK (`GTK_A11Y=test`) for a label, a `labelled-by`, a tooltip or words on the button. What needs none stands in `unnamed-controls.probe.ts` with its reason. A new dialog needs a line in `every-page.probe.ts`, the way through all of them.
- **Large text fits.** `large-text-de.probe.spec.ts` and `large-text-en.probe.spec.ts` go the same way at 360 x 640, each language in a process of its own, each chapter of the way with a `describe` and each stage with a time of its own: with GNOME's large text (1.25) every word of ours is there whole, with 1.5 nothing is out of reach. What to do when it finds something: let the words wrap, let a title give way (`titleGivesWay`), or let a button go that is elsewhere too. When it is late it says at which page or dialog, in which step and for how long (`walk.test-data.ts`): long in one step is stuck there, short is slow everywhere. `phone-on-its-side-{de,en}.probe.spec.ts` is the same way at 640 x 360 ([`responsive-chrome.md`](responsive-chrome.md) § Low).
- **No mark is only a colour.** A frame over tiles has a dark line beside its colour (`RimmedRectangle`, `TileSheet`), a wall its hatch, what is chosen a ring or a tick. Lines of ours follow `--border-opacity`, which high contrast raises.
- **What only a colour shows is said too**: the chosen one of several with `sayChosen`.

### Finding things in a game

`win.find` opens one field over one list (`FindInGame`). `GameIndex` (`services/find-in-game.model.ts`) knows by word: maps, what stands on them, what stands nowhere yet, tasks, items, scenes, what the game remembers, own sounds, and the words somebody says. The words come from `textPlaces`, the source of the Languages page, and `usageOwnerLookup` says whose they are.

- **How a word finds** is `utils/find-words.ts`: from the start of a word, never from its middle; "Brücke" also as "Bruecke" and "Brucke". The whole text comes first, a whole word before one that only begins like this, names before spoken words. Only where nothing is found at all, `meantWords` forgives one slip (a letter too many, too few, wrong, or two swapped) in words of four letters and more; every search goes through it, and Find says that it guessed.
- **One row for one thing on one map.** Three trees are one row, and each tap goes to the next of them (`linkOf`).
- **A door is found by where it leads, too** ("Forest → Cave"), below everything that is called so. The same door of the Library with two targets on one map is two rows (`doorTargetOf`).
- **A row is an action** that exists anyway (`focus-placement`, `open-scene-by-id`, the pages of a task, an item and a scene), so a tap lands where a deep link does. What has no page of its own is a row in its list on the Game page (`listed`).
- **The list is built from the game as it is**, again with every change of it, also a friend's. A tap asks once more: what is gone says so and leads nowhere.
- **Without a word** it shows every map with what is on it, the one worked on last first; a full map leaves room for the others.
- **The way back** is `FindReturn`: where they searched, for as long as nobody goes elsewhere. `leave-found` in [the back order](responsive-chrome.md#the-back-order) reads it; on wide a toast offers it too. On a phone the header of a page that covers its list has a back of its own, `win.back`, and a "Find" (`CoveringPageButtons`): the back of `Adw.HeaderBar` only slides to the list.
- **The three pages of the Library have a search each** (`LibrarySearch`, `widgets/library-search.ts`), from `SEARCHABLE_FROM` entries on, with the same ears (`findAmong`). It stands above what scrolls. A word finds people of every kind, whatever the switch above the list says, and the switch is gone meanwhile; in Graphics it finds tilesets and figures alike, and in Things a door also by where it leads, below everything that is called so. Characters and Things are rows with a still picture of 48 px: on 360 px seven people are seen at once, in two columns of cards six, and the names stand under each other. Whoever opens an entry by code calls `reveal`, or its row may be hidden by a word.
- **On the page of a thing** "On maps" (`OnMapsGroup`) asks the same `placesOnMaps` and leads the same way.
- **In the Library** a door says where it leads, and things that share a name say where they stand (`marksOf` in `services/tell-apart.ts`). All others need only their name.
- **A list of choices has a search** from `SEARCHABLE_FROM` rows on, the lists of maps, of flags and of tasks as well. In a list of maps the current one stands first.
- **A long list stands as somebody likes it**: `ListHead` above the maps, the characters and the things has the search and, beside it, "As made", "By name" and "Used last" (what was opened last; in the Library its heading goes first). Both come from `SEARCHABLE_FROM` rows on; a shorter list stands as it was made whatever was chosen, since nobody could put it back. Only the rows are sorted (`inOrder`), never the game: the start map, the World and a map that comes back keep their places. The choice counts for each list in all games of a person and is in `list-orders.json` of the user data folder with what they opened; no friend sees it. "Used last" sorts anew when a list comes into sight, so no row leaves the finger that opens it. The list behind the name of the open map stands the same way (`asChosen`), with the open one marked in its place.

### Several at once

Twenty guards get another speed in one go. In Characters and in Things several rows can be chosen: Ctrl or Shift with a click, "Choose several" in the menu of a row (right click, long press, menu key), and Ctrl+A or "Choose all" once it has begun. `ChooseSeveral` (`widgets/choose-several.ts`) does it for both lists; which ones are chosen is `Chosen` (`services/chosen.ts`). Whoever does not look for it sees nothing new: a plain click opens a thing as ever.

- **While it goes on** every row has a tick, a click ticks, and the bar below says how many. It ends with Escape, the cross, another page, or when none of them is left. "All" means the rows a search or an order has left; what was chosen before a search stays chosen.
- **The bar offers what all of them have**: picture, speed, delete. Each says what is there now, or "different". The pickers are those of a single one.
- **A change is one deed** (`services/many-at-once.ts`): one write, one message, one Undo. It is one project op for each thing and none on a map, so twenty things are twenty small operations. A delete has one map operation more for each place somebody stood.
- **The Undo leaves a friend's edit alone**: it takes back that one value, and only where it still is what the change made of it.
- **The hero is never deleted this way.** With the hero among them "Delete" is off, and a line says why.

**One way leads to what a link is about**: `toLink(link)` of `services/ways.ts`, for "Find", the Checkup, "Used in" and the texts of a language.

- **A thing on a map** is chosen, its page is the one shown, nothing is in the hand that would paint with the next tap, and a yellow frame says "here" for 2.8 s (`markFound`; it does not pulse where less motion is wanted). The camera moves only if the thing is out of sight, and shows no more beside the map than it must (`EditorCamera.goTo`). On a phone the page stays down, or it would lie over the thing.
- **A row of a page**: a link may carry one (`LinkRow` in `services/link-row.ts`): a text by its path, the step that names a flag or an item, a step itself, the condition of a state, the button that mends a thing nothing sets off, the picture to choose anew where one is gone, also that of a state (`revealNamed`, by the name of the widget), or a row in a list of the Game page, which opens (`openNamed`). `widgets/reveal-row.ts` knows the row for each. It is looked up when somebody goes there and not before, so it is right after an edit. `revealAction` opens the pages on the way to a step, `revealWords` finds the field of a text, opens the rows around it and puts the cursor into it.

### Pictures of maps

A map has its picture on the cards of World, in lists (`mapPicture`) and in dialogs, always from `MapPreview`. It is made of pieces of 256 × 256 pixels (`map-pieces.ts`), in the map's own size and in halves of it, and drawn from the level that is just as fine as the screen:

- The coarsest level, the whole map in a few pieces, comes first and stays. Finer pieces are made only of what the window shows (`AtlasCanvas` says so with `setSeen`). Until one is ready the best there is stands in for it, so a map never has a hole (`map-detail.ts`, `map-detail.drawing.ts`).
- Pieces are painted from the pixels of the sheets, without a renderer, while nothing else waits and in turns of about 5 ms (`bake-queue.ts`, `bakes.ts`). No frame waits for one.
- A piece is kept under what is on it (`MapPieces.keyOf`). After an edit the World is handed the map again, and only the touched pieces have another name and are made anew, whoever drew the stroke; after Undo the old ones are still there. All pictures of a map share its pieces.
- All pieces together take up to 48 MiB (`piece-store.ts`). The longest unused go first, what is seen never.
- They are drawn in screen pixels, not in units of the window: else GTK blurs them on a screen with more than one pixel per unit.

The picture of a whole game, on the start page and in the lists of games, is its title picture (`startup.title.image`, `map-preview.title.ts`); a game without one, or whose file cannot be read, is shown by a map (`map-preview.picture.ts`). A title picture fills its card, cut left and right alike and more above than below, where people stand; a map is always shown whole (`destRect`).

### Where World draws the maps

Every map is drawn whole and in its true proportion to the others. The places saved with a game (`MapData.editorData.atlasX/Y`) leave wide gaps, so the maps are drawn a number of times closer together than they are saved (`closeness` in `atlas-layout.ts`). What is saved stays as it is.

- **The closest pair decides** how close all may come, and every map keeps its place among the others. Where one pair is much tighter than most, what is usual among the maps decides, and there the smaller map steps aside (`layMaps`): one nobody placed first, then the smaller of two.
- **It follows from the world alone**, never from the window or the zoom: so everybody sees the same, and a zoom only has to scale. It is worked out when a world is opened and kept as long as it is open, or one map that is moved would make all the others move. Opened again, a game whose maps were moved may lie a little closer together or farther apart; who lies where stays.
- **A map stays where it is let go**, or goes to the nearest free place where it is let go on another one (`droppedAt`). The place that is saved counts from where the map was seen. It may be left of or above all others.
- **A game opens** with its whole world, or, where one would not know the maps again (64 px for the shorter side of a map of middling size, 52 on a phone), with the start map and what lies around it (`startZoom`, `viewOfStart`); a little farther, down to 40 px, where one would see hardly a second map. "Fit" always shows all, between the header and what covers the lower edge (`bottomCover`: the buttons, and the bar of the chosen map if there is one). Until somebody zooms or scrolls, that follows the size of the window; after that its middle stays. The camera is remembered as a place among the maps, so it means the same in another window.
- **One can look past the last map** on every side (`ROOM` in `atlas-camera.ts`), so none has to stay under a bar or a button. `AtlasCanvas.moving` says while a finger, the wheel or a pinch moves the view, for bars that step back meanwhile; what the canvas does by itself does not count.
- **100 % is a map in its own size**, one px of the window for one of the game (`ATLAS_OWN_SIZE`), and one can go on to 400 %. Beyond 100 % the zoom rests only at whole steps, so every px of the game is as large as the next: a pinch goes there when the fingers leave (`restingZoom`), and the buttons, the keys and the wheel take one step at a time and never pass 100 % (`steppedZoom` of the engine). "100 %" shows the map in the middle, or the nearest where that is empty ground (`showOwnSize`).
- **A map opens at the spot one looks into** where it is larger than the window: what was tapped twice, or the middle of what one sees of it (`spotLookedAt`). It is as large as it was in World **and in the same place of the window**, though the two pages do not begin at the same edge: a `MapSpot` names the point of the map and where that lies in the window (`EditorCamera.openAtSpot`). So "Open", Enter and the double tap go on where one is. Where that shows more beside the map than there has to be, the camera glides away from it in 200 ms (`CameraGlide`) once World has faded away, at once with reduced motion, and leaves off as soon as somebody moves it. Seen as a whole, at any zoom, a map opens where it was left (`MapPlaces.show`): World shows a game of few small maps in their own size and more by itself.
- **Back in World nothing moves either** while the map has the zoom World still has (`AtlasCanvas.comeBack`). With another one World keeps its own and shows the map in its middle, and a world that is seen whole stays as it is. Specs: `atlas-camera.spec.ts`, `editor-camera.spec.ts`, and there and back in the real window `map-keeps-its-place.probe.spec.ts`.
- **The wheel is the same on both pages** (`WheelZoom` in `utils/zoom.ts`): 10 % for a notch up to 100 %, where it stops, whole steps from there, and what lies under the pointer stays there. Parts of a notch add up, and so do the px of a touchpad. World takes it with Ctrl, because the plain wheel scrolls there. The buttons and keys of the map stop where the wheel does.
- **Zooming leads into a map and out again** (`utils/zoom-border.ts` of the engine, for both pages). World ends at the first whole step at which the map under the pointer fills the view, 200 to 400 %; over empty ground it ends at 400 %. A map ends where all of it is seen, never above 200 % and always at least one step farther out than the way in, so a wrong notch does not flip between the pages. Both borders belong to the map and the window, nobody saves them.
  - **The wheel, the keys and the buttons stop there**, and a line says what comes next ("Zoom on to build here"). A turn after a quarter of a second of rest, a new press or a click crosses it; what is left of the turn counts for nothing on the other page, whose first picture has to be there before the quarter of a second begins. A key that is held is forgotten when the window is no longer the active one (`KeyRepeat`), because nobody hears it go. `WHEEL_STOPS_AT_BORDER` turns that off.
  - **Two fingers go through in one movement**, against a resistance: the picture gives a third, and a quarter further than the border it crosses. Fingers that leave before spring back. `PINCH_GOES_THROUGH` turns that off.
  - **Not while something else is on**: a stroke, a thing that is dragged, a dialog or a test game (`MapWayIn.mayEnter`, `WayOut.mayLeave`). A map ends at its old limit then, also for somebody who builds while friends play on: zooming out never leaves a run.
- **World stays on top until the map is really drawn** (`MapPassage` and, for the widgets, `WorldAndMap` of the maker). A map comes up with a flat colour for each part that has no tiles yet, which would be a flash in the middle of one movement. So the scene editor lies **below** `root_stack`, in the same overlay and for good, and its page of the stack is empty: the engine draws the map behind World in exactly the place and size World shows, and the pages change when no flat colour is left (`isMapDrawn`). Whoever turns back meanwhile stays in World. As long as World covers the editor, it takes no key and no tap and is hidden from a screen reader.
- **The engine comes up before one needs it.** Once somebody has zoomed towards a map, to half the zoom of its border and 100 % at least, and lies still for 200 ms, the engine starts with this map and draws it (`EngineController.warmUp`). Nobody hears of that engine: `EngineController.engine` stays `null` until the map opens, and then it is the same one. Every change of the project lets it go, because an engine reads the project when it starts. Measured on the largest map of `games/harvest` (40 × 30 tiles, 5 layers): 120 to 215 ms from the last notch to the open map with it, 510 to 650 ms without.
- **Out of a map World is in the same place**, too, and as large as the map was; "Back" still leaves World's zoom alone. Specs: `zoom-border.spec.ts`, `map-passage.gjs.spec.ts`, and in the real window `zoom-into-the-map.probe.spec.ts`.
- **The names of lines keep out from under the header and the buttons**: one that would lie half under goes back into sight, or out of it.
- **A name is left out where it has no room** (`namesWithRoom`), and is a tooltip then; the start map and maps with friends on them come first, then larger ones. The card is no larger than what is seen of it, so a tap never reaches the map beside it.
- **From afar a small map grows** about its middle until a finger hits it (30 px), as far as nothing is in its way (`withinReach`). That is the one thing that is not in proportion.

### A stroke in progress

While a finger draws, the canvas shows tiles that no command stands for yet (`StrokeSession`). Whatever else happens then must neither lose them nor count them as somebody else's step. One rule, in `services/open-stroke.ts`:

| What happens | The stroke | The finger |
|---|---|---|
| Undo, redo, an edit, Play, leaving the map, another tool, layer or brush | becomes its own step first | draws no more, and does not pan (`DragIntent` `'spent'`) |
| Saving, an edit by the assistant | becomes its own step first | draws on, as the next step |
| A peer's edit or undo, an undo by the assistant | stays open; the edit goes in **under** it | draws on |
| A second finger; the layer or zone is gone | is taken back | – |

So undo during a stroke takes back the stroke and nothing before it, and redo after one does nothing, because a new step ends what could be redone. "Under" means that the painted cells are lifted off, the edit is made, and they are laid again. The undo of the stroke then comes back to what the peer made, and both sides end the same.

`finishStroke(scene)` is called where such a thing passes anyway: `executeCommandOnScene`, `CommandHistory`, `setToolsHere`, `swapInScene`, `ZoneOperations.remove` and the maker's `saveEdits()`. `TileEditorSystem` itself notices another tool, layer or brush, whoever sets it. A new way to change the map outside of these has to call it too. Spec: `systems/stroke-in-progress.spec.ts`.

### The engine rests while nothing moves

Excalibur draws as often as the screen does, also a map nobody touches. In the editor `FrameRest`
(`packages/gjs/src/widgets/engine/frame-rest.ts`) stands between it and the screen: a second after the last
input or change it holds the next frame back until one of these.

- **Input anywhere in the window**, or **an event of the engine** (every edit, an undo, a friend's edit and
  pointer: `EngineEvent.FRIEND_MOVED`): it draws at once and goes on for at least a second.
- **An animation in sight steps** (`Engine.untilNextPicture`): one frame, at the time of the step.
- **A quarter of a second has passed**: it looks whether something changed that nobody told it of. It compares
  what is sent to WebGL, not pixels (`still-picture.ts`); two changed frames in a row are a movement.

A run never rests. So **something new that moves in the editor needs nothing** where an event or an input starts
it; what starts by itself is seen after a quarter of a second at most, on a computer that takes 200 ms for a
frame after one or two. Nothing may count frames to measure time.

### A page nobody looks at

The Game page reads every map and every list of actions for its checkup. So it takes note that the project changed
and is built when somebody asks: when it is shown, and when anything reads its model or opens one of its forms
(`GameView.fillWith`). While a dialog is open it follows at once, because a routine or an item may be open over
another page. **Something new that looks into the page goes through `_model`**, which brings it up to date first. When
the page comes on screen it catches up by itself too: a breakpoint takes the window's content away for a frame, and a
page asked for just then stayed empty.

Of its own pages, those with a list that grows with the game (Tasks, Items, Sounds, What it remembers, Scenes, Checkup)
and those with much to draw (Rules, Look) make their rows when they are seen for the first time, each with an
`UntilShown`. What is dear to find out is a function of the model (`GameViewModel.gameRules`, `checkup`), so nobody asks
for it before. **The Checkup is made ready in quiet** (`InQuiet`, `services/in-quiet.ts`): it asks its questions in bits
while the window has nothing else to do (`checkupInBits`), and whoever opens it sooner gets the rest at once.
`game-page-when-seen.probe.spec.ts` holds that opening the page makes none of the three.

The three pages of the Library wait the same way, each list and each detail for itself (`UntilShown`,
`packages/gjs/src/utils/until-shown.ts`). **What a page knows does not wait**: which one is open, who else has it open and what a
friend took away are right at once, and only the widgets come later. Whoever reaches into those widgets by code (a
row to scroll to, an action to show, a menu to open) calls `catchUp()` first. A page is filled when it is mapped, so
the window picks the page the Library opens on when a game opens, or the one shown until then would be filled first.
**What a page says while there is nothing in it** (`EmptyPage`) is one widget for each of the three pages and has one place: the detail half, where the room is, and on a phone, which shows one half at a time, the place of the list (`moveTo`). So nobody has to open a page that has nothing on it to learn what belongs there. It needs no more than 360 px and does not scroll by itself. What is on it works in both places: its handlers are connected for good, because the detail half is not mapped while the page stands in the list.

**What the lists of an action offer waits, too.** Every thing on every map goes into them, which was half of what an
ordinary edit cost. Whoever keeps such a list goes through `ProjectStore.onChoicesChanged`, which says it once for a
step, after all that changed in it. The two pages of the Library ask for theirs when they are filled (`PageChoices`),
the page of a thing on the map when it is on the screen or gets somebody to show, and the templates for a new thing are
asked for by the dialog and the empty page. Who needs the sounds alone takes `soundOptions()`. Saving has each entity
checked once (`writeProjectData` hands what it found to `GameProjectFormat.serialize`), and what a game of a newer
version has without effect is said when it is opened, not with every save. `lists-when-seen.gl.probe.spec.ts` counts
how often each of these is done for an edit.

Full view waits the same way: a hidden editor is built again when somebody comes back to it.

**A card of an action list holds its fields only once it is open** (`fillOnceOpen`), and its "⋯" menu once it is
pressed. The card itself, its line of words and its place in the list are there from the start. Whoever looks for a
field in a closed card by code calls `fillNow` first, as `revealWords` does for Find. The rows of Items, What it
remembers, your own sounds and the Checkup do the same with their places and buttons.

**Every widget costs time, also a hidden one**: another size of the letters styles all of them again. So
`large-game.probe.spec.ts` counts what the window holds with "Runaway Harvest" open and every page seen, and fails above
`MOST_WIDGETS`.

A finding of the Checkup about several opens to name each, with its own way there (`CheckupRow.places`, `buildCheckupGroup`). A row that counts others has to carry them. A kind with a row for each has at most `CHECKUP_MAX_ROWS_PER_KIND` of them; one more row counts and names the rest, and none is dropped.

What the rows say is made in `services/checkup/`, one file for each concern (the whole game, its start and end, what did not open, doors, maps,
people and things, what is needed, what is left over). Each only names what it found; where a row stands on the page is said in one place,
`checkup/order.ts`. A new kind gets its fact in `checkup/row.ts` and its place there, or it does not compile.

**"Not finished yet"** stands below the findings and holds every `note`: the game has no end yet (alone, as in a new
game, it needs no heading), and what nobody uses
(`services/left-to-do.ts`): people who say and do nothing, maps nothing stands on, items, sounds, scenes and remembered
things. Nothing there is wrong, so "Ready to play" and the findings do not count it. Each kind is one row that opens to
its names; with more than five names in all, every row begins closed. Somebody on a map with a place for words and
none in it is a hint already and is not said twice, and the only map of a game is never called empty.

"That is meant so" puts one away. The game keeps it as a property, one key each: `meantSo.<kind>.<id>` in
`GameProjectData.properties`. It belongs to the game and not to the person, because friends who build one game would
else ask each other about the same key again and again. Single keys, and not one list, because `meta.update` changes only
the keys that differ: two people who put away two things at once keep both. No new operation is needed, and an app from
before this leaves the keys as they are. A key whose thing was deleted does nothing.

### Can the game be finished?

The Checkup says so when nobody can (`apps/maker-gjs/src/services/reach/`, all of it asked by `walkAnswers`). `walk` goes over all maps from the start
of the game without playing it, and **every doubt counts for "it can be done"**: a false alarm is worse than a missed
one, because a child believes the app.

- **What could happen has happened.** A gate is open as soon as one state that opens it can be on, a flag has every
  value a step the hero gets to gives it, every answer to a question the hero gets to is given (`who-asks.ts`), whoever goes away, walks or comes along is no longer in the way. Who is there only at
  times (`presence`) is in the way until that can end: not there at the beginning, or gone by something the hero gets to; a
  condition nobody can follow counts as ended. Nothing is
  used up, nothing shuts again, a fight is won, a shop is paid. What each thing remembers for itself (`scope: 'thing'`)
  is kept for each placement, as in a run: one opened gate opens no other of its kind. Every branch of a question runs, an `if` when its
  condition can be true. The walk goes round until nothing new comes; so what is out of reach here is so in the game.
- **It begins where the hero does**: on the start flag; without one where the doors lead in; and where no door is sure to
  be free, on the tile `PlayerSystem` takes, which is the same `startTileAmong`.
- **It says nothing where it does not know**: a map did not open, there is no start map, a list has a step this version
  does not know (`ACTION_TYPES`), or the missing part belongs to a game system that is off, which has a row of its own.
- **A game without an end** (no `end-game` that somebody on a map, or an item somebody gives, can start) is no fault. It
  gets a `note`, which stands below the rest and leaves "Ready to play" as it is. The walk is done all the same.
- **A gate or a door that never opens** is a hint, in a game without an end and beside the way to one: it may be meant to stay
  shut. `whatStaysShut` tells one the hero gets to, the plainest first, worked out like the reason below; the walk goes on
  behind the end for it. In a game nobody can finish only the reason for that is told.
- **A door is locked** where its list ends at "Stop here", because a door leads away behind its list (`waysThrough`, `door-lock.ts`). It
  stays shut only when the hero stands at it and every way through the list stops. A list that leads away by a step of
  its own counts as open, and so does one that never lets anybody through, whatever happens: that one is meant so. What sets its flag is
  asked in the same way for a lever, a talk and a plate: nobody does, or the hero cannot get there.
- **Somebody whose step takes the hero to another place** (a ferryman, a lift) and never does is told like such a door, once
  no gate and no door is (`isByStep`): the hero gets to them, and none of their steps "Go to another place" ever runs,
  also not in a scene. One that runs in any case is enough to say nothing.
- **Why** (`whyNoEnd`): the walk is done again with what was asked for in vain handed to the hero, items first, then
  people and their answers, then flags. If that leads to the end, the one of them it does not go without is the reason: nobody gives it,
  it lies behind what asks for it, or the hero cannot get to who has it. If nothing helps, something is in the way: of
  the end, or of the door on the last map the hero gets to.
- **Who may be gone too early** (`goneTooEarly`) turns the doubt round, since here "it can happen" is the alarm. The walk
  is done once more `asItBegins`: nothing is learnt, no gate opens later, and the hero steps on nothing but doors. Of
  whoever they surely get to that way, with empty hands, each list is followed along the hero's own answers. If one way
  ends with the only one who has a needed item gone for good, and without the item, that is a hint. Where the game
  decides (a flag, a state, somebody only there at times, a scene that begins by itself), nothing is said.
- **Who stands in a lake or a wall** (`outOfReach`): somebody who talks, gives or sells, or whom a task asks for, or a
  sign, a chest or something to pick up, with a wall on each of the eight tiles around. That happens when somebody paints there later. Only those tiles are looked
  at, and only who is not met on the walk is told; one on an island of free tiles is not. **What the hero has to step on**
  (something to pick up, a plate) needs its own tile, too: on a wall or in water nobody ever gets it, however free the
  tiles beside it are. That is a row of its own (`on-wall`), for it is mended by moving the thing.
- **A gate or a door somebody holds open for others** (`heldGates`, `heldDoors`): it waits for a flag that one plate sets as a hero
  steps on it and takes back at once as they step off, on the same tile. It takes one hero for each such plate and one who goes through. Its row is a
  problem when that is more than can play. It is a hint when plate and gate are on two maps in a game for several, for
  [a door takes all who share a screen](runtime-modes.md#a-hero-for-everybody), and when no picture of the map shows both (`canBeSoFarApart`): two at one screen never get that far apart, two at
  two screens do. **Nothing is said when anything else could open it or keep it open**: another step that sets the flag, a
  plate that comes up late, only once or only at times, a plate right beside the gate, and anybody but a hero who walks or can be pushed on that
  map or can be brought there, since [no gate shuts on somebody](state-overlays.md#nobody-is-caught). Nor when there is another
  way round, or nothing behind it. Only a hero holds a plate down: a crate, a friend or an enemy on it does nothing in the game.
- **Whoever plays alone does not get to the end** (`forSeveral`), in a game for several: the walk is done once more for one,
  with those gates shut and "at least 2 play" never true. It is a hint, for a game may be meant for two only. When
  nobody gets there, only the row about that is shown.
- **Where the game begins** (`startShutIn`): the hero does not get to any door away from the start map, or, where it has
  none, to anything there is on it, although they have all that is asked for. So something is in the way and nobody is
  waited for. That is a problem, and the row that nobody gets to the end stays out when it says the same. Nothing is said
  when a scene that begins by itself takes them away, when the game ends there, or when every door has a row about its own
  walls. A start on a wall is a hint as long as the hero can walk out of it.
- **Who waits for what never happens** (`flagsNeverSet`): a question, a state or somebody only there at times asks for a flag
  that no step in the game gives the value it asks for. A number something counts may get anywhere. No walk is needed for that, so it is told of everybody, but for whoever the rows above
  name already.
- **What leads beyond the edge of a map** (`leadBeyond`), a door or a step, is a problem: the hero is nowhere then. It happens
  when a map gets smaller.
- **The games in `games/` have none of these rows**, for one and for more (`shipped-games.spec.ts`).
- **Rooms that only lead to each other** have one row for the whole group (`mapsApart`), not one for each: they lack one
  door. A map without any way in keeps its own row, and nothing is said of what lies only behind it.
- **A new kind of step** does not compile until `walk.ts` says what it does (`_do`). **A new component that opens,
  moves, gives or brings** has to be added there by hand, or it makes a false alarm.
- **It never holds up the window**: `EndWatch` works in pieces of a few milliseconds. A large map is read a few rows at a time. A game of the size a child makes has
  its answer in the first one; a large one is gone through while nothing else is to be done, and the last answer holds
  meanwhile. It only reads, so everybody in a session has the same row.

### In GTK (the view) — what stays

| Concern | Stays in GTK |
|---|---|
| Widget hierarchy, layout, breakpoints | `Adw.ViewStack`, `Adw.OverlaySplitView`, `Adw.Breakpoint` |
| Theming, accent color, light/dark | `Adw.StyleManager` |
| Focus management, keyboard nav | GTK's built-in focus chain |
| Accessibility (ATK / AT-SPI) | GTK widgets' a11y tree |
| Animations / transitions | GTK's animation framework + `Adw.LeafletTransition` |
| BLP templates, composite widgets | `Gtk.Template` |
| File-picker dialogs | `Gtk.FileDialog` |
| Toasts, popovers | `Adw.Toast`, `Gtk.Popover` |

We do **not** try to model the widget tree as entities. GTK does that well; ECS doesn't add value at the render layer.

### The session-singleton lifetime

The singleton lives **per scene**. Each `MapScene` constructs its own Excalibur `World`; the singleton is added during scene construction and dies with the scene. Mode markers (`EditorMode`, `RuntimeMode`, `SpawnOverride`), active-tool/tile/layer, selection state — all attach to that per-scene singleton.

Cross-scene continuity is the **maker's** job, not the singleton's. The maker carries an app-level `EditorActive: boolean` bit on `Application` and re-applies `EditorModeComponent` whenever a new `MapScene` activates. Markers that *shouldn't* persist (`RuntimeMode`, `SpawnOverride`) are intentionally not restored on scene-switch — leaving Live Run by switching maps drops you back into pure-editor on the new map. See [`runtime-modes.md`](runtime-modes.md) § "Scene-switch behaviour" for the user-facing rules.

This separation — singleton lives per scene, mode-restoration policy lives on the app — keeps each layer responsible for what it can see. Singletons don't try to communicate across scenes; the app coordinates.

### The `SessionState` API

A small helper in `packages/engine/src/utils/session-state.ts` owns the singleton's lifecycle and exposes a typed subscription surface. Pseudo-TypeScript:

```ts
import type { Component, ComponentCtor, Entity, Scene } from 'excalibur'

export type SubscriptionHandle = () => void   // call to disconnect

export class SessionState {
  /** Stable name for the singleton entity. */
  static readonly SINGLETON_NAME = 'session-state'

  /**
   * Get-or-create the singleton on the given scene. Called by the
   * maker during scene construction; idempotent on subsequent calls.
   */
  static ensure(scene: Scene): Entity { /* … */ }

  /** Read the current value of a component, or `null` if not present. */
  static get<C extends Component>(scene: Scene, ctor: ComponentCtor<C>): C | null { /* … */ }

  /** Add or replace a component. Triggers subscribers. */
  static set<C extends Component>(scene: Scene, component: C): void { /* … */ }

  /** Remove a component by type. Triggers subscribers with `null`. */
  static unset<C extends Component>(scene: Scene, ctor: ComponentCtor<C>): void { /* … */ }

  /**
   * Subscribe to add/remove/mutate of a specific component on the
   * singleton. The callback fires:
   * - immediately with the current value (or `null`) at subscribe time
   * - on add — Excalibur's `componentAdded$` observable
   * - on remove — Excalibur's `componentRemoved$` observable
   * - on mutate — when a system calls `SessionState.notifyMutation(scene, component)`
   */
  static subscribe<C extends Component>(
    scene: Scene,
    ctor: ComponentCtor<C>,
    listener: (component: C | null) => void,
  ): SubscriptionHandle { /* … */ }

  /**
   * Notify subscribers that the component's fields changed in place.
   * Systems call this after mutating components. Excalibur has no
   * built-in per-field reactivity; this is an explicit, lint-friendly
   * fence around mutations — see the "Notification" open question.
   */
  static notifyMutation<C extends Component>(scene: Scene, component: C): void { /* … */ }
}

// Usage in a widget:
//
// vfunc_map() {
//   const dispose = SessionState.subscribe(this.scene, ActiveTileComponent, (active) => {
//     this.setTilePaintable(active ? this.resolvePaintable(active) : null)
//   })
//   this._disposables.add(dispose)
// }
//
// vfunc_unmap() { this._disposables.dispose() }
```

`_disposables` is the same lifecycle bag the maker uses for `SignalScope`-style GObject signal cleanup (see `apps/maker-gjs/src/widgets/application-window.ts`). The subscription handles plug into the same scope.

### Anti-parallel-state migration rule

Every migration phase (2 → `ActiveTool`, 3 → `ActiveTile`/`ActiveLayer`, 4 → `Selection`) **must remove the old field in the same PR that introduces the component**. No transitional period where both representations exist.

Reason: if both representations co-exist for a release cycle, every mutating code path has to choose which one to update. Forgotten ones produce silent drift. Cleaner to flip atomically and force every consumer to adopt the new source in the same PR.

This is also recorded in `AGENTS.md` under the migration governance rules so reviewers can call it out automatically.

### The `Command` shape (Undo + collab)

Every mutating editor operation is a `Command` that captures enough information to apply and revert without referencing runtime entity IDs. The shipped interface lives in `packages/engine/src/commands/types.ts`:

```ts
export interface Command<P = unknown> {
  /** Discriminator + serialisation key — lets the CommandRegistry
   *  re-construct the concrete command from a deserialised Operation. */
  readonly kind: string
  /** User-facing label shown in the Undo/Redo menus / status bar. */
  readonly label: string
  /** Pure, fully serialisable data — enough for both apply and revert,
   *  including any captured "previous value" needed to undo. */
  readonly payload: P
  apply(scene: Scene): void
  revert(scene: Scene): void
}
```

`kind` + the serialisable `payload` are load-bearing for collaboration: they're what lets a remote peer reconstruct and apply the same command (see `AGENTS.md` "Transport-ready primitives" rule 2 — every new mutation must register in `BUILT_IN_COMMANDS`). `UndoStackComponent { commands, cursor }` holds the per-scene stack; `Engine.executeCommand` / `undo` / `redo` drive it. A choice that changes two maps is still one step: `Engine.joinNewestStep(mapId, command)` ties a command already done on `mapId` to the newest step of the open map. Undo and redo then run it too, on the closed map's data if need be, and `COMMAND_REVERTED` / `COMMAND_EXECUTED` name that map in `mapId`, so it is saved and sent to peers. Today the door back of `ArrivalFlow` uses it.

Stability rule: command payloads reference **stable identifiers** (`layerId`, tile coords, `ObjectPlacement.id`) — **never** Excalibur runtime entity IDs. Entity IDs reset per scene load; placement / layer IDs are stable across save/load. This keeps the undo stack serialisable for "session restore" or collaborative-edit replay.

### Where the steps are kept

Each map has its own undo stack, for as long as the project is open: a visit to the Library (which ends the engine, unless [a run is on](runtime-modes.md#building-alone-in-the-same-world)), another map or a test game through a door changes nothing about it. The stacks are in `EditHistories` (`packages/engine/src/utils/edit-histories.ts`), one per open project (`LoadedProject.editHistories`). `EngineController` hands it to every engine it starts; `CommandHistory` puts the stack of a map onto its scene when the map is loaded, so `UndoStackComponent` on the scene **is** the kept stack and no copy.

It has two limits: 200 steps a map (`MAX_STEPS`), and a number of values all maps hold together (`MAX_VALUES`, about 120,000 painted cells). Without the second one, 200 fills of a 100 x 100 map held 420 MB. The oldest steps go first, those of the map that was left longest ago before the others; the newest step always stays. A map that is deleted takes its steps along.

**A step may find nothing to do**, because a friend painted over it since, or because the project has lost what it would bring back: a tile of a removed sheet or a thing that is no longer in the library (`engine/step-effect.ts`; `ProjectContent` says what the project has). Such a step is used up and the screen says "Nothing was undone". It never goes on to the step before, which would be a change nobody asked for. `CommandHistory.step` finds out by comparing the map before and after.

**A delete in the Library is a step on every map it took the thing off** (`DeletionSteps`, `services/deletion-steps.ts`), whether the map was open or not. The map is where the thing is missed, and the arrow there takes back what was done last. The rule needs no clock and no list of its own: what was done on the map since goes back first, and on a map where the thing never stood the arrow keeps to what was done there.

- **The arrow takes back the whole delete**, not the part of this map, and all of them where several were deleted at once: the thing is in the Library again and on all its maps (`stepWithDeletion`), and the words name it. Redo deletes it again, as it is by then. From the other maps the step goes, for there is nothing left to undo.
- **Did it come back another way**, by the message or the list of the last 30 days, no map has the step any more (`ProjectStore.entityIsBack`).
- **A friend's delete is no step here.** It comes as their edit, like all they do.

**A new name is one step, with everywhere somebody speaks under it** (`ProjectStore.asOneStep`, `services/one-step.ts`): in the Library, in scenes and on every map. The project is written once and each kind of change said once, both before the call returns, so nothing is saved later than a single edit is. **Who or what comes with a step belongs to it as well** (`services/step-records.ts`): a new person is in the Library before they stand on a map, and goes after that with the Undo. One who is used in another place by then, or was changed since, stays with all they need, and a sentence says who and why. A new map that an assistant makes comes and goes with its step by the same rule. What changed only the Library is no step of a map; whoever made it has the way back (`OneStep.keep`, `takeBack`). Friends get one message for each entry and each thing on a map (`writeTexts`).

- **The arrow on the open map takes all of it back**, also on closed maps and in the Library, and says which name counts now (`stepWithLibrary`, `libraryStepWords`). Where nobody speaks on the open map there is no step, and the name is changed back where it was written.
- **Did somebody get another name since**, the older step stays away: from other maps it goes, and after a friend's rename it changes nothing in the Library.
- **The same way** go "Rename there too" and the words a starter brings for a new language. Another first language does, too, but is no step on a map: an arrow there would call everybody by the other language and leave this one the first.
- **Little else follows a name.** Items, routines and the maps of doors are named by their id, and their name is read where it is shown. Only the flag of a task is renamed with it (`services/tasks-edit.ts`), one entry and the other.

### Undo in a toast

A delete asks nothing first and answers with a toast that has an Undo button. One rule, in `apps/maker-gjs/src/services/undo-toasts.ts`: the button takes back what the toast names, or the toast is gone.

Each toast comes with an `UndoOffer`: `undo()`, and `left()`, which reads what the change left behind. The offer stands while `left()` reads as it did right after the change. As soon as it reads differently, somebody changed that very thing or took the change back another way, and the window dismisses the toast. Reading what is there covers every way it can change: an edit, Ctrl+Z, the assistant, a peer.

- **A layer or zone** goes back over the undo stack of the map, which only goes back from its end. `left()` is the newest step, so the toast is gone with the next step.
- **Project data** (a character, an item, music, the look) has no stack. `left()` is the piece of the project that `undo()` would write over, so an edit elsewhere leaves the toast standing.

The Undo of a delete has no clock of its own: it stays while the page is open on which something was deleted. On another page it can be pressed for ten seconds more; after that it waits and is there again on the way back. Deleting a character or thing takes it off every map at once, and in the Library there is no Ctrl+Z, so one look elsewhere must not be the end of it. After the Undo the Library shows who came back; on another page a message says so.

**What is removed from a thing of the Library** has the same message: a line, an answer, an action, a condition, a step, an ability, and the one item, sound or person that was picked for a field. On a map the arrow brings it back, in the Library there is none. The editors do not take part in it: both pages hand each edit to one place (`services/part-removal.ts`), which reads from the thing before and after what went out of a list (`removed-parts.ts`). So a new list with "Remove" has its Undo by itself. Something that went into another list was moved, and an empty line is no loss: neither says anything. A field that is empty now counts when it held an id and nothing else changed with it: a text somebody emptied by typing says nothing. The Undo puts in what is missing and leaves alone what was written since. One message at a time, like for strokes over tiles (`WindowToasts.showStroke`): after an Undo the one before of the same thing is offered. Each thing keeps its own (`UndoLife.KeptByThing`): they go with its page and are there again when it is open again, also after something was removed from another one. While a dialog with its own place for messages is open it stands there, and in the window once that is closed.

**The Library says what is on the map.** Words or a target one gives to a thing on a map stay on that thing, so its page in the Library would call it silent. Above the part that differs stands on which map it does (`services/own-on-maps.ts`); the list of maps at the top leads there.

**A new name does not change what people say.** After a rename the app counts the texts that still have the old one as a word of its own and offers "Find" with it (`services/old-name-in-words.ts`). It changes none by itself: "Rose" may be the flower. It says nothing while somebody else is called so, or where the new name has the old one in it.

**After a delete nothing else is open.** The page of the next one looks the same and has the same menu in the same place, so a second tap would delete that one as well. On the phone the list is there again, where one sees who is left and picks; beside the list the page says to pick one. Whoever is back by an Undo is open again. That holds for people, things and picture sheets. The same goes for an entry a friend deletes: whoever was writing would go on in somebody else.

**What was deleted can come back for 30 days**, also after the app was closed: maps, people and things of the Library, picture sheets, items, tasks, scenes, and what the game remembers. Each page has one row ("Deleted maps", "Deleted things", …; `DeletedRow`, `win.deleted`), only while there is something to bring back there, and it opens a list with picture, name, time and "Bring back". All kinds share one store (`DeletedParts`, `services/deleted-parts.ts`).

- **It is the Undo of the toast, later:** the same project ops with the same id, so whatever still names the deleted one finds it again. No new map, thing or sheet gets the id of one that can come back, and no new thing the id of one that stands on a deleted map.
- **Only what somebody deleted on purpose is kept.** The deeds behind the pages keep it (`entity-deletion.ts`, `items-edit.ts`, …), not the `remove…` of the store, which taking back "New" uses as well. The Undo of the toast drops the entry.
- **It fits into the game as it is now.** What could not come along is said in a dialog.
  - A map (`map-comes-back.ts`): tiles of a sheet that is gone and things whose entry in the Library is gone are left out; doors to maps that are gone are counted, and whether any door leads to the map. Does another map lie at its place in the atlas, it goes beside it.
  - A person or thing (`part-comes-back.ts`): it stands again where it stood, on maps that are still there, on tiles where nothing else stands now. The other places are named by their map. It is the hero again if nobody else is by now.
  - A sheet (`ComingSheets.bringBack`): it is on the maps again that had it in their list, as far as they are still there. Nothing drew with it, or it would not have been deleted. An edit of a friend that crossed the delete is in it ([Collaboration](collaboration-and-multiplayer.md)).
  - A sheet comes along with what draws with it (`sheet-comes-back.ts`). A deleted map does not keep its sheets from being deleted, and without them it would lose its tiles for good.
  - Everything but maps: a sheet, item, flag or scene it needs and that is gone.
- **Somebody else has its id by now** (a friend made one): both stay. The old one gets a new id, and what names itself (its places, the flag of a task) goes along. Two flags of one name could not be told apart, so the second gets a number, and so does the second of two sheets. A starter pack has the same id each time it is added: when a second one is deleted, too, the one from before gets its own id and stays in the list, unless both are the same, picture included (`isSameSheet`).
- **It is with the app, not in the game:** `deleted-maps/` in the folder the app keeps for this game ([What the app keeps of a game](#what-the-app-keeps-of-a-game)), named when it held only maps. Whoever gives a game away or copies it would else give away what they took out. The picture of a sheet lies beside its description (`.picture`), and the two come and go together. One game may have 50 MB there, pictures included; above that the oldest go, never the last one.
- **With a friend:** a map is kept on each side that saw it go, whoever deleted it. Everything else only by the one who deleted it. A sheet that a friend sends back because they draw with it leaves the list. Bringing back is an edit like any other and goes to everybody. Somebody who joins later does not get the list of the host.
- **A ready-made room that an undo took away** is not listed: redo brings it back. On the side of a friend it is.

What was only changed can be changed back where it is, so its Undo lasts as long as any toast. That of a picture of a character (`UndoLife.Page`) also goes as soon as another page is open.

**A talk that was taken out** ("Say something else when…") has the message of a removed part, though its editor offers it itself: what is said otherwise moves up into its place, so two versions of the thing do not show what went. The Undo puts that one talk into what is said by then (`talk-back.model.ts`), and stands while that one is missing. So two people who each take out a talk of the same person each have their own way back, and words written since stay. It is not in the list of the 30 days: it is a part of a page like a line, and that list has whole people and things. On a map its message goes with the selection (`UndoLife.Page`), for the arrow has it after that.

**What somebody does to a wall changes every map with that tile**, by stroke, pictogram, drawn shape or with a ground brush, and so does a bridge. Its Undo stays as long as that of a delete (`WindowToasts.showStroke`). One stroke is one step and there is one message at a time; after an Undo the stroke before is offered. `SheetEdits.changeTiles` remembers per tile what the change made different, so the Undo leaves everything else said of the tile alone; after saving a ground brush the brush itself stays, too. Here `left()` asks whether a newer change was made *on this side*: a tile a friend changed since stays as it is, and a message says how many did.

A new toast with an Undo goes through `WindowToasts.showUndoToast`. `undo()` must write only what `left()` reads: a whole-list snapshot would destroy what was added to the list in between.

### Messages in a dialog

A dialog covers the messages of the window, on a phone all of them. So every dialog has a place for messages of its own, which `speakInDialogs` (`apps/maker-gjs/src/widgets/dialog-messages.ts`) puts in just before it is shown; `names.probe.spec.ts` fails for one without. `WindowToasts` says everything in the dialog that is in front, whoever says it, and takes what is still up along when that dialog closes or another one covers it. A question (`Adw.AlertDialog`) has no room for a message: what there is to say comes once it is answered. Only the Undo of a delete stays with the page behind: it has no clock and is there after the dialog.

### Messages over the map

A message lies where somebody paints, so it must not cost a stroke (`apps/maker-gjs/src/services/map-messages.ts`). While the map is open, the toasts are out of the pointer's way (`can-target` off): a stroke goes on or begins under one, and the toast turns pale so one sees what is painted. GTK can take a widget out of the way only together with its buttons, so `MapMessages` hears the presses on Undo and the cross itself, on the way down to the map. After a stroke in the lower half the next message stands at the top, and one that waits there for an answer ("You were on …") goes there, too; that is kept for each map, because a door asks for a place on another one and its message is about the door. It stands there, too, while the sheet of a phone is half open, for at the usual place it lies on the tabs of that sheet, and when it asks for a tap on the map (`WindowToasts.askForMap`). The keyboard gets into a message only by a key that walks there (`services/toast-focus.ts`): GTK hands it to the cross of a message when the widget that had it goes, a space would press that, and a message does not count its time while it has the keyboard, so the next one waited behind it until the canvas was up.

On a phone a message lies above the tabs and the row of buttons that most pages have there (Play, "New map", "New thing"). The page of one thing or sheet has no such row, nor have the pages of the game, so there it lies on the tabs (`at-page-end`), and the card of a tile moves up for one that stays (`keeps-one`): it would lie on the pictograms it speaks of.

**A game that still has the name it began with is asked about once** (`GameNameQuestion`, `services/game-name-question.ts`): after a test run in which the story ended, or when the game is shared. It is a message with a button, never a dialog in the way, and that it was asked is kept on the device, for each game.

### One project while the app runs

`game-project.json` exists once in memory as well: the `GameProjectData` the maker's `ProjectStore` owns, handed to the engine as `ProjectLoadOptions.projectData`. The store writes it, the engine only reads it, and a late joiner's snapshot is taken from it. After an edit the host calls `Engine.projectChanged()`; when the engine takes the edit is in [`runtime-modes.md`](runtime-modes.md#a-run-takes-the-project-as-it-is-when-it-starts). A host without a store (the browser export, a preview) passes nothing and the engine reads the file. Sprite sets are not shared: the engine loads its own `SpriteSetResource`s, so a sheet added while a map is open reaches the canvas when the map is opened again.

### One map while the app runs, and how it is saved

A map exists once in memory: the `MapData` the maker's project holds (`LoadedProject.resource.maps`). The engine loads its own `GameProjectResource`, but `ProjectLoadOptions.mapData` hands it the project's `MapData` objects, so a command run on the canvas changes the very object that is saved, searched ("used in", the checkup, the doors on the World page) and shown in the inspector. Nothing copies map changes from one to the other, and nothing may: a second copy is how every canvas edit was once lost on restart.

The one exception is painted tiles. They live per cell in `MapEditorComponent` while a map is open and `MapResource.syncShadowToMapData()` folds them into `layers[].sprites`. The fold carries every field a tile has in the file; a field added to `SpriteDataBase` must be added to `copyTileSprite` too, or saving deletes it.

Saving follows the commands and nobody has to ask for it:

1. Every path a command can take ends in `COMMAND_EXECUTED` (done, redone, the assistant), `COMMAND_REVERTED` (undone) or `REMOTE_COMMAND_APPLIED` (a peer). `EngineController` turns the three into `map-edited`.
2. `MapPersistenceController.markEdited` starts a one-second timer that later edits do not restart, so a stroke or a burst is one write and a crash costs about a second of work. While a stroke is still being drawn the write waits, because a second finger can take the stroke back. `saveEdits()`, which every way out of the map calls, does not wait: it makes a step of the stroke first.
3. `flush` writes at once: on opening another map, leaving the map editor, starting a run, the window losing focus or closing, quitting, and loading another project. It always runs before the engine is disposed.

Only maps somebody edited are written. Opening, looking and test-running leave the file untouched, and a run changes neither `MapData` nor the tiles, so its state cannot reach the file. A failed write shows a toast and the map stays pending for the next try. The file is replaced as a whole (`Gio.File.replace_contents`), so a crash never leaves half a map.

**A map that does not open is left.** The engine is still on the map before it then, so a page with this map's name, layers and tools around that canvas would send every edit into the wrong map. `SceneNavigator` forgets the map and `ctx.leaveUnopenedMap` goes back to World, which lets go of the engine too: the next map gets a new one. A dialog says it, with "Try again". While a map loads, the canvas takes no pointer (`EngineController`), because it still shows the one before.

### An entry the file does not take

One unfinished or wrong entry never keeps the rest of the game from being saved. Three rules, in this order:

1. **Unfinished is valid.** An editor that adds a line with something still to choose writes it as an empty id: `itemId: ''` in a shop line, a pickup or a step, `routineId`, `targetMapId`. The format takes it, a run skips it, and the Checkup names the thing (`unfinished-things.ts`). Not where nobody meets it: an empty chest in the Library that is filled at every place it stands is a pattern to place from. A new component or step must start as something the format takes; `component-inspector.model.spec.ts` checks all of them.
2. **What cannot be unfinished is not written.** A dialog keeps its button off, an empty name of the game leaves the old one, and half-typed JSON is marked in its row while the last good value stands.
3. **The rest is saved anyway.** For an entity that `GameProjectFormat.entityError` refuses, `writeProjectData` keeps the version the file has and writes everything else. An action of a newer version is no wrong entry: it is kept and written ([The action sequencer](action-sequencer.md)). Neither is an entity with a component of one ([old games](old-games.md#an-entity-of-a-newer-maker)). A file that cannot be read is not written over.

`ProjectStore.unsaved` says what is missing. The window names it once, until the cause changes, and offers to open it; every way out of a map and the loss of focus try again (`saveEdits()`). Closing the window or quitting with something unsaved asks first (`ApplicationWindow.mayClose`), for a map the disk refused as well.

Every way to another game asks the same question while the window stays: a file, a recent game, a template, a new game, a fresh copy, joining a shared game and closing the project all go through `ProjectLifecycle.leave()`. It asks before anything is copied or connected, and once more only when something else could not be saved while the new game loaded. Whoever stays keeps the open game untouched. Going on drops the refused maps (`MapPersistenceController.forget()`), so they are never written into the next project. A call over the Control plane is refused with `unsaved-changes` instead.

### What the app keeps of a game

`KeptGames` (`services/kept-games.ts`) has one folder per game under `pixelrpg/kept/` in the user data folder: what was deleted from it and how it used to be. Not in the folder of the game, which people give away, and not in the cache, which some programs empty.

**Which game is which.** A game is known by its id (`GameProjectData.id`) and by its folder on this disk (`id::file`), with the path as a help. So it is found again after its folder was renamed, moved or taken to another disk. A torn project file has no id to read; then the folder or the path is enough. Deleted maps that were filed by path alone are taken over when their game is opened.

**A folder copied by hand** has the same id as the original, and is a game of its own all the same: its folder is another one, and the original is still there. It begins with nothing kept, and the original keeps what it has, whichever of the two is opened first. Only when the original is gone does the copy count as the same game in a new place, and has its earlier days. A copy made with "Copy" has an id of its own and never has them.

**How it used to be** (`EarlierDays`, `services/earlier-days.ts`): own games only, for 30 days, one state for each day somebody built, and each sheet before somebody began to draw on it ([drawing page](drawing-page.md#how-it-used-to-be)).

- **When:** before the first save of a later day (`keepingDays` wraps the `ProjectStoreIo` through which everything is written into the open game). At that moment the folder is what it was when the last work ended. When the game is opened would be as good, but would also cost those who only play. The time of the last change in the files says which day it was, so nothing else has to be remembered, and a day without a change makes no state.
- **What:** every file of the folder, each content once (`files/<sha256>`, JSON packed), and `days/<time>.json` with the list, written last. Until that is there, there is no such day: a kill at any step leaves the days before whole. Deleting goes the other way round.
- **Not kept:** while a save has failed, when the project file, a map or a tileset is missing or damaged, and when less than 100 MB would stay free on the disk. Whatever goes wrong here, the save that comes next goes on, and nobody is told.
- **How much:** 300 MB for all games together. Above that the oldest days go first, but never the last one of a game. The 30 days count from when a state was put away, so after the holidays the day before them is still there.
- **The way back:** "How it used to be" in the menu of a game on the first screen, only when there is such a day, and in a dialog when a game did not open. Of a broken copy of an example, whoever leaves that without opening a day is offered "Start fresh", as when there are no days. "Open as a copy" makes a game of its own with the day in its name. Nothing is ever written over the open game, so friends in a session see nothing of it.
- **Going away:** nothing of a deleted game is forgotten with it: its days and what was deleted from it wait their 30 days, and are there again when the game comes back from the bin. Another game in the same folder does not get them. A game whose files are gone loses them with "Remove from this list", else after the 30 days.

### A game that was deleted

It goes to the bin of the computer (`GameShelf`, `services/game-bin.ts`), not to one of our own: whoever empties the bin wants the space, and whoever looks for the game there finds it. The message has an Undo, which also puts the game back in its place on the list, and as long as a game is in the bin the first screen has a row "Deleted games".

- **The way back without a new permission.** GIO can put a folder into the bin and nothing more; its `trash:///` needs a daemon the Flatpak does not reach. The bin is two folders though (`files/`, `info/`), and with `--filesystem=home` the app may write there. In the sandbox it is the bin of the computer, not the one below the data folder of the app. Tried in a real sandbox, where the portal does the deleting and gives the folder another name: so it is found by the identity of its project file.
- **Only games from the app's own games folder** are listed, also those somebody deleted in the file manager. A bin on another disk is looked at as well.
- **Nothing is ever written over.** Is another game in the folder by now, the one that comes back gets a folder beside it with a number. Its name stays.
- **Only the Undo of the message remembers the first steps** and the place on the list; from the list a game comes to the top.

### A sheet whose picture did not load

A sprite set is two files, and the picture can be missing or broken while the JSON is fine. The sprite *definitions* (`SpriteSetResource.data.sprites`) then still say which tiles exist, so every question about a tile's identity is answered from them, never from the decoded graphics: painting, saving, undo and sync work as usual and only the drawing is empty. Asking the graphics instead is how a painted tile was once dropped while the save looked good.

**What comes along to draw with.** `games/starter-packs.json` lists the packs. A pack of tiles is a place (Garden, Village, Forest, Kitchen, Glasshouse, Hall and feast, besides Landscape), named and drawn as in `games/harvest`: a child who saw the example finds its pictures again. One pack, Small extras, is things alone (a washing line, a poster, a mouse) to put on any ground: it is on the shelves, and "New map" leaves it out (`choicesOfPacks`), for there is nothing in it to begin a map with. A pack points at the sheet of the game it comes from, so a picture is in the app once, and brings the sheet whole, with its ready pieces (houses, trees) and ground brushes. Figures are packs too, one each, but no ground to paint with: a shelf shows them on request, and the page of a new person or enemy shows six and the others behind "More figures…" (`figure-choice.ts`). The name of a sheet, a brush or a tag that comes along needs a word in the catalogue (`figures.ts`, `terrain-label.ts`, `picture-words.ts`); `picture-words.gjs.spec.ts` and `new-thing-pictures.gjs.spec.ts` go through every pack.

**Which sheets a map has.** The "+" beside the tileset chips (`win.add-tiles`, `more-tiles-dialog.ts`) offers every sheet of the game that the map lacks (`sheetsNotOnMap`), the starter packs, and an import that lands on this map. One tap puts a sheet on the map (`ProjectStore.mapSheets.put`) and takes it in hand; the toast's Undo holds until a tile of it lies there. Tiles bigger or smaller than a square of the map are drawn in their own size, and the card says so. Below them stand the sheets the map has: one without a tile here can be taken off (`ProjectStore.mapSheets.takeOff`; the game keeps it), and the others say how many tiles there are and lead to them (`Engine.showTilesOf`). A sheet that was deleted stays in the map's list: the map loads without it, and its tiles show nothing.

The maker's `MissingPictures` says which picture it is: a toast when the project opens and when a map with that sheet is opened, and a row in the Checkup. "Try again" (`win.retry-pictures`) reads the files again into the same resources, in the store's copy and in the engine's, and redraws the open map. It changes no project data, so nothing is broadcast.

### A file of the game that is gone or broken

One bad file costs what it held, never the game. `GameProjectResource` opens without it, and the same code runs in the editor, in the engine alone and in an exported game:

| What does not read | What happens |
|---|---|
| A sheet (`spritesets/<id>.json`), listed by the project or only by a map | Its cells show nothing and block nothing. They stay in the map as they are, so a save keeps them and the file brings them back. It counts as a missing picture (`missingPictures()`), and "Try again" reads it too. |
| One picture of more than one tile that a sheet names wrongly (`pieces`) | `SpriteSetFormat.open` puts it aside (`unread-pieces.ts`), its tiles are tiles by themselves, and `serialize` writes it back until somebody marks them anew. The Checkup says where in the sheet it is (`unreadOnSheets()`). Anything else that is wrong still costs the sheet, and `deserialize` stays strict, for checks. |
| A building that a sheet tells wrongly (`buildings`) | It is not offered, and stays in the file as it is. The same list names it for the Checkup. What was built with it are tiles of the map. |
| A map | The others open. `missingMaps()` names it. In a run a door to it does nothing but report an `ERROR`. |
| The start map | The editor opens the map it was asked for (`ProjectLoadOptions.startMapMayFail`). A game that is played has nothing to show: `Engine.loadProject` rejects with the `ProjectFileError`. |
| A sound file | The game is silent there. |
| An entry of a list in `game-project.json` (library, items, flags, routines, tasks, sounds, credits) | `GameProjectFormat.open` puts it aside (`unread-entries.ts`), and `serialize` writes it back in its place, unchanged. `deserialize` stays strict, for checks. |
| A layer, zone or thing on a map, its music or its floor | `MapFormat.open` puts it aside (`map-entries.ts`), and `serialize` writes it back in its place. [A map of a newer app](old-games.md#a-map-of-a-newer-app) says what happens to it meanwhile. |
| `game-project.json` itself | Nothing opens, and the file is named. |

What is gone for good is another matter, for no file brings it back: the game leaves it out, and the Checkup says what nobody can see. That is a thing, an item or a scene with a picture that no sheet has (`services/pictures-gone.ts`), tiles without one (`tilesGone`), and things on a map whose entry in the Library is gone (`services/things-gone.ts`). A sheet or an entry that only did not open has its row above and none of these. The row about a picture leads to where another one is chosen. The one about things has a button that takes them off all maps (`services/take-gone-off.ts`): the editor does not draw them, so nobody could choose one to delete it. Its Undo is in the toast only, for the arrow of a map brings nothing back that the Library does not have. What stands beyond the edge of its map is named, too (`services/beyond-the-edge.ts`), but not who has a way in from there: whoever goes about, what begins without the hero, and who a step is about.

Rules behind the table: **what was missing is never written back as empty** (no cell, reference or entry goes because its file did), and **it is said by name**, in the Checkup and once when the game opens. A map with a missing sheet gets no new `firstGid`, because nobody knows how many numbers the sheet needs. A shared copy goes out without the unreadable files, so the other side misses the same ones.

### Deleting something that is in use

**"Delete" is for what is gone from the game** (a map, a person, a thing, a scene, an item, a sound), **"Remove" for what is taken out of a list or a place** (a line, an answer, an action, a step, an ability, a choice). German: "löschen" and "entfernen".

Nothing a person deletes leaves cells, people or lists behind that point at nothing without saying so. Where something is used is said by name, never as a number of places alone:

| Deleted | While something uses it |
|---|---|
| A sheet | Refused by `ProjectStore.deleteSpriteSet`. The dialog names the maps, people, things and items that draw with it (`services/sheet-users.ts`). A map that only lists it, without a cell of it, does not count, and its reference goes with the sheet. |
| An item, a flag, a routine | Refused by the store; their pages list where. |
| A task | Goes, with Undo. Its flag stays while something else asks for it. |
| A map | Asked first, naming the maps with doors to it. Those doors stay and are in the Checkup. |
| A person or thing of the library | Asked first when it stands on maps or a condition asks for it, naming both. It is taken off all maps (`services/entity-deletion.ts`), and the toast's Undo brings back both, for 30 days also "Deleted characters" and "Deleted things". |
| A zone, a thing on a map | A step of the map's undo stack; nothing refers to a zone. |
| Somebody a condition asks for (`comes-along`, `talked-to`) | The condition stays and names somebody who is gone; the Checkup has it, a task under its own name, everything else together (`services/people-asked-for.ts`). Taken off its only map, somebody is still in the Library: the Checkup says that nobody can talk to who stands on no map. |
| A question or an answer a condition asks for (`answered`) | The condition stays and is no longer true; the Checkup has it (`services/answers-asked-for.ts`). |
| A task a condition asks for (`task-done`) | The condition stays and is never true; the Checkup has it, like that of a person who is gone. |
| A thing on a map that a step is about (who walks or comes along, what the camera looks at) | The step stays, a run skips it, and its row says so. The question before the delete names the scenes, and the Checkup has them (`services/things-steps-need.ts`), like those that run a scene that is gone. |
| The music of a map | Only the choice is taken back. The sound bank has no Delete. |

An id that something still names is not free (`services/placed-things.ts`): a new person with the id of a deleted one would stand where that one stood, with its words. (A map is another matter: one made again under the old name gets its doors back.) The id of a thing deleted here stays taken as long as it can come back, and at least until the game is closed, because an undo on a map can bring one back to its place.

The id of a sheet whose file is missing is not free either: an imported picture gets another one, and room is left for the numbers of the missing tiles.

### Performance + error-handling open questions

(Tracked here so the helper API doesn't paint us into a corner.)

- **Query frequency** — every `SessionState.subscribe` call wraps an Excalibur `world.queryManager.createQuery([Ctor])`. Excalibur caches queries by component-type-set; repeated subscribes for the same component reuse the same query. Should be O(1) amortised. Verify with a benchmark once Phase 1 lands.
- **Subscribe-before-singleton** — the maker constructs widgets before the scene is realised. If `SessionState.subscribe` is called when the singleton doesn't exist yet, the subscribe registers and fires `null`; once `SessionState.ensure(scene)` runs, the singleton appears and component-add events propagate. The helper must handle this gracefully — race-free.
- **Memory leaks on scene-switch** — disposing a widget releases its subscriptions, but the singleton + its components themselves are garbage when the scene's world disposes. Verify with the GJS heap profiler after Phase 2 lands.
- **Component-mutation fence** — systems that mutate components in place must call `SessionState.notifyMutation(scene, component)`. Forgetting it = silent stale UI. Mitigation: every component constructor / setter pattern documented, plus an eventual lint rule (`@notifies-mutation` JSDoc that the lint enforces) once we have a real example.

The first three are testable in Phase 2 with the `ActiveToolComponent` migration; the fourth becomes a recurring discipline.

## What's NOT on the table

Decisions captured here so future PRs don't re-relitigate them:

- **Widgets-as-entities is rejected.** We don't model `ApplicationWindow → ViewStack → SceneEditorView → RightInspector` as a parent-child entity hierarchy. GTK does that with `Gtk.Widget` and we'd gain nothing.
- **No CSS-in-ECS.** Styling stays in `.css` files consumed by `Gtk.CssProvider`. ECS doesn't touch presentation.
- **Per-widget local UI state stays local.** A `Gtk.Picture`'s hover state, a `Gtk.Popover`'s position, a `Gtk.SearchEntry`'s current text — these are widget-internal. ECS only owns *session* state (state that survives a widget rebuild).
- **One session singleton, not many.** Multiple session entities would invite "which one's authoritative?" bugs. The singleton lives on the active `MapScene` and dies with it.

## Migration strategy

Five phases, ordered by what pays off first. Each is its own PR. The current code keeps working at every step — no big bang.

### Phase 1 — Foundation: mode-marker components

Landed as part of the runtime-modes PR series (see `runtime-modes.md` Phase 1). The session singleton itself + `EditorModeComponent` / `RuntimeModeComponent` / `SpawnOverrideComponent` are the first inhabitants. The maker creates the singleton when constructing `MapScene` and adds `EditorModeComponent` by default.

This was the **minimum** for the architecture to be real — it established the home.

### Phase 2 — `ActiveToolComponent`

Replaced the `engine.setEditorState({ tool })` callback with component mutation. `TileEditorSystem` queries the session singleton instead. The chooser widget has changed shape twice since (popover → labelled rail → today's `PixelRpgToolGroup`), but never the seam: the widget activates `win.set-tool` and the action mutates the component. Smallest possible migration; it validated the subscription bridge.

### Phase 3 — `ActiveTileComponent` + `ActiveLayerComponent`

The active tile + layer became per-scene components; the `PixelRpgBrushBadge` (which draws all three of tool, tile and layer as one glyph), the inspector and `TileEditorSystem` consume them. `SceneEditorView` holds no copy: it writes through the engine and reads back via derived getters over `ActiveTileComponent` / `ActiveLayerComponent`, under the same condition that drops the write, so read and write cannot disagree.

The cross-scene-persistence worry that once justified the mirrors was unfounded — entering a scene always runs `populateFromProject`, which unconditionally resets both, so the fields never survived a switch. What there is to paint with (the sheet and its first global id, the terrains, the brushes used last) is `BrushHand`'s (`scene-editor/brush-hand.ts`); `MapBrushes` (`scene-editor/map-brushes.ts`) puts a brush of it into the hand and shows that on the page, in the strip and in the badge. `MapLayers` (`scene-editor/map-layers.ts`) does the same for the active layer and keeps whether the person chose it. `BrushHand` bridges the sheet-local index to the global id and is not a second copy of the state.

### Phase 4 — `SelectionComponent` + `SelectionSystem`

First **new** feature built directly on the new architecture. The foundation component (`SelectedPlacementsComponent`) has shipped; selecting several things with a frame and moving them together is deferred to a future phase (`SelectionSystem` lands alongside it). Tiles need no selection: a piece of the map is a brush. No legacy state to migrate — built fresh in the ECS-first style.

### Phase 5 — `UndoStackComponent` + undo/redo

Mutating operations (paint, erase, place-object, remove-object) emit `Command`s into the `UndoStackComponent` of the map; `Engine.executeCommand` / `undo` / `redo` apply and reverse them, and the same commands broadcast to collab peers. This is where the architecture pays back the migration investment.

### Future phases (deferred)

- Inspector-side state (active tab, scroll position) — only if useful for layout-restore-after-reload. Probably not worth migrating.
- View-mode state for the welcome / atlas — the atlas keeps none of it in the ECS. Card positions are project data in `MapData.editorData`; the atlas **camera** (pan + zoom) is deliberately not, because it is per-person and per-screen and `editorData` broadcasts to collab peers — it lives in local state keyed by project path (`services/atlas-camera-store.ts`).
- **Last used brushes** are local state too: `recent-brushes.json` in the app's data folder, keyed by project path and tileset (`services/recent-brushes-store.ts`). Reopening a map brings back the strip and the brush in hand; what the tileset no longer has is left out, and so is a kind of key an older app does not know.
- **What a tile is called** is project data: `SpriteDataSet.tags`, one tag per word or phrase. The search goes by them, and two do something in the game: one talks [over a `table` or a `stall`](runtime-modes.md#talking-over-a-counter). Somebody writes it under *Library › Graphics*, for the picked tile or for tiles collected with the "ab" toggle ("What is this?"). For one tile the field is stored like every other. For collected ones leaving it is not the end, because the next tap may take in one more tile: the words are stored for all of them on Enter, which starts the next collection, with "Done", and when the collecting ends in any other way. `SheetEdits.setTileTags` sends it to friends as an update of the sheet, and its Undo is in the toast. A tag of the list in `picture-words.ts` is shown in the language of the app, and its word is stored as that tag, so a friend with another language finds the tile too; any other word stays as it was typed. A tile with `tags`, also with none left in them, no longer takes the starter's (`services/starter-names.ts`).
- **Which tiles are one picture** is project data too (somebody can [draw on it whole](drawing-page.md#a-picture-of-several-tiles)): `SpriteSetData.pieces`, blocks of cells such as a tree two tiles tall or a door. A tap on one of its tiles in the sheet takes the whole block as the brush, however often one taps. Just the one tile comes by the right button, by the menu key or Shift+F10, or by a finger that holds; the hint below the sheet says so. A drag and the picker of *one* picture work with single tiles. A search counts such a picture once, on the page and in that picker, and leaves all of its tiles in colour, also where one tile alone has the word; on the page Enter takes it whole, in the picker it marks a tile of it that one can take; a house, of which the starter's sheet has only parts, is shown ready-made first (above), then come whole walls and roofs before single tiles (`pieceAt`, `picturesIn` in `tile-sheet.geometry.ts`). The row of last brushes begins, on a sheet nobody has painted with, with its first pictures by the same rule (`SheetBlocks.firstPictures`), and without empty tiles; one tile somebody took by itself stays one there. The map knows nothing of it: what is laid are tiles. A game made before the starter's sheet had pieces borrows them like the words, and the names those pictures have there (`Apple tree`); the search finds them in the language of the app too (`shipped-picture-names.ts`). That goes by its picture, so before the first change of it (a stroke, a picture that comes or goes, a friend's as well) the borrowed pieces and words are written into the game's own sheet (`SheetEdits.keepBorrowed`), for the friends an ordinary update of the sheet. What somebody said themselves stays, and it is no part of an Undo. *Library › Graphics* has a page for a sheet of one's own ("Say which tiles are one picture", `piece-editor.ts`): drag over the tree, move the line, one button, and the same button takes it apart. It writes through `ProjectStore.changePieces`, a sheet update with its `before`; two people's edits are merged by the top left cell of a picture (`editedPieces`), and where two pictures overlap both sides keep the same one. A picture over the edge of a sheet cut again is ignored and not deleted. The import guesses none: tiles that touch over a border are as often a fence or a row of houses as a tree.
- **First steps** — a project may name a map and a sign as its place for a beginner's first five tasks: `GameProjectData.editorData.firstSteps = { mapId, signId }` (`packages/engine/src/types/data/GameProjectEditorMetadata.ts`). It says nothing else: the tasks, their order and their texts are the maker's (`apps/maker-gjs/src/services/first-steps.model.ts`), and the hero's start is the map's own spawn point. `games/harvest` has the mark: the hero begins right below the sign, with free ground around, and its Things hold one empty chest. A mark whose map or sign is gone counts as no mark. What is DONE is a fact about the person, not the project: `first-steps.json` in the app's data folder, keyed by project path (`first-steps-store.ts`), so a copy starts at 1. `first-steps.ts` only listens, and only to this person: commands with an `origin`, a peer's edits, undo and redo do not count, and somebody else's shared project shows no tasks.

## Why this design survives the console-port path

The future "in-game editor on consoles" target ([`runtime-modes.md`](runtime-modes.md) § Future) requires the editor to run **inside** Excalibur (no GTK). Under the hybrid:

- Components and systems are reusable verbatim. They never touched GTK.
- The View layer gets re-implemented: instead of GTK widgets, Excalibur `ScreenElement` actors render the palette / inspector / floating chrome on top of the game canvas.
- Subscriptions flip from GObject signals to whatever event mechanism the Excalibur-UI framework exposes.
- Same controller, same model, different rendering host. Standard MVC payoff.

That's why we accept the cost of "two layers" now — it pre-pays the cost of "two views" later.

## Where this is implemented

Phase tracker — fill in as PRs land.

| Phase | Scope | Status |
|---|---|---|
| 1 | Mode markers + session-singleton + `SessionState` subscription bridge | **landed** |
| 2 | `ActiveToolComponent` + system migration | **landed** |
| 3 | `ActiveTileComponent` + `ActiveLayerComponent` migration | **landed** |
| 4 | `SelectedPlacementsComponent` (foundation; marquee `SelectionSystem` is Phase 4b, pending) | **landed** |
| 5 | `UndoStackComponent` + `Command` interface + paint/erase/object commands + Engine `executeCommand` / `undo` / `redo` | **landed** |

**Saving maps** — `apps/maker-gjs/src/services/map-persistence-controller.ts`, `engine-controller.ts` (`map-edited`); every command is followed into the file text by `packages/engine/src/resource/map-edits.spec.ts`.

**Subscription bridge implementation** — the `SessionState.subscribe` helper shipped with Phase 1 (`packages/engine/src/utils/session-state.ts`).

## Related concepts

- [`runtime-modes.md`](runtime-modes.md) — Phase 1's session-singleton is the same entity that hosts the mode markers (`EditorMode`, `RuntimeMode`, `SpawnOverride`). Both docs describe one half of the same machinery; this doc owns the lifecycle + subscription API, runtime-modes owns the mode-marker semantics.
- [`object-system.md`](object-system.md) — the editor UI for the object system (Library › Things, object tool, inspector pages) is built on the subscription bridge here. The data model itself lives in the project file (`GameProjectData.entityLibrary` + `MapData.objectPlacements`), so the in-memory project is not on the session-singleton — only the *editor state about which object is selected / armed* is (`SelectedPlacementsComponent`, `ActiveObjectComponent`).
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — the operation-oriented mutation API + the `Command` interface defined here **is** the editor op vocabulary in the multi-peer sync layer. Phase 5 (Undo) IS the editor op-log. The two docs describe the same mechanism from different angles: this one for single-user UX, the collab doc for multi-peer ordering.
- **External control (D-Bus / MCP)** — `apps/maker-gjs/src/services/control-dbus.service.ts` (`org.pixelrpg.maker.Control`) over `window-control.ts` (what it reads and does in the window) + the `apps/mcp-bridge` orchestrator are a fourth consumer of this same model: status reads come from the ECS getters (`getDebugStatus`), and mutations (`paint_tile`) go through the very same `Engine.executeCommand` / `Command` path as a pointer click — so an agent-driven edit undoes and syncs to collab peers identically. This is *why* the data-driven ECS model matters beyond the GTK view: GTK widgets, the op-log, multiplayer peers, and the D-Bus/MCP control surface are all just different observers/drivers of one model. A future generic `get_components` projection (serialising the session-singleton) would make the control surface fully data-driven (auto-tracking new components) — tracked in `TODO.md`.

## Cross-references to `AGENTS.md`

- `[Engine patterns — ECS]` (line ~27) is the workspace-wide rule that systems are pure logic, components are pure data, communication via event bus. This doc operationalises it for the editor side: GTK is the third leg of the tripod (View), and the helper API formalises how the leg communicates with the other two.

## Open questions

- **Notification mechanism**: do we add `notifyMutation()` calls explicitly in system mutations (verbose, manual, but explicit), or use a proxy-based reactive layer (less code, more magic)? Default proposal: explicit calls. Magic-free debugging beats magic-fast development.
- **Component identity stability across scene reload**: when the user opens a different project, the active session singleton is destroyed (new scene = new world). Are widget subscriptions auto-resubscribed against the new singleton, or do they need re-bind on `scene-changed`? Default proposal: bridge does it automatically — widgets subscribe by *kind*, bridge tracks the active singleton.
- **Per-widget `_disposables` discipline**: GObject signals already leak by default if you don't `disconnect`. Component subscriptions are no different. Worth a workspace-wide rule that *every* `vfunc_map` accumulates disposables and `vfunc_unmap` releases them — or do we accept the leak risk and rely on widget GC? Default proposal: explicit rule, lint where possible.
