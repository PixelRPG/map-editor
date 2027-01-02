# Runtime Modes — Editor, Full Run, Live Run

> Status: tracked in the [phase tracker](#where-this-is-implemented) — the single source of truth for what's landed vs planned. (Naming note: the spawn-override marker shipped as `SpawnOverrideComponent`; early drafts called it `GhostSpawnComponent`.)

The maker is **both** an editor and a runtime host. Three orthogonal modes — *editor active*, *runtime active*, *ghost spawn override* — compose to produce the user-visible "play modes". The aim is to switch between edit and play seamlessly at the cursor's current tile.

The composition rule is the load-bearing idea: modes are **ECS marker components on a session-singleton entity**. No system reads a marker by its name: each asks one of [three questions](#the-three-questions) that the markers answer. No mode dispatcher, no state machine — just composition.

The session-singleton is the same entity described in [`editor-architecture.md`](editor-architecture.md) — that doc owns the broader Model/View/Controller split. This one only covers the **mode markers** that live on the singleton.

## Why this exists

In a traditional editor, "test the game" means closing the editor, launching the game build, navigating back to the map you were just on, and walking to the position you were editing. Closing the loop — *play right where you are, right now* — collapses the iteration time from minutes to seconds and is the single biggest UX win in level-design tools.

We want the same: the user is editing a tile in the `garden` at `(15, 13)`, hits Play, and the engine *immediately* renders the player there in runtime mode. Walk a few tiles, find the bug, hit Stop, fix the tile, hit Play again. No window switch, no project reload.

For shipping, the same engine has to run in a **separate window** without the editor chrome — that's "Full Run". And for testing the browser-export build of the same game, the runtime needs to be hostable inside a `WebKit.WebView`.

## The three modes

| Mode marker | What it enables when present |
|---|---|
| `EditorModeComponent` | The tools are here: a tap paints, a thing can be selected, the editor draws its marks (`areToolsHere`). |
| `RuntimeModeComponent` | The world is alive: the hero walks, enemies move, lists run, the record is written (`isWorldAlive`). |
| `SpawnOverrideComponent` | The player is spawned at the component's `tileX/tileY` instead of the map's spawn-point placement. In-memory only — does **not** modify the project data. |

Combinations are first-class. Each user-facing button picks a marker set:

| Button / action | Markers active | Result |
|---|---|---|
| Default (open editor) | `EditorMode` | Pure editor — tools work, nothing moves, triggers are visualised but don't execute |
| **Play here** ("Live Run") | `EditorMode` + `RuntimeMode` + `SpawnOverride{tileX, tileY = camera focus}` | The current scene starts playing from where the user is editing. The user can keep painting tiles while the player walks around them. **No shipped button begins a run like this** — `win.play` spawns where every run on that map does (see [below](#ghost-spawn-replaces-the-real-spawn)), and swaps the markers rather than adding to them, so it is a Test run. Both markers are there once a run is on and somebody takes the tools into it: see [Building while friends play on](#building-while-friends-play-on). |
| **Test run** (no edit) | `RuntimeMode` + `SpawnOverride` | Same in-editor window, but the editing affordances are hidden and the inspector is put away — clean run-through. Opening it during the run offers Selected and Game memory (Brush and Layers are gone); the state cards on Selected mark the state the engine resolved with an "active now" badge, read from `LiveStateService` like the memory page. **This is what `win.play` does in both layouts:** phone hides the tools and Play and turns the context pill into Stop · Restart; wide drops the editing pill, the tool group, undo/redo and the inspector, keeps ↺ Restart in the context pill, turns the FAB into Stop and frames the canvas in accent. Stop, or a back such as Esc → the tools come back, and the world [goes on](#building-alone-in-the-same-world). While the game offers to skip a scene, a back skips the scene and the run goes on; Stop always stops. |
| **Launch full game** | (new window) `RuntimeMode` only | Game launches in a dedicated window with the project's real `startup.initialMapId` + spawn-point placement. No editor chrome. This is what shipping looks like. **The window does not exist yet**; the only real run today is `apps/game-browser`, see [The title page](#the-title-page). |

**Collision follows the world.** Tile collision is built only while the world is alive: `setWorldAlive` calls `setCollisionActive(scene, alive)` (`services/collision-mode.ts`), which flips the physics world and every `PlaneTileMap` (`resource/plane-tile-map.ts`). The editor idles without colliders (5432 → 0 on a map of 176 × 148; update 58 ms → ~3 ms). Somebody who builds in a world that is alive has walls, because the walls follow the world and not the tools. Wall hatching reads tile data, not colliders, so it is unaffected.

### The three questions

A scene answers three questions, each with a name of its own in `services/runtime-mode.ts`:

| Question | Who asks it | Answer today |
|---|---|---|
| `isWorldAlive(scene)` | What the game decides and what belongs to the world: `PlayerSystem`, enemies, lists and triggers, the save record, walls, things in the form a run gives them, enemy bars and signs over heads | `RuntimeModeComponent` is there |
| `isPlayedHere(scene)` | What is for the hands, eyes and ears of a player at this device: `InputSystem`, touch controls, tap-to-walk, the HUD, news, menus, sound and mood, the camera of a run, the clear colour | the world is alive and the tools are not here |
| `areToolsHere(scene)` | What the editor draws and hears: `TileEditorSystem`, zones, the selection ring, the edge of the map and its handles, wall hatching, the right-click menu, a pinch | `EditorModeComponent` is there |

A system that wants to hear a change takes `whenWorldTurns`, `whenPlayTurns` or `whenToolsTurn`; each tells once at once and then with every turn. Two calls change the answers: `setWorldAlive(scene, alive)` (walls, pause and camera focus go with it) and `setToolsHere(scene, here)` (a stroke that is being drawn becomes a step first). Play and Stop make both, the tools going before the world begins and coming after it has ended (`RunControl.turn`, `ProjectLoader` for a map a run comes to), so after them exactly one marker is there and the three answers follow from each other. `applyRuntimeMode(scene, active)` is that pair for specs.

**A Live Run is the case where they do not.** Somebody takes the brush while the world goes on: the world is alive and the tools are here, so nobody plays at that device. Enemies keep walking and lists keep running, for the others who play, or for nobody at all, while the keys, the camera, the menus and the sound of the one who builds are the editor's. `isBuiltInRun(scene)` is the name of that case.

### Building while friends play on

`Engine.buildInRun(isBuilding)` (`RunControl.build`) brings the tools into the run that is on, or sends them away again. It changes one marker and nothing else, so the world does not notice: friends at other devices walk on, enemies and lists go on, and the save record is the same one.

- **The hero of whoever builds is off the map**, by the way of a player who is away (`SeatedHeroesSystem`, `takeHeroOff`, `waitFor`), with its things. With Play it comes back on the free tile nearest to the middle of what the builder sees then, or where it stood if they looked nowhere else (`BuilderAwayComponent`, `freePlaceNear`). That is the same with friends in and alone. The place is theirs and used once: a friend who comes back later is where they were. A map that a friend opens meanwhile gets no hero for them either (`PlayerSystem`). A pause they held ends, because its menu would be nobody's.
- **Another map opens, and the friends stay where they are** (`ProjectLoader.buildOn`). Nobody goes along: a map with a friend on it, or one that waits for a friend who is away, is [played on beside the screen](#time), and any other ends. Coming back to it, whoever builds finds it as it is by then. Play begins where the builder is, for everybody at that device. No door moves the builder: not the one a friend takes, and not a list that leads everybody away. Only a map that was made while friends play stays shut, for [none of them has it](collaboration-and-multiplayer.md#the-library-changes-while-friends-play).
- **Somebody who comes in meanwhile** stands on the map that is built, where a game would begin there (`SeatedHeroesSystem`): there is no first hero to stand beside.
- **Everybody else at that device is off the map, too.** The keys of a second player at the same keyboard are tools then, so their hero could not step aside for an enemy. They come back beside the first hero, as after any time away.
- **A talk does not wait for them** (`whoseTurn`). A text, a question or a shop that is the turn of somebody at this device goes to the first friend who can play and has a hero on that map, by the rule for a player who sits out; whoever builds has the turn again when they play. A list is not cut off, which would leave its story half told. With no friend on that map the turn stays where it is: nobody else sees the box, and it holds nobody, since a lock is one map's.
- **All of the map changes**, and nothing of it waits: a stroke, a fill, the eraser, a thing that is placed, moved, changed or removed, a layer with all that is on it, an area, whose music and mood count at once for whoever stands in it (`MAP_AIR_CHANGED`), what lies under everything, and the size. Undo and Redo go over all of it, also over what was done before the run.
- **Another size leaves everybody who they are** (`services/map-rebuild.ts`). Only the edge moves, so nobody's tile gets another name, and who stays on the map keeps the body they have, with their hearts and where they walked to. What is cut off goes like a thing that is removed, and an undo brings it back as it was. Whoever had walked off and is outside now goes to the nearest free tile (`bringInside`), as a hero does, however far that is; who follows a hero comes along. So does what somebody has thrown and is still in the air, for it is on the tile where it lands; what is over a head stays there. The tilemaps stay too, and only the cells that are new are filled (`MapResource.moveEdges`), so a big map does not stand still for it: nobody waits and nothing is held.
- **A wall is a wall at once**, painted or placed, for everybody: walls follow the world.
- **Whoever stands where a wall comes is set beside it** (`makeRoomOn`, `services/room-for-heroes.ts`, asked by `PlayerSystem` in the frame after the edit; `MAP_BUILT` tells it of one, also on a map that is not on the screen): on the nearest free tile they could walk to, on nobody else's. With walls all around they stay, and may walk out of what they stand in, like a hero who arrives in a wall (`isInWall`). That is so in the middle of a house somebody lays over them, and for whoever stands on a bridge that goes with its layer (`services/built-tiles.ts`). The mark is set with the edit, before the walls can push, and a guest sets it when the leader has them inside a wall (`OwnHero.hear`); else the wall would throw them out and the next word back in, over and over. The leader says where a hero is; a device that plays along only lets its own hero leave the wall, so the wall does not push them off that place.
- **An edit hurts nobody who plays with the thing** (`services/thing-in-run.ts`). A thing in a run is a body that walks and remembers, so an edit builds the body anew by these rules:
  - A **new thing** comes as a run builds it: not when its "only there when" does not hold.
  - **One that is not there stays away.** What was taken or defeated comes back by the rules of the run, never by an edit, and what somebody has in their bag stays theirs.
  - **One that stands at home comes along** when its home moves. **One that walked off stays where it is**, and only its home is another.
  - **What it lived through stays** (`engine/kept-by-an-edit-in-a-run.spec.ts`). Who is hurt keeps the hearts they have, never more than there are now; who is whole is whole with the new number. What goes off once in a visit and has done so stays spent, also when an undo brings it back (`staySpent`, `services/went-off.ts`), and nobody greets a hero anew who did not go away.
  - **What somebody carries stays over their head**, and **somebody in the middle of a list stays as they are**, or a talk would break off. Both are as the edit has them the next time they are built.
  - **Whoever comes along with a hero** is none of this map's until the next door.
  - A **removed thing** is gone, and with it whoever came along from it. One in the middle of a list goes when the list is over (`RemovedFromMapComponent`, `EventActionSystem`), so the friend reads the talk to its end and walks on. An undo before that takes the mark off and leaves the body and its list as they are. **An undo after it brings back what went** (`TakenAwayComponent`): with the hearts it had, where it had walked to, spent if it was. The same holds for all that goes and comes with its layer. With the next run everybody begins anew.
- **What is built crosses** to those who play along, see [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md#the-leader-builds-while-the-others-play).
- **The camera and the hands are the builder's, from Stop to Play.** The camera of the run lets go as the tools come and does not take the picture again while they are here, also in the frame in which the hero is still on the map (`PlayerSystem.handCameraOver` asks `isPlayedHere`). A drag, two fingers, the wheel, the arrow keys and Follow work as in the editor, also while the world stands still: `areHandsTaken` is never true for whoever has the tools.
- **They choose what they see** (`services/things-seen.ts`). In a world that is alive a click means the topmost picture under it, where the body is by now, and a finger may miss somebody who walks by half a tile. Where no body is hit, the tile a thing was placed on counts, as in the editor; a click on a hero chooses nothing of the map. The pencil takes only what one sees, and paints where somebody began who has walked off.
- **A tap on a friend's hero says who it is**, with "Follow" (`friendSeenAt`, `EngineEvent.FRIENDS_HERO_TAPPED`, the maker's `FriendOnMap`). The camera then goes along with them until somebody drags or taps the map, presses "Stop", plays themselves, or the friend leaves (`HeroFollow`, `services/hero-follow.ts`). When they go through a door the map on the screen stays, the banner says so, and the camera goes on with them once they are back. It is one camera: whoever follows a hero follows nobody who builds along, and the other way round.
- **Whoever is pressed stands still** until the button or the finger is up (`HoldWalkerSystem`, `HeldByHandComponent`), for everybody in the run. A hero goes on, because somebody plays them.
- **A drag moves where a thing begins.** A chosen thing that is elsewhere by now has a dashed frame there (`services/home-mark.ts`), and that frame is what the mouse takes; the ring goes along with the body. One that stands at home is dragged itself, and so is the sign of a hidden door. A drag from anything else scrolls the map, also from a figure that walked off or an empty tile where somebody began.
- **The map shows the world as it is now** (`SignsInRunSystem`), and what is not there is quieter than what is. The things look as the run has them, without the frame of the editor. What has no picture in the game, like a hidden door, a trigger or the start, has its sign of the editor there.
  - Where something was as the game began and is not any more, because it walked off or was lifted, taken or broken, the tile has a **faint outline** (`services/home-outline.ts`), one for a tile, and none where something else that belongs there is at home. Dashes light and dark by turns are seen on snow and on soil. Whoever walks a round keeps the outline once they were seen away, or it would come and go with each round.
  - **Who belongs there** one sees by pointing at the tile or choosing it: their picture, faint, and dots from there to where they are now. Chosen, it has the dashed frame that can be dragged.
  - What only comes later in the game has no outline, for nothing of it is missing yet. Its tile still chooses it, and so does the list of things.
- **"Show how it begins"** in the view menu (`win.show-beginning`, `EditorViewModeComponent.showBeginning`, `services/as-it-begins.ts`) shows the map as the game begins: every thing on its tile, whole when it is there from the start, and faint when it comes later. Only the picture and what a click means change. The world goes on underneath, or stands still when it is held, and the heroes of friends are seen in both (`withoutBodies` leaves the bodies out of the picture and never touches them). Each device decides for itself, nothing of it crosses a line, and it is off again with the next Play.

In the maker this is what **Stop means as soon as a run is on** (`OwnRun`, `installPlaytestActions`). `win.play` says that somebody plays here; the tools, the inspector and Undo come back with Stop, and Play puts them away again. **With friends from other devices in the run** (`RunDoor.hasFriendsIn`) the frame of the run stays, and a message says that the friends keep playing. Every tool is there. "Stop the game for everyone" in the "⋯" menu (`win.stop-for-all`), on a wide screen also a ■ in the context pill, sends the friends to [wait for the next one](collaboration-and-multiplayer.md#between-two-runs), and the world goes on for whoever builds, alone from then on. The same happens when the last friend leaves. A phone has no ■: the pill of the editor comes up where the pill of the run had Stop, and a second tap would end the game of every friend (`afterStopWithFriends` in `phone-chrome.probe.ts` measures it). Every map the friends have opens meanwhile (`BuildingInRun.mayOpen`). None is made, copied or deleted then ("Stop the game first.", said by `OwnRun.waitsForStop`; on another page with a button "To the map", which leads to where the game is stopped and ends nothing). Another size can be given to any map, there as well.

**Library, Game and World lie over the map, and the friends play on below.** The map editor is below the pages for good, and while friends are in it stays drawn there (`WorldAndMap.layOut`), because a world goes on with the frames. So whoever builds looks things up, draws a picture or reads a proposal and comes back to the same world: by the map in World, by the back of the page, or by Play, which from every page means "on with this run". What belongs to the map alone waits for it: Undo and Redo are off on another page, and so is the key that holds the world. People, things and pictures that are changed there [are changed for the friends, too](collaboration-and-multiplayer.md#the-library-changes-while-friends-play), and the rest of the project in the next run; a map that is edited from elsewhere, a sign that is translated for example, [reaches the friends](collaboration-and-multiplayer.md#maps-are-opened-and-left) at once.

**No way out of the game ends theirs without a question** (`widgets/friends-question.ts`, `ProjectLifecycle.leave`): closing the window, closing the game, opening another one, and "Play from the start" from another page. A No leaves everything as it was. "Stop the game for everyone" asks nothing, for it says what it does.

### Building alone in the same world

Alone it is the same world too: Stop takes the hero off the map and brings the tools, and what goes by itself goes on. Rounds are walked, animals wander, plants grow and the day passes. Nothing is built anew, in either direction. **The one way to a fresh world is "Play from the start"** (and Restart while one plays). Whoever opens a game sees it as it was made until they press Play for the first time.

- **Nobody is there** (`isNobodyThere`, `services/building-alone.ts`). Without a hero no list begins or goes on: no trigger, no door, no timer that runs out, no end of the game. A list that was due begins with the next Play. Enemies find nobody to run after.
- **A plate stays down** where a hero stood on it, until they are back somewhere else. Otherwise every Stop would shut a gate the person had just opened (`BuilderAwayComponent.stoodOn`).
- **A talk or a scene that runs when somebody presses Stop ends as a skip ends it**, with everything it changes (`endBeforeBuilding`). One that asks what only the player can answer, leads to another map or ends the game waits, and goes on with Play.
- **Stop after the game is over** ends the run, for there is no world to build in (`RunControl.isOver`). The next Play begins one.
- **Everything may change**, also the size of the map and the project. What was changed of the project is seen at once, and the game systems begin anew with the next Play, in the same world and with the same memory (`RunControl.takeEdits`).
- **A change goes into how the game begins, and into the world**, by the [rules for a thing in a run](#building-while-friends-play-on). Never the other way: nothing the run has done to the world, a coin that was taken, a gate that was opened, somebody who walked off, gets into the map or its file, and neither does it by Undo. `engine/building-alone-in-a-run.spec.ts` compares the map, as it would be written, before and after.
- **Another map opens in the same world.** The one that was left is put away like any map the last hero leaves, and Play begins where the builder is then.
- **The world can be held.** The button beside Play (`win.hold-world`, key P) lets everything stand still while the tools go on (`WorldHeldComponent`, `stepHeldScene`), and the engine rests when nobody does anything. The frame that takes the hero off the map comes first, also when both are pressed in the same moment. It is there for somebody who builds alone. With friends in there is none: whoever wants everybody to stop uses the pause of the game's menu, so there are never two that look alike. Play lets the world go on.
- **It is silent** until Play: sound is for whoever plays (`isPlayedHere`).
- **On another page the world waits.** The engine stays below the page (`services/map-behind.ts`) and draws no frames, so nobody takes a step while nobody looks. Back on the map it is the same world in the same moment, whoever walked half a tile is there, and one that is held stays held. Zooming out of the map leads to World as it does without a run, and zooming into another map there goes on to it in the same run. Whoever leaves the map while they play has pressed Stop. Only another game, or closing this one, ends the run.

Only the app that builds does any of this. A game in the browser and an exported one never have the tools, so `isBuiltInRun` is never true there.

`scripts/check-run-questions.mjs` (CI) fails for a file of the engine or the app that names a marker, also in a comment. Only the two component files, `services/runtime-mode.ts`, the table of what crosses a line (`play-line/how-state-crosses.ts`) and specs with their fixtures may.

**Why marker components instead of an enum:** "Live Run" isn't a separate mode from "Editor" — it's `Editor && Runtime`. Modelling each as a separate boolean marker lets the systems independently observe their own concern without anyone owning a giant `Mode` enum that needs a switch statement everywhere.

## ECS layout

### The session-singleton entity

On scene activate, an `ex.Entity` named `'session-state'` is added to the world. The mode markers (`EditorModeComponent`, `RuntimeModeComponent`, `SpawnOverrideComponent`) live on this singleton. Adding/removing a component flips a mode, through `SessionState` and, for the first two, only through `services/runtime-mode.ts`.

```ts
// A new MapScene, inside the maker: the tools, and a world that stands still
setToolsHere(scene, true)

// Play (a Test run): the tools go, then the world begins
setToolsHere(scene, false)
setWorldAlive(scene, true)

// Stop: the tools come into the world that goes on
setToolsHere(scene, true)

// The run is over, or another game opens: the world ends, then the tools come back
setWorldAlive(scene, false)
setToolsHere(scene, true)

// "Play here", once it has an entry point: the tools stay
SessionState.set(scene, new SpawnOverrideComponent(camera.tileX, camera.tileY))
setWorldAlive(scene, true)
```

### Systems gate themselves on session state

The pattern is a one-line check, by the question the system means:

```ts
// player.system.ts
const inRuntime = isWorldAlive(scene)
if (!inRuntime) { /* hide player, zero velocity, skip input */ }
```

**What's actually gated today:** `PlayerSystem` asks `isWorldAlive` and carries the runtime semantics for many others — walk-onto/action triggers, item pickups and teleport requests can only fire in runtime mode because their source events (`player-tile-changed`, `player-action-pressed`) are emitted by `PlayerSystem`. `TileEditorSystem.isEditingLive()` gates tap, long-press and hover on `areToolsHere`, so a Test run cannot paint while a Live Run still can (the tools are here → gate open). The mark under the mouse goes the moment the tools do and comes back with them, where the mouse is by then.

`TriggerSystem` asks for itself: an `auto` trigger has no source event from the hero, so the system hears `whenWorldTurns` and starts them only during a run ([`action-sequencer.md`](action-sequencer.md#lists-that-start-by-themselves)).

### Ghost spawn replaces the real spawn

`PlayerSystem` owns spawn handling. The rule: if `SpawnOverrideComponent` is present on the session singleton, prefer it over the map's spawn-point placement; otherwise fall back to the placement (see `heroStart` in `services/hero-start.ts`).

A map without a spawn point has a start all the same (`heroStart`): the place where one
comes in by a door from another map, if it is free there (`waysInto` in `format/arrivals.ts`: a door from a map the hero
gets to without this one goes first, then the order of the project; a door back from a later map, one only gets to from
here, is no way in, because it may lie behind all there is to do); without one the free tile nearest to its middle, no
wall, no water, with nothing standing on it and out of sight of every enemy if there is such a tile (`startTile` in
`services/start-tile.ts`). It follows from the maps alone, never from the view, so the maker, "Start from the beginning", a
friend and the browser player all begin on the same tile. The browser player fetches the other maps before such a run
begins, and only then (`ProjectLoader.fetchDoorsTo`). The starters ship with a spawn point,
which the editor draws as a flag.

A map has **one** start, for every player: whoever joins begins there too. Placing or duplicating a second one
moves the first, in one undo step (`asPlaced` in `services/start-flag.ts`). A map that has two all the same, from
an older game or because two people placed one at the same moment, runs from the first, and the Checkup leads to the other.

The map data stays untouched — ghost spawn is purely runtime state.

## Mode transitions

Transitions are user-driven and atomic. The maker UI owns them; the engine exposes pure component-add / -remove operations.

| User action | Component mutation | Side effect |
|---|---|---|
| Open project | Add `EditorMode` to session | Maker shows editor chrome |
| Click "Play here" | Add `RuntimeMode` + `SpawnOverride{camera-focused tile}` | Player entity spawns at ghost, player-movement / trigger systems start firing effects |
| Click Stop / go back with no scene to skip | Add `EditorMode` | The hero goes off the map, the world [goes on](#building-alone-in-the-same-world) |
| Click Play again | Remove `EditorMode` | The hero is back, in the same world |
| Stop after the game is over | Add `EditorMode`, remove `RuntimeMode` + `SpawnOverride` | The map as it was made |
| Click "Test run" | Remove `EditorMode`, add `RuntimeMode` + `SpawnOverride` | Editor chrome hides, no painting; same window |
| Click "Launch game" | (new window opens, fresh session with `RuntimeMode` only) | Separate process / `Gtk.ApplicationWindow` with the engine fullscreen |

### Without a world the map is shown as it was made

A run changes nothing about the map. Before the first Play, and after a run that is over, the editor shows the map as it was made: what was picked up, a defeated enemy, an opened gate or chest and whoever walked away are back, and what an enemy dropped is gone. `Engine.setRuntimeMode` calls `MapScene.rebuildThings` at both ends of a run, which builds every placed thing anew. A run that follows on another takes the things off the map and builds them once, not first as the editor shows them; and a host that begins a run at once says so (`ProjectLoadOptions.playsAtOnce`), then the start map opens without them. A placed thing carries only what somebody asks for: Excalibur's collider, pointer and actions go, and so does its motion unless the thing has `movement`, `hostile` or `hurtbox` (`takeOffUnused` in `spawn-placement.ts`). The editor never reads the record of the run, not when it opens another map either (`ObjectSpawnSystem`).

The record itself stays. A Play after that goes on from it: a taken key is still in the bag and not on the map, an opened gate is open. Restart begins without it. Whoever came along still does and is not at home as well (`MapScene.rebuildThings` leaves that place empty). A defeated enemy stands there again with every run, unless it is [beaten for good](game-systems.md). The clock of the fights begins anew, so a hero is never spared, or slow to strike, because of the run before.

**A run that begins from the start begins as the first one did**, whatever happened before: Restart, a new game, after a door, a pause, a lost game, a loaded save. `again-in-a-run.spec.ts` plays a run in which a lot happens, goes back each of these ways and compares everything the scene holds with the first start. Something new that a run leaves behind shows up there. Only what the person knows by now may differ: the hint how to walk comes once.

Specs: `packages/engine/src/engine/stop-in-a-run.spec.ts`, `again-in-a-run.spec.ts`.

### A run takes the project as it is when it starts

The people, the things and the items of the library, the tasks, the flags, the lists, the languages, the sounds and the game systems with their settings [count at once](collaboration-and-multiplayer.md#the-library-changes-while-friends-play) in a run that goes on, with or without friends in it. Every other edit to the project waits for the next run, or until somebody [builds alone](#building-alone-in-the-same-world) in this one. That goes for a peer's edit as for one's own: for credits, the title page, how many can play. What a hero can do counts as soon as they stand still. Restart begins a new run.

- **At the start** `Engine.setRuntimeMode(true)` has `ProjectLoader` copy the project and hand the copy to the scene (`MapScene.takeProject`), then builds the game systems anew from it (`renewGameSystems`), the hero included: a Restart puts it back on the spawn point with full hit points. The copy is what makes the rule hold: the store edits its object in place.
- **During the run** the copy stays, through every door: a scene built by a teleport gets the same one. What counts at once is written into it (`ProjectLoader.renewRun`), into the lists the systems hold.
- **While nobody plays**, in the editor or in a world somebody builds in alone, `Engine.projectChanged()` hands over a new copy after each edit, so the open map shows a changed thing at once. `setRuntimeMode(false)` does the same for what was edited during the run.

The scene is never rebuilt for this, because the undo stack, the selection, the camera and the baked map live on it. `takeProject` builds again only the placed things whose definition changed, or all of them when the set of components did (a game system was switched). In a run that goes on a switch [exchanges the systems](game-systems.md#on-and-off-while-somebody-plays) and leaves the others alone. A flag still at its old `initial` gets the new one; a flag with another value keeps it until Restart, unless it is of another kind now and cannot hold it.

Three things do not wait. The map itself is one object with the canvas, so a painted tile, a placed thing, its music and its mood are in the run at once. So is what somebody draws. `UI_SKIN_CHANGED` is announced at the edit ([the look of the windows](#the-look-of-the-windows)).

Specs: `packages/engine/src/engine/project-run.spec.ts`.

A pause is the other way round: no system checks for it, see [Pause](#pause).

### What ends with a run

Here a run ends by Restart, by a Stop after the game is over, or with the game. The Stop that [brings the tools](#building-alone-in-the-same-world) ends none of this.

The end of a run leaves no `once` trigger spent for the next one, and drops the `auto` lists still waiting; the next run starts them again.

It drops every action run, the control lock, the open text box, the open question, unanswered, the Skip control, a pause and an open menu. `EventActionSystem`, `DialogueSystem`, `AskSystem` and `SkipControlSystem` each hear the world end (`whenRunIsOver`, on `whenWorldTurns`): Restart leaves and re-enters within one tick, so polling would miss it. A map change takes the same things with the retired scene (`System.dispose`). The maker drops its held run toasts on Restart and with every Stop. Spec: `systems/run-end.spec.ts`.

The action button fires on a fresh press only. A button already down as a run begins, or as a locked run ends, has to be released first: `PlayerSystem` counts it as held while `InputSourceComponent.actionDown` (published through the lock) is true.

### Scene-switch behaviour

The session-singleton lives **per scene** — when the user switches maps, the active scene's world (and its singleton) is destroyed, the new scene constructs a fresh one. Mode markers don't auto-carry. The maker reconstructs them on every scene-activate from an app-level source of truth:

- `EditorMode` is restored automatically (the user is still "in the editor" — that's a window-level state, not scene-level).
- `RuntimeMode` is carried when somebody builds alone in a run: the next map belongs to the [same world](#building-alone-in-the-same-world). Without a run there is none to carry, and with friends in no other map opens.
- `SpawnOverride` is not restored. The ghost was anchored to the previous scene's camera focus; on the new scene it makes no sense.

**A teleport is the exception, in both directions.** The rules above describe a switch the *user*
asks for from the chrome. When the hero walks through a door, `TeleportSystem` emits
`TELEPORT_REQUESTED`, the engine turns it into `loader.teleport(…)` → `loadMap` with
`keepRuntimeMode`, and the run continues on the destination map — so here
`RuntimeMode` *is* carried, and the spawn comes from the teleport's target tile rather than a
`SpawnOverride`. The window learns about it the other way round from usual: the engine announces
the finished load with `MAP_LOADED`, `EngineController` re-emits it as `map-loaded`, and
`SceneNavigator.followEngineMap(sceneId)` catches the chrome up — header title, scene pill,
inspector pages and `_currentSceneId`. That path deliberately does *less* than
`SceneNavigator.open`: there is no engine to bring up and no page to switch to, and it must not
reset the zoom readout, since the run sets its own zoom on the new map. The window only follows while
`Engine.isWorldAlive()` holds, so an editor-side load stays the window's own business.

The app-level source of truth lives on `Application` (the GJS `Adw.Application` singleton) — `Application._editorActive: boolean` is the bit that determines whether `EditorMode` is added when constructing each `MapScene`. The maker mutates that bit when the user enters/exits the editor entirely (e.g. closes the project).

This decision is part of the broader editor architecture in [`editor-architecture.md`](editor-architecture.md) § "Migration strategy" — Phase 1's singleton lifetime + app-level state-restoration helper is the same machinery used here.

## Time

A run is the same on a slow device as on a fast one. Three rules, all in `packages/engine/src/services/frame-steps.ts`:

1. **How long a frame counts** (`steadyClock`, set where `Engine` makes Excalibur): its real length, up to 250 ms. Below four frames a second the game gets slower and goes on. After more than a second nobody was there (a hidden tab, a laptop asleep), so that frame counts as an ordinary one and nothing is caught up. Excalibur itself counts a frame over 200 ms as 1 ms.
2. **A long frame is several steps** (`MapScene.update`): equal ones of 25 ms at most, each a whole update of the scene with its systems, motion, collisions, timers and camera. So nobody moves further in one go than what blocks is thick, and no tile is stepped over. A frame at 40 a second and faster is one step, as before; the editor never cuts one. When a step begins or ends a pause, ends the run or leaves the map, the rest of the frame is dropped: the key that closed the pause menu does not reach the hero. The frames of a pause are cut too, without time, so that its menu hears two short taps for two.
3. **A key or a finger counts for the steps it was down in** (`KeyTimes`, `TouchControlSystem.inTime`), by the time stamp of its event. A tap of 40 ms is a quarter of a tile at any frame rate, and never nothing. That a key was pressed is true in one step, the first it is down in: a step earlier the hero would take the button for held already, and the press would be lost. GJS stamps its events only when they are handed out, a long frame too late; `stampEventTimes` (`packages/gjs`) gives them the time GDK knows. A [gamepad](#gamepad) has no such time: what is down when the step begins is down, and a press that is over before a frame looks is not heard.

**On the screen and alive are two questions.** `engine.currentScene` is the scene that is seen: a camera, a pointer, a page or a picture under the pointer asks for it. Whether a scene is still played it knows itself: `swapInScene` puts away the one it leaves, and `isPutAway` (`services/scene-life.ts`) is asked by whatever goes on without being seen, so the steps of a frame and saving. Spec: `engine/out-of-sight-in-a-run.spec.ts`.

**Whoever is not on this map may be on another.** `livingMaps(engine)` are the maps an engine plays, the one on the screen first; `mapsOfRun(scene)` are those of the run a scene belongs to. A rule about somebody who is gone, or about what belongs to the whole run, asks all of them: whether a player needs a hero (`hasHeroInRun`), who gets the things and the friends of somebody who left, whether the tiles of a map may be let go of (`Engine.releaseMap`). `swapInScene` takes the map it leaves off that list before the switch, because the heroes of the next one stand up inside it. Spec: `engine/living-maps-in-a-run.spec.ts`.

**Several maps at a time.** `ProjectLoader.playElsewhere` lets somebody who plays at another device go on with the run on a map of their own. They get there [through a door](#a-hero-for-everybody), or stay behind when those at the screen take one. A run that goes on from a save has [everybody back on theirs](save-record.md#loading). Such a map is built out of sight (`MapSceneOptions.isOutOfSight`) and with the heroes it `brings`, shares the memory of the run (`RunRecord`), and Excalibur never hears of it: `MapsElsewhere` steps it after the scene on the screen, by the same frame, so a long one is cut into steps there too.

- **A pause** of the map on the screen holds all of them.
- **A map is put away** in the frame its last hero is gone from it, and all of them with the run: its end, a new game, a save that is loaded.
- **A map whose players are all away for a moment is held** ([their seats wait](collaboration-and-multiplayer.md#letting-somebody-in)). It stays as it is, with their heroes: timers, enemies, an open text and a scene stand still. It goes on as soon as one of them is back, and for two seconds nothing hurts them. Nothing outside waits for it, but for a save the game makes by itself: that one waits while a text or a scene is open there, and [a save by hand brings that to its end](save-record.md#saving-from-several-maps). The last one who gives up ends the map with what is under way on it, at once and also in a pause.
- **Whoever is away while others play on there** is taken off the map, as on the screen, and comes back to that map (`WaitedForComponent`): where they were, or on the nearest free tile. With the first player on it they come back beside that one.
- **A map is played once.** When those at the screen go to one that is played already, it comes onto the screen as it is: people, enemies, an open text and a scene go on, whoever was there stays, and the others arrive where the door leads or beside it, on no tile of somebody who is there. The way in is the same for a run that begins and for a map that goes on (`services/come-in.ts`).
- **It can come into sight while it is played**, and go out of it again: [what is put in and taken out](game-systems.md#shows-senses-or-decides).
- **It is built over several frames**, a few milliseconds in each (`utils/in-slices.ts`), because the others see their map meanwhile: first its tiles and walls, then what stands on it. Whoever is on the way there stays on the map on the screen until all of it is ready. The run goes on, so what is there and in which state is asked once more at the end. When the run ends meanwhile, or one of them is gone, it is given up. A door of those at the screen still builds its map at once.
- **The map that leaves the screen goes on** when somebody stays there (`ProjectLoader.goWithScreen`). Excalibur lets go of it, `MapsElsewhere` steps it from then on, and [what is for eyes, ears and hands](game-systems.md#shows-senses-or-decides) is taken out. What the run has once goes with the screen: the zoom, a pause, the time that was played, what has to be saved, the lines of news. When nobody stays, or a list leads everybody away, it is closed as it always was.
- **A map that cannot be built** gives back whoever was on the way there: they stand where they were, as they were.
- **A door on such a map takes whoever goes through it**, as on the screen, and the others there stay and play on (`whoGoes` in `services/door-taken.ts`, `ProjectLoader.leadOn`). It leads to the map on the screen, to another one that is played, to another place of the same one, or to a map that is built for it. Until they are there nothing begins for them and nothing hurts them, which holds for nobody else. A `teleport` step in a list takes everybody who is there, for a list is told to all of them.
- **Who walks with somebody goes with them**, and leaves the map in the same moment, so nobody is there twice (`takeAcross`).
- **After such a door the game saves** as soon as the moment is calm on every map, like after something found, and not at once as behind a door of the screen: the others may be in the middle of a fight.
- **One save holds everybody**: [which map takes it](save-record.md#saving-from-several-maps).

Specs: `engine/two-maps-in-a-run.spec.ts`, `engine/who-goes-through-a-door.spec.ts`, `engine/doors-beside-the-screen.spec.ts`, `engine/built-beside-in-a-run.spec.ts`, `engine/onto-a-played-map.spec.ts`, `engine/map-held-in-a-run.spec.ts`, `engine/hearts-across-maps.spec.ts`.

**A map that cannot be shown leaves everybody where they are.** That holds for a door, a door back into the same map and a loaded save. The map before is given up only once the new one is shown; until then `swapInScene` can go back to it, and `ProjectLoader.show` puts back what it changed: the memory of the run, its colour, its sound. The error is reported as before, and the door works again. A map that is entered again has two scenes for a moment, but only one of them changes the map itself, its solid tiles and its water (`MapScene.holdMap`). Spec: `engine/door-that-fails.spec.ts`.

What a system gets as `elapsedMs` is the length of the step; adding it up gives the time of the run. Pictures are drawn once a frame and move on by the whole of it. Nothing in a system may assume one update per drawn frame, or read `clock.elapsed()`.

## Arriving in a wall

A door or the start may lead into a wall or into water: somebody painted a lake there later. The first hero rests where they arrive, and no tile holds them until their feet are free (`PlayerActorComponent.isInWall`, asked by `PlayerSystem.lookForRoom` one frame after the arrival, when the walls around it are built). From then on every wall counts again. A tap leads out as well (`isInWall` in `findWay`), and into no wall after. Things that block still do. The Checkup says that the hero cannot get out only of a map that is solid all over and has no door (`arrivalsInWalls`); any other arrival in a wall is a hint.

## Round a corner

A hero who is held in one direction and hangs with the feet on a corner goes to the side, past it, and on (`wayRoundCorner` in `services/round-corner.ts`, called by `PlayerSystem`). Without it one stands still from about a quarter of a tile beside the middle of an opening one tile wide.

- **Only while the way ahead of the middle of the feet is free.** So at most half of the feet hang, the hero stays in the row or column they are in, and never comes to a door, a hidden spot or water beside it. Whoever is held against a wall stays there.
- **Only where the feet have room**, on the way to the side and as deep ahead as they are. Walls count with the shape they really have (`isRoomFor`: halves, drawn shapes, things that block).
- **Not round what answers the action button or has hit points.** Whoever walks into a sign, a chest, a person or an enemy means it, also half beside it.
- It sets the velocity and nothing else: walls still stop the hero, and the facing and the picture stay those of the held direction. It reads `InputSourceComponent`, so keys, the stick on the screen and a gamepad are the same. On a slant the hero goes along a wall anyway. Friends, enemies, people and move routes go by tiles and do not use it.

## Gamepad

A run is played with a gamepad as with the keys. `InputSystem` reads it (`services/gamepads.ts`, `utils/gamepad.ts`) and merges it into the hero's `InputSourceComponent`, so corners, facing, grounds and doors know nothing of it.

- **The left stick or the d-pad walks.** The stick means what the one on the screen means, by the same function (`stickVector`): eight ways, a dead zone of a quarter, and full speed beyond it. So nothing that fits the keys behaves differently.
- **The lower of the four buttons acts** (talks, opens, reads, and confirms in a menu), **the left one hits**, the right one goes back in a menu, start pauses. A menu does not listen to the left one, so taking or leaving one never strikes. What is down as a pause begins or ends, the stick too, is not heard until it is let go of (`MutedInputComponent`, each pad for itself), as with keys.
- **Every gamepad counts** while one plays alone, whichever place it has, all together as one; where several play, each has [their own](#several-players-at-one-device). One that is pulled out has nothing held any more in the next step. One without the `standard` mapping is not heard at all: nobody knows which of its buttons is which.
- **The words follow the hand.** Of keys and gamepad the one used last decides (`playingHand`). A stick that only rests uneasily in its dead zone does not count as used.
- **What the platform does not tell:** it gives the state of the buttons and one time for the whole pad, no event for a press. A press shorter than a frame is lost.
- **Not** through `input.gamepads` of Excalibur, which hears no pad while place 0 is empty and keeps the buttons of one that was pulled out.

The editor does not listen to a gamepad.

## Several players at one device

`Engine.setSeats` says who plays here and with what: up to four **seats**, each a player id with one source. The list, the halves of the keyboard and whose gamepad is whose are pure (`utils/seats.ts`, no GTK and no browser); `services/seats.ts` keeps the seats for the engine, so a door is no reason to sit down anew. Whoever has a seat has a hero ([below](#a-hero-for-everybody)). People take and leave a seat in the game itself ([below](#coming-and-going)); a host may set the seats too. A seat may also belong to somebody at [another device](collaboration-and-multiplayer.md#a-hero-of-ones-own) (`line`). It brings a hero, but nothing in this section counts it: not as a second player here, nor as one whose keys a menu hears.

- **Nobody seated, or one player alone: everything together steers the one hero**, whatever the seat says. From the second seat on each hero hears their own source and nothing else (`InputSystem.askedOf`).
- **The first seat is the player of this device** (`Engine.localPlayerId`). Theirs are the finger on the screen, a tap or click that leads the hero, and the words that name a key or a button. What another one uses last does not change those words.
- **The first player has the keyboard besides**, as long as nobody has a seat with it. Their gamepad may fall asleep, and they go on.
- **A text, a question and a shop** hear [whose turn it is](#whose-turn-it-is). The title, and a text nobody asked for, hear whoever has a seat, and the whole keyboard, also its keys that steer nobody (Space). P, Escape and Start belong to everybody. `InputSystem` says so in one place, where it writes `MenuIntentComponent`. The menu of a pause hears [one hand](#whose-hand-works-a-menu).

### Coming and going

**How many** is a setting of the game: `gameSystems['game-ui'].config.players`, 1 to 4 (`mostPlayers`), on the Game page under Rules. Absent or anything else is 1, and then nothing is there: `game-ui` brings `PlayAlongSystem` and `PlayerNewsSystem` only for more than one, so there is no row, no word, and every gamepad steers the one hero.

`PlayAlongSystem` decides who comes and goes and changes nothing but the seats. The rules are pure (`utils/coming-in.ts`, `utils/known-pads.ts`), the pages plain data (`services/play-along-menu.ts`), and all words are in `services/play-along-words.ts`.

**Coming in**

- **From the pause menu**: "Somebody plays along" shows what is there. Two at one keyboard is a row to pick, with the keys of both. For a gamepad, or for the keyboard while nobody plays with it, using it is the answer: the device that opened the page works it, any other one comes in. A phone with neither says in one sentence what is needed.
- **On another device**: a row on the same page where the host can let one in, as the maker can ([`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md#letting-somebody-in)).
- **By a press on a gamepad nobody plays with.** The game asks on the picture whose it is, and that pad alone answers. The same person may only have changed pads: "It's still me" plays the same hero, and this pad is not asked about again. Until the answer it steers nobody. No question comes over an open menu or a lost game. Text, scene and fight stand still below it and go on.
- **What is used first in a run is the first player's**, without a question.
- **At the start of a test run in the editor**, see below.

**Going**

- "Who plays" in the pause menu names everybody by number, colour, device and hearts, and those on another device by the name they gave. A press on a row lets that player stop, after a question whose harmless answer has the cursor. The first player's row cannot be pressed.
- [Their things](#whoever-stops-leaves-their-things) go to the first player until they are back, and the question says so.
- Whoever is left with half a keyboard has all of it again. The pad of somebody who stopped is a stranger again, so a press on it brings the question.

**Play as two.** In a game for several the maker has a second way to try it (`win.play-as-several`; "Play as a group" for three and four): beside "Play from the start", under the number on the Rules page, and in the menu of every Play button and of a map. Like "Play" it begins on the open map, elsewhere from the start. A run is begun so with `setRuntimeMode(true, { company })` or `restart({ company })`, and `company` is who sat there the last time (`RunControl`, `seatsAgain`):

- **All of them are there**: the run begins with everybody side by side, without a question. A gamepad is found by its name, also at another place. Where the game is for fewer now, the last ones are left out.
- **Nobody is known, or a gamepad is missing**: the run stands still before its first step with time, on "Somebody plays along" with the cursor on the shared keyboard. A list that begins by itself waits behind it. Back, Escape and the back gesture go on with whoever is there, which may be one. The page listens a moment later, because the Enter that pressed the button may still be down.

The maker remembers the seats of the last run begun this way (`TestRun`) until another project is open. They are neither in the project nor in a save, and "Play" always begins with one player.

**What stays**

| | who plays along |
|---|---|
| a door, a lost game, "New game", the title page, a loaded save | stays |
| a test run in the editor that ends, the game closed | is forgotten; "Play" begins with one player, "Play as two" with these again |

Who plays is not in the save. What each player has is, by their id, so a save of two can be opened by one: nothing is said about the other, and whoever comes in as the second has that bag.

**One line of news** (`PlayerNewsSystem`) says who came, stopped, lost a gamepad or has it back. It compares seats, so it says nothing after a door.

**A device that only looks on** (`LooksOnComponent`) has no `PlayAlongSystem`, and `PlayerNewsSystem` is silent there: who sits at it plays none of the heroes it shows, or [one](collaboration-and-multiplayer.md#a-hero-of-ones-own) and with everything they have.

#### Whose hand works a menu

`MenuHandComponent` on the session: **whoever opened the pause works it**, and the keys of the others do nothing there. It names a device and not a player, for P and Escape do not tell which half of the keyboard pressed them. The pointer always works. A page nobody opened (title, game over) hears everybody, and so does one whose gamepad is gone. As a menu closes, what anybody holds down is no press (`MutedInputComponent`).

Specs: `engine/play-along-in-a-run.spec.ts` (each way in and out), `engine/beginning-together-in-a-run.spec.ts` (a run begun as several), `engine/coming-and-going.spec.ts` (two hundred at random on a walk through the example game).

### Whose turn it is

There is one screen, so a talk stops everybody's hero, and **whoever began it reads on, answers, buys and skips**. The keys of the others do nothing there: two children who both press would skip each other's text and answer each other's question.

`TurnComponent` on the session names a **player and not a device**, unlike the hand on a menu: a player may sit at a device of their own one day. `whoseTurn(scene)` is the one place that reads it, and `InputSystem` the only one that turns the player into keys (`wishOfTurn` in `utils/seats.ts`).

- **Where two share the keyboard** each has the key that acts for their hero, and no other. Space and Enter are not everybody's then.
- **The screen belongs to every turn.** A finger that taps the box reads on for whoever it is.
- **Nobody began it** (a list that starts by itself, a defeat): anybody reads on, and there is no number on the box.
- **Whoever stops playing, or whose gamepad is gone,** holds nobody up: the turn is the first player's who can play. With the gamepad back it is theirs again. So it is with somebody at [another device](collaboration-and-multiplayer.md#whoever-plays-along) nothing has come from for 3 s. As long as they are there, the talk is theirs, and here everybody only turns the pages for themselves. What the list gives still goes to whoever began.
- **P, Escape and Start pause for everybody**, also in the middle of somebody else's talk. While Skip is offered, Escape skips for whoever has the turn at the keyboard; for the others it pauses.
- **Skipping over a line is the same rule.** Whoever began the scene skips it, at their own device, and at the leader's there is no Skip control meanwhile. Nobody began it: anybody may, once, for all. A guest nothing has come from for 3 s has lost the turn, and with it the skip (`isTurnHere`). Whoever only watches skips nothing.
- **Two who act in the same step:** the first seat is heard, the other press is dropped.

**The number on the box.** While two or more play, a small plate in the colour of that player, with their number, stands on the edge of the text box, for a question and a shop too, and on the window of the bag. Whoever plays alone sees none. While a shop is open the purse on the picture is the buyer's.

**Whoever presses in vain reads why.** "Mia is still reading." or "Mia is still choosing." stands over the number for 2.5 s after a tap or a press of somebody who has to wait, and is gone at once when the text goes on (`StillBusySystem`, drawn by `DialogueSystem`). Without a name it is "Player 1 is still reading." At a device of their own a guest turns the pages for themselves, so they read it only at the end of the last one.

**Whose bag.** The bag in the pause menu is that of whoever opened it. A gamepad says who that is, and the screen is the first player's. P and Escape do not where two share the keyboard, so then the page "Whose bag?" asks, by number and colour.

Spec: `engine/whose-turn-in-a-run.spec.ts`, played with the seats of real devices. Which steps mean the starter and which the group: [`game-systems.md`](game-systems.md#whom-a-step-or-a-condition-means).

### A hero for everybody

`SeatedHeroesSystem` brings the hero of each player beside the first onto the map, before a run and in the middle of it, and takes them off with the seat. What they are like then (hearts, the place) goes into their half of the save record, so who sits down again goes on with it. Their bag, gold and gear are there always, and [go to who plays on](#whoever-stops-leaves-their-things) while they are away.

**Where they stand** has one answer for a run that begins, a door, a loaded save and somebody who joins (`services/hero-places.ts`): on free tiles beside the first hero, the nearest first, that one gets to from there on foot, at most three steps away.

- Not behind a wall, not where a person or a solid thing is, not in water unless the first hero swims, and not on a door or anything else that goes off under a step.
- Where there is no such tile they stand on the tile of the first hero. That is better than a door, and nobody is stuck: heroes walk through each other.
- A loaded save has each where they were, if the map is the same, the place is free and [one picture](#one-picture-for-a-group) shows all of them. They are asked one after the other: two who each fit in with the first hero may stand too far from each other. Another hero there does not count, for both stood there.

**A door takes those along who share a screen** with whoever goes through it (`TELEPORT_REQUESTED.playerId`, `whoGoes` in `services/door-taken.ts`). Whoever plays at another device stays where they are and goes through doors alone, so the group may be [on several maps](#time). A `teleport` step in a list takes everybody on that map. Until they are there, another door does nothing for them: two at one screen who enter two doors at one moment arrive behind the first. Whom a door takes is asked again when it is its turn: whoever comes in from another map just then stays there, and is not taken right back. Nor does anything else begin for them then, and a door that somebody enters in the middle of a scene [waits for its end](action-sequencer.md#steps-while-a-list-runs).

**Where the others are.** `WhoIsElsewhereSystem` keeps on each map of a run who plays on another one, with their number, name, map and hearts (`PlaysElsewhereComponent`). It crosses the line with who is there, so all devices say the same. Three things read it:

- **One line of news**, "Player 2 is somewhere else now: The inn", for those who stay when somebody goes through a door. The name of a map fits into no sentence of every language, so it stands behind it. Nothing is said to whoever goes, when the one who went goes on to a third map, or when they meet again: one sees that. Whoever looks into a house and comes out again is told of once in ten seconds, and when they stay away after that, then.
- **The hearts**: everybody keeps their line, on whatever map they are.
- **"Who plays"** in the pause has the map of each, as long as not all are on one.

Whoever is away for a moment plays nowhere until they are back. Spec: `engine/where-the-others-are.spec.ts`.

**A plate is down for as long as anybody stands on it.** Its `walk-off` goes off once, when the last hero leaves, in whatever way: by a step, put somewhere else, with their seat given up, or taken along through the door of somebody at the same screen. Whoever goes through a door themselves leaves nothing behind that way, as with one player. New code that puts a hero somewhere else uses `arriveAt`, which sees to it; code that takes one off the map calls `letGoOfTiles` first.

**Who is who.** Each has the number of their seat's id (`playerNumbers` in `utils/players.ts`), 1 for the first player. The figure is the one at their place in `GameProjectData.moreHeroes` (`heroOfPlayer`): the first entry is the second player's, whatever became of the others. Where it is empty or names a figure that is gone, they look like `playerActorId`. While several are on a map, a small drop in the colour of the player hangs over the head of each hero (`HeroMarkSystem`, `services/hero-mark.ts`). Whoever is alone there has none, nor has an enemy or a friend.

- **Words come over the drop** when one may ask who that is, and fade again: for four seconds when somebody comes in, on a new map and when somebody is back who sat out, in the pause, and while two stand close. That begins side by side (1.1 tiles) and ends at 1.6 tiles, after 1.5 seconds at the earliest, so nothing flickers. With less motion they are there and gone without a fade.
- **What they say:** the name where one is known (whoever plays at a device of their own gave one), else the number. On a device one person plays at, their own hero has "You" instead, the first time until they have walked (`LearnedComponent.walked`): nobody else tells a guest which hero is theirs. Where several share a screen "You" would be wrong. The names cross the line, so a guest reads "Mia" over the hero of whoever leads and "Ben" over the one of another guest (`nameOfHero`).
- **The drop alone tells people by its colour only.** Whoever cannot tell the colours apart reads the number or the name when two stand close and in the pause, and that is enough: at any other time nobody has to know. The four colours are chosen so that people who see no red, no green or no blue can tell them apart, and each has an edge, dark or white, that is seen on snow, grass, wood and at night; `player-colours.spec.ts` measures both. The plates beside the hearts and in the menus have the same colours and numbers.
- **Where they go** (`services/hero-mark-places.ts`): over the highest thing on the figure (`topOf`), and never on a face, on each other or on anything else that is drawn on the screen, be it a hint, a text, the hearts of an enemy or a menu. That has its place first, and the mark waits. Names that would touch are numbers for all of that group, until the words go; "You" gives way last. A name moves inwards at the edge of the picture, its drop stays over the head. Where the picture ends above, or somebody's face is there, drop and word are under the feet.
- They are drawn on the screen, under everything else there: the night does not darken them, and the words are larger with large letters.

**Hearts gone.** One rule for everybody, whatever their number: who has no hearts sits out while others play on, and the game is lost once nobody stands any more, on any map of the run. `DefeatSystem` says who sits out (`SitsOutComponent`), `SittingOutSystem` how they come back.

- **For how long:** eight seconds of the run (`SITS_OUT_MS`), so a pause does not count. They come back with half their hearts, rounded up (`HEARTS_BACK`), and two safe seconds. Both numbers are in `services/sitting-out.ts`.
- **Where:** beside the first player, or beside the one with the lowest number who stands. Meanwhile they go along unseen: their place is always the one they would come back to, so a save, a door and their friends need no rule of their own.
- **On several maps** (`whoStandsElsewhere`): as long as somebody stands on their map, they come back there. Where nobody does, they stay where they fell, and when the time is over they go beside whoever stands on another map, by the way a door takes: the one with the lowest number there. Is it everybody at the screen, the screen goes along. Nobody is led out of a scene; they go when it is over. A map that is [held](#time) counts for nothing, for whoever is away cannot play on: the last one who stands there loses the game, and whoever sat out meanwhile is back at once.
- **What one sees:** no figure and no mark over it. Their line of hearts begins with a sign for sleep, and the hearts they come back with fill from below: when the last one is full, they are back. In short the sign stands in the place of the heart, so it is told from somebody with no heart left. One line of news says it as well.
- **Meanwhile** they are nobody's target, block nobody, make room for nobody, hold no plate down, are not in [the group of the picture](#one-picture-for-a-group) and begin nothing. Neither a potion nor a new level wakes them. The pause and their own bag still open; nothing in it can be used. Their friends go behind whoever they would come back to, and fight on. Nor is it their turn: a talk they were in when the blow came goes on with the first who can read it.
- **Everybody is back at once** before a list shows anything, be it a text, a question or a walk (`EVERYBODY_WANTED`), behind a door, and when whoever still stood stops playing. Nobody is led or spoken to whom one does not see.
- **A save wakes nobody**, for one is made after every beaten enemy. It has them as if they were back ([a defeat in the record](save-record.md#a-door-a-restart-a-defeat)).
- With `heroGetsUp` everybody gets up on the spot with all hearts, and nobody sits out. For one who plays alone all is as it is without others.

Spec: `engine/sitting-out-in-a-run.spec.ts`.

**Hearts and gold on the picture.** While several play, the `health` slot has a line for each, behind the plate of their number: one place, so the corner an author chose under Look holds for everybody. As soon as the hearts of one do not fit into one line, all are told in short, as plate, heart and number (`pipRowsFit` in `services/hud-raster.ts`), because a mix would not compare. Every device of a run shows the same lines. The gold is there during a sale only, as that of the buyer with their plate: one purse in a picture several share would look like everybody's. The rest of the time the page of each one's bag has it. Whoever has a picture of their own keeps their purse on it. Spec: `engine/hearts-of-each-in-a-run.spec.ts`.

**Hints for each.** Where several share a picture, every hint is for one of them: it begins with the plate of their number and names what they play with (`hintedPlayers` in `services/hinted-players.ts`). For one who plays alone there is no number, and all is as it was.

- **What the action key does** is said to each at their own thing, with their key: "F: Read" to the left half, "Enter: Read" to the right one, the word alone for a gamepad. Those who are at the same thing share one prompt, and a line in it when they read the same words. Whoever has the lowest number has the slot, the others its copies (`HudSlotSpec.copies`); what an author chose for it under Look holds for all.
- **How one hits** is told to one at a time: to the lowest number that has a weapon and an enemy near and has not swung yet. It stays with whoever is reading until they have swung or the enemy is gone. A hint too long for the screen goes on below instead of being squeezed, also for one who plays alone.
- **How one walks** is told to whoever comes, one after the other, until they have taken two steps, in every run anew: `PlayerOptions` is about the person this device belongs to, and nobody knows who plays beside them. A click leads the hero of the first player, so nobody else reads of it.
- **What they know** (`LearnedComponent`, by player) goes through a door with them, ends with the run, and is forgotten when somebody stops playing: the next one with that number may be somebody else.
- **Nobody is told** who sits out, whose gamepad is gone, or who plays at a device of their own: that one tells them.
- **That somebody can play along** is said once in a run of a game for several to whoever plays alone (`PlayerNewsSystem`), after their first steps and with the pause button of what they hold. Not when the page about it was opened, also by a run that began with it, nor once anybody has played along. Whoever pauses while they read it has found the button, and does not read it again.

Spec: `engine/hints-in-a-run.spec.ts`.

Tasks are the group's, friends go with whoever asked them ([a friend](game-systems.md#a-friend-who-comes-along)). The camera is everybody's, see [One picture for a group](#one-picture-for-a-group).

Spec: `engine/several-heroes-in-a-run.spec.ts`, played with the seats of real devices.

### When somebody comes near

A thing with the trigger `near` goes off when a hero is within its `tiles` (1 to 4, two to begin with), also diagonally and through a wall: a lamp that lights, a dog that barks. It needs no unseen marks on the ground around it.

- **Once for all of them.** It goes off for the first hero who comes near, and again only when everybody was gone. A second one who comes while the first is still there sets off nothing (`HeroNearComponent`).
- **Whoever is there at once has come near**: at the beginning, through a door, or as a guest who joins beside it. After a load it knows who was near already (`world.wentOff[mapId]`), so nothing goes off twice.
- **It is the distance that counts, not who moved.** Somebody on their round who walks up to a hero has them near too. Whoever goes along with a hero has not, nor does a hero count who sits out.
- **Its own list goes to the end first.** Who leaves and comes back while it runs has not come anew. While another list holds the game up it waits, and is then for whoever still is near.
- **Where nobody is, nobody is near.** A map that is played on out of sight with no hero on it lets go, and the next one who comes sets it off.

`TriggerSystem` measures only after somebody or something has moved to another tile, and for the few things a hero is near to. `isNear` (`services/hero-near.ts`) is also what people [look up](game-systems.md#people-look-at-whoever-comes-near) by.

### Whoever stops leaves their things

A key thing, the coins for it or the one tool that opens the way would else go home with somebody, and the others could not get on. So whoever stops hands coins, things and gear to the first player, and gets them back later. `LeftThingsSystem` does it, by plans of `services/left-things.ts`.

- **When:** it asks who has belongings in the record and no seat, and waits until their hero is on no map any more. So it is one rule for the menu, a host (`Engine.setSeats`), a guest whose seat is given up, and a save of two that one goes on with. Who only waits for a gamepad or a line, or sits out, has a seat and keeps everything.
- **Not in the middle of something:** while a text, a question, a sale or a scene is up on any map of the run it waits, both ways. A shop has read the purse, and must not find another one when it takes the money.
- **What comes back** is what is still there: the smaller of what was given and what the first player has now. What was used, sold or given away is gone. Things only ever move, so nothing is there twice, whoever stops, sells and comes back in whatever order (`left-things.spec.ts`).
- **Gear** that was worn goes on again by itself, and what they had taken off stays off. The first player uses a thing at once where nothing else is in that place, like one just found. Hearts that a piece of gear gives stay with who wears it.
- **A bag that is full** takes what it has room for. The rest stays with its owner, whose bag still counts for "has an item", and follows as soon as there is room.
- **One line says it** (`PlayerNewsSystem`): "Player 2 gives you: 7 coins, “Can”", and later "Player 2 gets back: …. The rest is gone". It names three things at most and counts the others. A guest reads the same on their own device (`THINGS_CHANGED_HANDS`).

Tasks are the group's anyway, and friends [go on with the first hero](game-systems.md#a-friend-who-comes-along) and stay there. Spec: `engine/left-things-in-a-run.spec.ts`.

### Two on one keyboard

| | walks | acts | hits |
|---|---|---|---|
| whole | arrow keys, W A S D | Space, Enter | X, J |
| left half | W A S D | F | R |
| right half | arrow keys | Enter, also that of the number pad | L |

- **By the place on the keyboard**, not by the letter printed there. F, R and L are in the same place on an English and a German keyboard, so the game can name them.
- **Four hands find room.** Each player has the way under one hand and both buttons under the other. Between those two hands, from F to L, are four keys.
- **Few keys that swallow each other.** A cheap keyboard loses a key when three others are down in the corners of a square, and many lose one when the space bar is held with two arrows. So F and R are in no column with W, A, S or D, and nobody has the space bar. No key is safe on every keyboard; a gamepad is.
- **No Shift, Ctrl or Alt**: pressed five times or held they open something of the system.
- **The words follow the half**: [the hints](#a-hero-for-everybody) and the action's word name the keys of whoever they are for, and the "Keys" page of the pause lists both halves.

### Whose gamepad

- **While it is there** a gamepad is known by its place, so two of the same make do not change places.
- **When it is gone** its hero stands still, nothing on it is held any more, and the seat waits (`isMissing` in `Engine.seats`). The hero is still there, so it counts for "at least two play"; somebody [at another device whose line broke](collaboration-and-multiplayer.md#letting-somebody-in) is off the map and does not.
- **When it comes back**, at whatever place, it takes the waiting seat of its name; of two such seats the one that had this very place. One that lay there all the time never takes a seat by itself.
- **One nobody has a seat with** steers nobody and works no menu. In a game for several a press on it brings [the question](#coming-and-going). A press on its lower button is also told to the host as `FREE_GAMEPAD_PRESSED`, once for each press; nothing in the engine listens to that. In a game for one, or until somebody plays, it steers the one hero.
- **Limit: two of the same make that are gone together.** Neither the app nor the browser tells the number of a single gamepad, only its make. If both come back in the other order, nobody can tell which is whose. The players see it by the marks over the heads and swap the pads in their hands. If one is gone at a time, each finds its hero.

Specs: `utils/seats.spec.ts`, and played with two heroes `engine/seats-in-a-run.spec.ts`.

## Pause

`PausedComponent` on the session singleton (`services/run-pause.ts`: `pauseRun`, `resumeRun`, `isRunPaused`). It exists only during a run, is never saved and never sent: in a shared session it stops this participant's run and nobody else's, and what others edit still arrives. The state, the input that begins it (`RunPauseSystem`) and what is on screen meanwhile (`MenuSystem`) know nothing of each other but the component.

`byPlayer` tells who holds the run: the player who paused, or a menu that is open. `resumeRun` ends only the player's pause, and only that one shows the pause page.

**One gate, in `MapScene.update`.** While the component is there, the scene does not step its world: hero, people, hostiles, routes, timers, texts, camera eases, respawns and invulnerability stand still together, to the frame, and go on where they stood. `draw` goes on with 0 ms, so pictures stay up and do not animate.

**A new system stands still by default.** What runs in a pause is one table, `scenes/paused-step.ts`. A system belongs there only if it

- reads the input that ends the pause: `InputSystem`, `RunPauseSystem`, `MenuSystem`, or
- keeps a picture in its place when the surface, the language or the skin changes: `HudSystem`, `TouchControlSystem`, `PictureBorderSystem`, `TitleSystem` and `EndingSystem` for their backdrop, `CameraControlSystem` for the picture's zoom, and `DialogueSystem`, `AskSystem` and `SkipControlSystem` with their `refit()` alone, which draws but does not type, choose or count.

No step gets any time. `paused-run.spec.ts` names the table's systems and fails when another one steps. A map that is entered during a pause is stepped once with 0 ms, so the hero is on it; behind the title page not even that.

**Where `Escape` goes.** One press does one thing, the first row that applies:

| On screen | Exported game | Maker's test run |
|---|---|---|
| paused, on a page above the pause page | one page back | one page back |
| paused | go on | go on |
| Skip | skip the scene | skip the scene |
| a question with a way out | leave it; nothing while its text is still being written | leave it |
| anything else | pause | stop the run |

A browser keeps the `Escape` that leaves its full screen to itself, so that press does nothing here, and the next one does.

**`P` pauses and goes on**, in both hosts and whatever is on screen, like the controller's start button; the controller's B never begins a pause. In the maker `Escape` is "back", which has to lead out of the run by one press, so it does not pause there. A key that works the same everywhere is learned once. It counts when it goes down (`isPauseTapped`), so a held `P` asks once, and `Ctrl`+`P` is not a pause. It does nothing on the title page, after a defeat or at the end of a story: those pages are not the player's pause. In the maker the game hears it itself; `win.pause` has the same key for a run whose focus is on a button beside the game, and gives the focus back to it. An open text field keeps the letter.

**Where the player finds the key:** under "Continue" on the pause page, unless the screen has been touched, and in the maker's list of shortcuts.

**What is on screen** is a [menu](#menus), `pauseMenu`: a pure function of what works here, because a row that does nothing is not shown.

| Row | There when | Does |
|---|---|---|
| Continue | always | ends the pause; cancel (`Escape`, B) picks it too. A tap beside the rows does nothing |
| Bag | an enabled game system declares the page (`GameSystemSpec.pausePages`, here `inventory`) and the project has items | opens `bagPage` |
| Team, or You while there is one hero and nobody comes along | the same for `stats` and `companion`, and the hero has hit points or somebody comes along | opens `teamPage` |
| Tasks | `tasks` is switched on, also without a task: the page then says that there is nothing to do | opens `tasksPage`: the open ones in the author's order, the done ones below with a tick and the word |
| Save | the host has a store (`Engine.saveStore`). Disabled with the reason of its `SaveRefusal`, for a guest too | opens `savePage` |
| Load | the host has a store, not for a guest | opens `loadPage`, the same cards with the autosave. Picking one asks first (`loadOverPage`), and says when the game was last saved: what came after is lost. A test run in the maker (`SaveStore.isForTestRun`) has nothing to lose and loads at once |
| Somebody plays along, or Who plays while there are several | the game is for more than one ([`players`](#coming-and-going)) | opens the way in, or the page of everybody who plays |
| Options | always, since the size of the letters can be set in every game | opens [`optionsPage`](#options) |
| Full screen, On or Off | the host said whether the game fills the screen (`Engine.setFullScreen`), which only [the browser](#the-whole-screen-in-a-browser) does | `FULL_SCREEN_REQUESTED { on }`. The row changes when the host says so, not when it is picked |
| Quit | the game was opened on its title page, or the host said it can end a run (`Engine.setCanQuit`) | opens the question `quitMenu` |

**Quitting asks once.** The question begins on "Keep playing", which goes on with the run, and so do cancel and the start button. It is the lowest row, where "Quit" was on the page below, so a second tap in the same place ends nothing. What "Quit" does follows from how the run was begun (`leaveRun`, `services/run-home.ts`): a game that was opened on its title page goes back there with `TITLE_REQUESTED`, any other emits `QUIT_REQUESTED`. The host then ends the run the way it ends every run, and the engine leaves nothing behind that a stop would not. In the maker that is `win.play` going to false, like Stop and back, once GTK has drawn the frame: the engine steps inside the canvas's `render`, and a widget that becomes visible there would be drawn before it was laid out. A run is this participant's own, so a guest who quits stops nobody else's. A page in a browser has nowhere to go to and never says it can, so there only the title page is a way out.

**The question tells about saving** where the host has a store and the player may save. It says when the game was last saved, by the player or by itself ("Saved 5 minutes ago", "Not saved yet"); a run that goes on from a save begins with the time of that one, and offers "Save first". That opens the save page, and "Back" there leads to the question again, with the new time and the cursor on "Keep playing". "Quit" stands above "Save first", so it is still one press away and a second tap in the old place hits neither. When a save is refused at the moment, the question gives the reason instead and offers no "Save first". Without a store, and for a guest, it only asks.

**The bag** has a row for everything the player carries, with how many. It is the same list as the question of an author's `open-bag` (`services/bag-menu.ts`: one source, `bagRows` for the page and `bagMenu` for the question), and only shows more: things with nothing to do are text between the buttons, and each row has the picture of its item (`itemPicture`: its `icon`, else the picture of the thing one picks it up as). `open-bag` stays a question in the text box, because an author asks it in the middle of a scene. Picking a row emits `BAG_ROW_PICKED`, and `EventActionSystem` runs on the hero what the answer of the question would run.

- An item is **used in the game, not in the pause**: the run goes on first and plays the item's list, so it is seen and heard.
- Gear is put on or taken off **at once**, since that takes no time. The page stays open on its row, with the new words.
- While an action list holds the game up, or the hero has no hit points left, every one of these rows is disabled with the reason (`heroRefusal`, which a save asks too). `EventActionSystem` refuses a second list by itself as well.

**The team** tells of each hero this device plays: name, hit points, level, and what they wear. To be read, so its only button is the way back.

**Saving** has a page of three cards and the autosave (`services/save-menu.ts`). A card tells the map, the time played and the day, in the player's language; the autosave is `kind: 'text'`, because only the game writes it.

| Card | Picking it |
|---|---|
| empty | saves at once |
| filled | asks once (`save-over`), cursor on "Keep it" |
| from a newer build | the same, and the question says so. Only its answer passes `replace` |
| damaged, or of another game | opens `save-damaged`: "Use the older copy" with its day where the store has one, "Start again here", "Back" |

- **The card is the answer.** There is no toast: its new day says that it worked, and a failure stands on it, above what the slot still holds, until the next try or the end of the pause. In a run that goes on, "busy" and "defeated" go as soon as they are no longer true, so the slots of the maker's Game memory never name a reason that is over.
- **`SaveMenuSystem` does what these rows do.** It hears `MENU_ROW_PICKED` and asks `SaveSystem` with `SAVE_REQUESTED`. Per frame it does nothing, unless such a refusal stands on a card and may be over.
- **The store answers when it likes.** The slots are read as a run begins on a map, as the pause begins and after each answer; `SAVE_SLOTS_READ` tells the host each time. What is known is in `SaveCardsComponent`, and the page is drawn from it anew where it is open, also below a question. A card that is waited for is text with "One moment…" and as many lines as a save has. A reading that a later one overtook, or that comes after the run, is dropped.

The bag, the team, the cards and the options begin with "Back" as their first row and, but for the cards, the cursor on it: it is in sight however long the page is, and a second press of the key that opened the page uses nothing. The page of the cards begins on the card this run was saved on last, or goes on from, else on the first one: whoever opens it wants to save, and "Back" first meant that two presses left without a save. An empty card may be filled by a second press; any other asks first. They are built when they are opened, and the options again whenever one of them changes.

**A press belongs to one side.** Everything held is let go of as a pause begins and as it ends. A key or controller button that is down at that moment is not heard again until it has come up (`MutedInputComponent`), a finger until it comes down again. Taps, the wheel, `Engine.skipScene` and `Engine.leaveQuestion` do nothing meanwhile.

**A new page is deaf to pointers for a moment** (`PAGE_SETTLE_MS`, 350 ms), so the second of two quick taps does not use the row that appeared under it. It counts for a menu that opens and for a page pushed or popped, not for a page built again in its place. Keys and controller are heard at once: they act on the cursor, which starts on a harmless row. Only a page nobody asked for (`MenuPage.comesByItself`: a lost game, the end of a story, the title, a word after a load) hears nothing at all for `UNASKED_SETTLE_MS` (800 ms), and what is down by then has to come up first: whoever hammers a key in a fight must not answer a question they have not seen. No step of a pause gets any time, so `MenuSystem` reads the wall clock (`performance.now`).

**A swipe may be over within one frame.** Excalibur hands out every "up" of a frame before every "move". Whoever reads the pointers therefore takes the place of the "up" as the last move before deciding what it was, or a quick swipe on a slow phone is a press on the row, or a tap on the map, where it began (`MenuSystem`, `PointerGestureSystem`; `TouchControlSystem` puts a whole frame in order, because it also needs the time a thumb was down).

**A finger that strayed picks nothing.** Once it was more than 24 logical pixels from where it came down (`FINGER_STRAYS_PX`, half of the lowest row), it did not mean the row, also where a list is at its end and nothing moves, and also when it comes back. Pages of the menu ask that themselves (`MenuSystem`: bag, saves, options, tasks); questions, the shop, text boxes and a tap on the ground hear the tap of `PointerGestureSystem`, which has the same limit for a finger in a run. The mouse keeps its own: 5 pixels there, and any way within one row in a menu. The editor keeps 5 for a finger as well, where a short drag means something.

**The button** is 48 CSS pixels at the top right of the safe area, for either hand, and part of `touchLayout`. It is there whenever the touch controls are in use, also while `ControlLockComponent` hides the others. For a mouse it is alone, in the same corner and as small as its icon allows (40 CSS pixels at 1280 × 720), and it comes and goes: for three seconds of play as a run begins, so it can be found, and whenever the mouse moves (`wakePauseButton`). While `ControlLockComponent` is there, during a text or a scene, it stays: whoever reads moves nothing. A door is no new run and does not show it. While it is off the screen it takes no click. Where the host's toolbar would push it onto the text of a low fixed picture, it goes below the picture; the window gives way to the toolbar too. It keeps off what the host covers (`Engine.setCoveredAreas`, the maker's run toolbar) and claims its place (`claimUi`), so the HUD slots stack under it, and go on doing so while it is hidden: nothing moves when it comes back.

**The keys have names** where there is a keyboard (`services/keyboard-seen.ts`, `key-words.ts`; for one half of it [its own](#two-on-one-keyboard)): "Space: Talk" in the action's slot, a small tag beside the hand and the sword on a screen that is touched too, and a "Keys" page in the pause. What was used last decides: a key brings the names, the next finger or click on the picture takes them away. A phone, which is told by its first finger and never presses a key, reads none of it. Somebody who used a [gamepad](#gamepad) last reads none of it either. Its buttons are told by their place, never by a letter: the game does not know which make it is, and the letters differ.

**The keyboard belongs to the game** while a run is on in the maker. `RunFocus` (`packages/gjs/src/widgets/editor/run-focus.ts`) watches the focus of the window and not the single buttons, so a click on any of them, a menu or panel that closes, Restart and a window that comes back all give it back to the canvas. The focus stays elsewhere in three cases: in a dialog or an open menu, in a text that can be edited, and on a widget somebody went to with the keyboard, which Enter and Space then press. `Tab` leads out of the game, which reads that key nowhere.

**Sound:** the [music](#the-music-of-a-run) stands still and goes on where it stood, and the wait at the border of a zone stands still with it. A short effect that has begun rings out.

**Leaving the window** pauses a run in the browser host only (`pause-when-left.ts`), and coming back does not end it: the player's hands are elsewhere, the player says when they are back. A page nobody sees is silent too (`quiet-when-hidden.ts`): it holds the whole sound, also a noise that would ring out. A test run in the maker goes on, since its author leaves the window to change something and look at the effect.

<a id="a-menu-over-the-run"></a>**In a run another device leads there is no pause to begin.** Whoever plays along or looks on opens a **menu over the run** with the same keys and the same button: `RunPauseSystem` asks with `MENU_REQUESTED`, and `MenuSystem` opens `pauseMenu` with `isOverRun`. The run goes on behind it, for them too, and their hero stands.

- It is a `MenuStateComponent` with `isOverRun` and no `PausedComponent`. `isMenuOverRun(scene)` tells it, and `areHandsTaken(scene)` is the question of whatever hears keys and fingers: paused, or such a menu is open. Only `MenuSystem` hears them then: text box, question, Skip, stick and taps on the map hear nothing, and what is down as it opens or closes is no press.
- **Enemies may hit meanwhile**, as with anybody who stands still. The window keeps off the hearts, the sound of the hit is heard, and the hearts of whoever was hit blink with their hero, whom they may not see under the window.
- **What it says is what is true now**: `MenuSystem` builds the open bag, tasks and "You" again when the record, the hearts or the friends change.
- **It stays** through a door, on its page and row (`handOnMenuOverRun`), and while they sit out. If the leader pauses, the run stands still behind it. A lost game, the end and the title page of the leader take its place.
- **Rows:** Continue, Bag (with the coins; [the leader decides](collaboration-and-multiplayer.md#their-own-menu) what is used), You or Team, Tasks, Options, Keys, Quit. Whoever plays nobody has Continue, Options, Keys and Quit. Quit asks once, says that the things stay with the others, and emits `QUIT_REQUESTED`: the host closes the line.
- A host that calls `Engine.pauseRun`, as for a window that lost its keys, opens this menu too.

Spec: `engine/guest-menu-in-a-run.spec.ts`.

**Losing the picture.** A browser can take the graphics context away, most often from a phone's page in the background. The engine then asks for it back, emits `GRAPHICS_LOST` and goes on without drawing; when it returns, `GraphicsRecoveryPlugin` makes it forget every uploaded texture, so the next frame uploads what it draws, and `GRAPHICS_RESTORED` follows. A crash of the browser's graphics process empties 2D canvases too, so whatever is drawn once and uploaded gets its context from `services/canvas-2d.ts`, which keeps it in ordinary memory. The browser host (`lost-graphics.ts`) pauses the run meanwhile, as when the player leaves. If the picture stays away for four seconds with the page in sight, the page says so in the language of the run and offers to reload. At that moment it asks for a save by itself, with the same rules as a `save-game` action: not during a scene, and never over a save of another run.

Specs: `scenes/paused-run.spec.ts`, `engine/graphics-recovery.plugin.spec.ts`, `services/touch-layout.spec.ts`, `engine/project-run.spec.ts`.

## Menus

The game's own screens are pages of rows. One system, `MenuSystem` of the base game system `game-ui`, draws them all and hears the player's hands: the pause, the title, the end of a game, and the notice after a load that could not put the hero where they were.

**A page is plain data** (`MenuPage`, `types/MenuPage.ts`): an id, a title, rows of an id and a label, a cursor. No callback, nothing measured, and words as `LocalizedText`, so another language is another drawing of the same page. A row that cannot be picked carries the reason in `disabled`; there is no disabled row without one. `kind: 'text'` makes a row something to read: no button, never under the cursor, and nothing can pick it. `isWaiting` marks words that may become a button in a moment, like a card that is being saved: nothing picks them, but the cursor stays there. `details` are more lines under the label, each with an icon if it has one. `onward` names the row that leads on from a page to be read, see below. `value` is what a row is set to: a level in steps, or a word; the arrow on a side is drawn only where that side leads somewhere. `services/menu-build.ts` has one pure function per page, `services/menu-words.ts` every word of them in whole phrases.

**The open menu is `MenuStateComponent`** on the session singleton, a stack of pages and a revision. It is changed with `openMenu`, `pushMenuPage`, `replaceMenuPage`, `popMenuPage` and `closeMenu` (`services/menu-state.ts`); `rebuildMenuPages` builds pages anew wherever they lie in the stack. Never saved, never sent. The cursor lives in its page, so going back finds it where it was. `replaceMenuPage` finds the page by its id, also below another one. Both keep the cursor on the row it was on, by the row's id. A menu ends with the run at the latest.

**An open menu holds the run.** `openMenu` puts a `PausedComponent` with `byPlayer: false` there if the player has not paused already, and `closeMenu` takes that one away again. So there is one gate for both, and a new menu needs nothing of its own. The one exception is [the menu over a run](#a-menu-over-the-run) that another device leads.

**A row is an id, its effect is found by it.** `MENU_ROW_PICKED { page, row }` goes out first, then `MenuSystem` does what its table says for that page and row, or for the page where the rows are not known beforehand, as in the bag. The table holds what the engine does itself (`resumeRun`, the question before quitting, `QUIT_REQUESTED`); anything more hears the event. `MENU_OPENED` and `MENU_CLOSED` name the lowest page, and a page put on it or taken off is neither.

| | |
|---|---|
| up, down | the next button, around both ends, past the words between. Words out of sight are shown first, a row per press (`menuStep`), so a long page can be read with the keys |
| confirm, or a press and release on a row by finger or mouse | picks the row; a disabled one takes the cursor and nothing else. Where words have pushed the row of the cursor out of sight, confirm shows it again and picks nothing |
| left, right (key, stick or d-pad), or a press on the left or right half of the row | steps a row with a `value`. A level stops at both ends; a word goes to the other one. Confirm turns a word over and does nothing to a level |
| cancel, or a host's back gesture (`Engine.leaveMenu`) | picks the row the page names in `cancel`; a page that names none leads back to the one below, and the lowest stays |
| finger or wheel on a page longer than the screen | moves whole rows. A finger that has moved them picks nothing, and the cursor goes along to a button in sight, if there is one |

**A page to be read** names a row in `onward`. There, confirm on a text row or a press and release anywhere beside a button shows the next rows, and once the last one is in sight it picks that row. So a story's end is turned by one key or one finger, also where the text is longer than the screen.

What is down as a menu opens has to come up first. How a press is told from a held key is shared with the answers of a question (`services/menu-press.ts`), and nothing else is: a question is an author's, inside a scene and beside its text box, and `AskSystem` keeps it.

**Layout** (`services/menu-layout.ts`, pure): rows of one width under the title, in the middle of the safe area, each at least 48 CSS pixels high and a target as a whole. The window has as many rows as fit off what the host covers, at least one; an arrow above or below says that there are more. The reason stands under the label all the time, so nobody has to move the cursor to read it.

**A frame compares, it does not draw.** The page is laid out and its window drawn when the page, the surface, what covers it, the skin or the language is another one. A row's look (at rest, under the cursor, held down) is drawn the first time it is seen. With no menu open the system returns at once.

Specs: `services/menu-build.spec.ts`, `services/menu-layout.spec.ts`, `services/bag-menu.spec.ts`, `services/save-menu.spec.ts`, `systems/menu.system.spec.ts`, `systems/save-menu.system.spec.ts`; the bag, the team and quitting in `scenes/paused-run.spec.ts`; the options in the specs named below.

## Options

What a player sets for themselves, on this device: the language, the size of the letters, the sound, the side of the touch buttons. **Never project data, never in a save, never sent to a peer.** A save can be read on a device that is set another way, and two people in one session each hear and read their own.

**One object, given by the host.** `PlayerOptions` (`services/player-options.ts`) has the values, `set` and `onChanged`; the host brings it with `Engine.setPlayerOptions`, as it brings the save store. Who changes a value does not matter: the page in the game, the maker's Preferences or `gsettings` all go through the same object, and the engine applies what it hears and emits `PLAYER_OPTIONS_CHANGED`.

| Host | Kept in |
|---|---|
| maker | GSettings, `PlayerOptionsService` |
| browser game | `localStorage`, `StoragePlayerOptions`; in memory where the browser denies it |
| page of a guest | the same, but only the size of the letters and the sound (`guestOptions`); the rest is gone with the page |
| none given | in memory, for as long as the engine lives |

| Value | |
|---|---|
| `gameLanguage` | a language code, empty until the player chooses. One value for all games, like the volume: it says what this person reads. Without a choice, or in a game that does not have it, the first language of the device that the game has counts (`deviceLanguages`; `de-AT` finds `de`), then the game's default (`chosenLocale`). The choice stays for the next game. Both hosts name the languages of the device, `navigator.languages` and `GLib.get_language_names()`, so a test run begins in the language the finished game would. An author who writes in another language than their desktop's chooses it once under "Test in" |
| `master`, `music`, `effects`, `muted`, `cueVisible` | the gains, and the word shown for a noise |
| `largeLetters` | whether the words of the game are drawn larger, see [Large letters](#large-letters) |
| `handed` | the hand with the buttons, see [On-screen controls](#on-screen-controls) |

"Test in" of the maker's Languages page is the same value as the language in the game, so there are not two answers to which language a run is in.

**The page** (`services/options-menu.ts`, words in `services/options-words.ts`) shows only rows that do something here:

| Row | There when |
|---|---|
| Language | the project has more than one. Leads to a list of them by their own names; the chosen one and the game's own are marked |
| Large letters, on or off | always |
| Sound on or off | the project has sound |
| Volume, music, noises, in five steps | the sound is on, and the project has that kind |
| Show noises as words | the project has noises |
| Side of the buttons | a finger has touched the window |

The maker's Game › About tells the author these rows for their game (`player-options-summary.model.ts`): it asks `optionRows` with a new player's values, without and with a touchscreen, and `audibleSoundKinds` for what can be heard. A new row shows up there by itself.

Picking a language stays on the list and draws every open page in it at once. The day and time on the cards for saving, and in the questions above them, are written anew with it (`SaveMenuSystem.setLocale`). A new game and one that goes on from a save keep every option. A text box that is already open keeps its words until its next text. The music stands still in a pause, so its volume is heard when the run goes on.

There is no row for a smooth zoom, since a run rests on [whole zoom steps](#the-zoom-of-a-run) and moves smoothly between them already, and none for reduced motion, which follows the system.

### Large letters

The words of a game are pixels on its canvas. Neither the font size of the desktop nor the zoom of a browser reaches them: the UI scale goes by the pixels of the device. So it is a setting of the player, in every game, and no author has to do anything for it.

It makes every box, menu, counter, hint and button of the game half as large again (`LARGE_LETTERS` in `utils/pixel-scale.ts`), in whole steps of the UI scale, or as large as leaves room for the narrowest layout (`largeUiScale`). A long menu scrolls and a talk takes more pages, as on a small screen; the map keeps its size. Everything that lays out words asks `readableSurface` (`services/large-letters.ts`), so nothing has to know of the setting.

**On a phone it is on from the start**, in a game on a web page and for a guest from a browser: a touchscreen whose shorter side has less than 600 CSS pixels (`isPhone` in `apps/game-browser`). That counts only until somebody has chosen, and a choice is never overruled (`unchosen` of `StoragePlayerOptions`). The maker does not do so. A row is at least 48 CSS pixels high for the finger, so of the six rows of the pause menu all are there on a phone held upright. Held sideways, at 640 × 360, four are, and an arrow says that there are more; with small letters all six just fit.

Specs: `services/player-options.spec.ts`, `services/options-menu.spec.ts`, `engine/options-in-a-run.spec.ts`.

## The whole screen in a browser

A game in a browser fills the screen, alone and for somebody who [plays along](collaboration-and-multiplayer.md#coming-in-with-a-browser). A browser does that only in the moment of a tap, a click or a key, so:

- **The tap that begins the game takes it there**: New game or Continue on the title page, "Knock" or "Keep playing" of somebody who plays along. Nobody is asked, and nothing is waited for before.
- **Where there was no such tap, the page asks** (`full-screen-ask.ts`), with a large button and a smaller one to play without: a game without a title page before it begins, and the page of a guest that was loaded anew by itself. There the way back into the run goes on behind the question, so nobody waits and the place is kept. The same card comes when the browser refused, and a run that has begun meanwhile stands still behind it. When even its button is refused, the page does not ask again.
- **Leaving is a No**, however it was done (the row, `Escape`, a swipe), and so is the smaller button. It counts as long as the tab is open, also after a reload (`sessionStorage`); then neither a tap nor a question brings it back, only the row in the pause menu. That the page went away is no No.
- **Nothing is asked or offered where it makes no sense**: the browser cannot do it, the page was started from the home screen, or it fills the screen already.

It works on a page over plain `http`, as a guest has it: the Fullscreen standard asks for no secure context, and neither do Chromium, Firefox and WebKit. **On an iPhone no page can do it**, in any browser; only one that was put on the home screen has no bars around it, and that would be a step of its own (`TODO.md`). There is no row and no question there. **A gamepad** is no gesture for any browser: New game by gamepad is refused, the card says what the browser needs, and a button on the gamepad plays on without.

The engine knows only the row and the event. `full-screen.ts` of `apps/game-browser` is the one place that knows about the browser. The maker never says that it can fill the screen, so its test run has no such row.

Specs: `full-screen.spec.ts` and `full-screen-ask.spec.ts` with a page that is stood in for, `engine/options-in-a-run.spec.ts` for the row; in real browsers `scripts/play-in-browser.mjs` and `scripts/play-from-browser.mjs`.

## The title page

`Engine.openGame()` is how a real run of a game begins: the run is set up like a new game and held still behind a menu page. It is no scene of its own. `TitleStateComponent` on the session singleton says that it is there, `TitleSystem` draws the backdrop and says what begins, `services/title-menu.ts` has the page. Reading the saves and going on from one is `SaveOfferPage` (`services/save-offer.ts`), which the [end of a game](#the-end-of-a-game) shares.

**Its words use the room there is** (`roomyMenuLayout`): where a letter would be small, as on a phone, the page is laid out in the scale of large letters, as long as every row still fits and nothing needs a second line for it.

**Until it is there** the browser's `index.html` shows a page of its own in the colour of the title page, with three squares and the name of the game. It is in the HTML, because `main.js` is the longest wait; there is no bar, because nothing knows how far it is. A game that cannot begin (`gamefailed`: a project that is missing or broken, no map to begin on, `main.js` not there) says so in the same place, in English or German after the browser, with "Try again"; the reason is in the console. These few words are in `index.html` and not in `menu-words.ts`, since they have to be there without the engine. A browser without WebGL needs none: the game is then drawn on a 2D canvas.

**The other maps come after it.** Only the start map is loaded before the title page. `fetchOtherMaps` in `apps/game-browser` gets the rest while nobody waits, so a door needs no network; one that did not come is asked for again at its door.

**Who calls it.** Today only `apps/game-browser`, the seed of the export. The window for a full run and the export itself do not exist yet; both have to call `openGame()`, and `Engine.setCanQuit` if they can end. A test run in the maker calls `restart` or `setRuntimeMode` and never sees the page.

| Row | There when | Does |
|---|---|---|
| Continue | a save can be loaded. Names the newest of the four: slot, map, time played | `LOAD_REQUESTED { slotId }`, then `Engine.loadSlot` |
| Look for saves again | the store failed, or gave no answer for 5 seconds | reads the slots once more |
| New game | always | `NEW_GAME_REQUESTED`, then `Engine.newGame`. Deletes no save, but the game soon writes over its own, so it asks once (`beginAnewPage`) where there is one |
| Options | as in the [pause](#pause) | opens [`optionsPage`](#options) above the title |
| Credits | the project names somebody in `credits` | the [credits](#the-end-of-a-story) above the title; "Back" leads here again |
| Quit | the host said it can end a run | `QUIT_REQUESTED`, without a question: nothing is lost |

- **Nothing moves under a finger.** Until the store has answered there is no row to pick, only "One moment…", and that not before 250 ms. An answer that comes after the 5 seconds is still taken where no row moves: "Continue" stands in the place of "Look for saves again", as high as that, with only the slot below it. Where a row would move (no save, or a damaged one beside a good one) the answer is dropped until the player looks again.
- **A damaged save is not hidden.** Continue takes the newest one that loads, and a text below the buttons names each slot that does not, with the reason. One with an older copy is a button: it asks what the save page asks (`save-damaged`, the same `cardPage`, and `SaveMenuSystem` carries the answer out), without "Start again here", since no run is on that could be saved. Until the copy is back there is nothing to pick, then the saves are read anew. A save that looked well and then failed to load joins them, and Continue offers the next one.
- **Nothing begins twice.** After a pick the rows do nothing until the run begins or the load has failed.
- **No run behind it.** The world is not stepped once, so no `auto` list begins, no time counts, and a save is refused as `no-run`.
- **A guest** is offered no save.

`startup.title` in the project file, both parts optional:

| | |
|---|---|
| `skip: true` | no page, the game begins at once |
| `image: { id, type: 'image', path }` | a picture behind the page, inside the project directory. It fills the screen and is cut off at two sides. Without one, or where it cannot be read, the backdrop has the `shadow` colour of the skin |

The maker sets both under Game › Start. A picture is copied to `title/picture-<mark of its content>.png`, at most 1920 pixels long (`title-picture.ts`), and `__project/title.set` tells the friend, who then asks for the file.

A value that is not usable is reported and counts as absent (`services/title-config.ts`); it never keeps a project from opening.

**After a load** whose `place` is not `saved`, a notice says in one sentence why the hero stands elsewhere (`arrivedPage`, opened by `SaveMenuSystem`). It comes for every load, also one from the pause menu.

Specs: `services/title-config.spec.ts`, `services/title-menu.spec.ts`, `systems/title.system.spec.ts`.

## The end of a game

When the last hero who stands on any map has no hit points left, the run is over ([who sits out](#a-hero-for-everybody) while others play on). `GAME_OVER` says so. Who decides it is another matter: in a fight that is `DefeatSystem` (see [`game-systems.md`](game-systems.md)). `GameOverSystem` hears it, puts `GameOverStateComponent` on the session singleton, and after 0.7 seconds opens a page (`services/game-over-menu.ts`). In that moment the player sees what happened, and a press that was meant for the fight goes nowhere.

| Row | There when | Does |
|---|---|---|
| Continue | a save of [this playthrough](save-record.md#saving) can be loaded: the newest of them, and the button says only that it is the last one (and that the save is from a newer version) | goes on from it; for two seconds nothing hurts the hero, who may stand beside the enemy |
| Start from the beginning | always | asks first where a save can be gone on from (`beginAnewPage`), and says so when it is the game's own, which the new game writes over at its first door; then a new game on the start map; in a test run in the maker `NEW_GAME_REQUESTED { here: true }`: anew where the run began ([a new game](save-record.md#a-new-game)) |
| To the title screen | the game was opened on its title page | `TITLE_REQUESTED`, then `Engine.openGame` |

- **A new game goes back into itself only.** The newest save of the device may be from the end of an earlier playthrough, so only the slots this run came from or was saved into are offered (`SaveOfferPageSpec.offered`). Nothing is deleted: the others are on the title page and under "Load" in the pause as before, and the old automatic save stays until the new game writes its own.
- **Never a dead end.** "Start from the beginning" is always there, save or not. Waiting for the store, looking again and damaged saves are as on the title.
- **The world stands still at once**, through the one gate of the pause. The page has no way back into the run: `Escape`, the start button and `Engine.resumeRun` do nothing. In the maker, Stop ends the run as ever.
- **What is open closes** (`whenRunIsOver`): the text box, a question without an answer, the Skip control and every action list, none of which goes on. The music fades out, a short sound rings out. A push or a grace period is gone with the hero, who is built anew.
- **Once a door was taken** nothing hurts any more (`sayHit` in `services/body-name.ts`), so no game is lost on the way to the next map.
- **Nothing is saved** of a game that is lost; the refusal is `defeated`.
- **A guest** has no save here, so there is "Start from the beginning" alone: their own run begins anew where it began, with an empty bag, and the host's is untouched.

Specs: `systems/game-over.system.spec.ts`.

## The end of a story

A list that has just changed the mood waits first, until that has been on the screen for 1.2 seconds (`MOOD_SEEN_MS`): the black would cover the night nobody has seen. The action `end-game` ends the run the way a defeat does: `ENDING_REACHED { text }` makes `EndingSystem` put the same `GameOverStateComponent` on the session singleton, with an `ending`. Everything that ends with a run ends by the same code (`whenRunIsOver`), whether a text was open, a question had no answer, the player skipped, or paused in that moment. `GameOverSystem` leaves such a run alone. Not switchable: a list that ends the game does so in every project.

The picture goes black at once. After 0.7 seconds (`RUN_OVER_QUIET_MS`, shared with a defeat) come the pages (`services/credits-pages.ts`), so the press that closed the last text turns nothing:

1. **What the hero got just before**, where no line has told it yet (`GainNewsComponent`): a chest that gives something and ends the game. Only "Next" leads on.
2. **The end:** the author's text, or "The End" without one, under the name of the game. The way out comes first and is chosen, so whoever presses on is back where the game begins; "Credits" below it says where it goes.
3. **The credits**, a page or more for each role in the order of `CREDIT_ROLES`: name, licence, address. The last page names the font. Not every credit of the project is read (`services/shown-credits.ts`): a new game brings more pictures along than it uses, so the maker of a picture nothing draws with is named only where the licence asks for it (anything but CC0 and its like, also none at all). A picture of the author's own, in use, puts the name of the author (`properties.author`) first. The list in Game › Credits stays whole. What the app says about the pictures and sounds it brings along is shown in the language of whoever plays (`services/credit-words.ts`), titles and names as they are; words the author wrote stay in the language they were written in. A project without credits has none of these pages.

On the pages with "Next" it leads on, as does a press anywhere (`onward`); on the end a press anywhere leads out. The other row leads out, on every page but the first, and so do cancel and a back gesture:

| Row | There when | Does |
|---|---|---|
| To the title screen | the game was opened on its title page | `leaveRun`: `TITLE_REQUESTED` |
| Done | the host can end a run, as the maker does | `leaveRun`: `QUIT_REQUESTED` |
| New game | neither, with `startup.title.skip` in a browser | `NEW_GAME_REQUESTED` |

- **No save is touched.** The refusal is `no-run`, and a save that was due (`save-game` in the same list) is dropped: it would lead "Continue" straight into the end. "Continue" on the title is the last save before it, also when the end is an `auto` list behind a door: the autosave there [waits for such lists](save-record.md#saving).
- **What the author wrote may be anything.** Characters nobody can see become a space, a name longer than 140 characters gets more rows, licence and address are cut at 90. An address is text without its protocol, never a link: the picture is not a web page.
- **With others** only the device whose run got there shows the end.

Specs: `systems/ending.system.spec.ts`, `services/credits-pages.spec.ts`, and "a page that is there to be read" in `systems/menu.system.spec.ts`.

## The music of a run

What plays belongs to the tile the hero stands on: the music of the zone there (`ZoneData.music`), else the map's (`MapData.music`). A sound the game no longer has counts as none, so a zone falls back to its map, and a map to silence. `musicAt` (`services/music-plan.ts`) says which, `AudioSystem` acts on it.

| The hero | The music |
|---|---|
| arrives: a run begins, a door, a save, "Start from the beginning" | is the right one at once. `PLAYER_ARRIVED` says on which tile, and nothing is asked for before it, so the map's music is never heard before the zone's |
| steps on a tile with other music | follows after 600 ms, or not at all when the hero is back by then. Walking along a border therefore changes nothing. The wait is as long as a crossfade: there are two music decks, and a third sound inside of one fade would cut the first off |
| steps on a tile with the same sound at another volume | plays on; the volume glides over after the same wait (at once with reduced motion) |

- **An action can change it** ([`change-music`](action-sequencer.md#other-music-and-another-mood)): the map then has that music, or none, instead of its own (`withHeldMusic`), at once and until another such step. A zone's own still wins.
- **An edit during a run** of a zone or its music is heard from the hero's next step on, whoever made it. Other music of the map, or another file behind the same sound, is heard at once. The wait looks again when it is over, so a zone that was deleted meanwhile does not begin to play.
- **Reduced motion** makes the crossfade a cut. The wait stays, since it is there against flicker and moves nothing.
- **Sound off** in the options is the gain 0. The music goes on changing unheard, and "on" is heard in the right place.
- **With others** everybody hears the place of their own hero. Nothing about it is sent.
- The title page has no music, and the music of a game that is over does not come back: not from a wait, and not behind a door the hero was on the way through.

A step looks up one zone and nothing runs per frame except that wait. Specs: `engine/music-in-a-run.spec.ts`, `services/music-plan.spec.ts`.

## The mood of a run

A map or a zone can have a mood: `evening`, `night`, `cave`, `fog`, or `clear` for a zone in full light on a map that is not. It is one see-through colour over the map while the `atmosphere` game system is on. `moodAt` (`services/mood-plan.ts`) says which, by the rule of the [music](#the-music-of-a-run): the zone under the hero, else the map (`ofPlace` in `services/zone-cells.ts`, one function for both). `MoodSystem` draws it.

| The hero | The mood |
|---|---|
| arrives: a run begins, a door, a save, "Start from the beginning" | is there in the first frame |
| steps on a tile with another mood | changes over 600 ms from the colour that is on the screen. It does not wait as the music does: a colour can turn around half way, a third track cannot start inside a crossfade |

- **Everything one reads or taps stays in full colour.** The mood is at `MOOD_Z`, over the world (up to 200) and under the name tags of others (950), the border of a fixed picture (990), the touch buttons (995), and the HUD, captions, text box and menus (999 and up). Something new to read belongs on the screen, not in the world, or the night dims it.
- **It costs nothing where there is none.** The element exists only while there is a colour, and it is a tinted pixel in the batch of the world's pictures.
- **A pause holds a change**, reduced motion makes it at once, and the end of a run takes the colour away. It lies in the world, exactly as large as the map, so the zoom and another window size need no thought, in a pause neither, and what is around a map smaller than the window stays as it is without a mood, dark blue or the map's `backgroundColor`.
- **What one can use stays readable.** One flat colour shrinks every difference between two colours by its strength, so the strength is the limit: door, chest and sign keep at least 70 % of their contrast to the meadow of the starter game (CIELAB distance, pinned in `mood-plan.spec.ts`).
- **An action can change it** ([`change-mood`](action-sequencer.md#other-music-and-another-mood)), over the same 600 ms: the map then has that mood instead of its own (`withHeldMood`). A zone's own still wins.
- **An edit during a run** counts from the hero's next step on.
- **A mood this build does not know** counts as absent, so a zone falls back to its map. `MapFormat.validate` reports it and it stays in the file.
- The editor and the title page are in full light. Only the pictures in the list of moods show one, see [the Zones page](editor-architecture.md#the-zones-page).

Specs: `engine/mood-in-a-run.spec.ts`, `services/mood-plan.spec.ts`, `format/map-mood-validation.spec.ts`.

## Who writes the camera

In the editor the camera belongs to the person: pan, zoom and framing write it. For the length of a run it belongs to `PlayerSystem`, which hands it to **one** strategy, `PlayCameraStrategy` (`packages/engine/src/runtime/play-camera.strategy.ts`), and takes that strategy away again when the run is left. Strategies run after every system of the frame and overwrite `camera.pos`, so each frame has one answer to "where does the camera stand". After the run the camera is the editor's again and stays where it is, see [Stop keeps the place](#stop-keeps-the-place):

| Who | When | What |
|---|---|---|
| the follow | a run, by default | the hero's centre, or the middle of [the group](#one-picture-for-a-group), clamped to the map |
| the focus | a run with a `CameraFocusComponent` for the map on screen | the middle of that tile, or the hero when it names none, clamped to the same bounds |
| `Engine.panCameraTo` (following another participant) | after the strategies, in a run too | wins the frame it writes; the strategy has the next one |
| `CameraControlSystem` | a run | the zoom, for the player and for a group, before the strategies of the same frame, so the clamp already knows the new view |
| wheel, pinch, zoom actions | in the editor | zoom and position directly; in a run they only ask for a step |

**The focus is a branch in the follow, not a second camera path.** `CameraFocusComponent { mapId, tileX, tileY, easeMs }` sits on the session singleton. While it is there the follow yields (a focus without a tile is the eased way back to the hero), and in the frame it is removed the follow is back, with nothing to restore. A system takes the camera with one `SessionState.set(scene, new CameraFocusComponent(…))`; a second focus replaces the first and eases on from where the camera is. The clamp applies to the target *before* the ease as well as to the result, otherwise a move towards the map's edge would arrive early and stand still. With reduced motion (the host's `Engine.setReducedMotion`) the ease is a jump. The component has no `ComponentSpec`, so it is never saved and never sent.

**The camera always comes back.** Every way a scene can end removes the focus:

| What ends | Who removes it |
|---|---|
| the blocking action run, by its last step, `stop`, `teleport` or the step limit | `EventActionSystem.finish`, in the same check that releases the control lock |
| the map | nobody has to: the singleton goes with its scene, and a focus naming another map is ignored |
| the hero's hit points | `PlayerSystem`, on `ENTITY_DEFEATED` for its own hero. The action run itself goes on, so a later step may take the camera again |
| the run (Stop, and Restart, which leaves and re-enters within one tick) | `setWorldAlive`. After Stop the camera does not go back to the hero: it stays where the scene had led it |

### The zoom of a run

In a run one game pixel is always a whole number `k` of device pixels, except for the 200 ms in which the camera goes from one `k` to the next. "Play here" keeps the *place*, not the editor's zoom: a run that began at a ratio of 1.3, or a tile and a half wide at 800 %, would not look like the game.

`PlayCameraComponent` sits on the session singleton for the length of a run:

| Field | Meaning |
|---|---|
| `restK`, `minK`, `maxK` | the step this surface and map ask for, and how far the player may go |
| `wishK` | the step the player chose. One hero alone is seen on it; a group from further out where it needs that |
| `widestK` | how far out a group may push the camera |
| `group` | where the camera is now: its place, its step and what runs of a zoom or a glide (`GroupCamera`); for one hero as well |
| `picture` | the [fixed picture](#a-fixed-picture) the steps were computed for, `null` without one |

`restK` is the largest step that still shows 15 × 10 tiles, or the one at which a smaller map is just whole (`playSteps`). Where that leaves a border, as on a phone held upright, the picture comes nearer until the map fills the screen and the camera follows, with tiles up to 48 CSS pixels, about a thumb. Only a map that is whole and would not fill the screen even then keeps its border. The player may go one step either side of it, never below one device pixel and never further out than the whole map.

| Trigger | Change | Who |
|---|---|---|
| run start | cut to `restK`, plus the player's wish from the run before if nobody zoomed the map since (`PlayZoomLeftComponent`) | `CameraControlSystem`, on `whenPlayTurns` |
| restart, a new game, going on from a save | cut to `restK` | the same; `MapScene.forgetRun` drops the wish |
| map change in a run | cut to the new map's `restK`, plus the player's wish as far as it fits | `ProjectLoader` carries the component, `CameraControlSystem` cuts |
| surface resized, display scale changed | cut, same rule | `CameraControlSystem`, on the screen's events |
| wheel, pinch (one step per quarter the fingers spread or close), zoom actions, `Engine.stepPlayZoom` | **eased** | `stepPlayCamera` |
| the project's picture size, or what the host covers around a fixed picture | cut, same rule | `CameraControlSystem`, comparing `picture` in each frame |
| several heroes part or come together | **eased**, see [One picture for a group](#one-picture-for-a-group) | `CameraControlSystem`, asking `zoomGroupCamera` in each frame |
| run stop | none: the zoom stays as it is, in the middle of a transition too | `leavePlayCamera` |

A transition is interpolated in log space with an ease-out. A new target restarts it from the ratio on screen. Nothing has to finish it early: every way to leave it is one of the cuts above, and a cut always lands on a whole step. With reduced motion (`Engine.setReducedMotion`, fed live by the desktop's animation setting in the maker and by `prefers-reduced-motion` in a page) the eased row is a cut too.

At rest `CameraControlSystem` leaves the zoom alone and `PlayCameraStrategy` puts the edge of the view on a whole device pixel (`restCameraAxis`). During a transition it clamps the bare position in every frame, so zooming out at the edge of the map never shows what is beside it. In-game UI is laid out in [UI pixels](#in-game-ui-scale-and-placement), which do not know the camera's step, and stays still.

The maker's zoom readout tells of steps and of the editor's own zoom, never of a cut: every cut leaves another object in `PlayCameraComponent.cut` (`ZoomReport`, maker). A zoom for a group leaves one in every frame, because nobody asked for it. A readout that is still up goes as a run begins, since the game writes its hint there.

#### Stop keeps the place

Stop changes nothing on the screen but that the tools are back: the same map, the same middle, the same zoom as in the last moment of the game. Whoever saw something to mend while playing has it before them. `leavePlayCamera` (`services/play-camera.ts`) only lets go of the camera; in the maker `RunEnding` gives the person the tools and the pages for a map that a door or a save opened.

| At the moment of Stop | What is seen then |
|---|---|
| the hero went through doors | the map behind the last one. The map from before opens again where it was left |
| the run began on the World or the Game page | the map it ended on, too; World is one press away, and Play there goes on |
| a scene leads the camera | where it had led it, also half way |
| several heroes in one picture | that picture, however far out |
| the others are on other maps | the map of this screen |
| a fixed picture | the same place and zoom, and the map where the border was |
| a map smaller than the window | the map in the middle, as the game had it |
| the end of the story, a run that is lost | the map under that page |

- **The zoom is an ordinary one.** Every step of a run is within the editor's limits (`EDITOR_CONSTANTS.MAX_ZOOM`), so the zoom buttons go on from it. The editor's own limit for the camera (`keepMapInReach`) is wider than that of a run, so nothing moves for it either.
- **What was chosen** before Play is chosen again if the run ends on the same map, after a door and back too, and so is the pane that was open. On another map nothing is chosen. Neither moves the camera: a pane beside the map makes the canvas narrower, and its middle stays the same place of the map.
- **The undo steps** belong to each map (`EditHistories`), so what was edited before the run is undone once that map is open again.
- **The place is remembered** as if the person had gone there (`MapPlaces.keep`), so the map opens there again.
- **The next Play** begins on the map that is open, where every Play on it does.

Specs: `engine/stop-keeps-the-place.spec.ts`, `systems/camera-control.system.spec.ts`, and in the maker `services/run-ending.spec.ts` and, in the real window, `widgets/stop-keeps-the-place.probe.spec.ts`. Who hears that a run begins or ends, and in which order, is in `services/own-run.ts`, held by `widgets/order-of-a-run.probe.spec.ts`.

**Where a map has no tile it is a calm dark blue.** The clamp keeps the view inside the map's columns and rows, but cells without a tile and the margin around a small map still show. In a run they are `#15192b`, one colour around the map and inside it, or a room with empty corners would stand in a box; the editor shows the host's backdrop there, which follows the app theme and may be light. A `backgroundColor` on the map wins in both (`services/clear-colour.ts`).

**A corner under a button** (`services/clear-of-buttons.ts`). The view stops at the edge of the map, so a hero in a corner leaves the middle of the screen and comes under the buttons there, and so does the way out they want to tap. `PlayCameraStrategy` therefore goes past the edge just as far as the tile of the hero and the ones around it need to be free of every button: the pause button, hand and sword for either hand, and what the host draws there. The buttons of a corner count as one, and the way out of it is the shorter one: up or down on a phone held upright, sideways on a wide screen. It depends on where the hero stands and grows with every step over three tiles, so there is no timer and no jump, and it is the same for a map smaller than the screen. Away from the corners nothing of the empty ground is seen. The buttons do not give way instead, because a thumb has to find them where they were. Spec: `runtime/free-corners.spec.ts`.

### One picture for a group

Two to four people on one screen get one picture that shows all of them, never a split one. `utils/group-camera.ts` (how it moves) and `utils/group-picture.ts` (what fits into it) work it out for a frame from the places of the heroes on this device (`services/group-film.ts`): the zoom before they move, the place after. Who that is, one function says for the picture, the edge and the bringing along: `heroesPlayedHere` (`services/whose-eyes.ts`). A hero another device leads has a picture of their own there; friends who come along are not asked either.

- **Where.** The middle of the *box* around them, held on the map. Not the mean of their places: with three on the left and one on the right it stands near the three and pushes the one out, although the box would fit.
- **How much.** The nearest whole step, up to the one the player chose, that leaves a tile free around everybody. It goes further out at once, by as many steps as it takes. It comes back when the nearer step has had 2.5 tiles free for a second (`GROUP_MARGIN`, `GROUP_NEARER_MS`), so it does not flutter around one place. A player's own zoom does not wait, but goes only as near as all have room; their wish stays and is met when the group is together again.
- **How far out.** `widestGroupStep`: about twice the ground of the resting step in each direction, never a tile below 16 CSS pixels, where a hero is hard to find, and never beyond the whole map. Not "one step", which is a third more ground on a small window and a twelfth on a 4K screen.
- **The edge.** `mayStepInGroup` refuses only a step that parts the group further than that, for each axis by itself: whoever is held still walks along the edge, and the way back is always free.
- **Somebody comes, goes or is brought.** The middle jumps then, so the camera glides there in 300 ms without losing anybody. With reduced motion every zoom and glide is a cut.

**Who is held at the edge.** `holdInPicture` (`services/group-edge.ts`) is the one place that asks, beside the edge of the map in `PlayerSystem.holdAll`: it takes back what the last frame moved a hero over the edge, before it is drawn. So nobody who writes a new way of moving has to think of it. Only the own step is refused, nobody else is pulled or stopped.

| What moves them | At the edge |
|---|---|
| keys, gamepad, finger | held |
| a tapped way | held; it looks for no way round, waits six seconds for the others and then ends |
| a blow that throws them | held |
| a move route of a scene | goes on as written. Whoever is out of the picture once no scene and no route goes on is brought |
| a door, a loaded save, a seat | stands where [`hero-places`](#a-hero-for-everybody) says, which is in the picture |

**Bringing somebody along** (`GatherHeroesSystem`). A gamepad put away would lock the others in. So when somebody has pushed against the edge for a second, and whoever is furthest behind has asked nothing of their hero for four, that one is brought to a free tile beside the one who pushes, by the rule for everybody who joins. Never in a text, a scene, a menu or a pause.

- **Not off something they hold down.** That is how two help each other through a door. What counts is a tile with both a `walk-onto` and a `walk-off` that still goes off. Nor out of a fight, with an enemy near either of the two. After 20 seconds without any input they come all the same.
- **A line at the top says what goes on** (slot `together`, only in a game for several, `services/gather-words.ts`): "Stay together!" to whoever pushes, "Player 2 is holding something down" when that is why, and "Player 2 comes along" as it happens.
- **Out of the picture altogether**, after a scene that led them away or in a window made smaller: brought to the first hero after half a second, without any push. In a window so tiny that it would not help, nobody is moved.

**Special cases.** On a map that is whole in the picture there is no edge. In a [fixed picture](#a-fixed-picture) there is one step only, so the edge comes at once, at the same place on every screen. While a scene looks somewhere else (`CameraFocusComponent`) the group goes on being filmed behind it, so the way back ends where they are now. On a device that [only looks on](collaboration-and-multiplayer.md#whose-eyes) nobody is played here, so the camera follows the one hero it watches, and nobody is held or brought: that is for the leader to say. A [button over the corner](#the-zoom-of-a-run) moves the picture for the first hero, as far as everybody else stays in it.

One hero alone is filmed as in every run today, number for number: `utils/group-camera.spec.ts` compares every frame of "Runaway Harvest" on seven screens. The same spec sends two to four heroes on random walks.

### A fixed picture

`GameProjectData.ui.screen` is `{ zoom: 'dynamic' | 'fixed', resolution? }`. Absent or `dynamic` is everything above. `fixed` shows the same number of game pixels on every screen, with a border around them. The sizes are one table, `UI_RESOLUTIONS` (`services/ui-screen.ts`): `240x160`, `320x180` (the preset), `384x216`, `320x240`.

**Where it goes** is `pictureLayout` (`services/picture-layout.ts`), pure and in device pixels: the largest whole scale at which the picture fits the safe area. It is centred, and on a surface taller than wide it sits at the top, so that thumbs on the controls below do not cover the game; the layout reports that space as `below`. If the host draws over something up there (`Engine.setCoveredAreas`, the maker's run toolbar), the picture starts below it as long as all of it fits, and keeps its scale. Where not even scale 1 fits, the middle of the picture shows at scale 1: fewer tiles, never blurred ones.

`enginePicture` (`services/game-picture.ts`) keeps the layout per engine and returns the same object until the surface, its pixel ratio, the host's inset, what the host draws over or the project's choice changes. Everybody tells a change by that object.

| Part | What it does with the picture |
|---|---|
| zoom | `restK`, `minK` and `maxK` are all the picture's scale, so wheel, pinch and zoom actions have nowhere to go |
| follow and focus | clamp and centre against the picture. The camera stands in the middle of the *surface*, so `readPlayView` adds the way there from the middle of the picture |
| border | `PictureBorderSystem` covers what is not the picture in the skin's `shadow` colour |
| in-game UI | is laid out on the picture, see [below](#in-game-ui-scale-and-placement) |
| pointer | `worldUnder` answers `null` on the border. A tap there still turns the page of a text, which belongs to no place |
| run stop | the camera and its zoom stay, and the map is seen where the border was |

**The border covers, it does not clip.** Excalibur sorts all draws of a frame by `z` into shared batches and has no clip per layer, and a smaller viewport would take the UI, the pointer and the editor with it. Up to four bars at `PICTURE_BORDER_Z` (990) work on every renderer. They are drawn as a stretched pixel, so they stay in the image batch of the world and the HUD; rectangles would split the frame into three. The rule that makes it hold: whatever stands in the world has a `z` below 990, the other participants' cursors (950) and edit flashes (900) included; the screen's own things lie above it, the on-screen controls at 995 and the HUD at 999. A second storey (`STOREY_Z_STRIDE`, not built yet) would start at 1000, so the values for the screen have to move up with it. The bars are built once per picture and colour.

An unknown `resolution` stays in the file, is reported at load and drawn as the preset. An unusable `zoom` is reported and read as `dynamic`. `__project/ui.set` refuses a malformed value and takes an unknown size, which may be one of a newer build. A change during a run counts at once, like the skin.

**The canvas size** after a project load is read from the canvas again (`ProjectLoader`): Excalibur's loader puts
back the size it found, so a resize during the load would be lost, and everything measured in canvas pixels,
`setCoveredAreas` included, would be off.

## Windowing (Full Run only)

Live Run + Test Run reuse the **same** `Gtk.GLArea` widget the maker already hosts — no extra window, that's the whole point: you never leave the editor.

Full Run is different. The user wants a clean "this is what shipping looks like" experience. Two transports, picked by the user:

### A — GJS-native window (default)

A new `Gtk.ApplicationWindow` (or `Adw.ApplicationWindow`) containing a fresh `WebGLBridge` widget. The same `@pixelrpg/engine` boots inside that window with `RuntimeMode` only. Editor chrome is absent. The window stays alive independently — the user can keep editing the project in the main window while the game window runs.

Same engine code path as the editor's in-process engine; differs only in:
- No editor systems added
- New window owns its own scene lifecycle
- Closing the window despawns the engine cleanly

### B — WebKit WebView

For testing the **browser-export build** of the project: spawn a `WebKit.WebView` window pointing at the bundle URL. Same project files served via a tiny local HTTP server (or `data:` URL for static cases). The engine inside the WebView runs in pure-browser mode — no GJS, no @gjsify shim path — exactly matching what the user's eventual deployed game does.

Useful for:
- Catching browser-only bugs (Web Audio quirks, CSS issues, no-FS fallback paths)
- Showing the WebGL-bridge baseline isn't doing anything magic the browser can't
- A second pair of eyes on perf — WebKit's profiler is well-understood

Same project, two render hosts. The user picks via a dropdown on the "Launch game" button.

## Future: in-game editor (console port path)

Long-term: instead of compositing the editor *around* the engine in GTK, compose it **inside** the engine — Excalibur draws the map + a custom editor HUD (palette, inspector) as Excalibur graphics. The whole thing runs in any environment Excalibur runs in: browser, WebView, embedded webview on consoles (PlayStation, Switch dev-kits do this).

This is the inversion of the current architecture (GTK on the outside, Excalibur on the inside). The mode-marker design described above survives the inversion intact — the editor systems just talk to Excalibur graphics instead of Gtk widgets. That's the load-bearing payoff for going component-marker now.

Out of scope for current implementation. Mentioned so the maker UI doesn't make decisions that lock the engine to GTK chrome.

## Where this is implemented

Phase tracker — fill in as PRs land. Anything cited here must exist in the tree at the cited path.

**Building in a run that goes on (landed: with friends all of a map, alone everything)**: `Engine.buildInRun` → `RunControl.build` (`packages/engine/src/engine/run-control.ts`), `isBuiltInRun` in `services/runtime-mode.ts`, the hero in `systems/seated-heroes.system.ts` and `systems/player.system.ts`, another size in `services/map-rebuild.ts` and `PlaneTileMap.moveEdges`, what is chosen, held and marked in `services/things-seen.ts`, `systems/hold-walker.system.ts` and `services/home-mark.ts`, the signs of what nobody sees and the outlines of what is missing in `systems/signs-in-run.system.ts` and `services/home-outline.ts`, the map as the game begins in `services/as-it-begins.ts`, the body of an edited thing in `services/thing-in-run.ts` (called by `services/placement-store.service.ts`), and room for a hero under a new wall in `services/room-for-heroes.ts`. In the maker `apps/maker-gjs/src/actions/playtest-actions.ts` (`win.play`, `win.stop-for-all`), `TestRun.isBuilding`, `RunDoor.hasFriendsIn` (`packages/home-line/src/run-door.ts`), the guard in `services/scene-navigator.ts`, what the window shows and says in `services/building-in-run.ts`, the chrome in `builtInRun` (`packages/gjs/src/widgets/editor/chrome-stages.ts`), and whose turn a talk is in `services/whose-turn.ts`. Specs: `engine/building-in-a-run.spec.ts`, `engine/layers-in-a-run.spec.ts`, `engine/map-size-in-a-run.spec.ts`, `resource/moved-edges.spec.ts`, `engine/hands-on-the-map.spec.ts`, `engine/choose-in-a-run.spec.ts`, `phone-chrome.probe.spec.ts`, `actions/playtest-actions.gjs.spec.ts`, `services/building-in-run.gjs.spec.ts`, `chrome-stages.spec.ts`, `run-door.spec.ts`. Alone: `services/building-alone.ts` (who is there, who holds the world), `services/end-before-building.ts`, `services/builder-leaves.ts`, `scenes/held-step.ts`, in the maker `services/own-run.ts`, `services/test-run.ts` and the button in `packages/gjs/src/widgets/editor/floating-play.ts`. Specs: `engine/building-alone-in-a-run.spec.ts`, and in the real window `widgets/build-alone.probe.spec.ts`. Other pages over the map: `services/map-behind.ts`, `services/world-and-map.ts`, `services/play-from-start.ts` (`backToRun`), `widgets/friends-question.ts`, an edit of a map that is not on the screen in `engine/other-maps.ts`. Specs: `services/map-behind.gjs.spec.ts`, `engine/built-elsewhere-in-a-run.spec.ts`, `widgets/pages-over-the-map.gl.probe.spec.ts`. Not built: with friends in, the parts of the project that wait for the next run.

**Phase 1 — Mode markers (landed)**:
- `packages/engine/src/components/editor-mode.component.ts`
- `packages/engine/src/components/runtime-mode.component.ts`
- `packages/engine/src/components/spawn-override.component.ts`
- Session-singleton helper in `packages/engine/src/utils/session-state.ts` (singleton entity name: `session-state`)
- The three questions over the two markers in `packages/engine/src/services/runtime-mode.ts`, kept apart by `scripts/check-run-questions.mjs`: `PlayerSystem.update()` asks `isWorldAlive`, `TileEditorSystem.isEditingLive()` asks `areToolsHere` to gate its pointer handlers, `InputSystem` asks `isPlayedHere`; `Engine.setRuntimeMode()` is the host-facing switch and `Engine.isWorldAlive()` / `isPlayedHere()` / `areToolsHere()` the host-facing questions

**Phase 2 — Maker controls (landed)**:
- Play / Stop wired through `win.play` in `apps/maker-gjs/src/services/own-run.ts` → toggles the session markers in the active `MapScene`
- Reset wired through `win.restart` and `win.play-from-start` (`apps/maker-gjs/src/actions/playtest-actions.ts`) → `Engine.restart()` ([a new game](save-record.md#a-new-game))
- Editor chrome reacts to `EditorMode` presence in **both** layouts — see [`responsive-chrome.md`](responsive-chrome.md) § Wide ↔ phone for the per-flag table
- A run on touch gets a second input producer: `TouchControlSystem` writes what the thumbs do into `TouchInputComponent`, and `InputSystem` merges it with what else the player at this device has, the keyboard and the [gamepads](#gamepad) (`mergeInputIntents` in `packages/engine/src/utils/player-input.ts`) before writing the hero's `InputSourceComponent` and, for text boxes and menus, `MenuIntentComponent`. Touch wins the movement vector whenever it is non-neutral, then a gamepad, and the keyboard holds it otherwise, and the action/attack holds are OR-ed — so neither producer can mute the other, and `PlayerSystem` still reads exactly one component. See [On-screen controls](#on-screen-controls).

**Phase 3 — `PlayerSystem` spawn-override handling (landed)**:
- The spawn resolution prefers `SpawnOverrideComponent` when present (see `heroStart` in `packages/engine/src/services/hero-start.ts`)
- Entering runtime also takes over the camera (`takeCamera` in `packages/engine/src/services/hero-camera.ts`): `PlayCameraStrategy` (`packages/engine/src/runtime/play-camera.strategy.ts`, arithmetic in `utils/play-camera.ts`) follows the player and clamps to the map — see [Who writes the camera](#who-writes-the-camera). Excalibur's `limitCameraBounds` is not usable here — it has no case for a map *smaller* than the view, where both of its branches resolve to `left + halfDrawWidth` and park a small interior room against the top-left of the window instead of centring it. `lockCamera` additionally writes `camera.pos` itself, because strategies first run on the camera's next update and the first frame of a run would otherwise be drawn wherever the editor had scrolled to.
- A scene can point the camera elsewhere (landed, engine half): `packages/engine/src/components/camera-focus.component.ts`, read by `PlayCameraStrategy`, released by the paths listed in [Who writes the camera](#who-writes-the-camera). Specs: `runtime/play-camera.strategy.spec.ts`, `systems/player.system.spec.ts`, `systems/event-action.system.spec.ts`, `systems/camera-look-at.spec.ts`. The authored action that sets it is [`camera-look-at`](action-sequencer.md#camera-look).
- Every run rests on a whole zoom step, whichever action started it (landed) — see [The zoom of a run](#the-zoom-of-a-run). Code: `components/play-camera.component.ts`, `services/play-camera.ts`, `systems/camera-control.system.ts`, arithmetic in `utils/play-camera.ts`. Specs: `systems/camera-control.system.spec.ts`, `utils/play-camera.spec.ts`.
- One picture for a group (landed) — see [One picture for a group](#one-picture-for-a-group). Code: `utils/group-camera.ts`, `utils/group-picture.ts`, `services/group-film.ts`, `services/group-edge.ts`, `systems/gather-heroes.system.ts`. Specs: `utils/group-camera.spec.ts`, `engine/heroes-in-one-picture.spec.ts`.
- A map the engine loads by itself mid-run (a teleport) pulls the window's chrome after it through `map-loaded` → `SceneNavigator.followEngineMap` — see § Scene-switch behaviour above.

**Phase 4 — Full-Run windowing (planned)**:
- "Launch game" action opens a new `Gtk.ApplicationWindow` with a fresh engine instance (`RuntimeMode` only, no editor systems)
- Dropdown variant: launch as WebKit `WebView` pointing at the project's browser bundle

**Phase 5 — Future-proofing for in-game editor (deferred)**:
- Tracked here as a design constraint, not a build target. Confirm the mode-marker API survives the GTK-outside → Excalibur-outside inversion before committing to it.

## Related concepts

- [`editor-architecture.md`](editor-architecture.md) — defines the session-singleton entity that hosts the mode markers, the `SessionState` subscription API the maker UI uses to react to mode changes, and the per-scene singleton lifetime that this doc references. Read first if you want to understand *how* mode changes propagate to the GTK widgets.
- [`object-system.md`](object-system.md) — trigger / teleport / item-pickup / walk-on-tile effects only execute in runtime mode, but **indirectly**: those systems carry no marker check themselves — their source events come from the `RuntimeModeComponent`-gated `PlayerSystem`. In pure editor mode the placements render and the events never fire. `auto` triggers need no source event, so `TriggerSystem` checks the marker for them itself.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — a full run is what several devices will play: one leads and works everything out, the others show it. Live Run and Test Run share a single peer's simulation — they're not multiplayer-aware. Mode markers (`EditorMode` / `RuntimeMode` / `SpawnOverride`) are local-only and never replicate.

## In-game UI: scale and placement

Text, the question rows, the menus, the Skip control, the sound captions, the HUD slots and the on-screen controls are drawn in the game canvas, so a browser export has them too. They are laid out in **UI pixels**: one UI pixel is `k` whole device pixels, `k` the largest at which the design still fits the surface, or misses it by no more than 0.4 of a step (`uiScale`, `utils/pixel-scale.ts`): a window lower by the bars of its browser (1280 × 633, 1366 × 625) keeps the letters of 1280 × 720 instead of halving them, and a page that is then too high moves its rows. There are two designs, 640 × 360 and, for a surface taller than wide, 360 × 640 (`UI_DESIGN`); against the wide one alone a phone held upright gets `k = 1` whatever its screen density. A touch target keeps its size in CSS pixels on top of that.

**In a fixed picture the UI belongs to the picture.** `sceneSurface` (`services/scene-ui.ts`) hands every drawer the picture as its surface, with its place and its own `k`; no drawer knows about the mode. `deviceSurface` is the whole screen, for what belongs to the device: on-screen controls ask there. `k` is the picture's scale, so text is as coarse as the tiles and a line breaks at the same word on every screen. The exception is a picture drawn so small that a UI pixel would be under two thirds of a CSS pixel (384 × 216 upright on a phone with two device pixels per CSS pixel): there `k` is the next readable step, as far as 160 × 90 UI pixels remain.

**A talk leaves the hero, whoever they talk to and whoever speaks in sight** (`services/talk-place.ts`). A scene runs on a thing of its own, so the name on the box says who speaks (`services/speaking-figures.ts`). The box hangs at the bottom. A question is lifted just as far as its answers need to stand under it, so one reads the question first (`TalkPlace.room`). Where that covers one of them or the pause button, the first place that covers nobody is taken: the answers on top of the box, in a column at the right or the left side, the box at the top edge with the answers under it, or both. The answers count as the box opens, so it does not move when they appear, and the longest stack counts, with the chosen answer shown in full. The box of a question is only as high as the question, and of the places that cover nobody one that cuts no answer wins, if need be with rows only as high as their words. A small fixed picture may still have no room for everything: then the place that covers least is taken, and long answers end in "…" until one is chosen. The place is data on the session (`TalkPlaceComponent`), written by `DialogueSystem` alone when a box opens and again after the window changed; box, answers and Skip read it through `sceneDialogueGeometry`. Whoever speaks is drawn over everybody else for as long as their text is open, if somebody taller or an enemy stands before their face (`services/speaker-in-front.ts`); where the face is seen nothing changes, since a speaker over a hero who stands below them would stand on the hero's head. What is drawn counts, not the empty room in a frame (`services/picture-ink.ts`). Nothing moves the camera, so the map shows no void and no motion is added. It belongs to one screen: two players may see the box in different places.

On an upright phone the text box stays inside the picture instead of moving into the free space. The eye is on the game, the box covers no control, and its place is the one the author saw. At the usual phone densities the letters are at least about as large as in dynamic mode, whose scale is bound by the same width.

**Answers get smaller where there is no room** (`askLayout`). In a low picture or window the rows lose height, then lines, down to one line each; only a stack without room even for that covers the question. Two short answers keep their 44 UI pixels in the preset size, four are 22 high. Before an answer is only as high as its words, every place is tried once more with answers just as high as a finger needs (`TOUCH_MIN_TARGET`, `TalkPlace.finger`): with large letters 44 UI pixels are nearly twice that. Only where that, too, would hide the hero or whoever they talk to are they lower than a finger likes.

Every line of that text is drawn by `drawPixelText` (`services/pixel-text.ts`) into a line of `PIXEL_LINE_HEIGHT` UI pixels, the font's ascent and descent together. A picture that gives a line this height cuts no letter; there is no second offset to add.

What the UI keeps off at the edges is one host fact, `UiInset` (`services/ui-inset.ts`, CSS pixels per side, set through `Engine.setUiInset`): the maker reports its own chrome over the canvas, the browser host the device's safe area (`apps/game-browser/src/safe-area.ts`). What a host draws over without covering a whole edge is the other host fact, a list of rectangles (`services/covered-areas.ts`, CSS pixels of the canvas, `Engine.setCoveredAreas`): the maker reports the real place of its toolbar and its Stop button whenever GTK lays them out (`SceneEditor.coveredAreas`), and nothing while they are not shown. Both are about the whole canvas; `coveredUi` moves the rectangles into the picture where there is a fixed one. `services/ui-anchor.ts` turns surface and inset into a safe area in UI pixels (`uiSafeArea`) and places a rectangle on one of nine anchors inside it, off any reserved rectangle (`placeUi`). The text box hangs on `bottom`, the captions on `top-left`, off the HUD slots; the question rows and the Skip control stack on the box.

### The HUD slots

`HudSystem` draws the slots the enabled game systems declare ([`game-systems.md`](game-systems.md) § "HUD slots"), with the skin's icons and the pixel font (`services/hud-raster.ts`). A slot with letters stands on the skin's `plate`; pips have none and show the map around them, because each icon brings its own dark outline and `rasterPips` runs a light line of one pixel around it: one of the two is seen on any ground.

- **A frame compares, it does not draw.** A slot is drawn into one picture when its value changed, and a value seen lately keeps its picture: walking past things brings the same few words back several times a second. All of them are drawn when the surface, its pixel ratio, the safe area, the skin object, the project's `ui.hud`, the enabled systems or a new run changed what they depend on. The pictures belong to the scene and go with the run.
- **Slots at one anchor stack in `order` away from the edge** (`placeHudSlots` in `services/hud-layout.ts`, pure, so the maker's preview places them by the same rule), and `placeUi` keeps a slot off every other one, those of other anchors included.
- **Pips stay in their half of the screen**, at most ten in a row, so twenty are two even rows on a phone and on a desktop. Beside something in their way they wrap earlier, in even rows again. Those of several players never wrap: they are [told in short](#a-hero-for-everybody) instead.
- **Three kinds of ground are taken**, all in `services/scene-ui.ts` in UI pixels: what the host covers (`coveredUi`), what the engine draws beside the slots and has claimed (`claimUi(scene, owner, rect)`, `null` gives it back) and the slots themselves, one block per anchor (`setOccupiedUi`). The order decides who yields: something with a claim is placed off `coveredUi`, the slots off both, and what comes and goes, like a sound caption, off `reservedUi`, which is all three. A slot at the top right so hangs under the maker's toolbar, and under a claimed button below that.
- **Slots keep off the on-screen buttons** and off the ground below them, wherever the author hung the slot. They stay put while the buttons are away for a text or a scene. A button over somebody, person or thing one can use, fades to 0.45 and stays where the thumb learnt it (`TouchControlSystem`). The ground where a thumb summons the stick is not kept free: it is a quarter of the screen, and a slot is not there to be pressed.
- **The prompt stands beside the thing it is about** (`HudSlotSpec.near`): over it, else under it, else at its side, never on it, on the hero or on another slot. The owner of a slot says in `setHudSlot` who and what its value speaks of, and `HudSystem` looks again as the map moves below it. For a thing without a picture, and where all four are taken, it hangs at the bottom centre of the safe area and goes to the nearest free spot off those two. A place the author chose under Look is where it stays.
- **What the prompt names is what a press does** (`actionTargets` in `services/action-target.ts`, asked by `ActionPromptSystem` and `TriggerSystem`): whatever the hero faces, and where nothing there answers, the nearest thing that does: on the hero's own tile, beside, behind, over a corner. Where somebody who goes about stands on a thing one can walk over, they answer before it, whichever was placed first: they are what one sees there. Somebody who follows the hero comes last, and has no prompt until the hero faces them, because they are always beside the hero. It needs no room beside the text box: it is gone while a text, a question or a scene runs, and while the run is paused, where the action key picks a row. `HudSystem` sees to the pause, because `ActionPromptSystem` stands still then; every other slot stays.
- **A line of news hangs at the top centre** (`line`, up to 240 UI pixels wide). It wraps instead of being cut, and has the highest `order` there, so hearts and purse never move for it. It is off the screen in a pause, and its time stands still. Where it would lie on the hero, who is at the upper edge of a map then, it goes to the bottom centre if that is free. That is decided once, when a line comes up (`HudSlotSpec.news`): it does not move while it is read.
- **Full and empty differ without colour.** A pip icon has an `-empty` twin on the sheet (`PipIcon`). The built-in one is dark inside a light rim, at least 3 to 1 against the full one, and lets no map through.

### On-screen controls

A joystick under one thumb and up to two buttons under the other. The engine draws them and reads them (`TouchControlSystem`), so there is one path for every host.

**Every finger is its own pointer.** Measured with injected touch in both hosts: with one finger holding the stick and another pressing a button, the event bridge on GTK (a real Wayland touch sequence each) and Chrome (`Input.dispatchTouchEvent`) both deliver two pointer ids, and an enemy is hit while the hero walks. A physical touchscreen has not confirmed it yet. An intent reaches the game one tick after the finger, because Excalibur hands out pointer events at the end of a frame.

- **Where they are** is one pure rule, `touchLayout` (`services/touch-layout.ts`), in CSS pixels on whole UI pixels: the most used verb in the corner (64 across, 24 from the side, 32 from the bottom), the second up and inwards along the thumb's arc (56 across, 12 apart). The stick may be summoned in the lower 55 % × 45 % of the other side and ends before the buttons. `handed: 'left'` mirrors it; the player sets it in the [options](#options). The drawing, the reading and `PointerGestureSystem`, which takes no tap from a control, ask the same rule through `services/scene-touch.ts`.
- **Which buttons there are** the game systems declare (`GameSystemSpec.touchButtons`, see [`game-systems.md`](game-systems.md#what-mapscene-composes)). The drawer knows verbs, not combat.
- **They are there while fingers play** (`services/scene-touch.ts`): from the first frame on a device with a touch screen, else from the first touch anywhere in the window, so whoever taps Play has them at once. A mouse that is moved or clicked takes them off the map, for a click does all they do and on a laptop with a touch screen they only lay over the corner; the [pause button](#pause) stays. The next finger brings them back. A finger that is down keeps them, and a mouse that lies still counts for nothing. Keys go with fingers, but where no finger has come down yet the first key takes them away too. While the map is edited there are none.
- **How one walks is said once.** Until the hero has taken two steps a line at the bottom says it (`WalkHintSystem`, slot `walk-hint`), and the stick waits in its corner, which is otherwise nowhere to be seen before a finger comes down; it claims its place, so the slots keep off it. The line itself keeps off the hero, whom one looks for in the first picture. It names both ways, the tap and the square; somebody with keys reads of the arrow keys and the click, and with a gamepad of its left stick, unless they know the keys already. `PlayerOptions` keeps `walksByFinger` and `walksByKeys` for the person at the device (GSettings, `localStorage`), so no other game says it again; "Show tips again" in the maker takes it back. During a text, a scene or a pause the line waits.
- **While `ControlLockComponent` is there they are gone**, all but the [pause button](#pause), and every finger is let go of; it has to come down again to count. So they are no part of `UiInset`: the text box uses the bottom edge, and does not jump when they return. The end of a run lets go the same way. A tap goes on in a text wherever it lands.
- **A short tap is no step.** The stick steers once the finger has moved 10 px or stayed 180 ms (`STICK_TAP_MS`). Where the finger is close to the edge of the stick's ground, the stick stands beside it, so the first touch alone would already point somewhere. Gone again within that time, or within half a second without a step, it is a [tap on the ground](#a-tap-on-the-ground) under it: that area is half a phone.
- **A button is held while its finger is on it**: sliding off releases it, sliding back presses it again. A tap shorter than a frame counts for one tick. Held, the button has lost its raised edge and its icon sits lower: a shape, not only a colour.
- **The answers of a question keep off the pause button, the HUD slots and what the host draws over the game** (`setCoveredAreas`: the buttons of the maker). Rows that would reach the button, the coin counter or the hearts, in a low window or a small fixed picture, all end beside them (`askLayout`), so a tap there means one thing. For the button they go by its place, not by whether a resting mouse has hidden it. Where something leaves hardly any width beside it, the rows begin under it, or above it; only where there is no line for each then is it covered.
- **Every answer can be read to its end before it is taken.** One that does not fit its row ends in "…", and the chosen row gets the lines the others can spare. Where that is too little, it opens over the question as soon as the player chooses it, by going there with the keys or with the first press or tap (`AskData.read`), never by itself, or the question would be gone unread. In the lowest pictures even that is not room enough (192 × 108 on an upright phone); each press then reads on, as in the text box, and the last one takes the answer. A finger always chooses first where a question has such answers and takes with the second tap (the box of a covered question is not drawn), because the rows change their height and a double tap would take what nobody has read. Specs: `ask-state.spec.ts`, `fixed-picture.spec.ts`.
- **What the host covers in their corner lifts them** (`Engine.setCoveredAreas`, the maker's Stop on a wide window); the stick's ground stays. A host with gestures of its own asks `Engine.ownsFingers` before it takes a finger for one.

Specs: `services/touch-layout.spec.ts`, `systems/touch-control.system.spec.ts`, `systems/walk-hint.system.spec.ts`.

## Talking over a counter

*Landed.* Who stands behind a table or the counter of a market stall talks, sells and lets a room over it, without a thing on the counter that has the words.

- **A counter is a tile that blocks the way and is called `table` or `stall`** (`COUNTER_TAGS`, `resource/tile-collision.ts`). These two words are the only ones of a tile that do something in a run. Whoever draws a counter of their own calls it "Table" or "Stall" under *Library › Graphics*, in the language of the app (`tagsWritten` stores the English word), and the field says so beside such a tile and while one collects tiles to name. A desk is a `table` in the starter's sheet. Shelves, cupboards and a `kitchen` are not counters: they stand against a wall.
- **Straight across, at most two tiles deep** (`placesOverCounter`, `services/counter.ts`): the top of a counter and its front. Three tiles are a table one sits at. Not from a step to the side, and not to somebody who stands in a wall. Everybody who asks goes by this one function: the button, its word, a tap, the hands of a stage, the hands of a guest (`play-line/own-load.ts`) and the Checkup (`reach/walk.ts` in the maker).
- **Only somebody**: who has words, a shop or a room (`answersOverCounter`, `services/action-word.ts`). A chest or a sign behind a counter stays out of reach.
- **Things first**: what stands in front of the hero or on the counter answers before the person behind it; only someone who walks along with the hero does not.
- **Not with full hands**: the button puts down or throws what the hero carries.
- **Older games** have it as soon as their own sheet has the words. A sheet without them borrows the starter's for the search only, and the engine reads the game's own file.
- **On several devices** a guest sees the word for the button and talks as the leader does. `PLAY_VERSION` is 12 since then, for an app of before would show no word there.

Specs: `services/counter.spec.ts`, `engine/over-a-counter-in-a-run.spec.ts`, `reach/out-of-reach.spec.ts` in the maker.

## A tap on the ground

*Landed.* One taps or clicks where one wants to go. `TapWalkSystem` (`systems/tap-walk.system.ts`) runs right after `InputSystem` and, while no device says anything, writes the direction into `InputSourceComponent`. So it is the player's own walking: speed, doors, plates, enemies, water and walls are what they are with the stick, and there is no second way to move a hero. The state is `TapWalkComponent` on the hero. A finger leads the first one only; the hands of a [stage](stage.md#hands) put it on any of several.

- **The way** is `findWay` (`services/walk-way.ts`): the shortest in eight directions, with the whole width of the feet all along it (`isRoomFor`), so it cuts no corner. A step into water counts for three (`IN_WATER`): a hero who swims takes the bridge that is about as near, and swims where the way round is long. It looks 30 tiles to each side and no further, which is past any screen and the same work on every map. On the 256 × 256 map of the bench a tap takes about 0.1 ms, and one on a place nobody gets to 2 to 7 ms (GJS).
- **A door is entered only when it was tapped.** On the way elsewhere the hero goes round it. Every other plate is stepped on.
- **A place nobody gets to**: the hero goes as near as one gets, and the ring lies there. When they stand there already, a cross says no where the tap was.
- **Somebody behind a counter** is talked to [over it](#talking-over-a-counter): the hero goes in front of it, or beside them where that is nearer. Behind what is no counter they are as far away for a tap as for the button: the hero goes as near as one gets, and if a thing there has something to say or to do, the tap does that. A stone one can lift is no counter: the hero stops in front of it and leaves it where it is. Nothing is said through a wall.
- **A tap on somebody or something** (`services/tapped-thing.ts`: its tile, else its picture, since a head is over the tile above) goes beside it, turns to it and presses the action button once. Below it the hero stops at the lower edge of the tile (`services/way-to-talk.ts`), so that they do not reach over the face of somebody one tile high. Somebody who walks on is walked after. A person who has no words yet is no ground either: the hero goes beside them.
- **A tap on an enemy strikes once**, as soon as it is in reach. One tap is one blow, as with the button: a hero who only walked up would stand there and be hit, and one who fought on by themselves would leave nothing to play. An enemy is whoever has hit points and no words, so `core` knows nothing of fighting; without a weapon the button does nothing.
- **A tap on the word** that says what the button does is the button, wherever the word stands, and no way to the ground behind it. So is a tap on the tile in front while the hero can put down there [what they carry](game-systems.md#carrying-things), unless somebody stands there who has a word for it.
- **A tap on water with something over the head throws it in**, into a well as into a lake ([Into water](game-systems.md#thrown-into-water)). The hero stays where a throw already gets over the tapped tile, else goes to the nearest place where it does (`services/throw-stance.ts`), turns and presses the button. Too far out from any shore, they throw from the nearest one. They never go through water one swims in on the way: the thing would be put down before the first stroke. With free hands, and on a bridge, it is a way as ever.
- **It ends** with any input of the player's own, a hit, a text, menu or scene, a door, a loaded save, a pause and the next tap, which leads to the new place. Held up by somebody, the hero looks for another way, six times at most.
- **While something is open a tap belongs to that**, and for 350 ms after it: whoever reads fast taps once too often.
- **Somebody or something under the action button** is meant by a finger just on them, also a way out that has no picture of its own, as long as the button has nothing to do itself, that is while no word stands over it (`TouchControlSystem.press`). The attack button always strikes.
- **The mark** (`services/way-mark.ts`) breathes in two pictures, and is still with reduced motion. At a thing it lies around the feet.
- Never while editing: it needs a run.

Specs: `engine/tap-throws-in.spec.ts`, `engine/pointed-in-a-run.spec.ts` (also at 4 frames a second, and between random walls), `systems/touch-control.system.spec.ts`; `scripts/play-in-browser.mjs` goes to the first sign with taps on a phone and with clicks on a desktop.

### The look of the windows

`GameProjectData.ui.skin` (`types/data/ProjectUi.ts`) carries it as data. Everything a run writes on is drawn from it (the table below). `base` names a built-in skin (`BUILT_IN_SKINS`, `services/ui-skin.ts`: `plain`, `paper`, `wood`, `night`), `tint` recolours it, `image` is the project's own sheet in its place, `insets`, `edges` and `palette` refine it. `resolveUiSkin` turns any of that, or nothing, into a complete skin; it is the one place that knows the defaults, for the engine and the editor. `services/skin-sheet.ts` is the one place that knows where each piece and icon sits on the 144 × 40 sheet.

| Surface | Piece | Letters |
|---|---|---|
| text box, its arrow | `window`, icon `more` | `text` |
| speaker's name | `tab`, over the window's top border | `shadow` |
| question row | `window` | `text` |
| the selected row | `cursor`, with a square mark at the left | `shadow` |
| Skip | `window` | `text` |
| sound captions | `plate` | `text` |
| HUD slots | `plate`, the slot's icon; pips only their icons | `text` |
| touch buttons | `button`, held `button-down`, icons `attack`, `action` and `pause` | |
| menu | `window` | `text` |
| a row of it | `button`, under the cursor `cursor` with the square mark, held `button-down` | `text`, under the cursor `shadow` |
| a disabled row | none, under the cursor `cursor` with a hollow mark | `dim`, under the cursor `shadow` |
| the stick | `plate`, its knob `button` | |

- **Letters and borders sit on the same grid** of whole UI pixels, so a surface's size is a whole number of them too. Spec: `services/pixel-text.spec.ts`, in every built-in skin.
- **The selected row is told by a shape**, not by its colour alone: the mark is there in every skin.
- **The arrow under the text** shows when the page is written out and another one follows.
- **An open surface redraws when `sceneSkin` returns another object**, and draws nothing otherwise. Spec: `systems/skinned-text.spec.ts`.
- **The checkup warns about a project's own `palette`** when `text`, `dim` or `accent` has less than 4.5 to 1 against the window's centre (`services/skin-check.ts` in the maker, `textContrast` in the engine), measured on the picture the run draws, the project's own one included. "Use the default colours" drops `palette` through `__project/ui.set` and can be undone.
- **The Look page of the Game view** (`widgets/game/look-section.ts` in the maker) offers the built-in skins and eight tints under a preview that stays in view. `services/look-page.model.ts` says what is marked and what a tap changes. A tap changes that one thing and keeps the rest, also what the page does not offer: a tint of the project's own, an unknown `base` and a picture of its own are shown as such until another one is picked. Only a picked skin takes the place of an own picture, with the `insets`, `edges` and `palette` that were set for it. A tap also drops malformed values, which are drawn as their defaults anyway and would have the edit refused.
- **An own picture is brought in on the same page**, behind "More". "Save the template" writes the sheet that is drawn from now; under it the page shows what goes where, numbered, so there is no second file to explain the first. "Choose a picture" takes a PNG of exactly `SKIN_SHEET_SIZE`, decodes it and writes it anew (`services/skin-import.ts`) to `ui/skin-<hash of its bytes>.png`: two different pictures never meet at one path, here or on a peer. The skin then names it and loses its tint. Any other file is refused with the template offered again, and nothing in the project changes. Corner size (`insets`) and edges are shown only for an own picture. When its letters cannot be read (`lettersOn` in `services/skin-check.ts`, on every piece in the table above that carries letters), the page says so and offers the dark or the light set, whichever can be read, as `palette`. If neither can, it asks for a lighter or darker middle instead.
- **Below the skins stand the picture and the displays** (`widgets/game/look-screen.ts`, `services/look-screen.model.ts`). "Picture" is `ui.screen`, each size said in tiles of the project's own tile size. "Displays" is `ui.hud`: a row for each slot an enabled system declares, with a switch and its place out of `HUD_ANCHORS`. A slot of a system that is off has no row, and "back to the start" leaves its entry in the file. Each choice is one `__project/ui.set` with one Undo in the toast, and that Undo puts back only what the choice touched, so another person's change to another display stays.
- **The preview shows all of it at once** (`widgets/game/look-preview.ts`): somebody talking or the hero walking, on a phone or a computer, in the fixed picture with its border if there is one. It places slots with the engine's `placeHudSlots`, draws sample values and leaves out the on-screen controls. Its size does not depend on the resolution, or the rows would move away under the finger that picks one.
- **Bad skin data never closes a project.** An unknown `base` or an unusable value stays in the file, is reported at load and drawn with its default. A picture's size is known only once it is loaded: one that does not measure `SKIN_SHEET_SIZE`, or does not load, is reported then and the base picture stays.
- **The built-in pictures are text in the code** (`services/skin-art.ts`, CC0, licence in `assets/skins/`): rows of letters, one colour per letter, laid out like the sheet. They are painted into pixels in memory, so the maker, the Flatpak and a browser export have them without finding, fetching or decoding a file. The icons have one set of shapes for all skins, each skin its own colours for them. `done`, the tick, came later into a corner that was free: a project's own picture from before leaves it empty, so no text relies on it. A new skin is one drawing and one entry in `BUILT_IN_SKINS`, and `skin-picture.spec.ts` holds it to the contrast below.
- **A run never waits for a skin.** `setUiSkin` (`services/scene-skin.ts`) shows the base picture at once. A project's own picture takes its place when it has loaded, unless the skin changed in the meantime.
- **`text`, `dim` and `accent` are read on window, plate and button; `shadow` on `tab` and `cursor`**, the two pieces filled with the opposite colour. On the window's centre `text` has a contrast of at least 7 to 1, `dim` and `accent` at least 4.5 to 1, measured on the pixels.
- **A tint changes the colour of a pixel and keeps its luminance** (`tintSkin`). Contrast depends on luminance alone, so every tint of a readable skin is readable, pale or dark; a dark tint therefore does not darken a pale skin, that is what another `base` is for. It recolours the picture once, not per window. The icons keep their colours (a heart stays red), and so does a project's own picture.
- **A window is nine slices of a piece** (`services/window-raster.ts`), in whole UI pixels, `k` device pixels each. Corners keep their size, edges and centre repeat in whole sheet pixels or stretch. A window with no room for two corners shows the outer part of each. An icon asked for at its own size comes out as drawn.
- **What draws a surface takes a `DrawnSkin`, not a scene**: the skin with its picture. A system passes `sceneSkin(scene)`; the maker's Look page passes one it made itself and gets the very same pixels without an engine.
- **`skinWindow` keeps the drawn windows per `DrawnSkin`**, at most 24, and starts over when `k` is another one. `sceneSkin` returns a new object for every change, a picture that has just loaded included, so an open box compares that object to know that it has to redraw.
- **Edits ride `__project/ui.set`**, `{ section, value }`: one whole section, so two people editing different sections do not overwrite each other. `value: null` clears the section, and the last one cleared takes the `ui` key with it. A malformed value is refused. A section this build does not know is ignored on the wire and kept in the file.
- **`UI_SKIN_CHANGED`** carries the resolved skin and fires when that differs from the one before, during a run too: a look cannot break a run, and an author wants to see it change. `Engine.projectChanged()` compares and emits (`engine/skin-change.ts`).

## Open questions

- ~~**Save-state during Live Run**~~ — **decided as proposed.** What is built in a run stays, in the project and in its file; the run itself writes nothing there. See [Building alone in the same world](#building-alone-in-the-same-world).
- ~~**Reset semantics**~~ — **decided as proposed.** Stop holds; `win.restart` (↺ in the phone run's context pill) and `win.play-from-start` (the Full-view Play menu) both call `Engine.restart()`, so a run starts identically every time — the cost being that a door the child just unlocked is locked again. Every start is on the spawn point, also after a door: the tile a door led to is used once.
- **Pause on leaving the game in a Live Run** — a Test run goes on (see [Pause](#pause)). A Live Run, where the inspector is used while the hero walks, may want the opposite: "I'm typing in the inspector while my player runs into spikes". Decide when it has an entry point; `Engine.pauseRun` is there.
- **WebView host integration** — what's the cheapest way to serve a project to a `WebKit.WebView` for Full Run? `data:` URL is bounded by URL-length limits; an in-process Soup server is the cleanest but adds a network hop. Decide when Phase 4 lands.
