# Collaboration & Multiplayer — Op-Log with Host-Sequencer

> Status: tracked in the [phase plan](#phase-plan) — the single source of truth for what's landed vs planned. See also [`ai-collaborator.md`](ai-collaborator.md).

Several people edit one project at the same time, and several will play one run. Both share the way devices find each other, the line between them and the rule that **one device leads**. What crosses that line differs:

- **Editing** sends **operations** in the order the host gives them. That is most of this document.
- **A run** sends the **state** of what moves, the save record and events. The leading device works everything out; see [A run on several devices](#a-run-on-several-devices).

## Why two ways

An edit is a thing somebody did: it has an author, can be undone, and none may get lost. Operations fit that, and the log of them is the undo log at the same time. We chose them over CRDTs (yjs, Loro), which would also merge what was edited without a line, for one vocabulary that serves edits, undo and peers.

This document once wanted the same for a run: a step of the hero as an ordered operation. That was dropped before it was built. A run changes its places sixty times a second, nobody undoes a step, and only the newest place counts; an ordered channel would hold up every later step for one message that got lost. Working the run out on each device from the same input is no way out either, since two devices do not count their frames alike.

Whoever edits or plays alone engages none of this. Only when somebody else comes in is there a line.

## What both share

Built once, used twice.

### 1. ECS data shapes are the wire format

Per the workspace-wide ECS rule (`AGENTS.md` § "Engine patterns — ECS"), components are pure data — serialisable, no methods that mutate state. That means a component is **already** wire-friendly.

Operations don't carry components directly; they carry **change descriptions** that systems apply to components on receipt. But the components themselves are inherently transferable.

### 2. Stable identifiers, never runtime entity IDs

Excalibur's `Entity.id` is a runtime-assigned integer that resets per scene load. Useless for cross-peer references — peer A's entity #4 is peer B's entity #17.

Stable identifiers exist on every persistent thing: `ObjectPlacement.id` (carried at runtime by `PlacementIdComponent`), `LayerData.id`, `EntityDefinition.id`, `MapData.id`, `GameProjectData.playerActorId` (a per-peer player id is future work with multiplayer). **All operation payloads reference these exclusively** — wire keys are always stable IDs.

A workspace-wide rule, formalised in `AGENTS.md`: **no code path uses Excalibur runtime IDs as a persistent or wire key.**

**Events of a run follow it too.** Whatever a system that only shows may hear names bodies by a `BodyName` (`types/body-name.ts`): `{ playerId }` for a hero, `{ placementId }` for a thing, with `homeMapId` for a friend who comes along, because ids of placements are unique on their map only. `services/body-name.ts` gives a body its name (`bodyName`) and finds it again (`bodyOf`). That is `DAMAGE_DEALT`, `ENTITY_DEFEATED` and `NPC_TILE_CHANGED`; `ATTACK_SWUNG`, `EXPERIENCE_GAINED` and `LEVEL_UP` are always about a hero and carry the `playerId`.

These keep the engine's id, because only systems that lead a run act on them, and never send them: `TRIGGER_FIRED` and `LIST_HALTED` (also about what is left of somebody defeated, which has no name of its own), `MOVE_ROUTE_FINISHED` (answers the one call that started the route), `FRIEND_JOIN_REQUESTED` and `FRIEND_LEAVE_REQUESTED` (what they do is in the save record).

### 3. WebRTC data channels for transport

Both flows run over WebRTC data channels, except for [whoever comes in with a browser](#coming-in-with-a-browser), who has one WebSocket to the app that gave them the page:

- P2P, no central server (matches the "no server" requirement)
- Browser-native, GJS-supported via `@gjsify/webrtc`
- A sure channel, in order: edits, and in a run the save record and the events
- A fast channel that may lose a message: presence and cursors, and in a run the state of what moves

Initial signalling: see [§ 6 Discovery + signalling](#6-discovery--signalling) below — LAN sessions discover peers via Avahi mDNS (zero infra), cross-network sessions broker SDP via a workspace-owned `apps/signalling-server/` (GJS-runnable via gjsify, also a dogfood test of `@gjsify/{ws,http}`).

### 4. Awareness layer (presence, cursors)

Both flows need "who's here, what are they doing":

- Editor: "Bob is editing dungeon, cursor at (12, 7), selected the apple-tree library entry"
- Game: "Alice's player is at (5, 3), facing right, alive"

Awareness is **separate** from the op-log. It rides over an unreliable channel because losing an awareness update is fine (the next one supersedes it). The same minimal protocol covers both flows; the payload shape is per-flow.

Presence carries a **place** as well as a cursor: `AwarenessPeerInfo.place` is `{ view, id? }`, set through `AwarenessManager.setLocalPlace` and preserved across a `setLocalInfo` that does not mention one. It sits on the *info* frame rather than on `AwarenessCursor` deliberately — a place changes when someone navigates, not when they move the mouse, and hanging it off the cursor would have made "which map is Bob in" unanswerable until Bob jiggled his pointer. Both halves are **opaque strings to the engine**: the maker fills `view` from its own navigation vocabulary and `id` with a scene or library-item id, so `packages/engine` never learns the app's view model. It is what the maker's peer dots (redesign step 8.2) and Follow-between-maps read.

The cursor is not only for maps. On the [drawing page](drawing-page.md#friends-at-one-picture) it goes out with `picture:<sheet>/<tile>` in the place of the map's id and a pixel of that tile, `-1, -1` for somebody who is there without a pen on the picture (`friends-at-picture.ts`). On a step of a picture that moves it is `picture:<sheet>/<tile>#<step>`, for the pen and for the growing stroke, so a stroke on step 2 is never seen on the picture itself. An older app knows no such map and draws nothing, so no version was raised. It is said again every two seconds while the page is open: a frame may be lost, and somebody may have come since. Who was silent for six and a half is gone.

**A stroke while the hand is down** is a word of its own there, `stroke` (`AwarenessStroke`, `stroke-frames.ts`): `{ id, seq, state, tiles: [{ place, pixels }] }`, with the pixels as in `spriteset.pixels`. Every 100 ms the new pixels (`more`), once a second all of them (`whole`), which mends what was lost and serves whoever came since, and three times that the hand went up (`done`, `gone`). `id` and `seq` keep out what comes late. It is told only while somebody is at the picture, and never more than 2000 letters at once: 1 to 3 KB a second for a pencil, 20 at most. Nothing of it is kept, by the host neither. An app that does not know the word drops it and sees the stroke when it is done, so no version was raised.

A place can say `playing`. For that time the friend has no dot and no frames on the map of the others, and they have none in the game of the friend, their disc on the roster chip has a play mark, and Follow does not go where they tap. A run is one's own and not shared: where the hero stands in it is not where the friend builds, and a dot that follows it would look like playing together, which is phases 4 to 7.

#### Project-op channel — project-level edits (no scene)

There's a **third** category of mutation that's neither a scene `Command` nor ephemeral awareness: **project-level data** — the cast (characters in `entityLibrary`) and sprite-sets (tilesets + appearances). These are edited on the Library's Characters + Graphics pages, where there is *no live scene/engine* (the engine only exists inside the scene editor), so a `Command` (which mutates a `Scene`) can't represent them.

They ride a dedicated **project-op** channel (`packages/engine/src/sync/project-operations.ts`, which says at its top where a new kind is entered; the ops themselves are in `project-ops/` beside it, by concern), reusing the reliable op channel like the `__session/*` snapshot protocol does. Kinds are `__project/*` (`entity.upsert`, `entity.remove`, `player.set`, `more-heroes.set`, `meta.update`, `credits.set`, `sounds.set`, `languages.set`, `ui.set`, `ui.skin-picture.chunk`, `file.wanted`, `file.part`, `flag.upsert`, `flag.remove`, `item.upsert`, `item.remove`, `task.upsert`, `task.remove`, `task.order`, `map.editor-data`, `title.set`, `spriteset.add.chunk`, `spriteset.update`, `spriteset.remove`, `spriteset.pixels`); `isProjectOp` filters them out of both the command registry (`SessionController` skips them) and the snapshot path. An edit of a thing, item, routine, task or flag carries the record as it is now and as it was `before`, and the receiver takes over only what differs between the two (see [two people, one record](#two-people-edit-one-record)); the other kinds replace their whole value. The single-player invariant is structural via `player.set` → `applyPlayerSet` writing `playerActorId`. Deletes (`entity.remove`, `spriteset.remove`) carry just the id. Unlike commands, project-ops do **not** land on the undo stack.

Plumbing is maker-side: `CollabSession.sendProjectOp` (stamps peer id + seq, sends on the always-present op channel — works without an attached engine) and `CollabSession.onProjectOpReceived` → `ProjectStore.applyRemoteProjectOp` (mutates the peer's `GameProjectData`, persists, and emits a typed change event so every lens — Characters, Things, Graphics, Game — re-hydrates). The `ProjectStore` (`apps/maker-gjs/src/services/project-store.ts`) is the **single owner** of every project-level write (the edits of one sheet are `SheetEdits` in `sheet-edits.ts` beside it, reached as `ProjectStore.sheets`, and drawing on its pictures is `PictureEdits` in `picture-edits.ts`, reached as `ProjectStore.pictures`; the maps, with their names, their music and mood and the start map, are `GameMaps` in `game-maps.ts`, reached as `ProjectStore.maps`; what friends give each other of the files is `SharedFiles` in `shared-files.ts`; what goes out and comes in on the line of each friend is counted by `SessionLines` in `session-lines.ts`): each local mutation flows mutate → persist → broadcast → notify through it, so "persisted but not broadcast" is structurally impossible; `CastController` / `ObjectsController` are thin lenses over it.

**Project metadata** (name / author / version / description / `defaultTileSize`) edited on the Game page rides `__project/meta.update`: the whole `name` + `properties` bag and both as they were `before`, of which the receiver takes over what differs (§ Two people edit one record; `defaultTileSize` makes this non-cosmetic). Sent by `GameController.setProjectField` → `ProjectStore.renameProject` / `editProjectProperties`; the receiving `ProjectStore.applyRemoteProjectOp` applies via the engine's `applyProjectMetaUpdate`, persists `game-project.json`, and re-hydrates the Game page via the store's `project-meta-changed` event.

**Per-map editor data** (today: the atlas card position `editorData.atlasX/atlasY`) rides `__project/map.editor-data` — atlas drags happen in the atlas view with **no live scene**, so a `Command` can't represent them. The op is keyed by the map's stable `MapData.id` and carries a *partial* `MapEditorData` patch, shallow-merged on apply (`applyMapEditorData`) so future editor-data keys reuse the same kind. Sent from the maker's atlas-drag persist path; on the receiving side `ProjectStore.applyRemoteProjectOp` patches the in-memory `MapData` and hands the map id to the host via the store's `map-editor-data-changed` event — the window (the owner of map-file IO) persists the map file and repositions the atlas card live. Two people who make a map in the same moment take the same free place, so the host lays the one that comes in beside the others (`onFreeSpot`). Its maker gets the new place as an edit, the others get the map with it: they do not know the map yet, and would pass an edit of it over.

**A map's music and mood** ride `__project/map.music.set` and `__project/map.mood.set`: both can be chosen for a map that is not open, so neither can be a `Command`. The value is replaced whole, `null` takes it away. A mood only a newer build knows is kept, as it is in a file. (Those of a *zone* are part of `zone.edit`.)

**Any op may be bigger than a frame.** A copied piece of a map or a big fill is one op of several hundred KiB, and a frame above 64 KiB is lost without a word. `PeerSession` cuts such an op into `__part` frames and puts it together again on the other side, so everybody above it sees one op, in its place in the order. The in-memory channel of the specs drops too long frames as the real one does. The chunked kinds below are older than that and keep their own envelopes.

**Sprite-set import** carries image bytes, so it can't be one op (a single SCTP send >64 KiB is silently dropped). It rides a chunked `__project/spriteset.add.chunk` transfer (`chunkSpriteSetAdd` → `SpriteSetAddReassembler`, same 16 KiB chunking as the snapshot path), surfaced via `CollabSession.sendSpriteSetAdd` / `onSpriteSetAddReceived` → `ComingSheets.receive` (writes the PNG + descriptor into the peer's `spritesets/`, registers the set under the *same id* so referencing characters resolve). Because the import broadcasts before the character that uses it (reliable + ordered channel), the peer has the set registered by the time the character upsert lands — no empty-preview window. **Sprite-set delete** is the inverse: a tiny `__project/spriteset.remove` (id only) via `sendProjectOp`; `applyRemoteProjectOp` drops the reference, deletes the local `<id>.png` + `<id>.json`, and emits `sprite-sets-changed` so every page that surfaces sprite-sets re-hydrates — Library › Characters (character previews) and Library › Graphics (tileset + appearance galleries). **Sprite-set descriptor edits** (rename, animation add/edit/delete) broadcast as one `__project/spriteset.update` op with the descriptor as it is and as it was `before`; the receiver takes over what differs (§ Two people edit one record). A long one goes in parts, like every op (`PeerSession`). **Per-tile property edits** (the collision preset — `solid` + `colliders[]` — and the surface on `SpriteData.tileProperties`) ride the same descriptor channel: `TilesController` delegates to `SheetEdits.setTileCollision`/`setTileSurface`, which persist + broadcast the update; receivers refresh live collision via `Engine.refreshTileSolidsForSpriteSet`. A **Wall-brush stroke** is the batched form of the same write — `setTileCollisions(spriteSetId, spriteIds, preset)` mutates every tile the pointer crossed inside ONE commit, so a stroke across a 1024-tile set costs one persist and one op instead of one per tile. The project store owns the sprite-set CRUD + broadcast for every surface; the Graphics page routes its tileset create/delete to the store and its appearance/animation edits through the cast controller's public methods (which write via the store).

**A project's own window picture** rides `__project/ui.skin-picture.chunk` (`chunkSkinPicture`, `CollabSession.sendSkinPicture` → `ProjectStore.applyRemoteSkinPicture`) and goes ahead of the `__project/ui.set` that names it. `ProjectStore.setUi` sends it whenever the skin starts to name another picture, also when an Undo brings one back: somebody who joined in between never got that file. A late joiner gets the present picture in the snapshot (`ProjectSnapshot.skinPicture`), without a path of its own: it belongs where `project.ui.skin` says. Both ways the receiver takes only a complete PNG of the sheet's size and at most 256 KiB (`services/skin-file.ts` in the engine), only at a `.png` path inside the project, and never over another file. A picture that is refused does not stop the join or the edit, the windows are drawn from the base picture.

**The other files a game names** (its own sounds, the title picture, the licence texts of sounds and sheets) are not in the copy a guest gets. Whoever has a game that names a file and lacks the file asks for it with `__project/file.wanted { path, from }`, one file after the other, and gets the next 16 parts of 12 KiB as `__project/file.part { path, from, size, base64 }`; no `base64` means that the file cannot be had. `FileExchange` in the maker does both sides. A guest asks when the copy is open, and either side when a `sounds.set` or a sheet of the other one names something new. That one way covers joining, a sound added, replaced or brought back by Undo, and joining again.

- *Why not in the copy:* it is all or nothing. Measured on one machine, 5 MB of sounds made it 0.5 s longer and stopped the host's window for 70 ms, 40 MB for 530 ms. On a slow line some megabytes of music would have made joining fail. So the game opens first, and one without files of its own joins as before.
- *Why asked for and not sent:* an edit waits behind at most one answer (about 200 KB).
- An imported sound is stored under a name made of what is in it (`sounds/<id>-<mark>.ogg`). Two people who both add a `dog.ogg` never mean different sounds by one path, and nothing has to be overwritten.
- A sound taken out keeps its file, for Undo, until the game is next opened alone (`game-systems.md` § Sounds of one's own).
- One side deletes a sound while the other chooses it: whoever still plays it puts it back for both and says so (`ProjectStore._keepPlayedSounds`), as with a sheet.

**Sprite-set removal** is decided by use, not by who was first. Only a sheet nothing draws with can be deleted, but the other person may have painted with it, or given it to somebody, before `spriteset.remove` arrives. Then their side keeps it and sends it back (the chunked add, then `map.spritesets.set` for every map that lists it), so both have it again and every cell its picture. Both people are told. If nobody uses it, both take it out of the project and off the maps that list it, without another op.

**A delete that crosses the sheet coming back** does nothing: whoever deleted it had not heard that it is here again, and it is already on its way to them. Each line counts the whole sheets sent and got, and `spriteset.remove` says how many its sender had (`sheetsSeen`, `services/crossed-sheets.ts`). That is a count of its own beside `seen`, because an older app counts no sheets there: its delete would always look crossed. It says no `sheetsSeen`, and its delete counts as before. `a-sheet-that-comes-back.gjs.spec.ts` plays every order of the deeds and messages.

**When a deleted sheet comes back**, by Undo or because the friend draws with it, the add says so (`isBack`), and everybody puts it back on the maps it was on. Each side remembers those itself (`DeletedSheets`, `deleted-sheets.ts`), and the maps that would have got it while it was gone: a copy that was under way, a map the friend put it on, a map that was deleted and came back. So it does not matter who had heard of what. The sheet itself is remembered too, and edits that were on their way still go into it (`DeletedSheets.edit`); what comes back is the one each side has, not the one that was sent. So a new name, a wall or a new picture that crossed the delete is there for both, and a host passes on its own version for a guest who never had it. "Bring back" from the list of deleted things takes the remembered one too, and what crossed goes into the one that is kept for 30 days, with the date it had (`DeletedParts.amend`): so it is right after the game was opened again. A new sheet with the same id, such as a pack added again, goes on no map by itself. An older app does not say `isBack`; then only the maps the deleter knew get it, as before.

**Sprite-set descriptor update** — a rename, an animation edit, or a tile-property change (`sprites[].solid` + `sprites[].colliders[]` / `tileProperties.surface`) — rides `__project/spriteset.update`. It carries the **descriptor, and the one `before`; of the image only pictures that are new on the sheet** (next paragraph); `ProjectStore.applyRemoteProjectOp` merges it via the engine's `applySpriteSetUpdate` (only what differs is changed, brushes and animations are matched by id, and the local `image` reference is pinned so a peer can't repoint our PNG), persists, refreshes the galleries (`sprite-sets-changed`), and — when a scene is open — refreshes live tile collision via the store's `tile-properties-changed` event → `Engine.refreshTileSolidsForSpriteSet` so a peer's collision edit applies to the open map immediately — including the custom collider geometry, since the refresh re-folds `colliders[]` and re-applies the shapes, not just the boolean. On the send side every descriptor mutation flows through `ProjectStore` (`renameSpriteSet`, `mutateSpriteSetData` for animations, `setTileCollision` / `setTileCollisions` / `setTileSurface`, `setTerrain` with a brush's walk switch and surface — the Graphics page's collision pictograms, Wall brush and Surface switch delegate here via `TilesController`), one write+broadcast path per descriptor. The op names the sheet by the id the **project** calls it, never by the id inside the sheet's own file: the two may differ (a game may call `water.json` something else), and the other side looks it up in the project.

**New pictures on a sheet** (`SheetEdits.addPictures`) ride the same op as `pictures: [{ id, imageBase64 }]`, each a PNG of one cell. Never the whole sheet: two people can add a picture to one figure in the same moment, and the later file would wipe out the earlier picture. So the numbers cannot meet, the host takes even and the guests odd ones, each guest its own (`freePictureIds`); alone one gets the next. `applySpriteSetUpdate` keeps the sprites of both by id, and the cell as wide as the widest needs. The receiver lays its own file out anew from the grid it had to the grid it has now and puts the pictures in (`relaidSheet`); the order makes no difference, so both files end up the same. A picture that cannot be read is told (`files-left-out`) and leaves its cell empty; a grid without a size, or one larger than a picture may be, is never drawn. An app without this field takes the descriptor and shows empty cells until it joins again.

**Drawing on a picture that is there** (`PictureEdits`) rides `__project/spriteset.pixels`. One stroke is one op with the pixels it changed, `{ spriteSetId, spriteId, edit, turn, pixels }`; its undo and redo are `{ spriteSetId, spriteId, edit, isOn }`. Never the whole picture: two people can draw on one in the same moment, and both keep their pixels.

- *Which colour a pixel has* is worked out by each side alone (`PixelHistory` in `packages/drawing`): the highest edit that is not undone, else what was there first. `turn` is one more than the highest its maker had seen in this picture, and for the same turn the name of the edit decides. So everybody has the same picture whatever came first, and no edit has to be counted or confirmed by the host.
- *Two on the same pixel:* who had seen the other one's stroke wins, as one expects. In the very same moment one of the two wins, the same one for everybody, and when that one is undone the other one's pixel shows.
- *An undo takes back one's own edits only*, and leaves alone what a friend drew over them.
- *How far back:* 200 edits for each person and picture, as long as the game is open. Older ones stay for good. All sides settle the same ones, because the edits of one person come in the order they were made. Nothing of this is in a file: when the game is opened again, the picture is what it is.
- *A picture of several tiles* has an op for each tile a stroke touched, all with one `edit` and one `turn`, the highest any of these tiles asks for. So a stroke is above another one in all of its tiles or in none. They are sent together, but they are several messages: a friend may see one tile a moment before the next.
- *A new picture of several tiles* goes to a sheet of whoever drew it, `own-pieces` or `own-pieces-seat-<n>` (`own-pieces.ts`): its tiles need places side by side, which even and odd numbers cannot give. A ground of one's own goes the same way to `own-grounds` (`own-grounds.ts`).
- *A stroke on the tile of a ground* is one edit in all its pieces whose edge follows, as in a picture of several tiles. Each side works its own out before it is sent, so a friend with an app that knows nothing of it sees the same.
- *Size:* pixels go by colour in runs (`packedChange`), `[[colour, row, first, last, …]]`. A dot has about 150 bytes with everything around it, a filled picture of 64x64 less than 1 KiB.
- *Columns count from the middle of the picture*, because a friend's wider picture can make all cells wider in the same moment (`grownSheet`), by as much on both sides.
- *Somebody who joins* gets the files and beside them who drew what (`ProjectSnapshot.drawn`): an undo to come has to know it. It is read after the files, and the guest draws what it says into them, so a stroke from between the two is not missed. A sheet that comes back after a delete brings it along, too (`SpriteSetAddPayload.drawn`).
- *A deleted sheet* takes strokes that were on their way, like every other edit of it.
- *A step of a picture that moves* is drawn on in the same way: the op names the `step`, `spriteId` is the first tile of the picture, columns count from its middle as well, and a pixel can be `picture`: as the picture is there. Each step has a history of its own (`StepEdits`). These strokes are in the file of the sheet and not in its picture, so they are counted like the values beside the record (`isCounted`), or the comparison of both games would find a difference while one is on its way. One that arrives for a step that is gone is kept with it, and whoever drew it is told (`strokesUnder`, notice `step-gone`).
- *Which steps there are*, their order and times, and a ready-made way go as `__project/spriteset.moves`, `{ spriteSetId, moves, before }`, both by the number of the tile: a whole ground is one op, and each tile in it is merged by itself. Two lists of steps are merged by the id of each step. What is drawn in a step that is there already is never taken from such an edit (`StepEdits.settled`).
- *An older app* would pass the op over: a guest would see the old picture until it joins again, and at an older host the strokes of a guest would be gone when that guest comes back. So [the two do not build together](#two-versions-of-the-app) (`PROJECT_SNAPSHOT_VERSION` 13).
- *Whoever draws from the sheet* hears `picture-changed`, not `sprite-sets-changed`: an open map follows every stroke (`Engine.pictureChanged`), lists and brushes when it is calm (`whenCalm`), and nobody loses what is in their hand.

### 5. Input-source abstraction makes several players on one screen and on several devices identical

Up to four people play together. First on one screen, then on several devices, where the host leads; a split screen comes after that, if at all.

**Shipped: nobody asks for "the" hero.** No rule assumes that there is one. `PlayerComponent.playerId` says who plays a hero, with the key their half of the save record has ([`save-record.md`](save-record.md#the-player-id)). `services/heroes.ts` is the only place that looks heroes up, and whoever calls it says which is meant:

| Asked for | By |
|---|---|
| the hero of a player: `heroOf(scene, playerId)` | what follows from something a player did: a bag, a potion, a trigger, water, who is turned to, the friends they asked |
| the hero of the first player at this device: `heroOf(scene, localPlayerId)` | the screen and the devices: HUD, music, mood, taps, the swing, and the end of a run |
| the nearest: `nearestHero(heroes, place)` | who an enemy goes for; who earns experience when nobody struck the last blow |
| all: `heroesIn(scene)` | who is in the way, who can be touched, who is not struck by a hero, what a save holds, who gets a mark over the head |

`PLAYER_TILE_CHANGED`, `PLAYER_ARRIVED`, `PLAYER_FACING_CHANGED` and `PLAYER_ACTION_PRESSED` carry the `playerId`, and so do `WALKED_ONTO_TILE` and `ENTITY_DEFEATED` (whose hero struck last). `two-heroes-in-a-run.spec.ts` plays a scene with two.

**Shipped: a hero has their own state.** Whatever is true of one hero is on that hero, so a second one starts with nothing of the first:

| On the hero | What |
|---|---|
| `InputSourceComponent` | what their player asks of them: way, action, attack |
| `PlayerActorComponent` | the last tile and facing, the edge of the action button, what they are held against, the measure of their feet |
| `HeroFightComponent` | the edge of the attack button, the pause between two swings, how long nobody hurts them |
| `TapWalkComponent` | the way a tap sends them |

`PlayerSystem` drives every hero there is. What they are made of (`services/build-hero.ts`), where a run begins (`services/hero-start.ts`) and what the camera does about them (`services/hero-camera.ts`) are modules of their own. It brings the hero of the first player at this device, `SeatedHeroesSystem` one for every other seat, and the camera shows all of these in [one picture](runtime-modes.md#one-picture-for-a-group).

On the session stays what belongs to the scene or to the device:

- a text box, a question, a menu, the control lock and the pause, and with them `MenuIntentComponent`: what is pressed for these, also while a lock silences the steering;
- `CombatSessionComponent.nowMs`: one clock for all;
- `PlayerSessionComponent` and `StatsSessionComponent`: whether the scene was in a run a tick ago, and who has the camera;
- `TouchInputComponent`: what the thumbs do on this screen; the first seat's;
- `MutedInputComponent`: keys and buttons that were down when a pause began. The buttons are kept for each gamepad, for a seat may change its pad;
- `LearnedComponent`: which players need a hint on this screen no more.

**Shipped (a source for each player at one device):** `InputSourceComponent` is a player's *intent vector*: pure data (`moveX`/`moveY` normalised, `actionHeld`, `attackHeld`). `InputSystem` (`systems/input.system.ts`, the single device-facing system) reads the keyboard, the gamepads and the screen each tick and writes the wish of each hero. `Engine.setSeats` says who plays with what (`utils/seats.ts`): the whole keyboard or one half, one certain gamepad, the screen. With one player all devices play the one hero, and a hero without a seat is asked for nothing; outside runtime mode that goes for all. How people come and go, keys, gamepads and whom the menus hear are in [`runtime-modes.md`](runtime-modes.md#several-players-at-one-device). `PlayerSystem` and `MeleeAttackSystem` read the component and never touch a device. That satisfies transport-ready rule 3: any other writer (a peer's input frames, a replay, an AI driver) drives a hero by writing the component on that hero, right after `InputSystem`, as `TapWalkSystem` does.

**Shipped (a hero for each player at one device):** whoever has a seat has a hero. Where they stand, how they come and go, doors and defeat are in [`runtime-modes.md`](runtime-modes.md#a-hero-for-everybody), what is saved of them in [`save-record.md`](save-record.md#the-player-id). Heroes walk through each other and cannot hurt each other.

**Two devices, one `player-2` each.** The ids of the players beside the first are made in one place, `newPlayerId` in `utils/players.ts`, and are the same on every device on purpose. Where several devices play one game, the ids of the leader count: it gives a guest the next free one, and nothing a guest had at home comes along.

**Shipped (a hero over a line):** a seat of the kind `line` ([Whoever plays along](#whoever-plays-along)). No device here steers it; `LineHandsSystem` writes the wish on the hero after `InputSystem`. Players a machine plays are planned:

```ts
type SeatSource =
  | { kind: 'keyboard'; part: 'whole' | 'left' | 'right' }
  | { kind: 'gamepad'; place: number; name?: string; isMissing?: boolean }
  | { kind: 'touch' }                             // the first seat has it beside its own source
  | { kind: 'line'; isAway?: boolean }            // somebody at another device; away = not heard of for a while
  | { kind: 'ai'; agentId: string }               // planned: bot players (later)
```

**A second gamepad and somebody at another device look identical to the rest of the engine** — they both end up as the same intent vector each tick.

### 6. Discovery + signalling

Two-layer service discovery, shared verbatim between editor sessions and (future) multiplayer game lobbies. Same code path, different `kind` tag.

**Layer A — LAN auto-discovery via Avahi (mDNS).** Hosts publish `_pixelrpg._tcp.local` on the local subnet through the Avahi daemon, spoken to over the system bus (`org.freedesktop.Avahi`: `system-avahi.ts`, `lan-discovery.ts`). It is the same way for the app from a checkout and for the Flatpak, which has no command line tools of the host and may talk to this one bus name. Without a daemon nothing is listed or announced, nobody waits for an answer, and joining by code goes on to the relay. The Welcome view browses the same service type and renders any found sessions inline ("Bob's Project · pair-editing · 2/4 peers"). Click → joiner connects directly to the host's local WebRTC offer endpoint with no public relay involved.

The TXT-record schema is the contract:

| Key | Type | Meaning |
|---|---|---|
| `version` | `1` | Protocol revision. Bumped breaking. |
| `kind` | `edit` \| `play` | What this session is — pair-editing or multiplayer game. UI filters by kind. |
| `room` | `<random-8-char>` | Stable room identifier. Same value the cross-internet `pixelrpg://join/<room>` URL carries. |
| `host` | `<display-name>` | Human-readable host name (machine username by default; editable per session). |
| `project` | `<project-name>` | Display label for the project being edited / played. |
| `peers` | `<n>/<max>` | Current vs allowed peer count. |
| `started` | `<unix-ts>` | When the session opened. |

**The announcement ends with the app.** It belongs to the app's connection to the system bus. When the app quits, is killed or crashes, that connection closes and the daemon takes the announcement back. If the daemon restarts, the app announces again.

**A hidden game** ("Visible to devices nearby" off) is announced all the same, so that its code works, but with `version`, `kind` and `find` only, under a service name made from `find`. `find` is four letters of a hash of the room id: a browser that knows the code recognises it, everybody else learns neither code, game nor person, and it is in no list.

**The host asks for the code.** A guest on the LAN connects to `ws://host:port/<pass>`, a hash of the room id (`roomPass`), and is turned away with close code 1008 without it. For a listed game the code is in the TXT record, so everybody on the network may come in; for a hidden one only who was told. This keeps strangers out, not an attacker who listens in on the network: the line is not encrypted and the code is short.

The switch works while a game is shared (`HostingHandle.setVisible`). So does a rename, by either person: the name is read from the open project whenever the game is announced, and a visible game is announced again under the new one (`HostingHandle.renamed`). A hidden one says nothing new. Somebody who types a code asks the network for up to 4 s (`SessionService.findNearby`), so it also works where no list is on screen. Code: `session-advertisement.ts`.

A future `gameMode=coop|versus|...` field can extend the `kind=play` variant without touching the editor flow.

**Layer B — Cross-network signalling.** When the joiner clicks a `pixelrpg://join/<room>` URL from outside the LAN, both peers connect to a small WebSocket relay (`apps/signalling-server/`, GJS-runnable via gjsify) keyed by `<room>`. The relay only forwards opaque SDP / ICE-candidate messages between the two peers — once they have each other's offer + answer, they direct-connect via WebRTC and the relay drops to idle. The relay never sees session content (end-to-end via the WebRTC DTLS layer).

The contract, the codes the relay hangs up with, its limits and what is missing before it can stand on the internet are in [its README](../../apps/signalling-server/README.md). No public one runs; `DEFAULT_RELAY_URL` is a placeholder. The maker hosts on the local network only and does not open a room at the relay yet.

**A room has one host and several guests, and each guest has a seat for as long as it plays.** The host has one connection to the relay. The relay says who came and who left, and each message there has the number of the guest it is from or for (`sync/relay-protocol.ts`). On the host each of them becomes a signalling line of its own, as the server on the local network makes one, so `PeerSession` is the same on both ways. The host makes its offer when the relay says that somebody came. A guest speaks to the host only and hears of no other.

The seat at the relay is not freed when the two are connected. Its end is how a device that vanished is noticed within three seconds, and guests who come at the same moment would find the room taken for a while. The host says every two minutes that the room is in use, or the relay would clear it away after five quiet ones. A room with nobody in it is cleared, and the host opens it anew under the same code (`openRelayRoom`).

**One line for the app and the browser.** `@pixelrpg/engine/line` is what both can use: `hostDevices` opens a room, `joinDevice` goes into one, and both give a `DeviceLine` with a sure and a fast channel, a goodbye, and a word when the other one is gone. It knows nothing of what is said on it, and nothing in an app opens one yet. It does not reach Excalibur (28 KB instead of 600), so the browser game has it as a file of its own, `dist/line.js`, loaded with `import()` only when wanted. A game that is just played opens no connection; `page-assets.spec.ts` and the play in the browsers hold that. A device that cannot open a line says `unsupported` before anybody is asked (`sync/line-support.ts`): a browser without WebRTC, such as Fedora's WebKitGTK, or GJS where GStreamer lacks its `webrtc` or `nice` plugin. The second shows only when a connection is made, so one is made and thrown away (half a millisecond). Building together asks the same (`SessionBackend.checkSupport`), and the maker names what is missing. The Flatpak runtime has both; a package names them in `gjsify.ship.depends`; a tarball cannot, so whoever unpacks it needs them on their system.

**Who comes in is decided by the host, at the guest's first word** (`GuestSeats`). `hostDevices` takes up to six guests, one when nothing is said. The guest says hello, and the host answers with a ticket or with `full`. This happens in one place and in one moment, so it does not matter how many come at once. That is why the relay has eight seats: one too many has to get as far as the host to hear why.

- The ticket is 128 random bits. A guest who lost the line gives it to `joinDevice` and gets the same seat, also when the host has not noticed yet that they were gone; the line of before is closed then. A name or a device proves nothing and is not asked for.
- The seat of somebody who got lost is kept for three minutes (`RETURN_MS`), so long a child needs to start an app again and find the row, unless the host waits no longer (`DeviceRoom.giveUp`) or somebody else wants to come in and no other is free: whoever is there goes first. A pair whose guest loads the page again without the ticket therefore gets together again.
- After a goodbye the seat is free at once and the ticket worth nothing. The same goes for one who sent too much.
- With a wrong ticket one is somebody new.
- The line does not come back by itself: whoever uses it keeps the ticket and joins again. With `onlyBack` nobody at the host is asked when it is too late for that (`too-late`), so an app may try on its own. `DeviceLine.drop` ends a line without a goodbye, or the seat would be gone with it.

**The door can be another one than the relay.** `hostDevices` and `joinDevice` take a `door` (`sync/doors.ts`): `OpenDoor` lets guests come, `DoorTo` is the way to it. Without one it is the relay. In a home network it is the server the maker has for building together (`home-door.ts`), announced with `kind=play`, so two apps play together without a relay. A browser can take no call, so it cannot be the host there.

**The person at the host says who comes in** (`onKnock`, `sync/door-questions.ts`). A code can be overheard and a listed game says its own, so being at the door is no right to come in.

- Until the Yes a guest says its version, its name and a ticket if it has one. It is told only that somebody is asked. The name of the host comes with the Yes, and so does everything about the game.
- The name was written by a stranger: it is shown as one line of at most 24 letters, without control characters or signs that turn the words around it (`plainName`).
- One question at a time, three more wait. No answer within a minute closes it as well, but the guest hears that nobody answered (`not-answered`) and not that somebody said No (`turned-away`).
- After three times No to a device nobody is asked about it again until the door closes, nor after ten questions that led to nothing. A device is known by its address in the network, which somebody who means it can change. Over the relay there is no address, so nothing is counted.
- Nobody is asked about one who comes back with a ticket, and none when no seat is free.
- At most eight devices are on their way in at the same time, three of them from one address: each has a connection that costs memory.
- The host waits four seconds before it hangs up on somebody it turned away. With half a second 2 in 100 never heard why on a line that lost one packet in a hundred.

**To build or to play.** Each side says in its description of the connection which of the two it is there for (`session` on the `sdp` message; nothing said means `edit`, as in the apps from before). When they differ, no line comes about and both hear `other-kind`. The maker leaves games that are played out of its list; a code still finds one, so that the person hears why they cannot come in.

**What comes over the line is not trusted.** On a `DeviceLine` a message has at most 256 KiB, and there may be 240 of them and 1 MiB in a second, with three seconds of that at once. More than that on the sure channel ends the line (`too-much`); on the fast one it is dropped. Signalling frames have at most 64 KiB, and 256 candidates wait for a description. What a message means is for whoever reads it to check.

**URL scheme.** `pixelrpg://join/<roomid>` is registered as an `x-scheme-handler/pixelrpg` Desktop entry pointing at the maker binary. Clicking a join link in any browser / chat client launches the maker (or focuses the existing instance) and feeds the room id into `SessionController`. Joiner first probes Layer A — if the room is mDNS-reachable, skip the relay; otherwise fall back to Layer B.

## The op-log protocol

### Operation shape

The shipped interface (`packages/engine/src/commands/types.ts`):

```ts
interface Operation<K extends string = string, P = unknown> {
  /** Discriminator — the kind of operation (the Command's `kind`). */
  kind: K
  /** Operation-specific payload. References only stable IDs. */
  payload: P
  /** Issuing peer (provenance). */
  peerId: string
  /** Sender-assigned sequence number (see "shipped vs target" below). */
  seq: number
  /** Optional client-side id so the sender can reconcile its optimistic copy. */
  localId?: string
  /** 'revert' replicates an undo, 'redo' a redo; missing = 'apply'. */
  direction?: 'apply' | 'revert' | 'redo'
  /** Initiating actor when not the sending peer's user (e.g. the AI collaborator); attribution-only. */
  origin?: string
  /** The map the command edited; missing = an older peer. */
  mapId?: string
  /** How many edits of the receiver the sender had in. */
  seen?: number
  /** Whose edit it is, when the host passes on what another guest did. */
  by?: string
  /** With `by`: how many edits of the receiver that guest had seen, when fewer than the host. */
  knew?: number
  /** Name of a tile edit, the same when it is undone and done again. */
  edit?: string
  /** Tile edits of the sender, by map, that can no longer be undone or done again. */
  settled?: Record<string, string[]>
}
```

Undo replication is the `direction` field: a peer's undo re-sends the full command payload tagged `'revert'`, and receivers run `command.revert`; a redo goes out as `'redo'` and runs `command.reapply` (an earlier draft specified a `{ kind: 'revert', payload: { targetSeq } }` mirror op — superseded by the direction field, which avoids needing a host-ordered log to resolve `targetSeq` against).

`mapId` names the edited map, because a command acts on the open scene and maps share layer ids. A receiver standing on another map skips the op with a warning instead of applying (and saving) it to the wrong map. What it misses that way it does not get later, so the two copies of that map differ until the next join (tracked in `TODO.md`). Every peer saves its own copy: the host its project, a joiner its sandbox, and remote edits take the same way to disk as local ones ([`editor-architecture.md`](editor-architecture.md#one-map-while-the-app-runs-and-how-it-is-saved)).

Attribution is the `origin` field: when the in-process AI collaborator (see [`ai-collaborator.md`](ai-collaborator.md)) initiates a mutation via Control/MCP, the op carries `origin = ASSISTANT_PEER_ID` so receivers can show it as the AI's edit. `origin` is **deliberately separate from `peerId`** — the op is still sent, sequenced, echo-filtered and watermark-deduped as the hosting peer's op (`(peerId, seq)` stays the transport identity); swapping `peerId` to the assistant's id would fork those keys. Absent `origin` = the sending peer's own user (also what pre-origin peers send, so the field is backward compatible). Receivers expose it via `EngineEvent.REMOTE_COMMAND_APPLIED`.

### Host-sequencer: a line for each guest

The host orders. A guest talks to the host and to nobody else. `CollabSession` is the whole session, and holds one `CollabLink` for each person at the other end: a guest has one, the host one per guest.

```
   Tom                        Host                         Eva
    │── edit (seq 7) ─────────▶│                            │
    │  (in his game already)   │ applies it, and in the     │
    │                          │ same moment passes it on   │
    │                          │── edit (seq 4, by Tom) ───▶│
    │                          │                            │ applies it
```

- **A line is a whole pair.** Each one counts its own edits in both directions and has its own router, waiting edits, `UnconfirmedOps`, `EditsUnderway` and map check; the store keeps one `RecordOrder` and one `FileExchange` per line. All that this document says of "the host" and "the guest" is true for every line by itself.
- **The host passes an edit on in the moment it applies it** (`CollabLink.passOn`, `SessionLines.passOn`), with its own `peerId` and the next `seq` of that line. So every guest gets the edits of everybody in the one order the host applied them, once. What the host does not apply (its map is deleted) it does not pass on.
- **`by`** says whose edit it was, by peer id. The host writes the id of the line it came by, never what the edit says of itself. While an edit is applied, `CollabSession.peerName` is the name of its author (`during`), so "Tom deleted this map" is right at the third as well. What belongs to nobody in particular names somebody only where there is one other person. A whole sheet, map or picture has `by` in its payload. An edit of a person does not flash at the others, as it never did; one of the assistant does (`origin`).
- **`knew`** is for words that were lost. The host had Eva's edit when it passed on Tom's, so `seen` alone says that nothing crossed. `knew` is the first edit of Eva's that Tom did not know (`EditsUnderway.firstUnseen`), and only then does Eva hear that he wrote over hers. The host itself keeps quiet when the words were not its own (`RecordOrder.isOurLoss`).
- **Somebody new knows who painted what.** The history of each map's tiles goes along with the copy (see [Tiles](#editor-operation-vocabulary)), so an undo or redo of an older edit is the same message for everybody, by the name of the edit.
- **Somebody joins while the others build.** The copy is taken once no edit is half in (`CollabSession.calm`), and in that same moment the line begins to get edits (`inGame`). So each edit is either in the copy or comes after it. The lists of maps and sheets are fixed at the start of the copy; what is deleted or imported while the files are read follows as an edit. What an undo took off a map and an edit can still bring back (`services/friends-work.ts`) goes along beside the map (`ProjectSnapshot.maps[].taken`), into memory and into no file. The guest checks it (`receivedTaken`): it goes onto the map later, past the checks for a map file.
- **What waits on the guest's side while the game opens** keeps the order in which it came: `SinkBuffer`s for different kinds of changes share one line (`Waiting[]`). With a queue each, a map that was made and deleted meanwhile came out deleted first and then made.
- **Files** (sounds, pictures): a guest asks the host only. When the host is still getting that file from another guest, it answers once it is there (`FileExchange.awaited`).
- **Presence** goes through the host unchanged, with the peer id of whoever it is about. The host takes it from a guest only for that guest. Somebody new is told what the others last said.
- **Somebody leaves:** their line ends, the host says `leave` for them, nobody undoes their tile edits any more, so the host settles those that came by this line (`CollabLink.edits`), and the others go on. The host reads who and why (`leftSentence`), the other guests that they left. The room is open for the next one also when the last one goes while somebody is just coming in.
- **Two lines under one name** are somebody who comes back before the host has missed them, or somebody who took a name that is not theirs; every guest knows the ids of the others. So the host listens for a sign of life on the old line (`PeerSession.isAnswering`): silent, and the new line takes over; answering, and the new one is closed. A sign of life can come in right before a goodbye that is still on its way, so a line only counts as answering when no goodbye follows within a second. Until that is known nothing from the new line counts (`CollabLink.proof`). Nobody comes in under the id of the host or of the assistant.
- **All assistants go by one id.** The host remembers who said what of theirs (`said`), so the one of a guest who left goes, and that of another stays. Presence travels on a channel that may lose a message: the host says who is there again every five seconds, and three times who is not.
- **Somebody who does not keep up is let go.** What a guest does not take in waits in the memory of the host. Over 8 MiB that do not get less for 15 seconds end the line (`SendBacklog`, `too-slow`); a game that is just being copied gets less all the time. The goodbye goes over the signalling line, which is still free. Both sides read it in words, and the guest gets "Join again". An app that is only stopped is mostly gone before that, after the 26 seconds of WebRTC.
- **New pictures of several guests** cannot meet: the host tells each guest its seat with the copy (`ProjectSnapshot.seat`), and seat *n* takes the numbers 2*n*+1, 2*n*+9, … (`PictureTurn`).

**To a guest, a session with others in it** looks like a session with a host who does a lot: the order, the counts and the fields are those of a pair. When the table is full, a guest with an older app reads "Joining did not work. Please try again.", as it always did: the code for that was 1013, of which libsoup makes a protocol error, and is 4013 now (`LINE_BUSY_CODE`).

**How many** is one number, `MAX_GUESTS` in `session-service.ts`: three guests, so four people. The Together page says how many more can come in. One too many is turned away with words. At a full table one more is let in only while somebody is silent or just leaving, because that may be the same person coming back.

A run that is played works in another way ([§ A run on several devices](#a-run-on-several-devices)).

### Editor operation vocabulary

The implemented kinds (each a `Command` in `packages/engine/src/commands/`, reconstructed via `BUILT_IN_COMMANDS`):

```ts
type EditorOp =
  | { kind: 'tile.paint';           payload: { layerId, tileX, tileY, spriteId /* global id */, previousSprites /* refs before, [] = empty */ } }
  | { kind: 'tile.erase';           payload: { layerId, tileX, tileY, previousSprites } }
  | { kind: 'tile.fill';            payload: { layerId, spriteId, cells: { tileX, tileY, previousSprites }[] } }
  | { kind: 'map.resize';           payload: { before, after, fill?, ground?, gone? } }
  | { kind: 'tile.cells';           payload: { layerId, isGround?, cells: { layerId?, tileX, tileY, sprites, previousSprites }[] } }
  | { kind: 'object.place';         payload: { placement /* full ObjectPlacement — revert removes it */ } }
  | { kind: 'object.remove';        payload: { placement /* carried whole so revert can restore it */ } }
  | { kind: 'layer.set-visibility'; payload: { layerId, visible, previousVisible } }
  | { kind: 'layer.set-locked';     payload: { layerId, locked, previousLocked } }
  | { kind: 'layer.add';            payload: { layer /* full LayerData */, index? } }
  | { kind: 'layer.reorder';        payload: { layerId, index, previousIndex } }
  | { kind: 'layer.set-plane';      payload: { layerId, plane, previousPlane, index, previousIndex } }
  | { kind: 'zone.paint';           payload: { zoneId /* null = erase */, cells /* runs */, previous: { zoneId, cells }[] } }
  | { kind: 'zone.edit';            payload: { zoneId, before, after /* { name, music?, mood? }; null = is not there */, removed?: { index, cells } } }
```

**Tiles.** Each map has a history of who painted what (`TileHistory` in `services/tile-history.ts`): every cell has a ground and, above it, the edits that wrote it, each switched on or off. The cell shows the topmost edit that is on, or its ground.

- **Undo and redo switch one edit off and on, wherever it lies.** They never put an old tile back. So a cell a friend painted since stays the friend's, and when the friend undoes too, the tile you gave up does not come back: once both have undone everything, the ground is left, in whatever order they did it.
- **What is sent:** the edit once, with a name (`Operation.edit`), and for an undo or redo the same name with `direction`. Only the person who made an edit switches it, so two switches never have to be put in an order.
- **What the host's order decides:** where a new edit lies among the others. The host puts it on top; the guest puts it below its own new edits that the host had not seen (`Operation.seen`). An undo has no place in that order.
- **Whoever can still do an edit again finds it in its old place,** on every side. So nobody forgets a covered edit before its owner gives it up (`TileHistory.settle`): the sides forget at different moments (only the host does when somebody leaves), and an edit done again would come on top for one of them and stay below for the others. A new map size is done again that way. A guest's own edit is forgotten only once the host has put it in its order (`awaitOrder`): the undo of a new size leaves an edge alone that a friend has moved, so an edit that crosses it can still change what counts.
- **An edit older than the friend's copy of the game** is known to the friend as well: the copy has the `TileHistory` of each map beside the map (`ProjectSnapshot.maps[].history`, `services/tile-history-copy.ts`), made in the same moment. The guest takes it over into memory before the first edit reaches the map, and it goes to no file. It holds all marks, the undone and the hidden ones too, and the new ground of new sizes. Cells side by side with the same past are one run.
  - *Why also what stays for good:* those marks have no names any more, but some are to be seen nowhere at that moment: on a layer whose making is undone, or on cells that are cut off. Those marks alone are under a tenth of the history.
  - *Size:* measured with the largest play test game (26,048 cells, a copy of 1,546 KB). After an evening of four people with 500 strokes, pieces and fills each, 200 of each still to be undone, the copy is 856 KB longer, and joining on one machine takes 0.37 s instead of 0.14 s. With fills of thousands of cells it is 1,277 KB and 0.52 s. The host stands still for about a tenth of a second (a quarter with the big fills).
  - *It is checked* like all that comes from others (`historyCopyError`), also for how long the histories of all maps are once unpacked: a few numbers can name millions of cells.
- **What nobody sees is not known, and not empty.** A stroke on a layer that is gone or on a cell beyond the edge writes no ground down (`TileCommand.make`), on no side, whoever made it. The layer or the edge brings it when it comes back (`setMissingGround`).
- **A layer that is removed keeps its history,** and shows it when it comes back, with what was undone meanwhile. A new layer therefore never gets the id of a removed one (`Engine.usedLayerIds`).
- **What it costs:** about 70 to 90 bytes for each cell of each edit that can still be undone, on both sides. 200 fills of a map of 30 x 20 are 8 MB. An edit that falls off its owner's list of steps, or whose redo is given up, travels as `settled` with the next edit; both sides then forget what nobody can bring back: that edit if it is undone or lies below another one that stays.
- **An app that does not know this** cannot take part: it would undo by what a cell holds, and the two maps would differ. `PROJECT_SNAPSHOT_VERSION` is 2 since then ([what that does](#two-versions-of-the-app)). It is 9 since the history is in the copy: an app before that would not know an older edit by its name.

**Zones.** `MapData.zones` holds the named areas of a map: an id, a name, optional music and mood, and the cells as runs `[row, first column, last column]`. Runs are sorted and as long as they can be, so equal zones are equal JSON on every peer (`services/zone-cells.ts`). A cell belongs to one zone, so `zone.paint` takes it from the zone that had it. The rules:

- **An undo takes back only what is still there.** A cell that a peer painted since stays the peer's, and so does a name, music or mood a peer changed since. The rule reads the map and not the order of arrival, so an undo that crosses a peer's stroke ends the same on both sides. (Two *strokes* over the same cell that cross still differ, as they do for tiles, and so do a stroke and the deletion of its zone.)
- **`zone.edit` writes only the fields that differ** and never carries cells for a change. A rename cannot undo what a peer painted.
- **Both commands check their payload before they write**, on `apply` and on `revert`. `MapFormat` refuses a zone with cells off the map or shared with another zone, so one bad op would otherwise keep the whole map from being saved. A payload that does not fit is reported on the console and skipped.

(Project-level mutations — `__project/entity.upsert` etc. — ride the project-op channel above, not the command registry.) The inventory grows as more editor mutations land: placement move, layer rename / duplicate / delete are future commands.

The `prev` fields are captured at op-creation time and ride along with the op. They serve **two** purposes:

1. **Local revert** — the issuer can restore the prior state without needing to fetch from anyone
2. **Undo** — every op carries enough information to reverse itself, so the undo stack just keeps commands with their prevs (and undo replication re-sends them with `direction: 'revert'`)

#### The size of a map

`map.resize` (`commands/resize-map.command.ts`, `services/map-edges.ts`) moves the edges of a map and no cell (`MapData.origin`, see [editor-architecture](editor-architecture.md)). So a stroke or a new door that crosses it lands on the tile it was meant for.

- **Each side counts for itself.** `before` and `after` say where the four edges were and go; a side where they are the same is left alone, and an undo leaves a side alone that somebody has moved since.
- **What is cut travels in the step** (`gone`: tiles as piles and runs, things, zone cells), so the undo is the same on both sides, also for a friend who joined later. The sender looks again just before an undo or redo (`refresh`), the receiver never does.
- **What somebody deleted, or an undo took off the map, does not come back with the undo of a cut,** although the cut may name it: whoever cut had not heard of that. Deletions are remembered by id (`noteDeleted`) until the thing is put back, and go with the copy for somebody who joins. An undo that finds its thing cut off is remembered too (`undoThing`, `isThingTaken` in `services/friends-work.ts`). A thing that a friend had changed comes back, as it does everywhere else.
- **A thing the step does not name goes to the nearest cell** and is not deleted: its maker did not know of the cut. `attachPlacement` does the same with a thing that arrives later.
- **New ground** is `MapData.floor`, sent along as `fill`, and where the ground at the edge goes on instead, the finished tiles in `ground`: a peer lays them without asking a tileset. It lies over what was on these cells before as an edit of its own (`TileHistory.cover`), so an old undo brings nothing up from below. The history remembers all cells of it, also those nobody painted: a cell that somebody paints later, or that a friend hears of later, gets it below that. Every side then has it in the same place when the size is undone and done again. A size that is done again may bring cells it never brought before, because the map has other edges by now: there it lies on top of all that came in between, and its undo leaves no mark on a cell it never lay on. What lay there before new ground is not known from the cell but from the cut that took it (`gone`). That counts only while the new ground lies there: once it is undone, a cell that is on the map shows its own ground again, and a stroke there notes that. The undo of a cut lays new ground in the same way, with a name of its own (`undoNameOf`), on cells the cut had not taken.
- **An undo never cuts off a friend's work** on ground that was added (`wouldTakeOthers`): it says that there is nothing to undo.
- **A step that is wrong does nothing**: `resizeError` looks at the whole payload before the map is touched, also at how much it would unpack to.
- **Before it happens** the dialog (`win.map-size`, `services/map-size.ts`) counts what would go, and refuses a cut that would leave the hero's start or an arrival (`findArrivals`) outside. That is asked once more when the person agrees, since a friend may have built meanwhile.
- **Who plays the map gets it at once**, like any other edit ([what that does to who is on it](runtime-modes.md#building-while-friends-play-on)). Only the host's copy of a whole map waits for the end of the run (`MapOpRouter`, `Engine.whenMapIsFree`): it is no step of anybody, so the friends of that run would not hear of it.
- **An app that does not know this** cannot take part. It would refuse the edit and lose every tile left of or above (0,0) on its next save. `PROJECT_SNAPSHOT_VERSION` is 3 since then ([what that does](#two-versions-of-the-app)).

### A run on several devices

A run is not edited together, so it has no vocabulary of operations. **One device leads**: every system that `decides` runs there and nowhere else. The others build the same map from the same files, run what `shows` and `senses`, and are told the rest ([`game-systems.md`](game-systems.md#shows-senses-or-decides)). Editing stays as described above.

`Engine.together.lead(line)` on the device that leads and `lookOn(line)` or `playAlong(line)` on the other, over anything that is a `PlayLine`, as a `DeviceLine` is. In the maker the leader's side is there ([§ Letting somebody in](#letting-somebody-in)); a page for the guest is planned. Who plays along walks a hero of their own; they talk, answer and buy with their own keys. They see and hear their own swing as they press, and the leader says whom it hit. What they lift, throw and put down they see at once, too. The bag is the rest of phase 7.

#### What crosses

These, each in the way that suits it:

| What | Channel | Why there |
|---|---|---|
| **The state** of heroes and of everything that moves: place in pixels, the tile held for the next step, facing, whether it walks, hearts, how long a hero still sits out, what a hero has over the head | fast, twenty times a second, numbered | the newest is the only one that counts, so one that got lost is not missed |
| **The save record**, when it counts as changed | sure | flags, bags, gear, gold, tasks, music and mood of a map, who comes along and what is gone all follow from it |
| **How many play**, when it changes | sure | a condition can ask it, and it is in no save |
| **What lies on the floor** of the map (`leave-trace`), when it changes | sure | whoever comes in later sees it as well, and it is in no save |
| **Events**: a text, a question, a swing, a hit, a sound | sure, in order, each with the time it was said | they are moments; whoever comes in later does not need them |
| **What is open or holds the game up**: a text, a question, what the camera looks at, a pause, a lost game, who will come back | sure, when it changes | whoever comes in needs it as it is |

There are two lists, and they are complete: `EVENTS` (`play-line/what-crosses.ts`) has an answer for every `EngineEvent`, `STATE` (`play-line/how-state-crosses.ts`) one for every component, each with its reason. Both are typed over all there is, so **a new event or component does not compile before somebody has decided**. An event with the engine's own `entityId` cannot be marked as crossing at all. `what-crosses.spec.ts` holds the same for whoever runs only the suites.

- **Steps are state.** Where a body is follows from the newest state, on tiles as well: `PLAYER_TILE_CHANGED` and its like are said by each device for itself, once the body it shows gets there. Sent as ordered messages, one that got lost would hold up all that follow.
- **People need a field of their own.** A walking person claims the next tile before they are there, and everybody else goes round it. Without the held tile a device that looks on, or plays along, lets its hero into somebody's way. A trial with two devices put a guest's hero right 73 times a minute without it and twice with it.
- **Sounds.** Everybody has the files, for they came with the game, and steps sound where they are seen. Only the file of a sound that is added or changed while the run goes on [crosses](#the-library-changes-while-friends-play). What a list, a pickup or a swing plays comes with its event.
- **Gear, bag, gold and hearts** are written where the run is led and nowhere else. No message claims an item: whoever plays along sends what they press, and the leader runs the rest.
- **Who sits out** follows from `Place.restMs`, how much longer. Every device then leaves out the figure and its mark, shows the sign for sleep in the line of hearts, and tells the news. The guest's own hero is where the leader has them, like everybody else's, until they are back; nobody glides into it or out of it.
- **The clock of a fight** runs on every device (`FightClockSystem`), so a blink or a lunge ends everywhere. The hour is each device's own; what crosses is how long something still lasts.

#### Texts

A text, a question and the words of an ending are said in **every language they are written in** (`LocalizedText`), and the box that shows them picks the one its player reads. Words that are only put together while the game runs, like what a lock wants, are put together in every language of the project (`inEveryLanguage`). An id instead of the words would not do: such a text is written nowhere.

The texts of `games/harvest` take 56 bytes in one language and 135 in both (the middle one; the longest 107 and 228). A message over 128 KiB goes in parts and is put together again on the other side (`play-line/long-messages.ts`), never shortened; up to 8 MiB. Whoever would need more is told that this game cannot be looked on at.

#### Coming in, doors and coming back

Every scene the leader shows has a **number**, not only one behind a door: a new game, a loaded save and a restart are other scenes on the same map. Whatever belongs to another number than the newest counts for nothing.

**Everybody is told of one map.** A run may be played on [several maps at a time](runtime-modes.md#time), and each has a number, its steps and its places of its own (`led-run.ts`). Whoever plays along sees the map their hero is on, or the one that waits for them; whoever has no hero yet sees the one on the leader's screen. So does whoever only looks on, unless the leader builds there and somebody plays on another one: then they see that. When their hero goes to another map they are told of its scene as at any door, and the others notice nothing. The save record is the same for all. Who plays on another map than theirs comes with who is there (`Cast.elsewhere`), for [the news and the hearts](runtime-modes.md#a-hero-for-everybody). Spec: `engine/told-by-map-in-a-run.spec.ts`.

1. The other device says it looks on (`play/look-on`), and whether it would like to play, once it has the game open. Before that the leader keeps quiet, for a line keeps nothing for somebody who listens later. Whoever says it again begins anew.
2. The leader says which game (`play/game`) and which player the other one is, if any, then which scene (`play/scene`: number, map, its fingerprint, the maps of those who come along).
3. The other device loads the map and says it is `play/ready`. Who only looks on **never says more than these two**, so nothing they send can change a run. Who plays sends [their hands and their replies](#whoever-plays-along) besides.
4. The leader sends the scene as it is (`play/whole`), and from the next frame on what each frame changes (`play/step`), and the places (`play/places`). A guest's hero comes with the name they gave; the leader's own name came with the Yes (`DeviceLine.otherName`). So everybody reads names over the heads, in the news and where they wait for somebody. Whoever gave none stays a number.

**Nothing twice and nothing not at all.** In one frame the leader first tells everybody what was said up to now, then takes the whole state, then lets the new one in. What is open on the screen is worked out from the same words the others get (`open-moments.ts`) and not read off the box. `OpenMoments` hears them on every map from the beginning of a run on, also while nobody looks on, so the first one who comes sees the talk that goes on. A text that is opened just while somebody comes in is either in the whole state or comes as a word. `joining-in-a-talk.spec.ts` lets somebody in at every second frame of a talk.

A device that was away for a moment gets what waits on the sure channel. One with a new line begins with 1 and is right again with the whole state. The last picture stays meanwhile, and after 0.3 s a page asks for a moment.

**A text that was read before the map of a guest was there is still theirs to read** (`play-line/unread-texts.ts`). Whoever plays along reads every text that began before they saw the map, one after the other, by their own button, while the run goes on:

- Nobody waits for it. Such a text closes on their screen alone (`DialogueState.isOwn`), has no number of a player on it, says nothing on the line, and the press that turns its page is none for their hero.
- What the leader says meanwhile waits behind it, so the lines of a long talk keep their order. Once they are as far as the leader, a text closes with the leader again.
- It is on the screen only while it is calm (`CalmToRead`). A text that everybody reads keeps the heroes safe, but of this one the leader knows nothing, and an enemy would hit them behind it. So it waits while an enemy that comes after heroes is near enough to see them, makes room when one comes or something hurts them, and is there again, from its beginning, when nothing of that was for 1.5 s. They can walk and swing all the time.
- What waits for them, because it is their turn, goes before all of it. A question somebody has answered is not asked again.
- Through a door they take along what is left; a new run or another save begins without it. Of a wait that took very long it is the last 32 texts.
- The leader says these texts in a step right before the whole state. An older app throws away what comes there, so it is as it was before and needs no other version number.

Who only looks on may have no hands at that screen: there the picture goes on as before.

**The game has to be the same, and what is another one is brought.** `play-line/marks.ts` makes a fingerprint of the project, of a map and of a sheet. The order of the entries, line ends, empty fields and what only the editor knows do not count. Which sounds there are counts, and which file each has, but not what is in it; of the pictures only those of sheets that were changed in the run (`drawnSheetMark`).

- **Every `play/scene` names what it takes** (`needs`, `GameMarks`): the project as the run has it, the map and the ones the friends live on, their sheets, and the sheets that were changed in the run. Whoever builds the scene compares it with what they have.
- **What differs they say with `play/ready`** (`lacks`), and the leader brings each of it once, whole and as it is now: the project (`play/project`), a map (`play/edit` with the kind `map.take-over`), a sheet with its picture (`play/sheet`). Then the scene is said again. It goes when nothing long is on its way to them, and nothing that was not needed. What was just brought and lacks with the very same mark would be no better the second time: the leader does not bring it again, and the guest gives up (`other-game`). With another mark it was changed meanwhile, and is brought again. Both sides forget this with each scene, because a map keeps its number when somebody comes back to it.
- **Somebody may come along from a map a friend was never on.** Who they are stands on the map they live on, so the scene takes more than it did when it was said. The leader says it again then, with the same number, before the step that brings them: whoever is on the way gets all it takes, whoever is in it only the homes with their sheets (`RunLeader.tellNewHomes`), because their own map would be built anew around them. Who is in it stays in the picture, looks at what they have and answers as ever. Until all of it is there the next step waits (`Onlooker.lacksMore`), so nobody is built from a home that is another one than the leader's. `engine/friend-from-elsewhere.spec.ts`.
- **Not everything that changes is told**: an edit a friend who builds along makes on a map that is closed at the leader, or a stroke on a picture while somebody is away. So the marks are made anew for every scene that is said, and kept only for those who come in the same frame (`RunLeader.wordOf`). Whoever stands on a map meanwhile sees such a change after the next door.
- **Steps drawn on a picture** (`moves.steps`, [moving pictures](moving-pictures.md)) are data of the sheet and change its mark. They cross at once like a stroke ([below](#the-library-changes-while-friends-play)), and by the mark for whoever comes later. `Engine.pictureChanged` tells the run (`GameOfRun.sheetChanged`), or the sheet of a figure, which no map names, would be missing in `needs`.
- **What it costs:** the marks for one scene of `games/harvest` take the leader about 20 ms (the village with its six sheets), which is one frame that comes late. Four friends who go through a door together, or lack something in the same frame, cost that once; one after another they cost it once each.
- **So nobody keeps a list of what was changed.** Whoever comes late, was away, has a copy of yesterday or slept through a restart is brought up to date the same way, whatever the change was.
- **Another game is refused** at the first word by the id of the project, and a game that is still another one after it was brought is told as one (`other-game`).
- **The game on the disk of a guest stays as it is.** What the leader says goes into a copy for the run (`ProjectLoader.runProject`), which lasts as long as the game is open.

#### Letting somebody in

The way in is part of the game, and the host decides whether there is one: `Engine.together.offerDoor(open)` puts the row "On another device" on the page "Somebody plays along" (only a game for several has it). Without an offer, as in a game on a web page, there is no such row. `open` is called when somebody picks it, so nothing is on the network before that; `doorIs(…)` says how it goes, and the page follows: one moment, the code, or why it did not work. `OtherDevicesSystem` does all of this, `RunDoor` (`packages/home-line`) is the host in an app: the door at home, the game for whoever comes in, and the line to the run. It knows nothing of the maker: what differs from app to app comes in from outside (`RunDoorContext`), which is where the game is read from, the words of a door that stays shut, and what is kept in case the app goes away; how apps find each other is the door it is given (`appDoor`). It lasts until nobody is in any more, also [between two runs](#between-two-runs).

- **The question "Fox wants to play along."** (`together.knock`) comes above everything: in the middle of a fight, a text, a scene or an open menu. **The run stands still for everybody as long as it is there**, so nobody is hurt while somebody reads it, and goes on where it was. The cursor is on "Not now", and the page listens only a moment later: whoever hammers on a button lets nobody in. Who gives no name is "Somebody".
- **Who is in** stands on "Who plays", with the name they gave. A press on the row lets them go after a question, as anybody else who plays: they hear that they were sent away (`play/sent-away`), and the line ends. They can knock again.
- **The run ends**: whoever is in stays for the next one, see [Between two runs](#between-two-runs). They hear the goodbye when the game or the window is closed.
- **A line that breaks is no goodbye.** The hero is off the map and nobody waits for them in a talk, but the seat in the run waits with all that is theirs, for as long as the door keeps their place (`together.doorKeeps`): the door alone says who may come back, and the run follows. One line at the top says "Fox is away. Pause and look at “Who plays”". There stands since when, and that the place is kept, and a press on the row ends the waiting after a question; then their things go to the first player, as with everybody who stops. That way leads there because something in their bag may be the only thing that opens the way.
- **Who counts.** "At least two play" counts the heroes on the map. Whoever is away is not there, so doors and riddles are at once for those who are; whoever only lost their gamepad still stands there and counts. A scene goes on without whoever is away, and their turn to read or answer is the next one's.
- **Whoever is there goes first.** Somebody let in with a Yes gets the seat that waits when the game has no other, and whoever comes back to it later looks on.
- The screen of the leader stays on as long as somebody is in the run.

#### Between two runs

Whoever builds plays their game for a moment, changes something and plays again. Friends who were in stay connected over that (`RunDoor.runEnded` and `runBegan`). With friends in, the Stop of the maker ends nothing: it brings the tools into the run, and the friends [play on](#the-leader-builds-while-the-others-play). The run ends for them by "Stop the game for everyone" (`win.stop-for-all`: the "⋯" menu, and a ■ beside the tools on a wide screen), or with the game of the leader, [after a question](runtime-modes.md#building-while-friends-play-on). Other pages of the app lie over it. The leader goes on building in the same world, [alone](runtime-modes.md#building-alone-in-the-same-world), and with the next Play everybody is in it again. What follows for the friends is this:

- **The leader says that they build** (`play/building`) and nothing else. Nothing of what is built crosses, not even the sound that was on its way: the game goes over once more when the next run begins, as it is then, and only if it has changed. `play/building` is said again to anybody who asks for something meanwhile, so whoever comes back over a new line learns it as well.
- **The door rests** (`DeviceRoom.rest`). The game is in no list, and whoever types the code or stood at the door with their question open reads "Mia is building right now. Try again in a moment." (`is-building`; the refusal says the name, for whoever only typed the code does not know it). Nobody is asked about anybody in the middle of building. A ticket still brings its owner back, and the place of somebody who is away is kept as long as in a run.
- **At the leader** one message says it when the run ends: "Ben is waiting. Press Play and it goes on for everybody." It goes when nobody waits any more. After that their face is at the top with the mark of those who play, and "Together" has a list "Playing along" with "Let go" in each row. Whoever is let go reads the same as in a run.
- **They are no people of an editing session.** One can build together with some friends while others wait to play: two doors, two codes, two lists. Nobody gets from one into the other, there is no "Follow" for somebody who waits, and closing one session leaves the other alone. Both end with the game.
- **The next run takes everybody along**, also when it is begun as one player's, from any map and in the middle of it: they stand beside the leader. "Play" on the open map goes on with what the last run remembers, the things of everybody too: the first player has those of a guest until they [are back](runtime-modes.md#whoever-stops-leaves-their-things). Only "Play from the start" forgets it all. The things go by the number of the player, so the door remembers which number each of them had (`RunDoor`, `together.expects`), and they have it again, whoever is back first. Nobody new gets that number while they are waited for, also not somebody who joins at the leader's own device, unless there is no other left. Is the game for fewer now, the places go by the seat at the door and not by who has the faster device: as long as somebody before them is on the way (`GuestOptions.isAwaited`), whoever comes behind looks on, and moves up if that one does not come.
- **A game that does not open at the guest** ends nothing. They say `play/cannot`, wait on with "The game does not start here yet.", and try the run after it. The leader reads who cannot come along. Only for somebody who was never in it is over then.
- **In a browser** it is the same (`GuestVisit.rest`), with the same words. A page has one canvas and opens one game, so it stops that game, loads itself anew and goes back in with its ticket, without a press; until then it is a line that broke. Then it asks where the game is (`game/where`), and the answer waits for the next run. What was laid out for the run before is taken back (`BrowserDoor.takeBack`), two seconds later, for a page may still fetch maps when it hears of it. The server is there as long as the door is, resting or not.
- **Nobody there and no place kept**: the door closes, and the next one has another code.

#### When the leader's app goes away

An app that is closed says goodbye, and the run is over. One that crashes says nothing, and the run, which is only in memory, would be gone for everybody. So a run that somebody came into is kept on the disk for as long as it is on, and [while they build](#between-two-runs) for as long as anybody waits for the next one (`RunKeeper`):

- **Two files in a folder of its own** (`pixelrpg-maker/runs/<id>` in the state folder, `run-files.ts`), apart from the player's saves: the last save of the run, and which game it was, the code, who had which seat, hero and ticket, and when the app was still there. The first is written with every save, the second every ten seconds as well. Whoever has a ticket has the seat, so only this user can read any of it (0600 in 0700), and nothing of it is logged. Each file is written beside the old one and renamed: a crash in the middle leaves the one before.
- **It goes when the run ends in any ordinary way**: Stop with nobody waiting, the last who waited gone, the game or the window closed, "Quit". What broke off is deleted after a day, when a new run of the same game with others begins, or when it cannot be read. Playing alone keeps nothing. A run begun with others stays kept when they leave.
- **An app the system ends is treated like a crash.** Logging out, shutting down and `kill` ask for it with a signal (`onEndSignal`), and nobody at the app does. So nobody is told goodbye, what is kept is written down once more (`RunDoor.breakOff`), and the others look for the leader as for any line that broke. An app that goes with the screen, without a signal, looks the same.
- **A run that is alive is told by a name on the session bus** (`org.pixelrpg.maker.run.<id>`). The system takes it back when the app is gone, killed or not, which no file could say. Where nobody can be asked, the run counts as alive, and nobody is asked about it.
- **"Keep playing?"** is asked once for each start of the app, on the start page (`PlayOn`): which game, when it was saved last, and how whoever was in comes back. Only a Yes opens anything. After "Not now" the question comes back at the next start, so a wrong press loses nothing, and a game that takes the app down each time never keeps anybody out. There is no question when the game is not where it was. One that was changed since goes on as from any save: on the spawn point where a wall is now, and on the map the game begins with when theirs was deleted. Whoever was [on a map of their own](save-record.md#loading) comes back to it. The leader reads that first and presses on. The run stands still meanwhile, so whoever is back has no hero yet, and their picture follows the leader's until then (`heroToFilm`). When it happened while they built, the question says so, and that what was built is still there.
- **Whoever sat at the leader's device** is back at once, with the same keys or gamepad, as in the next run "as several" (`BrokenRun.company`, `RunStart.company`). The door knows only those who came in from another device, so `TestRun.whoIsHere` tells `RunKeeper` about these, while they build too. If a gamepad is missing, the run asks first who plays along. Whoever sits down then has the hero and the things of the one who is missing.
- **The run goes on** from the save, and the door opens with the same code and the same tickets (`RunDoor.goOn`, `HostDevicesOptions.kept`). Whoever played keeps the hero they had (`PlayTogether.waitFor`), is off the map until they are back, and is waited for like anybody whose line broke, for three minutes from then on. Their app looks for the game all the while and comes back by itself. When the app was away for longer, nobody looks any more: their things go to the first player, and with the same code they can knock again. The same happens when there is no room for them any more, so what opens the way is never lost with somebody.
- **What was played since the last save is lost.** A run saves itself in a calm moment after anything worth it, at most every five seconds, and also when somebody has come in, so there is always one.

#### Going into somebody's run

On the other device it begins at the start page of the maker. A run nearby is in the list under "Together" beside the games one can build in, with the words "Mia is playing this game. Play along!", and its code finds it too. Which of the two it is stands in the announcement (`kind`), so nobody is asked in vain. An open game is saved and closed first, for there is one canvas at a time.

From there on it is one page (`GuestView`), and `RunGuest` tells it where things stand:

| | What stands there | Buttons |
|---|---|---|
| on the way in | "We are knocking at Mia’s door …", "Mia still has to say Yes.", "The game is coming: 40 %" with a bar | Cancel |
| the line broke | "One moment, we are looking for Mia …"; the last picture stays | Stop playing |
| between two runs | "Mia is building some more. It goes on in a moment.", without the last picture | Stop playing, which asks once |
| in the run | the game in the whole window; when every place is taken, a line that one only watches | Stop playing, which asks once |
| it did not work, or it is over | why, in one sentence | Try once more where that may help, and To the start page |

- **A silence is no No.** "Mia does not want to right now." stands there only after somebody pressed "Not now". Without an answer for a minute it is "Mia has not answered yet." (`not-answered`).
- **They search by themselves.** When the line breaks, the app looks for the game's address anew, for the leader or the guest may be in another network now, and goes back with the ticket, for as long as the place is kept. The time counts by the clock on the wall: another one stands still while a device sleeps. A line whose network is gone ends only after half a minute, so the app does not wait for that: it looks for another way after five seconds out of reach, and two seconds after the device woke up. Is it too late, nobody is asked by accident: "That took too long. You can knock again if you like."
- **Three ways it ends**: whoever leads has stopped, there was no way back, or they let us go. The last is said by the run before the line ends, so it counts first. They read that they can knock again, and then it is asked anew: the ticket is gone at both ends.
- **Whoever stops while nobody can hear it** is on the start page at once. The app goes on looking in the background and says goodbye as soon as the leader is found, or else their place stays taken until the waiting ends (`sayGoodbyeLate`).
- **Their own menu stays open** through all of this, and closing it leads back into the run.
- **Closing the app is not stopping, and neither is a crash.** While they are in, code, name, ticket and when the others were there last are in a file only this user can read (`pixelrpg-maker/place-in-a-run.json` in the state folder, `kept-place.ts`), written anew every ten seconds. For as long as the place is kept, the start page has "Back to Mia’s game" above everything else under "Together", and it leads back with the ticket, so nobody is asked. An app that closes drops the line without a goodbye: to the leader both look like a line that broke. Only "Stop playing" gives the place up.
- **The file goes** with a goodbye, when there is nothing to go back to, and at the first look after the time is over. The row then says once, without a way that leads nowhere: "Mia could not wait any longer. When the game is still on, you see it here. Then just knock again." More than an hour later it says nothing. Cancelling the search, or a search in vain, keeps the file, for the game may still be found.
- **Trying once more by hand** brings the ticket along, too, but this time somebody may be asked.
- **Called off** at any time: the knock is taken back, and the question disappears at the other device.
- The **pause button** in the picture of a guest opens [their own menu](#their-own-menu): nobody there can stop the run of somebody else. The screen stays on, as at the leader, and between two runs for ten minutes. A device that sleeps after that asks when it wakes up whether the leader is still there, and else comes back like after any lost line.
- **`QUIT_REQUESTED`** from the guest's own engine ends it without another question: a menu that has "Quit" asks itself.

#### The leader builds while the others play

The edits that cross a run: whoever leads takes the tools into it ([`runtime-modes.md`](runtime-modes.md#building-while-friends-play-on)), paints the ground, places, moves and removes things, changes layers, areas and the size of the map, and the others play on.

- **`play/edit`** is one edit of a map in the words two people build together with: `{ mapId, kind, payload, direction, edit? }`, an `Operation` without who and when. The leader says it in the frame it is done, on the sure channel, so it is there before the step of that frame. Undo and Redo are edits like any other (`direction`).
- **Every edit of a map there is**: the ground (`tile.*`), the things (`object.place`, `object.remove`), the layers (`layer.*`), the areas (`zone.*`), the size and what lies under everything (`map.*`). `led-edit.spec.ts` is red for a command that has no check here. A guest does nothing that it does not know (`ledEditIn`, `play-line/led-edit.ts`), so a newer app that says more is told so by its version and not obeyed.
- **Each is checked before it is done** (`isLedPayload`, `play-line/led-payload.ts`), for a command believes what it is given: every field of it, a thing as a map checks the ones it has, its shape and the components of one made on the spot, and a layer with its tiles and things as in the file of a map. One that fails ends the looking on like any edit that cannot be done.
- **A guest builds the thing itself, and the leader says who is there.** The edit does to the copy of the map what it did at the leader, by the same rules for the body (`services/thing-in-run.ts`), at once: a thing may be a wall, and a wall must not be late. A guest lacks what only the leader knows, like who is in the middle of a list, so after every edit of a map the leader says its cast again (`SceneWatch.mapChanged`), and where a thing is that does not stand at its new home. The guest then finds the bodies anew (`LedScene.bring`), builds who is missing and takes away who is gone. A thing the edit built here that the leader does not have, which takes the save record of both to differ in that moment, stays until the next door.
- **The numbers of the things stay** (`BodyKeys`). A thing goes by its place among the ids of the map as they were when its scene began, twenty times a second, and giving the numbers anew would make a word that is under way mean another body. So a thing that is placed later is one of "whatever else there is", named by its id (`{ thing }` in `Cast.others`) with a number the leader gives, and a removed one keeps its number and is away. Whoever comes to the map later has it as it is now, and gets to the same numbers with `Whole.since`: the ids that were placed and removed since.
- **Everybody gets every edit, whatever map they see.** Each device has a copy of every map and comes to this one sooner or later, so a guest does the edit to its copy, shown or not (`Engine.applyLedEdit`: the map on the screen through the history, any other in its data). The mark of the map the leader says with the next `play/scene` is then the one the guest has, and there is nothing to fetch.
- **In the order the leader said it.** A guest reads a map from its files, which takes a moment. An edit that overtook the look at a map would give it a mark the leader did not say, so the look at a map, an edit and the showing of a scene wait for each other (`LookOnHost.order`).
- **Whoever comes later** has the game as the door gave it, which may be older than an edit (`GameGiver` packs once in a run). The marks of their first scene say so, and they get the map whole: the same `play/edit` with the kind `map.take-over` and a `MapCopy` without who built what, checked like the copy of a friend who builds along. For a run the copy also has the `rest` of the map (`restOfMap`, `sync/map-copy.ts`): its sheets, music, mood, name, ground and whatever else its file says, also what this app does not know, for the mark compares all of it. Only what the editor keeps for itself stays as it is at the friend. Those who build together get no `rest`: for each of these they have a word with a `before`. Whoever is back over a new line while their device is still busy with what the old one said does that first (`InOrder`, one for the game and not for a line), or an edit from before the break would come over the newer word.
- **Where a word is kept, it is said what makes it old.** Building a map, reading one and a line that breaks all take time, and the run goes on meanwhile. So whatever waited goes on with the newest word and not with the one it set out with, and whatever is kept is kept no longer than until the thing that changes it. What a scene takes is kept for one frame, because not every change is told (`RunLeader.wordOf`). The homes that were said to a guest are old when somebody else comes along (`RunLeader.tellNewHomes`). What they asked for is forgotten with each scene, because a map keeps its number. What holds the picture is the newest view, also while the map is still built (`Onlooker.newestView`). The order of the edits belongs to the copy of the game and not to a line, because the copy outlasts the line (`InOrder`). A new thing that is kept needs the same answer, and a spec in which the change comes while somebody is still building or reading.
- **A guest never says it.** Nothing a guest sends is read as an edit, and a host that hands the onlooker no `edit` passes one over.
- **Between two runs nothing is said**: the game is built, and the next run brings all of it.
- **Two numbers go up with what it says**: `PLAY_VERSION` (11 since things cross, 13 since the library does, 14 since a scene said again may only ask for more, 15 since items do, 16 since tasks, flags, lists and languages do, 17 since strokes, music and mood do, 18 since sounds do, 19 since a thrown thing falls into water, 20 since layers and areas do, 21 since the size of a map does, 23 since the sheets of a map do) and `LINE_VERSION` (7, 12 with the first two). `play-words.spec.ts` has the words beside the first number, and its type check their fields, also those of the events that cross: a new one is red until the number goes up. An app of before does no edit of a thing and knows no `{ thing }`, and the map there would be another one.

A friend who builds along in an editing session builds through the same history, so their stroke or thing on the map that is shown crosses the run as well (`REMOTE_COMMAND_APPLIED`). Their edit of a map that is closed at the leader does not cross at once: it comes with the next scene that takes this map.

### The library changes while friends play

Whoever builds changes what somebody says, how they look or what they are made of, and friends have it the next time they meet them.

- **The run has one project, and one owner of it** (`ProjectLoader`, `engine/project-of-run.ts`). Its lists are the ones every system of every map of the run holds, so they stay the same lists and only what is in them is renewed.
- **It compares instead of listening.** After each change of the project `editsForRun` makes out what is another one than in the run, in the words two people build together with (`__project/entity.upsert`, …). An Undo and the edit of a friend who builds along cross by that without anything of their own. Two people who change the same person at once: the project of whoever leads brings both edits together, as between builders, and the run takes what comes of it.
- **What counts at once:** the people and things and the items, new, changed or deleted; of a hero the look and the name. The tasks and their order, the flags, the lists (`routines`), the languages and the sounds. The game systems, as soon as nobody is in the middle of anything, and their settings right away. **What waits for the next run:** the rest of `game-project.json`: how many can play (that was asked at the door), credits, the title page, which maps there are.
- **Nobody loses what they have.** A flag nobody has set yet begins from its new first value, and one the game has set keeps what it holds, unless it is of another kind by now and cannot (`renewFlagValues`; one that was set back to its first value counts as not set). A task that is done stays done, whatever it asks for by now. A list that is under way ends as it began, and the next start has the new one. A deleted flag or list stays in the run: nothing names it any more, but a talk that is not over may.
- **Whoever plays is told of it where the game tells of it anyway:** of a new task, or of one that is done by what it asks for now, in the line at the top. Whoever builds is told nothing, but what friends do meanwhile is written down all the same (`TaskSystem`).
- **Languages** are an object all systems hold, which stays the same one like the lists. Everybody's own choice is asked anew with them, so a friend who reads German gets it with the first German words. Whoever plays along chooses between the languages of the game of the leader, not of the copy they have open (`ProjectLoader.languages`).
- **What a hero can do** (speed, hearts, weapon, every other part of their entry) counts as soon as it breaks nothing off: they stand, have free hands, are in no list, fight or talk and do not sit out (`renewAbilities`, `services/come-in.ts`; a component that is there only while something goes on says so itself, `isUnderway` in `utils/underway.ts`). Every device sees that for itself, by comparing the entry a hero was built from (`PlayerActorComponent.madeOf`) with the one of the run. Behind the next door, or when somebody comes back, they are built from it anyway. Level and experience stay. Who is hurt keeps the hearts they have, never more than there are now; who is whole is whole with the new number, for the save record says how many there were (`outOf`).
- **A rule goes on or off for everybody in the same moment**, which the leader says (`__project/systems.set` in `play/project`). [What is exchanged and what it waits for](game-systems.md#on-and-off-while-somebody-plays) is the same on every device. Whoever comes in while a rule waits plays with the old ones until then, like everybody.
- **An item is looked up each time it is asked for**, in the list of the run; no system has a copy. `ITEMS_RENEWED` tells those that made something of it: the numbers of worn gear, the thing in the hand, what is seen on a figure. A bag keeps what is in it, also where it holds less of it by now.
- **A deleted item is remembered as gone** (`ItemDefinition.isGone`, only in the project of a run), with the picture it had. Whoever has one keeps it until they use, sell or give it away; no shop, chest or list gives another one (`isDeclaredItem`, `resolveStock`). An Undo brings it back as it was. In the file of a game and in an edit of two who build together such an item is an error (`itemError`), so none gets into a game that is saved.
- **Somebody who only looks on is no friend who plays**: they have no seat, so the leader counts as building alone and all of the project counts at once. They hear of the edits all the same (`RunControl.takeAll`).
- **A body is built anew by the rules of an edit on the map** (`takeLibraryInRun`, `services/thing-in-run.ts`): what was opened, taken or defeated stays so, and whoever is hurt keeps the hearts they have. What is in the middle of a list, over a head or in the air gets `EditWaitsComponent` and is built anew when it is free (`WaitingEditsSystem`), so a talk ends with the words it began with.
- **A map that is being built in that moment** has the newer word, too, when somebody goes through a door: its things are built before it begins, and one whose entry was changed since is built again as it is put there (`ObjectSpawnSystem`).
- **`play/project`** carries the edits, or the whole project for whoever lacks it. It is read as from a stranger (`play-line/game-words.ts`): an edit has to be of a kind a run takes (`EDITS`), with a record that can be used, and a whole project has to open like a file.
- **A sheet crosses as soon as it is another one** (`play/sheet`, `engine/changed-sheets.ts`): new, with more pictures, with other walls or steps, and when a stroke on a picture ends, or is taken back with Undo. At most two in a second for the whole run, and none before the last one has left for everybody. What is drawn meanwhile is collected for each sheet and goes as it is by then, so the last stroke always arrives. Only what is another one goes: after a stroke the PNG alone, 25 KB at most in `games/harvest`, without the rest of the sheet.
- **Until it is read one sees the old picture**, and the guest plays no step meanwhile. So somebody who was drawn a moment ago comes with their picture, or is a plain block for half a second.
- **A picture larger than `MAX_PICTURE_LENGTH`** (4 MiB as text) does not cross: the old one, or a plain block, stands there until the next run. Whoever draws is told once in a run (`WAITS_FOR_NEXT_RUN`). An address on the web in a sheet is never asked.
- **A map that is made in the run stays behind a shut door** (`PlayTogether.mayGoTo`). Alone nobody can make one, but somebody who builds along can, and a door to it. No friend has its file, and whoever went there would be out of the game (`other-game`). So with friends in, or waited for, no door leads to a map the run did not begin with: everybody stays where they are, also whoever leads, and plays on. Whoever builds is told once in a run (`WAITS_FOR_NEXT_RUN`), and the next run brings the map. Without friends the door is open.
- **Whoever was away for a stroke** finds it by the mark of the sheet, which names the picture as well when it was changed in the run. A guest's own mark says which picture of the leader they have, so each comes once.
- **Music and mood of a map** cross as an edit of that map with the kind `map.air` (`play-line/map-air.ts`), both as they are now, so a word that is heard twice does nothing. `MAP_AIR_CHANGED` tells the map it is on: the music changes over with its fade and the mood in its 600 ms, without a step of the hero. Those of an area come with the area (`zone.edit`, `zone.paint`), which says the same event.
- **The sheets of a map** cross as an edit of that map with the kind `map.sheets` (`play-line/map-sheets.ts`), the whole list as it is now. A stroke names its tile by the number the sheet has on this map, so a friend without the sheet in the list would lose the stroke. The maker therefore says it as soon as the list changes (`map-sheets-changed`), before anything is painted. The sheet itself comes as `play/sheet` when it is new, and its tiles are drawn when it is there.
- **Sounds cross in two steps**: which ones there are is an edit of the project (`__project/sounds.set`), and the file of a new one follows. Until it is there that sound is silent, and nobody waits for it. A short sound that is heard in that moment rings out as it began. Music that is another one by now, or gone, changes over with the fade it has on a map (`SOUNDS_CHANGED`).
- **A guest asks for a file piece by piece** (`play/file-want`, `play/file-piece`, `play-line/file-pieces.ts`, `engine/sound-files.ts`), one file at a time, and only for one the bank of the run names and that did not come with the game. So whoever comes later asks for what they lack by the same way, and nobody is sent a file they have.
- **The pieces never hold up the run.** They go over the same line as the steps, in order, so a large piece would stand in front of everything behind it. Therefore a piece has 6 KiB and one leaves every 55 ms for the whole run, 1.2 Mbit/s at most however many play. Measured at 2 Mbit/s with a sound of 4 MiB on its way: where the others are arrives after 130 ms instead of 113 (the 95th of a hundred), a stroke on a picture as before. With pieces of 24 KiB it was 209 ms. The 4 MiB take about 50 s there.
- **Nobody gets another file for it** (`RunSounds.fileOf`): the name has to be one of the bank, inside the project, with the ending of a sound and without `%`, `?` and `#`, which an address reads otherwise, and what is in it has to begin like a sound. Somebody who builds along may have named it.
- **Each piece says the size and the mark of the whole file** (`fileMark`), the same in all of them. A piece nobody asked for changes nothing. One that is broken, or a file that is not what its mark says or no sound, leaves that sound silent; it is asked for again when the game gets other sounds. All files together are at most `MAX_ALL_FILES_BYTES`. What is unfinished is forgotten with the run.
- **A noise is at most 30 seconds long** (`MOST_NOISE_SECONDS`, the maker takes no longer one either), for it is unpacked whole into the memory, and ten minutes of silence are 76 KB as a file and over 100 MB there. `services/sound-seconds.ts` reads the length from the file, which may lie, so it counts the pieces as well: what they can fill in the memory is at most 128 MB (`MOST_NUMBERS`), and a file with a second sound or with pieces of another kind is no noise. A longer one, or one that does not say, is silent at the guest (`RunSounds`). As music it plays, for that is read piece by piece. A game that arrives whole is not looked at in this way.
- **A sound larger than 4 MiB** (`MAX_SENT_FILE_BYTES`) does not cross, and whoever builds is told once in a run, as for a picture.
- **Where the files are at the guest** is for the host to say (`SoundShelf`): a page keeps them in its memory (`blobShelf`), the app in a folder of its own in the cache, under names made there (`friends-sounds.disk.ts`). They go with the run. What a crash left goes at the next start of a run.
- **A guest who has the same game open to build on** keeps their own project apart from the run.
- **Specs** with two devices over a line: `engine/library-in-a-run.spec.ts`, `engine/looks-in-a-run.spec.ts`, `engine/items-in-a-run.spec.ts`, `engine/heroes-in-a-run.spec.ts`, `engine/words-in-a-run.spec.ts`, `engine/untold-in-a-run.spec.ts`, `engine/newer-word-in-a-run.spec.ts`, `engine/drawn-in-a-run.spec.ts`, `engine/sounds-in-a-run.spec.ts`; `engine/changed-sheets.spec.ts`, `engine/run-sounds.spec.ts`, `play-line/file-pieces.spec.ts`, `play-line/map-air.spec.ts`, `engine/project-of-run.spec.ts`, `play-line/game-words.spec.ts`.

#### The game comes along

The game has to be the same on both, and in the maker it hardly ever is: each copy of a starter game has an id of its own. So whoever plays along gets the game over the same line, once the person at the host has said Yes, and before the first word of the run (`packages/home-line/src/game-over-line.ts`).

1. The guest asks for the game (`game/ask`). The host says which state it has (`game/offer`: a SHA-256 of all of it, and the size).
2. Whoever has exactly this state from last time plays at once. Otherwise the guest asks for it piece by piece (`game/want`, `game/part`), 48 KiB each time. So nothing piles up at the host, a slow line stays free for the run between two pieces, and a guest that is gone costs nothing.
3. Maps, sheets, their pictures and the window picture come packed in one piece, as the copy for building together does, without the history of who built what. Then the game can begin.
4. The other files (own sounds, the title picture, licence texts) follow one by one, each with its own checksum. One that is gone or was changed meanwhile is left out.
5. When the game has changed, the host offers it again (`GameGiver.renew`), and what was still on its way is dropped.

**It is checked as if somebody wanted to do harm**: it must be what was announced, may unpack to 64 MiB at most and is stopped on the way there; the paths and pictures go through the same checks as a copy for building; which files belong to a game, and what each is for, is read in the game itself and never taken from the sender. Nothing is on the disk before that.

**It stays in the cache** (`pixelrpg-maker/played`, `PlayedGames`): the last three games, each for thirty days after it was last played. It is in no list of games, for it is not the guest's own; whoever wants to build joins to build.

Measured with `games/harvest` (1.0 MB, 0.2 MB packed), two GJS processes on one PC, from the knock on, with an answer that comes at once:

| | in | playing | the next time |
|---|---|---|---|
| no limit | 1.4 to 1.9 s | 0.15 s later | 0.1 s |
| 2 Mbit/s, 20 ms there and back, 1 % lost | 1.5 to 3.3 s | 1.6 to 2.9 s later | 0.3 s |

Most of the way in is WebRTC starting up for the first time in a process. Packing takes the host 40 ms, once for all guests. The host needs 25 to 30 MB more memory for it, the guest 20 MB from the moment it is in. A game with a sound of 6 MB can be played after 1.8 s, and the sound is there after 15 s: the guest asks for 512 KB a second at most, half of what its end of the line takes.

#### Coming in with a browser

Somebody without the app opens an address of the home network in a browser and plays along: name, knock, the person's Yes, the game. The app that leads is the web server (`packages/home-line`), and the page is in its package (`apps/game-browser/public/guest.html`, 0.6 MB packed).

- **One version.** The page comes from the app that leads, so both ends of the line are always the same build. Nothing of it stays behind: every answer says `no-store`, or a phone would come next week with the page of last week.
- **One WebSocket** (`SocketSession`) instead of WebRTC. The page has a way to this app already, WebKitGTK as Fedora builds it has no WebRTC, and no second party has to be found. Everything above the line is the same code: door, seats, run. In a trial the picture was as late as over WebRTC (85 to 90 ms), also with 2 % loss; a longer gap in the network holds it up more often, for a socket loses nothing and waits. What is fast is left out while the other end has not taken what was sent, so nothing piles up.
- **The two doors have one code** (`anyDoor`). The door for browsers does not need the other: on a system without WebRTC only browsers come in, without a home network only the row about the network is there.
- **The address** is that of this device with port 4280, or 4281 to 4284 when another app has it. The code can stand behind it, as it does in the square for the camera of a phone. The page takes it out of the address at once, and it is sent in the first message of the socket and never in a URL, so that no log has it. It is worth nothing once the door is closed.
- **What stands on the door.** With the right code the page asks whose game that is (`readDoorSign`, a first frame of `a` and the code), before anybody knocks: "Will you play with Mia?", with the title of the game under it. A wrong code gets nothing, and counts against the same ten a minute as a wrong knock (`WireDoor`). Where the leader gave no name, or nobody says anything, the page asks as it did before.
- **A wrong code** says so, and that the picture on the other screen has it. The hint about 0, 1, O and L, which no code has, comes only to somebody who typed one of them.
- **The square** (`cameraSquare`, a QR code) is made by the app and drawn by the engine, which gets only its fields (`DoorOpen.browser.square`, `MenuRow.square`): 25 by 25 for every address of a home network, black on white in every game, with its light edge. It is as large as the picture has room for, 400 px high at 1280x720 and 200 px at 360x640. Where the room is short the words go first, then it gets smaller, and it is never cut; under 66 px it is gone, and the page says that a larger window helps. The way back is always above it.
- **When nobody comes** for 45 s, the page says what may be in the way: another Wi-Fi, a guest Wi-Fi, a firewall. Without a home network it says so, and whoever goes back and comes again tries anew, as long as nobody has come in with the code.
- **Where the game is** they are told on the line (`game/where`, `game/there`) after the Yes: an address with a random part of 128 bits, on the same server. The files are those of this one game, in memory, laid out when the door opens and anew for every run (`LaidOutGame`). The page draws the first map at once and fetches the others while they play. The page asks in the same breath in which it is let in. The host has the line only a moment later, so a `DeviceLine` keeps the first messages until somebody listens (`LineEvents.hold`); before that such a question was lost now and then, and the guest waited for ever. The server lets libsoup listen by itself (`listen_socket`): a connection handed to it (`accept_iostream`) is closed after one answer without a word, and a file asked for over it at that moment is lost.
- **It finds back by itself.** A phone whose screen goes dark stops the page, and its system cuts the line without a goodbye. The place waits as for an app (`RETURN_MS`), so the page tries every second with its ticket and `onlyBack`, and nobody is asked. The last picture stays with "One moment, we are looking for Mia …" over it; after 15 seconds that gets the page to itself, with a way to stop. Whoever stops while nobody hears it says goodbye when the others are there again. `Reach` notices the sleep: between two looks more time went by than anybody waits, so the line has two seconds to say something. `way-back.ts` and `reach.ts` are the same code as in the app.
- **When the page is loaded anew** is decided by the page. It has to be for another game, since a page has one canvas, and where a browser opens no line any more after its sleep though the page itself still answers, as was reported of an iPhone. Before each time it asks for its own address (`isSomebodyThere`), or the browser would show a page of its own about servers. When nobody answers it stays: "There is no game there right now." While somebody looks at it, it asks again every three seconds, and takes them to the way in as soon as there is a door. That door has another code, so they type it or point the camera at the picture once more. The page goes only once the music is let go (`VisitGame.stop`): one that still loads is silent at once, but WebKitGTK can lock up for ever when it is taken away in the middle of that (`endStream`).
- **Whether it is still the same game** shows in the address: the same files stand at the same random place until they are taken back (`HomeServer.share`). Whoever slept over a new run gets the new game.
- **What a page cannot do** is look for a leader who has another address by now. Then the camera helps, and the page asks whether both are still in the same Wi-Fi.
- **The page keeps** the name they gave, whether the letters are large and what they set about the sound (`guestOptions`). Less motion follows the device and needs no keeping. The code and the ticket are kept as well (`GuestPassKeeper`): in the past of the tab, and in the storage of the browser for as long as the place is kept (`RETURN_MS`), so that somebody who closed the tab by mistake opens the address again and has their place. They are never in an address or a log. So a page that is loaded anew, or opened anew in that time, says "Your place is still kept for you." with "Keep playing", and a press leads back in without a question at the leader's. It says so only as long as the place is kept: every ten seconds the page notes that it is in (`GuestPass.seenAt`), for a browser keeps nothing that is said while it leaves a page. After that it asks as it does at first, and deletes what was kept. When the first page is still open somewhere, the place goes with the one they pressed on last: the other one reads from the storage that it is elsewhere and stops looking for it (`isElsewhere`), or the two would take it from each other for ever. The name, the code and the ticket are asked for by nobody [between two runs](#between-two-runs), either. The run, the bag, the coins and every save are the leader's.
- **Nothing is encrypted.** A browser in a home network has no certificate for such an address, and a warning about one is nothing to teach a child. Whoever reads along in the same network sees names and moves; nothing else crosses.
- **The page is no secure context** for the same reason: the screen may go dark, and Firefox gives it no gamepad.
- **It fills the screen** from the tap on "Knock" or "Keep playing" on. Only a page that came by itself, for the next run, has to ask, and the way back into the run does not wait for the answer. The rules are those of [every game in a browser](runtime-modes.md#the-whole-screen-in-a-browser).

**What the server gives, and to whom.** It is there while the door is open or somebody is in, and listens at the one address of the home network, not at all of them. It knows the page, the game under its random address and the socket, by name from a list; there is no folder behind it that a path could leave. Everything else is refused, each with a spec of its own (`home-server.spec.ts`):

| Who | What happens |
|---|---|
| a name of a host that is not this address (DNS rebinding) | 421, also for the socket |
| a page of another website | no socket, no picture or script of ours in it, no frame around it |
| anything but `GET` and `HEAD`, or with a body | refused and cut before the body is read |
| too many requests or callers of one device | 429, or cut |
| somebody who connects and says nothing, or never ends a line | cut after a moment |
| wrong codes | ten in a minute, then nothing of that device is read |
| a message that is too large, or too many | the line ends, as with any other line |

A person's Yes is asked for behind all of that.

**What it costs the leader.** Laying out the game takes a moment in which the page that waits stands still, so it is done when the door opens and not when somebody comes. With `games/harvest` the longest time between two pictures was 32 to 90 ms while a page and the game loaded, and 120 to 200 ms when a run begins on the same PC without anybody.

#### The clock of the picture

The picture is 100 ms behind the newest state, so there are nearly always two states to glide between, also when one got lost. `PlayClock` takes the time from the message that was under way for the shortest time and gives way by 2 % when the line becomes slower. Events carry their time and are played when the picture gets there, so a hit is seen where it was dealt. Nobody glides over a hole of more than 250 ms, nor where the leader counts a jump (`jumps`: a scene was skipped). A sound or a swing more than a second late is left out.

#### Whose eyes

Camera, purse, news and mood follow one hero; the hearts of all who play stand in one list. `whoseEyes(scene, localPlayerId)` says which: one's own, or, where nobody plays, the one that is watched: the first of the run, and when that one goes, the next who is still there. `whoPlaysHere` says whom the hands steer, which is nobody then. `heroesPlayedHere` names all who are played at this device: they share its [one picture](runtime-modes.md#one-picture-for-a-group), and only they are held at its edge. On the device that leads, the hero of somebody who plays over the line is not among them: they have a picture of their own and may walk out of this one. Their seat does not count as a second one there either (`isShared`), so whoever plays alone at the device that leads keeps all its keys, gamepads and menus. No system asks for it in another way. Ids of players are the leader's, and every device calls its first player the same, so an id alone never says whose hero it is. The number that gives a hero their ring and figure crosses with them, since the seats of another device say nothing about it.

#### What somebody sees who looks on

| The leader | The other device |
|---|---|
| shows a text | the text at one's own pace, until the leader closes it, or for whoever plays along and came in later until they have read it; with two or more heroes, the number of whoever has the turn |
| chooses an answer | the question with the chosen row marked for half a second |
| has paused, or a menu is open | "The other player has paused.", and a button to their own menu |
| is asked about one more at the door | "Somebody else wants to play along. It goes on in a moment." (`View.isAsked`), never who, and the same button |
| is on the title page | "The other player is choosing a game." |
| has lost, or is at the end | the same page after 0.7 s without buttons: "The other player decides how it goes on." |
| says nothing for 2 s, or has ended the run | "One moment…", and the same button |

A pause and a page nobody sees still send a sign of life every half second, as far as the browser lets a hidden page do so.

**Only silence counts that a device was awake to hear** (`play-line/silence.ts`, at both ends). A slow phone that builds a map may stand still for three seconds, and what the others said meanwhile is read after its next frame. By the clock alone that frame took them for gone: a guest lost the turn and with it the answer they had given, or had "One moment…" flash up over the question they were tapping on. So one step from frame to frame counts for a second at most.

#### What it costs

`games/harvest`, one minute of walking about in the garden, the village, the forest and the hall, measured under GJS: 2.7 to 4.5 KB a second for each who looks on, 20 messages a second. The leader spends 0.02 ms a frame on it, with one or with three. Coming in takes about 2 KB.

Over a real line on one machine, from Firefox to another Firefox and to a GTK window, about half a minute from the title page through talks and a door: both show the hero 100 ms late, as meant, and at most 0.12 of a tile beside that in 99 of 100 frames, for 4.6 to 5.2 KB a second. `node scripts/look-on.mjs firefox gjs` measures it anew. Two devices far from each other add their way; nobody has measured that.

#### Their own menu

Whoever plays along or looks on has [a menu of their own](runtime-modes.md#a-menu-over-the-run), and nobody waits for them while it is open: the leader does not even hear of it. Of its pages only the bag says anything on the line. For the leader the hero just stands, and `play/hands` goes on, so the seat is not taken for one that is away. A text that is theirs waits, as for a slow reader. The level of each hero crosses with who is there (`Cast`), only to be read.

**The bag is theirs, and the leader decides.** What somebody picks goes up as `play/bag { scene, row }`, and the leader says `BAG_ROW_PICKED` for whoever has that line, as if they stood at its own menu. What comes of it is in the save record, so there is no answer of its own.

- A potion closes the menu and works in the game that goes on. Gear changes on the page, which stays open and has the new words as soon as the record is there.
- **When nothing can be used, the row says why:** after the talking, back on one's feet, or when the game goes on. `bagRefusal(scene, playerId)` is the one place for it. The page asks it, and so does the leader, whose word counts: a page is always a little behind.
- **Nothing doubles.** The row says what is to be done as well ("take off the sword"), so a second press on a slow line finds nothing left to do. What was meant for the map before a door counts for nothing, and the thing is still in the bag.
- **What is gone at the leader meanwhile does nothing**: the row is looked up in the bag as it is there. The page has the new words with the next record.
- **On a silent line** what was picked comes late, once. After two seconds the page says that it goes on later and asks for nothing more. After three (`AWAY_MS`) the hero waits off the map, and what was asked for before is forgotten: the thing is still in the bag.

Spec: `engine/guest-bag-in-a-run.spec.ts`.

#### Skipping a scene

Whoever began it skips it, and anybody where nobody did, as [at one screen](runtime-modes.md#whose-turn-it-is). `View.skip { number, isWorth }` says that the scene can be skipped now, and `View.turn` whose it is. The control stands there on the device of whoever may, and a tap or Escape goes up as `play/skip { scene, number }`. The leader takes it if that list still goes on, nothing is paused and it is their turn, and then says `SKIP_REQUESTED` itself. With a question open nothing happens. Where two press in the same moment the first one heard counts. The second finds that list skipped already, and never touches the next one, which has another number. So a press that waited on a silent line does nothing once the leader has gone on.

A skip moves several bodies in one moment, so the state that follows it says that nobody glides there (`jumps`). The rules are in [`action-sequencer.md`](action-sequencer.md#skip). Spec: `engine/guest-skip-in-a-run.spec.ts`.

#### A hero of one's own

A guest who plays needs their own hero to answer at once: their device moves it by itself and is put right when the leader disagrees. Without it every step comes a whole way there and back late. `OwnHero` does this for the one hero of the guest; all other bodies are shown as with somebody who looks on.

- **The seat.** `playAlong` asks for one, and the leader gives the next free number: a seat of the kind `line`, which brings the hero as every seat does. With four players, or in a game for one, there is none, and the guest looks on (`Onlooker.plays` is null).
- **Put right.** The leader says with each place up to when it has walked what the guest pressed (`playedMs`). The guest compares that place with where their own hero was at that time, and spreads the difference over 100 ms; more than 16 px, or a jump the leader counts, is put right at once. So is what a wall or somebody in the way takes back: little by little they would never get past it. The steps the leader has not heard of yet are gone again from the leader's place, with the walls and people on the way (`gone-again.ts`), or a guest who holds a button against somebody would see their hero walk on beyond them. The way they look is put right, too, for whoever turns in the moment a text opens at the leader has not turned there; a turn the leader may not have heard of yet stays.
- **Others are where they are, not where they are seen.** The picture is 100 ms late. What the guest's hero bumps into is the newest tile each body holds, or they would walk into somebody who stands there already.
- **When a scene has the hero.** A lock, a pause or a page stops them with the newest word, before the picture gets there. That word may come while their map is still being built, and then counts more than the state the map is built from: or a guest would stand still for good after a scene that ended just then. While a step of a scene walks them (`MoveRouteComponent` on the leader, `onFoot` in the state) they are shown like any other body, and after it they are the guest's again.
- **Nothing heard.** The leader lets the hero stand after 0.3 s without a word of the guest, and after 3 s takes them off the map; the seat waits ([§ Letting somebody in](#letting-somebody-in)). With the first word they are back beside the others, with their bag. The guest's hero stands after 0.5 s without a newer state (`NO_NEWS_MS`), or they would only have to be thrown back. No frame counts for more than 0.1 s of it, for after two long ones in a row the newer words only wait to be read: with a guest who stutters, two engines under GJS stood 18 to 26 times a minute with the button down by the clock alone, and 0 to 2 times so. At four frames a second they stand after 1.25 s, and after a sleep (over a second without a frame) at once, until they hear how the run is.

#### Whoever plays along

What a guest presses goes to the leader **by time and not by frame**: "from this ms of my run on, my hero goes that way". Two devices never have the same frames, one has 30 a second and the other 144, and even two with 60 have a long one now and then. The leader walks the hero that way for as long as the guest did. The two ends are `HandsOut` and `HandsIn`; `LineHandsSystem` and `LineStepSystem` put them to the hero on both devices.

- **Told again.** A message goes over the fast channel at once when the way changes and else every 33 ms, and says every change of the last 150 ms. One that is lost is in the next.
- **A little late.** The leader is 66 ms behind the clock of the guest (`PlayClock`), so that a change is nearly always known when it is wanted. In a step in which the guest turned, the hero goes the mean of both ways, and looks the way the guest turned last in it.
- **One wish for both.** The way is rounded to one of 64 and the strength of a stick to one of 8, or a trembling thumb would be a new way in every frame. The guest walks their own hero by the rounded one too.
- **Presses are counted.** Action and swing say how often they were pressed in this scene. None is lost with a message and none counts twice; one older than 0.3 s counts for nothing.
- **A press at the door is kept.** While the map behind a door is built at the guest, the picture of before stays and nobody is steered in it. The last press of the action button is done once when their hero stands on the new map, if it is at most 0.3 s old by then (`PressMeanwhile`). The page "One moment…", which comes after 0.3 s, changes nothing about that, for it hears no key until somebody can have read it; a press that opens the menu there is none for the hero, and neither is one that reads a text in the old picture. A swing is not kept. Spec: `engine/press-over-a-door-in-a-run.spec.ts`.
- **Nobody is faster by saying so.** A step of the leader's takes at most 1.1 times its length from the clock of the guest. A larger gap, because one of the runs stood still, is not made up for.
- **No word, and the hero stands.** They go on as they went for 66 ms past the last thing that was told, so that a lost message does not halt them, and no farther. After 0.3 s nothing is done for them any more. Here, too, a frame counts for 0.1 s of it at most and a sleep in full (`frameAwake`): while the leader stutters the next words only wait to be read, and the steps that were told go on. By the clock alone a guest was put back by over a tile 9 times a minute with the button down, and 3 times so (two engines under GJS, a leader with long frames). Until the line itself notices, they could go on for up to 26 s.
- **What is told late is still gone.** One frame of a slow phone can take half a second, and only then does it say what its player did in it. Their hero goes that way a little later, one step after the other, up to a second late. While they walk they catch up by a tenth, and over time in which they only stood at once. Who is further behind loses what is over the second, and only that: the last second is still gone. It is a second of steps: whoever walked to a door and then stood loses none of the way, unless it is older than 2.5 s by their clock (`OLDEST_MS`). So whoever leads may see a hero go a way of up to 2.5 s ago, for no longer than a second. A button they pressed in the part that is left out is pressed once at the cut, and a way they hold there goes on. The guest sees their hero put back once by that part, gliding where it is less than a tile and else at once. If the line was gone they go on from where they are then, and what they pressed before is forgotten. The leader knows the one from the other by the clock of the guest: words that come late have no hole between them, and after a line that was gone those in between are missing (`HOLE_MS`). If the leader let that time pass instead, the hero of a guest with long frames would be thrown back by tiles, and a press meant for somebody would reach whoever stands beside the old place.
- **In a talk they say what they mean and not which key.** Each device turns the pages at its own pace. Who has read the last one of a text that is theirs, or picked an answer, says so on the sure channel (`play/reply`: scene, number, and the answer if it is one). The message does not name who says it: the leader knows whose line it is, and asks `isTheirTurn` as for its own keys ([`action-sequencer.md`](action-sequencer.md#what-each-peer-runs)). The box stays until the leader has closed it, so a word that did not count can be said again.
- **Whose turn it is** crosses with the view (`View.turn`), and `replyTo` says on every device whether its hands have a say. While a guest who is there has the turn, nobody at the leader can read on for them; nothing heard for 3 s, and the first at the leader goes on ([`runtime-modes.md`](runtime-modes.md#whose-turn-it-is)). A list nobody began is read on by anybody, on any device.
- **The leader says up to when they have walked** (`HandsIn.playedMs`), and the guest compares that place with where their own hero was then, not with where they are now.

Measured with made-up devices in the open, at 150 ms there and back and 2 % loss: with 30, 60 and 144 frames mixed, the guest's hero is off by more than one pixel at most 1.3 times a minute; at 300 ms and 10 % at most 3.1 times. Telling the last six steps of the guest instead was off some 500 times a minute, because a step is not equally long on both. A guest sends about 5 KB a second.

Two whole engines under GJS with a made-up line between them, 40 s of walking about in each of 36 cases (30, 60 and 144 frames mixed, 50 to 300 ms there and back, up to 10 % loss):

| How often a minute the hero is put right by | more than 1 px | more than 4 px | the most |
|---|---|---|---|
| in the open | 0 to 1.5 | 0 | 2.3 px |
| among walls (6 % and 18 % of the tiles) | 0 to 27 | 0, once 1.5 | 6.5 px |
| in the open, one frame in 60 takes 70 ms | 0 to 24 | 0 to 6 | 8 px |
| among walls, one frame in 60 takes 70 ms | 1.5 to 36 | 0 to 4.5 | 17.9 px |

Beside walls it is more, for the two do not come round a corner in the same step. Beside people who walk about it stays under 4 px up to 150 ms but for one case; at 300 ms with 10 % loss it is up to 12 times a minute more than that and at most 25 px, where the guest slips past somebody who held them up at the leader.

**Over a real line** on one machine, a page of Firefox and a GTK window as leader and guest in every order, both walking about in the village of `games/harvest` among its people, a minute each by keys and by a finger, 60 frames a second:

| There and back, and lost, beside what this machine takes | more than 1 px | more than 4 px | the most | the guest is late at the leader | the leader is late at the guest |
|---|---|---|---|---|---|
| nothing | 3 to 9 times a minute | 0 to 3 | 11 px | 85 ms | 105 ms |
| 150 ms, 2 % | 0 to 20 | 0 to 9 | 17 px | 160 ms | 180 ms |
| 300 ms, 10 % | 4 to 20 | 1 to 16 | 19 px | 240 ms | 255 ms |

**The swing** is shown and heard at the guest in the frame they press (`MeleeAttackSystem` runs there, too), and `Onlooker` leaves out the leader's word about it. Whom it hits only the leader says, by where everybody is there, so the blink, the push and the hearts come a way there and back later. How often the two differ, counted over a real line between two GTK windows, two heroes who fight four enemies in the hall of `games/harvest`, about 200 swings of the guest in each case:

| There and back, and lost | reach | hits on the guest's screen and not at the leader | the other way round | not swung at the leader |
|---|---|---|---|---|
| nothing | 1 tile | 3 % | 2 % | 2 % |
| 150 ms, 2 % | 1 tile | 5 % | 5 % | 1 % |
| 300 ms, 10 % | 1 tile | 17 % | 2 % | 2 % |
| nothing | 2 tiles | 6 % | 0 % | 1 % |
| 150 ms, 2 % | 2 tiles | 8 % | 1 % | 1 % |
| 300 ms, 10 % | 2 tiles | 5 % | 1 % | 1 % |

A swing is not swung at the leader when it was pressed right as the one before ended: the two clocks differ by a ms or three.

**What they carry** is seen at once as well, and the leader still decides. `OwnLoad` works out by the same function as the leader (`loadByAction`, `loadByOther`) what the press will do, and shows it. That is a guess, and it holds until the leader has heard the press, which `Places.playedMs` says. From then on the leader's newest word counts, whatever it is:

- **The same:** nobody sees a thing. The leader's `THING_THROWN` is left out, for that throw was seen and heard already.
- **Something else** (somebody was quicker, the thing has moved, a hit): the thing goes from where it is seen to where the leader has it, over another head or down to its tile. When the newest word has it over somebody else's head already, nothing is waited for, or lifted in the first place.
- **At one place only.** While the guess holds, the picture has the thing nowhere else, and after it the things that were touched are shown by the newest word until the picture, which is late, has got there.
- **Not in the save.** The guess only corrects what is shown of `Places`. The record comes from the leader, and nothing at the guest writes into it.
- **The leader's alone** are whom a throw hits, that a pot breaks and what was in it. They come a way there and back later, so a pot lies whole for that long.

Two whole engines under GJS, 60 frames a second, from the press to the frame in which it is seen; the same for a lift, a throw and putting down:

| There and back | before | now |
|---|---|---|
| 50 ms | 270 ms | 32 ms |
| 150 ms | 370 ms | 32 ms |
| 300 ms | 520 ms | 32 ms |

Specs: `engine/own-load.spec.ts`, and `carryOverALine` at random looks after every frame that each thing is at one place.

From a key or the thumb to the first step of the own hero it takes 20 to 30 ms, however long the line is. Whenever both stand, both devices have each hero at the same place, to a fifth of a pixel. `node scripts/play-along.mjs firefox gjs --stroll 120` plays the first part of the story over a line and measures it anew, `--late 150 --loss 0.02` with a worse one. Two devices far from each other nobody has tried.

## Solo mode (no peers)

When the user opens a project alone, no peers connect. The op-log machinery is still **engaged locally** — operations are issued, sequenced (by the local peer trivially), applied, and stacked into the undo log. They just don't broadcast anywhere.

The architectural payoff: "local solo" and "host of a session of one" are the same code path. When a second peer joins later, nothing about the local mutation flow changes — the broadcast layer just suddenly has someone to talk to.

## Replication strategy: components and systems

Two questions, two places. **What travels** belongs to a component, by the convention below. **Who works it out** belongs to a system: each one of a run says whether it `shows` (on every device), `senses` (only where somebody sees the map) or `decides` (only on the host), and a scene that looks on is built without those that decide ([`game-systems.md`](game-systems.md#shows-senses-or-decides)).

```ts
// editor — replicated via editor op-log / project-ops
ObjectPlacement                  // shared (object.place / object.remove commands)
EntityDefinition (in library)    // shared (__project/entity.upsert / entity.remove)
LayerData                        // shared (no layer commands yet — joiners get layers via snapshot)
SpriteData.tileProperties        // shared (via __project/spriteset.update descriptor ops)

// game — play-line/how-state-crosses.ts has the answer for every component

// local-only — never on the wire
ActiveToolComponent              // per-user editor state
SpawnOverrideComponent           // per-user editor state
EditorModeComponent              // per-user runtime mode
```

For what is edited this is a convention, used when a change is reviewed. For a run it is a list that has to be complete ([What crosses](#what-crosses)), and so is it for systems: `systems/looks-on.spec.ts` fails for one that does not say its kind, and for a scene that looks on and still changes the save record.

## What we DON'T do

Decisions captured here so future PRs don't relitigate:

- **No CRDT** — neither yjs nor Loro. The op-log mechanism is **not** a CRDT; it relies on the host to order operations rather than letting them merge commutatively. If we ever want offline-collab merges, we'd revisit. (See Open questions.)
- **No Operational Transform proper** — OT requires symbol-level operation rewriting. Op-log with host-sequencer is simpler: ops are atomic, host validates + orders, never rewrites.
- **No lockstep multiplayer** — would require bit-exact determinism across architectures. Host-authoritative is enough.
- **No rollback-netcode** — killer feature for fighting games; overkill for our tile-based RPG.
- **No dedicated server** — Player 1 hosts, per requirement.
- **No P2P mesh game state** — authority is centralised to Player 1; other peers are clients.
- **No mid-stream editor schema migration** — if the project file format changes between sessions, peers must agree on the schema before joining (host's schema wins; mismatched peers reject the connection with an explicit upgrade message).

## Solo-edit ↔ collab transitions

The user spec: "Solo-Editing soll gehen, aber Collab nur online".

Three transitions matter:

1. **Solo → Collab (as host)** — user invites a peer. Local peer becomes host. The op-log already exists (all solo ops have local seqs). On peer-join, host sends full project snapshot at current `seq`, then continues broadcasting subsequent ops. The new peer has the same state.

2. **Solo → Collab (as joiner)** — user joins another peer's session. Their local project is **closed first** with a save prompt; the joined session's project supersedes the local one. We do not attempt to merge a local-edited offline project with a remote session — that's CRDT territory we explicitly declined.

3. **Collab → Solo** — either side ends it, or the connection breaks. Each keeps their game as it is at that moment; the guest's is a normal project on their own disk from then on. See [Ending a session](#ending-a-session).

Host migration (one of the remaining peers becomes host) is deferred to a later phase.

## Pair-Editing UX (v1)

v1 ships the simplest collaboration shape: **ad-hoc pair-editing**, optimised for "I'm working on something, come look + edit with me." Inspired by the Figma flow but kept minimal — no Discord, no permission roles, no voice. Two flows:

### Host invites

1. User has a project open in the maker. The game view and the primary menu both carry **Together** (`win.share-session`, `system-users-symbolic`; in a game that several can play it is called "Make together" everywhere, so nobody takes it for playing) — a dialog, not a popover, because it is presence-first rather than a session-machine wizard.
2. Open Together → `apps/maker-gjs/src/widgets/together-dialog.ts`, a pure renderer of the `TogetherPresentation` derived in the gi-free `services/together-model.ts`:
   - **People** always exists — solo it is one row, you. Each row carries the participant's colour dot, and a peer whose location is known can be followed.
   - **Invite** is the only group that changes shape: solo it offers "Start sharing"; while sharing it shows the room code and a copyable `pixelrpg://join/<code>` link; joined it names the host.
   - The host's display name and colour are preferences (`collab-name` / `collab-colour`), edited in Preferences → Together rather than in the dialog; the colour defaults to a hash of the name into the eight-colour palette, so somebody who comes back is the same colour (before a name is chosen, of the peer id). Two people in one session never have the same one (`sync/session-colours.ts`): everybody announces the colour they would like, of those who want the same the first by peer id keeps it, and the other takes the next one nobody wants or has. Each side works that out from the same presence frames, in `AwarenessManager`, whose peers and `localColour` carry the result; Preferences keeps showing the wish. The name is asked for at the first share or join (`services/name-asker.ts`), with a neutral one filled in ("Fox"): the name of the computer's account is often a person's full name and never goes out.
3. The maker starts the local WebRTC offer endpoint and publishes the Avahi mDNS service: with names when **"Visible to devices nearby"** is on (Together or Preferences), else findable by its code only. The switch takes effect at once. A game keeps its code (`SharingCodes`, `$XDG_DATA_HOME/pixelrpg-maker/sharing-codes.json`): after a crash or a break friends get in with the one they have. "Stop sharing" ends it, and so does hiding a game that everybody nearby could see: the next share then has a new one. Relay signalling is keyed by the room id once a relay endpoint is deployed.

### Joiner joins

One dialog, **Join a game** (`win.join-session`, `widgets/join-dialog.ts`, owned by `services/join-controller.ts`): a field that takes the bare code or the full `pixelrpg://join/<code>` link, and below it the games nearby. Nothing in it moves by itself: a new game goes to the end of the list, and one that is gone stays in its place, greyed, until the dialog is closed. It is reached from

1. the start page, which also lists the games nearby itself (tap → join; a row keeps their place while there is none, so that a game that is found moves no card under a finger),
2. the primary menu of an open game,
3. a `pixelrpg://join/…` link in any browser or chat client: the `x-scheme-handler/pixelrpg` desktop entry launches the maker (or focuses the running one), the dialog opens with the code filled in and joins at once.

The dialog closes only when the join worked. A code that was not found stays in the field with the reason below it. The open game goes the way it goes for "open another game" (`ProjectLifecycle.leaveGame`): it is asked about and saved before anybody connects, and replaced once the copy is here.

The host needs an open project, not an open map: the copy is made from `GameProjectResource`, so a host on the world page can be joined.

#### Two versions of the app

An app passes over an edit it does not know and tells nobody, so what a friend made is missing there, and gone for both when that app is the host. Therefore two apps build together only with the same `PROJECT_SNAPSHOT_VERSION` (`packages/engine/src/sync/project-snapshot.ts`, with the list of what each number stands for).

- **When to raise it:** when an app of yesterday would pass over something that two people make together: a new `__project/*` or `__session/*` kind, a new command, action or condition, a field that changes what one sees. Raise `LINE_VERSION` (`device-line.ts`) with it: whoever plays along gets the same copy, and is told at the greeting instead of after the download. `wire-words.spec.ts` fails for a new kind, command or action and does not compile for a new condition; for a field nobody reminds you.
- **How it is asked:** the guest names its version when it asks for the game (`SnapshotRequestOp.version`). For another one, or none, the host answers with its own number and nothing of the game (`SnapshotExchange`). A guest looks at the number of the copy before it writes a file. Until the guest has asked in our version it is not in (`CollabSession.letIn`): the session does not begin, nobody hears of them, and who builds already goes on.
- **What the two read:** the guest “Your two Makers do not match. Update both of them, then try again.”, the host the same after “Somebody wanted to join, but …”. The room stays open.
- **An app from before 14** never looked at the number when building together, whatever this document said. As a guest it is turned away all the same, reads “Joining did not work. Please try again.” and has written nothing. As a host it does not know why its guest left; the guest does.
- **One check for both readers:** what an app takes of an entity, a flag, an item, a routine or a task from another device is in `sync/project-ops/records.ts`, for who builds along and for who plays along, and both take what the file takes. They differ in one thing: a person with a fault stays with who builds along, and a run, which makes bodies out of them, refuses them. A component of a newer app is no fault (`records.spec.ts`).

**Getting the copy.** The joiner connects, asks for a snapshot, writes it to a new folder `$XDG_DATA_HOME/pixelrpg-maker/shared/<roomId>` and opens it (`opening-copy`, then `connected`). Edits that arrive meanwhile wait in the session. The project and its maps are copied in one moment, before the first picture is read (`snapshot-capture.ts`): a map has its name in both, and when only one had the new one, the edit that follows would look done. The host stamps `ProjectSnapshot.opWatermark` (its next command `seq`) in the same moment as it brings the painted tiles into the data; the joiner drops waiting edits below it. An edit made while the host still reads its pictures can be in the copy and also sent after it, so every command must converge when applied twice (paint and erase set absolute state, place and remove key on stable ids). The host first settles who a returning person is, then waits up to five seconds for sheets that are still loading; one that takes longer goes along as its file says. Only a sheet that cannot be read is left out. The joiner gives up when nothing of the copy comes for 10 s (`SnapshotExchange`), however long the whole of it takes.

**Coming back.** Every join writes a folder of its own (`<roomId>-2` when the name is taken), so nothing is written over what a person made. `SharedCopies` keeps the list `shared/copies.json`: which game a copy is, and a checksum of its files from the moment both had the same game last (written with the copy, renewed when the session ends and, for an app that is killed, each time the host has asked whether both have the same game: `in-step`). Once the new copy is open, an earlier one of the same game is sorted out:

| The earlier copy | What happens |
|---|---|
| is as it was when both had the same game last | it goes to the trash (deleted where the disk has none), the person goes on in the one copy |
| was changed since | it stays as "Meadow (your version)", "(your version 2)" … in the list of recent games and for good among "All my games" (`services/all-games.ts`), and the guest is told so |

Two versions are never merged. When in doubt a copy counts as changed: the line broke or the host left while an edit of the guest was not confirmed (`CollabSession.mayLackEdits`), the two games had come apart, something could not be saved, or the app was killed before the host had been quiet for three seconds. A new map, sheet or picture, and taking one out, is no edit of a map or the record, so the host counts these apart and says the number with its question about the project (`PROJECT_CHECK_KIND`, `wholes`). It asks only once no file is on its way from that guest, so a sound whose name was confirmed is there as well. An older host does not say the number; after one of these only an end with a goodbye is sure then. What was in the files is noted each time both are in step (`FolderDigest`): only files that changed are read again, a big one bit by bit, for somebody may be painting. Which game it is says `ProjectSnapshot.gameId`: an HMAC of the host's project folder and its birthday, keyed with the machine id (`services/game-id.ts`), the same under every new code. A host whose disk keeps no birthdays sends none; then only the same code finds the copy. Saved games lie outside the folder, by project id, and survive.

**The way back.** `copies.json` also has the host's name, so a copy leads back to the friend (`SharedCopies.wayBack`), over the end of either app. `WayBackController` keeps it for as long as the copy is open and nobody is connected:

- Together has "Not connected to Mia" with "Join again" above the invitation, and the pages World, Library and Game have it as one line at the bottom. The chip that shows who is here has a grey disc for the friend, on the map too, where there is no room for the line; it opens Together.
- The maker looks for games nearby meanwhile. When the friend shares again it says so once, with the same button. It knocks first (`SessionService.isAwake`): the network goes on telling of a laptop that was closed. While nobody answers it knocks again every five seconds and says nothing. A friend is known by the code, also where the game is hidden, or by the name of the friend and the game, for one who stopped sharing and has a new code. Names prove nothing, no more than in the list of games nearby, so a game with the code goes first. Right after a break it waits until the message about that is gone. After an end with a goodbye, or after "Leave", only a share that began since then counts: the network goes on telling of the old one for some seconds, and it is known by its port (`SessionService.joinedPort`).
- Picking such a copy on the start page asks first: back to the friend, or on alone. Who goes on alone, or left with "Leave", is not asked again until the friend's game is there, and has the way back in Together only. A version of the person's own (see above) has no way back.
- Who comes back is on the map they were on, also when the copy is a new one (`SessionCoordinator._goesBackTo`); where that map is gone they are asked to open one.
- A guest who gives up while the host still answers has not failed: the host says nothing about them.

**A host whose app was killed** finds nothing on the screen that says a friend was there. `SharingCodes` writes down who builds in a shared game (`withFriends`). When that game is opened again the maker says it once, with "Share again". It does not when the friend left by themselves, or after "Stop sharing". An app that was closed counts as killed: the friend may be waiting there just as well.

**What is in the copy is checked before a file is written.** Every path in a snapshot has to stay inside the project folder: where its files go, and also the paths *inside* the project, its maps and its sprite sets (`sync/project-paths.ts`), because the maker reads and saves by them later. Ids that become file names have to be plain ones. One bad entry refuses the whole copy, in `parseProjectSnapshot` and again in `applyProjectSnapshot`. A map file names its sprite sets from its own folder (`../spritesets/…`), so there `..` is fine as far as the project folder. Project ops that carry a path go through the same functions, or the path is made from the checked id. Saving a map is the one write whose place is read from the project file: `writeMapData` refuses one outside the project folder. **A new path field belongs in `project-paths.ts`.**

**What is in a file is checked as well,** in one pure module, `services/received-file.ts` in the engine: the path is one the project names and stays inside it, the ending is on a short list (`.png .ogg .opus .wav .mp3 .flac .txt .md`) and belongs to that kind of file, the first bytes fit the ending (a PNG has to be complete), and the size is within limits (a sound or a picture 10 MB, a text 256 KB, a picture 4096 × 4096, all files of a session 64 MB). A file that fails is left out, the person is told which, and the game opens all the same. Nothing is written over another file or through a link. The same goes for every game that is open, wherever it came from: the store reads, writes and deletes in the folder of the game only (`insideGame` in `project-store-persistence.ts`), and a link below it counts as outside. The folder itself may be reached through one. **A new kind of file belongs in that module.**

**A picture on the web** is allowed in a game of one's own. In a copy its address is replaced by the name of a file that is not there (`receivedSheet`): loading it would tell its owner who opens the game. It counts as a missing picture, also when the copy is opened again later.

**What a host gives away:** only what the project names and what lies in its folder itself. A file that only the other person named, by an edit of theirs, is not given to them (`SharedFiles._mayGive`), and when that file lies here already the name is not taken over either: otherwise a guest could name any file in the folder and ask for it, now or after the game was opened again. The exception is a file both have: an imported sound has a mark of its content in its name, and for an older name (`sounds/dog.ogg`), a title picture and a licence text the edit says the mark beside it (`marks`). When it fits the bytes that lie here, the name is taken over. Nobody can make that mark without having the file, and nothing is answered, so a guest learns nothing by trying. An older app says no mark, and its file is left out as before. A path that leads out of the folder, also through a symbolic link, is neither read nor sent: a picture is then missing in the copy, also in a sheet that is sent back because it is still used here; a map, a sheet or the project file elsewhere stops the join. `ProjectFiles` is that door for the copy, `insideGame` for the store, `readFileInFolder` in the maker for the rest. A sheet that was imported from another kind of picture travels as a PNG.

### Maps are opened and left

A session (`CollabSession`) lives longer than an engine. The maker starts an engine when a map is opened and ends it when the map is left, so the session is only told which one is there (`setEngine`, plus "one is coming").

Every map edit of the peer goes through one queue, `MapOpRouter`, one after the other, to exactly one of two places:

| Its map is… | The edit goes to |
|---|---|
| on screen | the engine (`applyRemote`) |
| not on screen, and somebody plays on it | its world and its data (`Engine.editOtherMap`, `engine/other-maps.ts`), on to everybody in the run, and the `ProjectStore` saves the map |
| not on screen, or there is no engine | the map's data, through a throwaway scene (`applyToClosedMap`), on to everybody in the run, and the `ProjectStore` saves the map |
| deleted meanwhile | nowhere |

One's own edit of a map that is not on screen (`ProjectStore.changePlacement`: the page of missing texts translates a sign, or an Undo in a toast) takes the same way: the same `editClosedMap`, the same saving, and `CollabSession.sendMapEdit` sends it with the same count as the edits made in an engine.

The queue stands still while an engine is coming, a map is being loaded or no project is open. That is what makes "lost" and "painted twice" impossible: the data of a map and its tiles on screen are never written at the same time. When the engine still holds the tiles of a map it does not show, `Engine.releaseMap` folds them into the data first, and lets go of them unless somebody plays on that map. In the middle of a map change it lets go of nothing: the scene being built already holds the tiles of its map, and what is painted there would no longer reach the data (a friend can ask for a copy at any moment).

The queue has a limit (`MAX_WAITING_EDITS`, 5000), far above what two people make while a map opens. Edits beyond it are given up, the ones already waiting are still applied, and both sides are told that their games are not the same any more. `SinkBuffer`, where changes of the project wait for it to open, has a limit too, with the same outcome. Both are counted for each line.

- **Undo** belongs to the map and lasts as long as the project is open (`EditHistories`, see [`editor-architecture.md`](editor-architecture.md)). A step undone after a visit elsewhere takes away only itself, so what the friend changed meanwhile stays. An undo of the peer travels as an edit of its own and works on closed maps too.
- **An undo leaves alone what the friend has worked on since** (`services/friends-work.ts`, `engine/careful-step.ts`). It counts as done, so the next one goes on to the step before, and the one who undoes reads one sentence with the friend's name.
  - A new or copied layer stays when the friend's tiles or things are on it, a new thing when the friend changed it, a moved layer when the friend moved it. Of a thing that was there before, only what is still as you left it goes back, and a redo is as careful (`utils/placement-edit.ts`, `thingTakenBack`): the friend's place, words or parts stay. A zone and each side of a map follow the same rule. Your own strokes on that layer are steps of their own and go one by one.
  - The undo of a layer move puts the layer beside the one it was beside (`LayerMove.from`, `to`), not at a number.
  - A step can be more than one edit (a copied piece brings tiles and things, a door its way back on another map). Each edit is asked for itself: what the friend changed stays, the rest is undone, and the sentence is said. On a map that is not on screen it is the same, also when this engine never opened that map (`GameProjectResource.getMapForData`).
  - What the undo saw goes along (`ifLike`, `ifAt`). Each side compares it with its map, in the host's order. If the friend's edit is in between, both leave the thing or layer.
  - If the friend's edit comes after the undo, the layer or thing comes back with it, on both sides, and the sentence is said then (`FRIENDS_WORK_KEPT`). Only what an undo took comes back like this; what somebody deleted stays deleted.
- **Cursors** say which map they are on. Leaving a map sends an empty one, so no pointer stays behind. "Follow" goes along to another map; the camera only looks where they point on the map that is open. Where nobody can go along, the banner on the map says so in the place of “Following Mia”: “Mia is playing now”, or on which page without a map they are (`SceneEditor.setFollowing`, `FollowedAway`). Nobody is taken out of a run of their own, and a new map can come later than the word that somebody is on it: Follow then goes after them once the run is over or the map is here (`CollabPresenceController.catchUp`).
- **Both change one thing on a map at once.** `PlaceObjectCommand` carries the thing before and after, and applies only the difference (`utils/json-edit.ts`), forwards and backwards. So one can move a sign while the other translates it, and an undo takes back only its own part. The place is one value, so nothing ends in the column of one and the row of the other. Where both changed the same, the later edit in the host's order counts, and the one whose choice did not reads that (`overruledOnMap`). A thing somebody deleted meanwhile stays deleted. A list that both changed keeps what both did. Records of the project follow the same rule, see [below](#two-people-edit-one-record).
- **Both paint the same place at once.** The host's order counts. The host stamps each of its edits with how many of the guest's it has in (`Operation.seen`; the guest does it as well, but only for [the message about what was removed](#two-people-edit-one-record)); the guest puts its own edits that the host had not seen on top again (`UnconfirmedOps`), which is what the host is about to do. Tiles go into the history below the guest's own new ones instead (see [Tiles](#editor-operation-vocabulary)). For the name of a layer, the size of the map, a thing and every change of the list of layers the guest first lifts its own edit off (`applyUnder`, `commands/lift.ts`): an undo asks what the name is, and a place in the list means something else once the friend added, moved or removed a layer. Done on top of its own result it would end differently from the host's.

**When a map still comes out different, it is mended without a word.** Three seconds after the last edit of a map the host sends the map's fingerprint (`mapDigest`, `__session/map-check`). The guest compares it when both have the same edits in. If it differs, or if an edit of the host could not be applied (`MapMender`):

1. The guest asks for that one map (`__session/map-wanted`).
2. The host waits for the end of a stroke of its own and sends the map as it is at that moment (`copyMap`, `__session/map-copy`): what an edit can change, with the tiles as runs, the history of the tiles and what undos took off. The channel keeps the order, so everything the host sent before is in the copy and everything after it is not.
3. The guest checks it like anything from outside (`mapCopyError`) and puts it into the queue of the `MapOpRouter`, between those edits. So it goes in at the right place whether the map is on screen, closed or in a test run, whose end it waits for (`TakeOverMapCommand`, which is no step and in no registry). View, selection and a stroke being drawn stay.
4. The guest's own edits that the host had not seen (`seen`) are made again on top. They reach the host as any other edit does, so they are neither lost nor doubled.
5. The host asks once more whether the two are the same.

**The guest's undo steps stay,** and none lays an old tile back. An edit the host has too is in the history that came along, and undo switches it off there on both sides. An edit the host does not have is on no map any more: its step does nothing (`TileHistory.isLost`). The other steps ask the map before they change it, as they do for every edit of a friend, and what came out different counts as a friend's work.

**Both are told only when that did not work:** nothing at all came for 10 seconds, the copy cannot be used, or the same map differs for the third time within ten minutes. Then both are told, as they are when a guest's edit could not be applied by the host, for that edit would be lost in silence. The guest has a button for it, "Get it anew" (`SessionCoordinator.getAnew`): out and in again in one press, and what they changed stays as a version of their own.

The project record has a fingerprint of its own (`projectDigest`, `__session/project-check`), asked for in the same way with counts of its own. Beside the record it covers each map name, music, mood, start map and sheet that was edited since the guest got its copy (`ValueOrder.text`); one nobody touched may still be loading on one side. Left out are the sounds (a side may refuse a file name and knows it) and the order and tile numbers of the sheets, which differ between two computers on purpose. The question waits while a new sheet of the friend is loading, because edits of that sheet wait for it and are in no count yet, and while a file of the friend is on its way (`SharedRecord.isFetching`). A whole sheet or map that comes or goes is in no count either. So a side that sends or gets one forgets the question it has (`MapCheck.outdate`), who sent it passes over those of the next three seconds as well, and the host asks again.

### Two people edit one record

The project record is what `__project/*` edits change in the project file alone: things, items, routines, tasks, flags, the hero, name and settings, credits, sounds, languages and the look (`sync/project-record.ts`).

- **An edit carries what it changed.** `item.upsert` and its four sisters hold the record and, for an edit, the record `before`. The receiver does to its own what turned the one into the other (`editedLike`, as for things on a map). So a name and a price set in the same moment both stay, and an undo (`upsertItem(before, after)`) takes back only its own part. When the two edits together are nothing the file takes, the sent record counts whole. That is so for the list of a thing as well (`withSoundLists`): one puts a step into an answer, the other changes it, and it would stand in two lists.
- **A list that both changed keeps what both did** (`editedArray` in `utils/json-edit.ts`). Steps, answers and whatever else has an id are matched by it: a new step stays behind its neighbour, one that somebody took away stays when the other changed it, and the order is that of whoever moved something. Lines without an id are joined like two versions of a text. A list of more than 500 entries (`MAX_ENTRIES`) still counts as one value, and then the loser is told.
- **Settings are records too.** Each block carries itself and its `before`, and is merged by the same `editedLike`: name (its other languages are properties) and properties, game systems (by system and setting), one section of the look, the hero. What is a list inside is matched by what an entry is, never by its place: credits and sounds by id (`editedById`), languages by code, with the first language as a choice of its own that always stays in.
- **A removed record stays removed.** Only an upsert without `before` makes one, and an entry of a list that is new in the edit. Who changed it in the same moment hears it (`removedUnder`, `removedUnderOnMap` for things, zones and layers of a map, with what was drawn on the layer): “… removed “Key”.”, with “Copy my words” when the lost edits wrote any. That needs to know which edits had not been seen (`EditsUnderway`), so a guest says `seen` too, on record and map edits. A host uses it for nothing else, and an older one passes over it; beside an older app nothing is said, as before. A page that was open says it by itself, and the window makes one message of both.
- **The host's order counts,** by the same count as for map edits: `seen` is on every project edit. The guest keeps the record as the host has it and its own unconfirmed edits (`RecordOrder`); what it shows is the one with the others on top. Map edits are put on top a second time instead (`UnconfirmedOps`); for a list that is not enough, a new task would keep the wrong place.
- **The same field at once:** the guest's edit wins on both sides, because the host takes it in last. So only the host can lose something, and sees it itself: the value it has is neither the `before` nor the new one of the guest's edit (`OnOverruled`). The store says it once (`overruled`), for things, items and tasks as well as for settings, with the words that lost to copy; the field shows at once what counts.
- **Values beside the record** (`sync/project-values.ts`): the name (each language by itself), music and mood of a map, the sheets it draws from, the start map, and each sheet. Maps and sheets have files of their own, but the edits follow the same rules: each carries its `before`, the host's order counts, and the host is told whose words were written over. The guest keeps a second copy of such a value only while an edit of its own is on its way (`ValueOrder`). In a sheet, a rename, an animation, a brush and what a tile is all stay when they cross; brushes and animations are matched by id.
- **The sheets of a map** (`map.spritesets.set`) are matched by id, so two people who each put one on the same map both keep theirs. A stroke travels as a global tile id, so the numbers of an added sheet must not depend on what else is there: `firstGidOfAdded` takes them from the sheet's id, 65536 to a sheet. That is simpler than numbers in the host's order: nothing has to move, no painted tile changes, and a stroke that is on its way means the same tile on both sides. Two ids can ask for one place, about once in 32,766 times; then the later id moves on when the lists are joined (`withOwnPlaces`), which both sides work out alike. A stroke with a sheet that has not finished loading is kept under its name (`findSpriteInfoForTileId`) and drawn when the sheet is there. The sheets a map began with lie side by side, and one of them can grow, with "Only here" on the drawing page for example. The number behind its last tile belongs to the next sheet then, so the new tile gets one apart from all others (`tileNumbers`), and no number that is in a hand or on its way ever changes.
- **A map renamed while the friend deletes it** is gone, and who renamed it hears it with the new name to copy (`RecordOrder.renamedUnder`). When the start map goes, each side would take the first map it has, so the host says which one it is (`_tellStart`).
- **What is still being read waits for nobody, but its edits do.** A sheet that has just come from the friend is read from its files, and edits of it wait until it is there (`_sheetsLoading`). Whoever brings a sheet in sends it before reading it: from then on it can be edited, and an edit that overtakes its sheet is lost for the friend. A new map is not read at all: its data is in hand, so it is there at once (`GameProjectResource.addMap`), and whoever deletes a sheet or a person right after finds it on that map too.
- **Nothing hangs in the air:** a sheet deleted in the moment the friend puts it on a map leaves that map (`DeletedSheets.withoutGone`), a thing on a layer that is gone is not placed, and a layer takes along what somebody put on it meanwhile. A map with either could not be opened again.
- **Not covered:** the place of a map's card in the atlas is taken as it arrives.
- **A form that is open for longer** saves the difference between what it held when it was opened and what it holds now (`saveItemForm`).

**A big record** travels with both states like any other: what does not fit into one message (64 KB) goes in parts (`PeerSession`).

### New ids in a shared game

Everything that gets an id gets it on the side that makes it, before the other side knows. Two people who both add a sign in the same moment would both call it `sign`, and one sign would be gone. So while a session is on, a new id carries five random characters behind its name (`sign-k3f9x`, `ProjectStore.idMark` → `markedId`). Alone, ids stay as plain as before (`sign`, `sign-2`), and an id that is in a file never changes. The name people see is not the id and gets no mark.

| What | Id made from | Could meet before | Now |
|---|---|---|---|
| Thing, character, the key made with a gate | kind or name | yes | marked |
| Item, routine, flag of a picker | name | yes | marked |
| Task and its own flag (`<task>-done`) | title | yes | marked |
| Map, new or a copy | name | yes | marked |
| Layer, new or a copy | "Layer 3" | yes | marked |
| Sheet, imported | name | yes | marked |
| Ground brush of a sheet | name | yes | marked |
| Sound, and its credit | file name | yes | marked |
| Zone, credit, placement, name of a tile edit | random | no | as before |
| Starter pack | fixed, the pack is found by it | same id on purpose: both add the same pack | as before |
| Flag that comes with a kind of thing | fixed, all chests share it | same id on purpose | as before |
| Language, game system, animation role, look section | a code | same id on purpose | as before |
| Step in a list of actions, answer of a question | kind | yes | marked, also when alone (`makeActionId`) |

### Somebody types while a friend works

Every text field that shows something of the project is a `ProjectField` (`packages/gjs/src/widgets/common/project-field.ts`); a new one must be one too.

- **A field with the cursor in it is not written to from outside.** It catches up with the project once it is left, if nothing was typed. One exception: its own words were stored with Enter and the friend's count instead. They come into view at once, unless somebody typed on.
- **A list to choose from belongs to one value of one action** (`ChoiceListOptions.place`, the id of the action in it). When a friend changes that action, the row is drawn anew and the open list goes on with it. When they remove it, the list closes with “… removed what you had open.” A row that is no longer there writes nothing: it checks the id of the action, for another one may be at its place by now (`EventActionListEditor._patch`).
- **Somebody in the field is told at once.** A note at the field (`FieldNote`) says what it says now and has a button that takes it. Where the friend's words replaced the ones just stored, it says what those were and puts them back on a press. The note takes neither the cursor nor a key, and goes when the field is left.
- **Words are stored whole:** when the field is left, on Enter, on Play and before the app saves or closes. One edit is one undo step, and a friend never sees half a word.
- **A field whose thing is still being picked** (`isOpen`, the words for collected tiles) stays unstored when it is left. Its host commits it when the picking ends; Play, saving and closing store it all the same.
- **Both write in the same field:** who leaves it last wins, and both then see those words. Who left it first hears it: “… wrote over it. Now it says “Gate”.”, with “Take mine”. The sentence names no moment, for the friend may have seen the first words and written over them later. Only the field knows that its words were typed beside the friend's note, so the edit says so (`ProjectOp.over`, `Operation.over`), and what was there before is in the edit already (`writtenOver`). The other side speaks up only if it wrote those words itself before (`RecentWords`, which keeps the texts and nothing else of the last edits), if the friend's edit is what holds, and if the field does not say it. An older app sends no `over` and passes over one it gets: it is as quiet as before. An emptied name goes back to what the project has; an emptied text is empty for both. The words of a tile are a list: what each of them added or took out counts, and nobody writes over anybody.
- **What a page shows is brought up to date, not drawn anew.** Where a row must be drawn again, `rememberFocus` moves the cursor and the words, stored or not, into the new one (`release` / `resume`), and the note comes along.
- **A page stores before it stops listening:** `finishTyping(this)` stands first in its `vfunc_unmap`.
- **The thing is gone:** `sayGone` closes what is open and says who removed it. Words that were not stored yet come with a button that copies them. When somebody brings the thing back, “… is back” takes the place of that sentence; the button for the words stays.
- The words are stored in an idle right after the focus has moved. Storing inside the focus change can remove the widget the focus is on its way to, and GTK then hangs.
- **A switch keeps its row.** Game › Rules makes its rows once and only tells them what changed (`RulesList`). A row made anew while somebody presses it would swallow the press, and the friend's change comes at just that moment.

The spec is one table over every kind of page, `apps/maker-gjs/src/widgets/typing-together.probe.spec.ts`.

### What a friend takes out of the hand

A tileset taken off the map, a ground removed from its sheet, a thing deleted from the game: whoever had it in the hand would paint with something else at the next tap. The hand is emptied (the tool goes to Select) and a message says which friend did it (`SceneEditorView.dropWhatIsGone`). `CollabSession.authorName` knows that only while the edit is applied. "Remove" in More tiles looks again when it is pressed: a sheet somebody has painted with since stays, and the open list says so.

An undo that finds nothing left to change names the friend whose work is there now (`WhoChanged`: the last friend at each tile, thing, layer and zone, as long as the session lives). Where it was several, or nobody knows, it says that things are different now.

### Ending a session

`__session/end` is the last message on the op channel. Whoever presses the button takes nothing in from that moment, not even what had arrived and was waiting; the state is back before the room and the line are closed. The other side first puts in what was sent before the goodbye, then says who ended it and that the copy stays. A line that breaks without a goodbye is told apart from one that was ended. The room outlives the lines: when the last guest leaves or the connection breaks, the host is back to `hosting` with the same code, and the guest can come back. While others are still there the session goes on, and only `guest-left` is said. Where the connection broke, the guest's message has a button for it, “Join again”, and [the way back](#joiner-joins) stays after it. Only the host's own button, opening another game or closing the app ends the sharing.

**A guest who brings in a sound and leaves in the same moment** would be the only one with its file, for files are asked for after the edit that names them. So the host hangs up only once it has the files, or when no piece of them has come for 3 s, and the guest's app still answers that one question while it leaves, for up to 10 s after the last time it was asked (`SharedFiles.lastGiver`): from the game as it was at the goodbye, whatever is open by then. Somebody who comes back meanwhile waits 3 s for it at most. A guest who closes the whole app stays for 4 s, and what did not arrive by then is missing in the host's game (`TODO.md`).

**Closing the app** is the same goodbye: the app stays until the other side has read it, half a second at most, or 3.5 s when something it made was not confirmed.

**An app that is killed, or a network that is gone**, cannot say goodbye. `PeerPulse` notices:

| What the other side sees | What it does |
|---|---|
| the signalling line is cut and nothing comes for three beats (3 s) | the session ends as lost |
| nothing comes for five beats, the line is up | shows "Reconnecting…", or "Waiting for Tom…" to a host with several guests; an app that opens a big map looks the same, so the session goes on |
| WebRTC gives up (about 26 s) | the session ends as lost |

Nothing else travels on the signalling line once both are connected, but the system cuts it the moment a process is gone. A relay that drops the line while both still talk does no harm.

### A map is deleted while somebody is on it

The question before deleting names who is there. Whoever is on the map when it goes lands on the world page and reads who deleted it, for host and guest alike (`maps-changed` with `byPeer`). On the World page, where a card comes or goes by itself, the same message says who added, deleted or brought back a map; several at once are one sentence with their number (`FriendsMaps`). Elsewhere nobody sees a card, and nothing is said.

### When joining does not work

A join rejects with a `JoinError` that says why, as far as a person can do something about it (`JoinProblem` in `sync/join-error.ts`): there is no such room, it is full, we are in a session already, they play and we build, no relay, no answer, and so on. The technical reason goes to the log only.

### During the session

- **Header avatar bubbles** — up to four faces, so three friends and the assistant all have one. Each is colour-coded to that peer's id; the colour also tints their cursor + selection-highlight on the map. Click a bubble → camera jumps to that peer's current viewport.
- **Live cursors** — every peer's pointer position renders as a labelled arrow on the map and (less prominently) on the atlas / cast / tiles views. Awareness-channel only (unreliable, throttled to 10 Hz per peer per § "Awareness payload size" open question).
- **Selection highlights** — the tile / placement another peer has selected gets a coloured ring in their avatar colour, so two users don't simultaneously edit the same thing without knowing.
- **No soft-locks, no approval prompts** — anyone can paint anything. Concurrent edits on the same tile end as the host orders them.
- **No voice, no chat** — out of scope for v1. The unreliable channel is reserved for awareness only.

### Out of v1 scope

| Feature | When |
|---|---|
| Permission roles (Owner / Editor / Viewer) | Future doc revision; today everyone who joins can edit |
| Per-scene soft-locks | Future, after first heuristic study of real-world conflicts |
| Voice / text chat | Future, behind a toggle — uses the same WebRTC connection |
| Comment pins / async annotations | Future — that's persistent-session territory, not ad-hoc pair-editing |
| Multi-room (one peer in N sessions) | Future — v1 enforces single-session-per-maker |

## Phase plan

Most of the shared work lands *implicitly* as we land the earlier object-system and editor-architecture phases (constraint enforcement at PR-review time). The dedicated phases are the actual collab + multiplayer features.

| # | Scope | Status |
|---|---|---|
| 0 | **Groundwork constraints** in earlier PR series — stable IDs audited, mutation API operation-oriented, `InputSourceComponent` introduced when player-movement lands, project schema kept transport-friendly (stable keys in arrays, no circular refs, JSON-serialisable) | **landed (groundwork)** (folded into editor-architecture Phases 2–5) |
| 1 | Op-log skeleton in `packages/engine/src/commands/types.ts` — `Operation`-shape, local sequencer (`UndoStackComponent.cursor`), `Command` applier. Solo mode only (no wire). | **landed** |
| 2 | Editor op vocabulary — `PaintTileCommand` + `EraseTileCommand` are the first entries; the op-log IS the undo log via `Engine.executeCommand` + `undo` + `redo`. Hook into `editor-architecture.md` Phase 5 is now bi-directional reference. | **landed** (initial vocab; grows as more editor mutations land) |
| 3a | **LAN + relay signalling** — `lan-signalling.ts` (in-app WebSocket server over `@gjsify/{ws,http}`) + `relay-signalling.ts` (relay client) + the standalone `apps/signalling-server/` relay. Room-keyed, stateless. | **landed** (LAN verified; relay server + client built, in the browser game too (`sync/relay-line.ts`), but the default relay endpoint is a placeholder — no deployed relay, so `session-service.ts` skips it) |
| 3b | **`packages/engine/src/sync/`** — `PeerSession` wrapping `@gjsify/webrtc` `RTCPeerConnection` + `RTCDataChannel`; reliable (op) + unreliable (awareness) channels. Platform-indep. | **landed** |
| 3c | **`apps/maker-gjs/src/services/lan-discovery.ts`** — Avahi publish + browse over D-Bus (`system-avahi.ts`). Welcome-view "Sessions on this network" pane + the Together dialog (`together-dialog.ts`; was `share-dialog.ts` until redesign step 8.1). | **landed** |
| 3d | **Op-log broadcast** — `SessionController` relays `COMMAND_EXECUTED`/`COMMAND_REVERTED` onto `PeerSession`; inbound ops feed `applyRemote`. **Verified live: host paint → joiner sync.** | **landed** |
| 3e | **Join-by-room-id + snapshot-on-join** — `SessionService.joinByRoomId` + `SnapshotExchange` (host captures full project, chunked over the wire; joiner sandboxes + loads). Edits made meanwhile wait and are deduped via the snapshot's `opWatermark`. LAN path verified. | **landed** (LAN); `pixelrpg://` URL parse/build shipped (`pixelrpg-url.ts`) — the `x-scheme-handler` `.desktop` registration + a deployed relay are still pending |
| 3f | **A session outlives the engine** — maps opened and left on either side, edits to maps that are not on screen, a goodbye message, a fingerprint per map. | **landed** |
| 3g | **Several guests at one host** — a line for each guest, the host passes edits, files and presence on in its order. | **landed** (up to three guests) |
| 4 | Editor awareness layer — live cursors, presence, **per-peer selection outlines in the peer's colour** (`colourForPeer`, `sessionColours`), participants toolbar w/ follow-camera, + an in-process AI collaborator. | **landed** |
| 4b | **A line between devices** — `DeviceLine` for app and browser alike, by a room code; a host has one for each guest and knows who comes back (`GuestSeats`); sessions to build and to play do not mix; limits on what comes in. Real browsers and a GJS process meet in CI (`scripts/line-in-browser.mjs`). | **landed** (nothing in the interface opens one yet; no public relay) |
| 4c | **A door at home, and the game over the line** — `hostDevices` and `joinDevice` with a door of their own, a person who says Yes, and the files of the game for whoever has none ([§ 6](#6-discovery--signalling), [§ The game comes along](#the-game-comes-along)). Two GJS processes do it in CI (`scripts/bring-game.mjs`). | **landed**; the leader opens it from the pause menu ([§ Letting somebody in](#letting-somebody-in)), and whoever plays along comes in from the start page ([§ Going into somebody's run](#going-into-somebodys-run)) |
| 4d | **A browser comes in** — the app serves the page, the game and the line ([§ Coming in with a browser](#coming-in-with-a-browser)). | **landed**, with an address to type, a square for the camera, and a page that finds back by itself. |
| 5a | **Whose hero** — `PlayerComponent.playerId`, `services/heroes.ts`, and events that name the player ([§ 5](#5-input-source-abstraction-makes-several-players-on-one-screen-and-on-several-devices-identical)). | **landed** |
| 5b | **A hero has their own state** — the intent, the last tile, the swing and the moment of safety are on the hero; `PlayerSystem` works over all heroes ([§ 5](#5-input-source-abstraction-makes-several-players-on-one-screen-and-on-several-devices-identical)). | **landed** |
| 5c | **Several players on one screen** — up to four, each with a source of input, one camera for all. | a source and a hero for each player **landed** ([§ 5](#5-input-source-abstraction-makes-several-players-on-one-screen-and-on-several-devices-identical), [`runtime-modes.md`](runtime-modes.md#a-hero-for-everybody)); coming and going from the pause menu or by a press on a gamepad **landed** ([`runtime-modes.md`](runtime-modes.md#coming-and-going)); one camera for all, each player's hearts on the picture, sitting out while others play on, and hints for each player **landed** ([`runtime-modes.md`](runtime-modes.md#a-hero-for-everybody)) |
| 5d | **A scene that only looks on** — each system says whether it `shows`, `senses` or `decides`; `MapSceneOptions.looksOn` builds a map without those that decide ([`game-systems.md`](game-systems.md#shows-senses-or-decides)). | **landed** |
| 5e | **What crosses** — an answer for every event and every component, and texts in all their languages ([§ A run on several devices](#a-run-on-several-devices)). | **landed** |
| 6 | **Somebody looks on** — state, save record and events; doors, joining in the middle, coming back. | **landed in the engine** (no page for the guest yet). Real browsers and a GTK window look on in CI (`scripts/look-on.mjs`). |
| 7 | **Somebody plays along** — what they press, and their own hero that answers at once. | walking, talking, choosing, buying and a swing seen at once **landed in the engine** ([§ A hero of one's own](#a-hero-of-ones-own), [§ Whoever plays along](#whoever-plays-along)); the bag is planned, and a page for the guest. A page and a GTK window play together over a real line in CI (`scripts/play-along.mjs`) |
| 8 | Host migration on disconnect (the hard one). | deferred |
| 9 | Split screen: a camera for each player. | perhaps, after 7 |

## Where this is implemented

- **Op-log / commands** — `packages/engine/src/commands/` (`types.ts` `Command`/`Operation`, `paint-tile.command.ts`, `object-placement.command.ts`, `zone.command.ts`, `registry.ts`). New mutations MUST register here — enforced by `registry.spec.ts` (auto-discovery) + CI.
- **Whose hero, and what is on them** — `packages/engine/src/services/heroes.ts`, `build-hero.ts`, `hero-start.ts`, `hero-camera.ts`; `components/player-actor.component.ts`, `input-source.component.ts`, `hero-fight.component.ts`, `tap-walk.component.ts`; `systems/player.system.ts`; `types/engine-events.ts`; specs `services/heroes.spec.ts` and `engine/two-heroes-in-a-run.spec.ts`.
- **The door and the game for whoever plays along** — `packages/engine/src/sync/doors.ts`, `door-questions.ts`, `utils/plain-name.ts`; `packages/home-line/src/game-pack.ts`, `game-over-line.ts`; `apps/maker-gjs/src/services/home-door.ts`, `open-game.ts`, `played-games.ts`; specs beside them and `sync/somebody-at-the-door.spec.ts`; over a real line: `scripts/bring-game.mjs`.
- **Coming in with a browser** — `packages/engine/src/sync/`: `socket-session.ts`, `text-wire.ts`, `wire-door.ts`, `game-address.ts`, `reach.ts`, `way-back.ts`; `packages/home-line/src/` (server, door, files, `laid-out-game.ts`, the square); `apps/game-browser/src/guest*.ts` (the page), packed by `scripts/pack-guest-page.mjs`; `apps/maker-gjs/src/services/open-game.ts`; specs beside them. In real browsers: `scripts/play-from-browser.mjs`.
- **Letting somebody in** — `packages/engine/src/services/other-devices.ts`, `other-devices-menu.ts`, `systems/other-devices.system.ts`, `engine/play-together.ts`; `packages/home-line/src/run-door.ts`; `apps/maker-gjs/src/services/waiting-words.ts`, `stay-awake.ts`; after a crash `packages/home-line/src/kept-run.ts` and, in the maker, `run-keeper.ts`, `run-files.ts`, `play-on.ts` and `widgets/play-on-question.ts`; specs beside them, `engine/other-devices-in-a-run.spec.ts` and, for the next run, `engine/waiting-for-the-next-run.spec.ts`, for one that goes on, `engine/run-goes-on.spec.ts`, `engine/back-on-their-own-map.spec.ts` and `engine/two-here-after-a-crash.spec.ts`.
- **Going into somebody's run** — `apps/maker-gjs/src/services/run-guest.ts`, `run-guest-sentences.ts`, `session-coordinator.ts` (`_playAlong`), `playing-along.ts` (the open game goes first, the way back on the first page), `widgets/guest-view.ts`; specs beside them.
- **What crosses in a run** — `packages/engine/src/play-line/what-crosses.ts` (events) and `how-state-crosses.ts` (components); texts in all languages: `inEveryLanguage` and `playedText` (`types/data/LocalizedText.ts`), `systems/words-in-every-language.spec.ts`.
- **Somebody looks on** — `packages/engine/src/play-line/`: `run-leader.ts` + `scene-watch.ts` (the side that leads), `onlooker.ts` + `led-scene.ts` + `own-body.ts` + `onlooker-pages.ts` (the side that shows), `messages.ts` (every message, and reading it), `play-clock.ts`, `glide.ts`, `open-moments.ts`, `body-keys.ts`, `marks.ts`, `game-marks.ts`, `game-words.ts`, `long-messages.ts`; `engine/game-of-run.ts`; `engine/play-together.ts` (`Engine.together`) and `ProjectLoader.lookOn`; `services/whose-eyes.ts`. Specs with two devices in one process over a line that is late, loses and disorders: `play-line/looking-on.spec.ts` (the whole story, coming in at any moment, five seconds without a network), `joining-in-a-talk.spec.ts`, `a-led-picture.spec.ts`, `engine/looked-on-in-a-run.spec.ts`. Over a real line: `scripts/look-on.mjs`.
- **Whoever plays along** — `packages/engine/src/play-line/`: `hands.ts` (the message, and reading it), `hands-out.ts` (the guest's end), `hands-in.ts` (the leader's), `own-hero.ts` (the guest's hero, put right); `services/line-hands.ts`, `line-seats.ts`; `systems/line-hands.system.ts`, `line-step.system.ts`. Two engines with a line between them: `engine/playing-along-in-a-run.spec.ts`, `engine/talking-along-in-a-run.spec.ts` (`two-devices-rig.ts`). Both ends with other frames over a line that loses: `hands-over-a-line.spec.ts`. A whole game over a bad line: `harvest-over-a-line.spec.ts`, see [below](#a-whole-game-over-a-bad-line). Over a real line: `scripts/play-along.mjs`, and [the whole game](#a-whole-game-over-a-real-line) `scripts/harvest-over-line.mjs`.
- **Sync layer** — `packages/engine/src/sync/`: `peer-session.ts` (WebRTC), `peer-pulse.ts` (is the other app still there), `peer-connect.ts`, `join-error.ts` (why a join failed), `device-line.ts` (the line without a game on it), `guest-seats.ts` (who sits where at a host), `relay-line.ts` + `relay-protocol.ts` + `signalling-line.ts` + `room-code.ts` + `close-codes.ts` (finding each other), `inbound-limit.ts`, `session-controller.ts` (op-log ↔ peer bridge), `awareness.ts` + `remote-cursor-renderer.ts` (cursors + per-peer selection), `snapshot-exchange.ts` + `project-snapshot.ts` (snapshot-on-join, incl. `opWatermark`), `op-watermark.ts` (which edits a snapshot holds already), `services/received-file.ts` (what may be stored of a file from somebody else), `apply-operation.ts` (an edit on a map without an engine), `map-digest.ts` (fingerprint of a map), `project-record.ts` (order, merging and fingerprint of the project record), `session-protocol.ts` (`__session/*` messages), `project-operations.ts` (`__project/*` cast / sprite-set / project-meta / map-editor-data sync), `in-memory-transport.ts` (test harness/fakes).
- **Project-op wiring (maker)** — `apps/maker-gjs/src/services/collab-session.ts` (`sendProjectOp` / `onProjectOpReceived` for entities and sheet edits; `sendSpriteSetAdd` / `onSpriteSetAddReceived` + reassemblers for chunked sprite-set transfers) ↔ `cast-controller.ts` (`applyRemoteProjectOp` / `ComingSheets.receive` + per-mutation broadcast; `tiles-controller.ts` delegates Solid/Surface edits here), wired in `services/session-coordinator.ts`.
- **App orchestration** — `apps/maker-gjs/src/services/`: `session-service.ts` (lifecycle state machine), `session-state.ts` (pure state transitions), `session-discovery-index.ts` and `session-open-flow.ts`; `collab-session.ts` (the whole session: who is in, passing on, cursor + selection broadcast) with `collab-link.ts` (`CollabLink`, the line to one person), `collab-map-ops.ts` (`MapOpRouter`), `closed-maps.ts`, `collab-own-ops.ts` (`UnconfirmedOps`), `collab-map-check.ts`, `file-exchange.ts` (sounds, title picture and licence texts, asked for and given), `collab-inbound-route.ts` (inbound demux), `collab-op-stamper.ts` (peer/seq stamping) and `collab-peer-colour.ts` (`colourForPeer`); `lan-discovery.ts` / `lan-signalling.ts` (the server on the local network) / `relay-signalling.ts` (which relay). `session-coordinator.ts` owns the session lifetime from the window's side.
- **AI collaborator** — `Engine` assistant API + `apps/maker-gjs/src/widgets/together-dialog.ts` (the roster, Follow and the AI switch) with `packages/gjs/src/widgets/editor/roster-chip.ts` (`RosterChip`, the in-canvas avatar stack that opens it), driven from `apps/maker-gjs/src/services/collab-presence-controller.ts`; peer location is announced and derived in `apps/maker-gjs/src/services/places-of-people.ts` (grouped by `peer-places.ts`) and drawn by `packages/gjs/src/widgets/common/peer-dots.ts`; attributed edits flash through `packages/engine/src/services/attributed-flash.ts` + `edit-flash.ts` (the footprint comes from `Command.footprint()`); see [`ai-collaborator.md`](ai-collaborator.md).
- **Enforcement** — the collaboration contract is stated in the repo-root `AGENTS.md` ("Transport-ready primitives", constraints 2 + 5 + the litmus), and `@pixelrpg/engine`'s test suite (collab round-trip + registry-completeness) runs in CI.

- **Several at a host** — `session-of-many.spec.ts`: passing on, one order, undo, joining late, leaving and coming back, with two and three guests on in-memory lines.
- **Two and more people at random** — `apps/maker-gjs/src/services/two-at-random.gjs.spec.ts`: two to four real stores on real folders do whatever comes to their mind over slow lines, the third and fourth joining while the others build, and afterwards all have the same game, file for file, that opens again, and nobody was told that the games differ. One run is about the edges of a map: one makes it larger and smaller, the ground growing along, where the other paints. A pull request plays the same few seeds each time; `.github/workflows/at-night.yml` plays every case on main with some thousand new ones, and the summary of the run says what was not green. After a change of how edits cross, do the same: `node scripts/random-games.mjs edges,back 100-` for five minutes. The seed fixes the deeds, not the timing, so a red one is played again with `--times 20`.

### A whole game over a bad line

`packages/engine/src/engine/harvest-over-a-line.spec.ts` plays "Runaway Harvest" on two or three whole engines by one clock. Everybody presses keys at a page of their own and knows only what that one shows; they do the deeds of the story by turns, and whoever has nothing to do walks about, strikes and talks to people.

- **The line** (`made-up-line.fixture.ts`) takes 50, 150 or 300 ms each way and up to 150 ms more, another time for each message, and loses 0, 2 or 10 %. A lost message of the sure channel is sent again, and all behind it wait for it. Every minute or so the line is gone for 0.4 to 9 s.
- **What has to be the same.** After each step, and now and then in the middle of one, the world stands still at the leader. As long as somebody shows something else it goes on for 0.1 s every 1.5 s, because only a leader whose world goes on puts a guest right. Within 5 s every guest shows the same: map, places, the record with bags, coins and flags, hearts, whether a text is open, the answers of a question, where the camera looks. The own hero of a guest counts only after a step, to 1 px: in the middle of one they are ahead. Behind the closing words the marks over the heroes do not count: nothing goes on there, so whoever was away for the last words is not brought back into that picture. While the line is there, nobody may be without the run for more than 5 s.
- **A seed is the same game each time**, to the frame: chance, timers and frames all go by it.
- **When.** The suites play the first steps of four games. `at-night.yml` plays whole ones (`overALineTwo`, `overALineThree`); one of them again: `node scripts/random-games.mjs overALineTwo 17`.

In some sixty whole games everybody showed the same after at most 2.1 s, and a guest whose line was back saw the run after at most 2.9 s.

### A whole game over a real line

`scripts/harvest-over-line.mjs` plays "Runaway Harvest" with two apps and, with `--browser`, somebody without the app: two GTK windows and a Firefox, each a process in a network of its own on the same machine. A bridge is the network at home, where the leader is, and a cable leads from it to each guest (`scripts/browser/home-network.mjs`). Both ends are the maker's own, `RunDoor` and `RunGuest` over WebRTC, made in `apps/maker-gjs/src/services/run-ends.probe.ts`: scripts are not type-checked, that file is, so whatever the two come to need is missed by the ordinary check. The guest knocks, is let in by the leader's menu, gets the game over the line and plays along. Only the search by Avahi is left out: the guest is told the address. The browser opens the address with the code in it, says a name and knocks like any other (`scripts/browser/run-page.mjs`). The game is for two as it is, so the leader sets it to three for that.

- **How long it may take** hangs on how fast the devices draw, for a slow one sees each tile late (`scripts/browser/pace.mjs`): 300 divided by the frames a second they had in the whole play, and between 22 and 30 minutes. A red line says that number, and whether to look for it in the game or in the machine.
- **On the way** the network of the guest goes for 8 s while they do something, and for 45 s while the leader goes through a door. Both times their app has to say that it looks for the leader, and has to come back by itself, without a second question, to the same place with the same things. In the middle of the story the leader goes [back to building](#between-two-runs), gives the game another name and plays on: the guest has to wait, and to be in the next run with the changed game, without a question. Once they put the window away for 20 s: nothing is drawn, the line stays. The window is hidden for that and not minimised, because on Wayland a program cannot bring its own minimised window back. The browser loses its network for 8 s, too, and once its page is loaded anew: it has to say that the place is kept, and "Keep playing" has to lead back to it.
- **What has to be the same** after each step is what `allSee` compares (`scripts/browser/devices.mjs`), also in `play-along.mjs`. A difference ends the game at once.
- **The clock is a real one**, so the seed says only who does what, and a red game cannot be played again. So the run keeps `story.log`, what everybody said and their last pictures, and says first whether a device broke down, the machine was too slow (below 6 frames a second, or 3 s without one; it is red all the same) or the fault is in the game or the line. `--seed`, and `-f first=<n>` for the job, plays the same choices once more.
- **Whoever only comes along keeps off doors** and off what goes off under a foot: no step of theirs leads straight at one within two tiles of where the step ends (`walkNear` in `scripts/browser/harvest-company.mjs`). On a slow device the word to stop comes late, and a hero is two tiles further by then.
- **When.** Each night in `at-night.yml`, in a container that may make networks.

## Related concepts

- [`editor-architecture.md`](editor-architecture.md) — the operation-oriented mutation API + `Command` interface defined there **IS** the editor op vocabulary. Phase 5 (Undo) implicitly designs the editor op-log for us. Phase 0 constraints in this doc fold back into editor-architecture's migration phases.
- [`runtime-modes.md`](runtime-modes.md) — Live Run and Test Run share a single peer's simulation; they're not multiplayer-aware. Only a full run can be played on several devices. The mode markers themselves are local-only — `EditorMode` / `RuntimeMode` / `SpawnOverride` never replicate.
- [`object-system.md`](object-system.md) — stable identifiers (`ObjectPlacement.id`, `EntityDefinition.id`) are what editor op payloads are keyed on. The transport-compatibility constraint covered in Phase 0 means future schema changes must preserve "stable keys in array-shaped collections, no circular refs, JSON-serialisable everywhere".
- [`save-record.md`](save-record.md) — what a run remembers: `world` and `players[playerId]`. The device that leads writes all of it, every player's half too, and it crosses whenever it counts as changed.

## Open questions

- **Loro as a future option for offline-collab** — Loro runs unmodified under GJS via gjsify (confirmed 2026-05-30 against the `@gjsify/integration-loro-crdt` test suite — no patches, no shims, no GJS-specific code paths needed). The "does it work?" question is answered; the open question is now "is the single-mechanism trade-off still right?" If we ever want offline-collab merges, we'd revisit using Loro for **just the editor flow** while keeping op-log for the game. This would lose the "single mechanism" property but regain offline-collab. The op-log design above does not preclude this — it'd be a parallel sync layer for editor ops, while game ops stay on op-log.
- **Op validation strictness** — how aggressively does the host re-check editor ops? For `tile.paint`, the host could just trust the `prev` matches its state (cheap) or could ignore the prev and just apply (cheapest). Default proposal: trust, then broadcast. In a run the question does not come up: a guest claims nothing there.
- **Op compression for large mutations** — `object.place` with a fully-inline definition is ~500 bytes. A user dragging a stamp of 50 placements over a map issues 50 such ops. Worth batching? Probably yes — a `batch` op that wraps an array of sub-ops, applied atomically. Defer until benchmarks show it matters.
- **Awareness payload size** — cursor updates at 30 Hz × N peers can flood the unreliable channel. Throttle to 10 Hz client-side; only send when the cursor actually moved. Track when implementing Phase 4.
- **Persistence format vs op-log** — the project file on disk is the current state, not an op-log. On save, we serialise the current state (just like today). On load, we initialise the op-log at `seq=0` with the loaded state. Mid-session ops accumulate after that. Do we ever persist the op-log itself (e.g. for "session replay" / debugging)? Default proposal: no in v1, optional debug-only flag later.
- **Host migration when Player 1 drops** — Phase 8. Non-trivial: requires election protocol between remaining peers + state-snapshot-from-loser. Acceptable to defer; in v1, host disconnect ends the collab session and peers fall back to local state.
- **Concurrent edits in the millisecond window** — two peers paint the same tile at nearly the same time, both apply locally, then the host orders them. The later one wins (host applies in receive order); the loser sees their local state snap to the winner. This is the right answer for collab (it's deterministic + the loser's tile is preserved in their undo log) but worth flagging in the user UI as a brief flicker on the loser's screen.
