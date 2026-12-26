# TODO

Single source of truth for *deferred* work in this repo. Keep entries terse — one line each, grouped by surface. Resolved items go in commit messages / `git log`, not in a "done" section here.

Conventions:
- **owner**: gjsify | engine | maker | gjs (widget pkg) | tooling | external
- **why**: one-line reason it's deferred
- Cross-reference to issues / PRs / commits when relevant

## Editor / tooling

- **A weapon and an enemy still count in milliseconds** — "Swing time", "Time between attacks" and "Untouchable after a hit" are number fields of their specs and show the stored number; only "Wait" is asked in seconds. A field needs a unit of its own (`FieldSpec`) for the inspector to do the same everywhere. *owner: engine + gjs*
- **A question inside an answer** — the file format allows it, the editor does not offer it (`missingReason` in `event-action-model.ts`). What stands against it: an answer's list is said to run while the question box is still up, and nobody has tested what a second one does then; a scene that asks is refused as a whole inside an answer, so an inn could take the gold and never offer the room; each question uses up one of the eight levels lists may nest and one more page on a phone. *owner: engine first, then gjs*
- **One of several talks cannot be taken out at the top** — "What it says" (`talk-group.ts`) adds a talk with its "When …", but only undo takes it back; removing the "If" from the list below takes the first words along. It wants a button that puts `otherwise` in the place of the `if`, and says what else its "Then" did.
- **Who was given an item asks for it again** — "Hand it over" empties the bag, so the question behind it says "Otherwise" the next time; the switch says so. Ending it takes a flag or a task by hand. *owner: maker*
- **A new picture for one thing on a map leaves its item as it was** — in the Library the item follows (`itemLikeThing`); on the map the picture is an override with its own Undo, and an item changed along with it would not go back. *owner: maker*
- **A flag that was already left behind keeps its old name** — a task's flag follows the title only while it still carries the title before this change (`hasItsOwnName`, `tasks-edit.ts`). One that fell behind earlier looks the same as a name somebody typed, so it stays until it is renamed under Game › What it remembers. A name typed exactly as "<title>: done" counts as automatic. *owner: maker*
- **Trees laid before "one walks behind a tree" stay flat** — a map keeps the tiles it has, and a game keeps its own copy of the starter's sheet, whose pictures say nothing about what is above the hero. *Library › Graphics* moves the line of each picture by hand; what is laid already has to be painted again. An offer to do both for a whole game ("Walk behind all trees", one Undo) would need to know which tiles somebody put there on purpose. *owner: human decides, then engine + maker*
- **The credits an author writes have one language** — `CreditEntry.name` is a plain string; only what the app brings along is translated (`credit-words.ts`). *owner: engine*
- **Earlier days are for own games only** — a guest's copy of a shared game and a game opened from another folder have none (`EarlierDays` asks `isOwnGame`). Every join makes a new folder, so a guest would begin anew each time; the id of the host's game would have to find the days again. *owner: maker*
- **Only maps can be brought back after the app was closed** — a deleted sheet, person or thing has its Undo in the message and no more, or the whole game as it was on an earlier day. A sheet would need its picture kept beside its descriptor, and `_bringSheetBack` with the maps it was on (`DeletedMaps` holds JSON only). A map comes back without the tiles of a sheet that was deleted after it, so the two belong together. *owner: maker*
- **A friend who joins knows no history of the tiles** — the copy holds what a map shows. A stroke that lies hidden outside the edges at that moment, or below one that is undone, is unknown to them, so a cell can still differ after an undo or redo of a new size that the host counts below that stroke (1 of 144 random games that only move edges, 1 of 321 of `covered`; `random-games.mjs edges 10055`, `edges 10841`, `covered 12511`, none red every time). `groundAfter`, `follow` and `Operation.old` each tell a part of it later. Sending the `TileHistory` of each map along with the copy would say all of it at once and could replace the three. *owner: engine + maker* · *added: 2026-12-26*
- **A thing that comes back is missing for who joined after it went** — Mia places a thing, Tom moves it and undoes that, Mia undoes the placing, Eva joins, Tom does his move again: the host brings the thing back from what it remembers as taken (`friends-work.ts`), Eva has nothing to remember. *owner: engine + maker* · *added: 2026-12-26*
- **Two people alone can end with different tiles** — nobody joins or leaves, so it is not the history a friend lacks: 3 of 2,408 random games. `random-games.mjs two 10445 --times 40` was red once; also seen with 11354 and 11780. *owner: engine* · *added: 2026-12-26*
- **What two people can still lose to each other in the project** — (a) The place of a map's card in the atlas is taken as it arrives. (b) A sheet deleted and taken back before the message of either has arrived: when both delete it, only one has it again; when the other renamed it, the names differ. About 1 of 900 random games ends so. A message is mostly there sooner than a person presses Undo, but while somebody joins it took up to a second. `spriteset.remove` would have to leave alone a sheet whose return the sender had not seen (`seen`, as `RecordOrder.renamedUnder` does it), and the add would have to be merged like an edit. (c) A sound that a guest brings in and leaves with in the same moment is named in the game and in nobody's folder but theirs: files are fetched after the edit. See `docs/concepts/collaboration-and-multiplayer.md` § Two people edit one record. *owner: engine + maker*
- **A host whose app was killed shares with a new code** — the friend finds the game in the list nearby, but the old code is no good. Keeping it would need a code per game that a clean end forgets. *owner: maker*
- **What the keys do not reach yet** — `docs/concepts/editor-architecture.md`, "Without a mouse". Open: (a) the handles at the edge of the map take a pointer; "Size…" in the menu of the map does the same, (b) nobody who uses a screen reader every day has tried any of it. *owner: gjs + engine*
- **The example game misses German names** — it lists `de`, so the page of a language and the checkup count the names of the game, its maps and its figures. A new game has one language and is not concerned. *owner: games*
- **Ctrl+Q drops an item form that is still open** — the form of an item stores only with its button, and quitting over it asks nothing. Whether it should store, ask or keep a draft is a decision for the owner. *owner: maker*
- **A copy of a game takes in what lies behind its links** — `copyTree` (`project-scaffold.ts`) follows a link, so in an own copy of somebody else's game a file from elsewhere on this disk is an ordinary one, and is given away when that copy is shared. A shared game itself gives nothing away (`insideGame`, `ProjectFiles`). Leaving links out would lose the pictures of whoever keeps them behind one on purpose. *owner: human decides, then maker*
- **A sound without a mark in its name can be missing for one side** — when a friend's edit names a file that lies unused in the other folder, it is taken over only if the content mark in its name fits (`SharedFiles._isNotTheirs`); an older name (`sounds/dog.ogg`) or a licence text is left out with a log line. *owner: maker*
- **The Flatpak may read and write the whole home folder** — `--filesystem=home`. With `xdg-documents` alone, new games and games in Documents work, but opening one elsewhere fails: the file dialog hands over `game-project.json` and nothing beside it. Asking for the folder of the game instead (`Gtk.FileDialog.select_folder`) would let the permission go; games in the list of recent ones would then need their folder kept by the document portal. *owner: maker*
- **A gamepad is not reachable in the Flatpak** — the engine reads one through Manette, and the sandbox gives no input devices. `--device=input` should do; not added, because no gamepad was there to try it. *owner: maker*
- **What can still pull two shared games apart** — a tile painted from a sheet that has not finished loading on the other side. It is noticed (`MapCheck`) and said, not repaired; a repair would send the host's map again. The project record has a fingerprint too, without sounds, and with a sheet only once it was edited. *owner: engine + maker*
- **The code of a shared game keeps strangers out, not an attacker in the same Wi-Fi** — the guest sends a hash of the code to whoever answers for it, tries are not limited, and somebody who once saw the game in the list knows its code after it is hidden. A password-authenticated exchange (PAKE) with a limit on tries would close all three; it changes the signalling line (`lan-signalling.ts`, `session-advertisement.ts`).
- **The typed names a `.blp` exports are read by nobody** (gjsify ADR 0088) — every `.blp` has a committed `.d.blp.ts` beside it, but our widgets still write the cast, the `InternalChildren` array and the `declare` by hand. Taking the generated `Children` instead means merging it into each class and pointing `check-widget-invariants.mjs` at it: a change of the widget base class. *owner: gjs + maker*
- **Control plane: `HoverTile(x, y)`** — the engine half is `Engine.hoverTileAt`. Missing: the method in `control-iface.ts` with its kind (`mutating`) and spec row, the pause contract in `ai-collaborator.md`, the call in `ApplicationWindow` and a `hover_tile` tool in the mcp-bridge. An agent could then look at a fill before it does one. Not looked into: a synthetic tap with the eyedropper did not change `activeTile`. *owner: maker + mcp-bridge*
- **Moving a picture of an animation by touch takes many taps** — a finger scrolls the strip and does not drag, so several places are several taps on Earlier / Later. Frame lanes, events and audio cues wait for the music/animation milestone. *owner: gjs + maker*
- **Library gallery gaps (REDESIGN § 4.4)** — (a) a phone shows one column of cards, not two with a floating "New …" button; (b) the 56 px compact rows of the design do not exist, the sidebar shows cards; (c) Characters and Things have no search field of their own, `Ctrl+F` knows them all; (d) on a phone the empty state of Things (diagram and the Door · Chest · Sign · Item tiles) is out of reach, because it lives in the detail half of the split view. Where an empty collection's page belongs is one question for all three chips. *owner: gjs + maker*
- **The Game title card has no "Export…" (REDESIGN § 4.5)** — the button needs an export pipeline first: what a bundle contains, where it is written, which platforms it runs on. Also: the control plane cannot activate a row, so no driver reaches the pickers of the start map and the hero or the switch-off dialog of the rules; and "Show game folder" has the path of the project file as its subtitle. *owner: maker + engine*
- **Two bits of § 4.4's character detail are not built** — (a) the big name is a label, not a field that appears on tap: the Basics group edits it already, and two editors for one field drift; worth it once the groups collapse. (b) The "⋯" of a character sits in the detail header and not beside "Place on map". *owner: maker*
- **"Blank" and "Event" have no child-facing name** — the one-line descriptions in the "New thing" grid are simple words now, the card titles are not. *owner: human + maker, why: needs the product voice decided for scripts and triggers*
- **The tools lose their names while the side panel is open** (window of 1280 px): six names need some 300 px more than the bar has left. The name of the chosen tool stays, the others have a tooltip. *owner: maker, why: needs names below the signs, so another height of the bar*
- **A layer row has no drag handle** — REDESIGN § 6.3 draws a `≡` beside the name; the whole row drags instead. At 360 px a row with three 44 px buttons has no room for a fourth target, so the row needs another layout first, probably a name on two lines. *owner: gjs*
- **Preferences lacks two Editing rows of REDESIGN § 4.8** — "Zoom snaps to whole pixels" (nothing rounds a fractional zoom that it could switch off) and "Touch controls: Automatic / Always / Never" (the automatic rule is a method, not a setting). Each comes with what it configures. *owner: maker*
- **`CameraFocusComponent` is temporary** — `PlayCameraComponent` owns the zoom of a run but not yet where the camera looks. Folding the focus into it touches `PlayerSystem`, `EventActionSystem` and four spec files; the `camera-look-at` action stays as it is. *owner: engine*
- **The drawn way of a walk guesses less than the game knows** — it starts at the walker's placed tile (a patrolling walker may be elsewhere when the list runs), skips walks and flags inside an earlier `if` / `ask` or a routine, counts an earlier `wait: false` walk as finished (the game replaces it with the next one, wherever the walker is by then) and draws nothing for the player. *owner: engine + gjs*
- **Friction found while building the first shipped scenes** — each is small, none loses data:
  - **The first save of a hand-made map rewrites the whole file** — `MapFormat` orders tiles and keys its own way: about 150,000 changed lines for one new thing on `kokiri-forest`. Save every map in `games/` once, in a commit of its own. *owner: tooling*
  - **Escape ends the test run where a scene offers no skip** — in its first 1.5 s and on its last text, so a press meant for the scene throws the run away. An exported game pauses there; in the maker Escape is "back", which has to lead out by one press. Proposal: while a scene holds the hero, Escape passes over the rest of it (as Skip does) also before Skip is on screen and on the last text, and the next press stops the run. *owner: human decides, then maker*
  - **Things on a hidden layer are still solid and active in Play** (`kokiri-forest` has a sign, a shop and an inn there). *owner: engine*
  - **The control plane cannot author logic** — no method for components, actions, routines or flags. *owner: maker*
- **Atlas camera follow-ups** — (a) World is centred on the map just left but not zoomed to it (REDESIGN § 3.4); choosing a zoom for somebody needs a rule the design does not give; (b) `zoomAroundPointer` drifts a few pixels at the extremes, because the padding is computed anew and a card never gets smaller than 64 px; (c) Fit and focus jump, they are not animated. *owner: gjs*
- **Excalibur upgrade check: region collision** — `PlaneTileMap` (P4, region-built solid-tile collision) overrides Excalibur's non-public `TileMap` internals (`_composite`, `_updateColliders`). On every Excalibur bump, confirm these still exist and behave the same; `collision-regions.spec.ts` and `collision-mode.spec.ts` must stay green. *owner: core*
- **Collision follow-ups** — (a) "Show walls" draws a circle or a polygon as its bounding box (`wall-hatch.ts`), only the shape dialog shows the real outline; (b) the shape editor cannot select a shape: one is removed or drawn again, never moved. *owner: gjs + maker, why: (a) path rendering on each surface, (b) handles*
- **The stops of a round can only be drawn on the map** — a person's behaviour is a choice of four ("What it does"), and a selected walking person shows its stops; in the inspector `waypoints` is still the JSON field of the Full view. *owner: maker + gjs*
- **Script component and built-in code editor** — phase E of [`entity-and-appearance-model.md`](docs/concepts/entity-and-appearance-model.md); everything before it is there. `ScriptRefComponent` holds its place. *owner: engine + maker + gjs*
- **What the sheet import still guesses badly** — the dialog shows the cut of `guessTiles` / `guessFigure` (`packages/gjs/src/widgets/cast/`) with up to three others, but asks `guessTiles` with 16 px instead of the project's own tile size, and "It looks the wrong way" only offers `FIGURE_ORDERS`, which has no order that swaps just left and right after "down". Gaps and a border are found when they are the same both ways and fit to the last px (`sheet-gaps.ts`); gaps in another colour than the border, or a sheet with px left over, are not. A row of twelve figures only comes up as a second suggestion. The thresholds were set on the shipped pictures and painted test sheets; try them on foreign sheets before trusting `sure` further. *owner: gjs + maker*
- **A figure's sheet stops growing at 4096 px** — "Take a drawing…" adds one row per picture to a figure that began as one drawing, 21 at 192 px each (`grownSheet`, `MAX_PICTURE_SIDE`). A second column would double it, but then every picture moves, also at a friend who adds one in that moment. Empty cells after Undo are only filled again, never taken out. *owner: engine + gjs*
- **The Graphics detail still draws its tileset as a swatch grid** — REDESIGN § 4.4 asks for the whole sheet, zoomable; `TilePalette` shows detached swatches, so a tree of two tiles reads as two squares. Taking `TileSheet` means giving it the texture and a `SheetGrid`, mapping its index onto the tile ids `tiles-view.wiring.ts` hands on, and a zoom neither has. *owner: maker + gjs*
- **The Selected switcher item cannot be made insensitive** — REDESIGN § 5.3 asks the sheet's switcher to grey "Selected" out with nothing selected. `Adw.InlineViewSwitcher` rebuilds its toggles from the `Adw.ViewStack` and honours only `AdwViewStackPage:visible`, not a per-toggle sensitivity, so the choice is between hiding the page outright (the switcher's item count would then jump between two and three as the selection changes) and leaving it reachable. It is left reachable, and the page carries an `Adw.StatusPage` "Nothing selected" instead. Revisit if libadwaita grows per-page sensitivity. *owner: gjs, why: upstream widget limitation*
- **Back collapses the phone sheet in one step** — `collapseSheet` goes straight to Peek from Full (`sheet-detents.ts`, `SheetDetentController`), because `resolveBackStep`'s order is pinned and the smoke `back` scenario counts one press per rung. A stepwise Full → Half → Peek needs the back list and that scenario changed together. *owner: gjs + maker*
- **Maps have no encounters / on-enter fields** — the deleted Props scene rows (and the Map settings dialog that replaced them) were never rebuilt, because `MapData` has no field for either (music landed as `MapData.music`): each would need a schema invented first, which is a product decision and not a row. The World view's map sidebar shows name and size (both can be changed), tile size, things and doors; the tile size stays read-only. *owner: maker + engine, why: needs schema*
- **What a new map size leaves as it was** — (a) the ground at the edge goes on into the new cells (`services/map-continue.ts`), but the old edge stays as it is: an end piece somebody set there by hand is an end in the middle of a path then. A map stores a cell's tile and not who laid it, so a piece of coast set by hand looks the same as one of the brush; `isBrushed` (`terrain-paint.service.ts`) can only guess. Open: accept that guess for the old edge, as painting beside it does already, or store which cells a brush laid; (b) a card that grows over its neighbour on World stays there until somebody moves one. *owner: human decides (a), then engine; gjs + maker*
- **Only maps that name their floor get it back from the eraser** — `MapData.floor` is written into the blank starter and into every new map with a floor tile; the other templates and maps made before have none, so erasing down to nothing still leaves a hole there, and holes they already have stay. Open: (a) offer "what is the ground here?" for such a map, or guess it from its commonest tile; (b) a meadow repainted as sand still gives back meadow, because the floor is one tile per map; (c) a hole on purpose in the ground layer cannot be made on such a map. *owner: human decides, then engine + maker*
- **The editing pill's widths are a table, the context pill's are measured** — `STAGE_EDITING_PILL_PX` was read off one machine's fonts, so `phone-chrome.probe.spec.ts` can only hold it loosely and every new button means retuning it and four `.blp` conditions by hand. Measure the pill per rung at startup (apply the flags, `measure()`, restore) and drop the table. *owner: gjs*
- **Only one pack of tiles comes along** — the shelf (`games/starter-packs.json`) has room for forest, cave, town and interior cards. The art has to be found and licensed (CC0 or equivalent, attribution recorded) before it ships. *owner: human + maker, why: asset sourcing, not code*
- **MCP orchestrator / `org.pixelrpg.maker.Control` follow-ups** — wanted: (a) a `@gjsify/*` helper once a second app wants the same; (b) a `get_components` that serialises the components of the session singleton, instead of the hand-kept `get_status`; (c) `render_map`, a whole map as PNG through the MapPreview pipeline, without an engine; (d) an `open_scene` that waits until the engine is ready. Decided against: a composite screenshot as fallback, and push notifications. *owner: maker / gjsify*
- **Assistant pause / control-plane follow-ups** — (a) `ListActions` lists `win.toggle-assistant-paused` although Control always refuses it; a `humanOnly` flag would say so; (b) `SetAssistantCursor` reports the pause as `false`, not as a typed error; (c) the zoom and undo buttons on the canvas do nothing, silently, without an engine; (d) "Remove" says nothing when the placement is gone already. *owner: maker*
- **"Undo only the AI's changes"** would need the origin on each entry of `UndoStackComponent`. The wire carries it, and a friend's screen flashes the assistant's edits already (`peer-edit-flash.ts`). *owner: engine, why: only if somebody wants it*
- **Block body pages — follow-ups** — every block body (`if` then/otherwise, `repeat`, an `ask` answer) opens as a page in `ActionPagesDialog` ([`docs/concepts/action-sequencer.md`](docs/concepts/action-sequencer.md) § Blocks in the editor). Still open: cut / paste of actions between bodies. *owner: gjs*
- **Routines in the Game memory panel** — the panel does not list a thing’s own flag when only a routine that thing calls names it.
- **Choose another file for a picture that did not load**: the toast and the Checkup offer "Try again" only. Replacing the file needs a decision for a picture with another grid, and for the copies the other people in a session hold.

## Engine / runtime

- **The sample's pond sounds like the forest, only quieter** — the recording it gets is still to be chosen. *owner: maintainer*
- **The water between the sample's stepping stones is dry** — the shore tiles there (Kokiri Forest, columns 61–72, rows 35–38) are tagged `stone` but show mostly water, so the hero walks on it and the Pond zone leaves it out. *owner: games*
- **Enemies find no way around anything** — a chaser walks straight at the hero, slides along walls and goes home after two seconds without getting closer (`hostile-ai.system.ts`). One tree in line with the hero is enough to stop it. `findWay` (`services/walk-way.ts`) knows a way, for the feet of a hero; decide after children have played. *owner: engine*
- **Pixel art may be soft on a display scale above 1** — `append_scaled_texture` first draws at one pixel per logical unit, so `PixelPicture` draws in device pixels instead. `TileSheet`, `GdkSpritePaintable`, `MapPreview` and the other callers still draw in logical units; not measured there. *owner: gjs*
- **Sounds of one's own, what is left** — see `docs/concepts/game-systems.md` § Sounds of one's own. (a) A floor's own step (`tileProperties.footstepSound`) is played and listed but can only be written by hand; it belongs beside the ground's other properties in the tileset view; (b) the sounds of the pause menu (move, confirm) and of a defeated enemy cannot be chosen, the menu has none; (c) a file over 10 MB is refused, not made smaller; and (d) a noise cannot become music or the other way round. *owner: maker + engine*
- **A pan waits for its pointer** — what is left of [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md): C1, `@gjsify/webgl` replays the last frame although a real one is on its way; C2, find where the 16 ms between two moves of a pan go. *owner: gjsify*
- **What the editor still builds unseen** — small, so left; measured in [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md) § 6.7. Entering a map fills the Layers page twice behind the closed page (15 ms); opening a game fills the starter shelf of Library › Graphics and the row of friends on the map page (5 ms each). The Layers page keeps a rename, the focus and the pick in its rows, so it needs more than `UntilShown`. *owner: maker*
- **Two thousand things still take a slow phone to 30 frames a second** — Excalibur looks at every entity in every step and frame, also at one that stands far away; `docs/design/excalibur-1.md` § 6.6 has the numbers. The way out is to build a thing when the hero comes near and take it away behind them, and states, routes, saves and companions have to agree to that. Only for maps much larger than Kokiri Forest. *owner: engine*
- **A key that only goes up counts as a tap** — `KeyTimes.wasHeld` takes a first `up` for the end of a press it did not see. Escape held in another window and let go over the game opens the pause. *owner: engine*
- **The bench results are older than depth sorting** — `scripts/bench/results/p0-*.json` (table in [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md) § 0) were taken before it; it cost 1.6 ms of a mean frame on the large map. Take them again when convenient. *owner: engine + gjs*
- **Elevation runtime (the bridge)** — `LayerData.elevation` and `ElevationStepData` are pinned as TYPES with a validator and a written paragraph (`docs/concepts/object-system.md` § Elevation), no behaviour. The runtime is one step: per-storey ground / hero / overlay triples via `zFor(plane, elevation)`, `TileMapPlaneComponent` gaining `elevation`, an `ElevationComponent` on actors and the `ElevationStepComponent` + its system arriving TOGETHER (a component without a reader fails `check-orphan-components.mjs`, which is the right outcome), the walker's storey as a filter on `orderLayersForWalkOn`, per-storey collision groups, stamps (`tile.stamp`) and the floor switcher. *owner: engine + gjs, why: decision 4 — clean up first, elevation second*
- **Every command must converge when applied twice** — an edit the host makes while its snapshot is being read can be in the copy and also sent after it, and the guest puts its unconfirmed edits on top of the host's (`UnconfirmedOps`). Safe today for every built-in command; a future one that does not converge needs an atomic snapshot first. See `docs/concepts/collaboration-and-multiplayer.md` § "Maps are opened and left". *owner: engine + maker, why: design constraint guarding future command-vocabulary growth*
- **"Launch game" in a window of its own** — phase 4 of [`docs/concepts/runtime-modes.md`](docs/concepts/runtime-modes.md): a second window with an engine that only plays, and the same as a WebKit view of the browser bundle. *owner: engine + maker*
- **Marquee selection of things** — phase 4b of [`docs/concepts/editor-architecture.md`](docs/concepts/editor-architecture.md), the last open one. *owner: engine + maker*
- **Networked and split-screen play** — editing together is there; playing together is phases 4 to 7 of [`docs/concepts/collaboration-and-multiplayer.md`](docs/concepts/collaboration-and-multiplayer.md) (split-screen, game ops, prediction, joining mid-game), and phase 8 hands the session on when the host leaves. *owner: engine + maker*
- **Loro evaluation (parallel)** — separate gjsify integration test underway evaluating Loro as a CRDT option. If Loro proves stable in GJS + WebRTC-capable, we may reconsider a hybrid where the editor uses Loro for offline-merge while the game keeps op-log. Decide once the integration test reports — see open question in `docs/concepts/collaboration-and-multiplayer.md`. *owner: external (gjsify track)*
- **Lock enforcement on remote command apply** — layer `locked` now syncs as a `SetLayerLockedCommand`, so both peers' edit-input paths respect a padlock; but `Engine.applyRemoteCommand` itself doesn't re-check the flag, so an op already in flight when the lock landed still applies. Decide whether remote apply should hard-block (and how to reconcile the sender's optimistic apply). *owner: engine, why: race window only — input-side checks cover the common case*
- **`SpriteRefComponent` is read only in part** — `depth` by `applyActorDepth`, the rest only to find a figure's walking pictures. The placement graphic is built from the DEFINITION (`buildPlacementGraphic`), so writing the component at run time changes nothing; a swap of the picture would have to go through it. Its `orphan-component-ok:` note says so; `CustomDataComponent` stays unread by design. *owner: engine*
- **Saves on an iPhone go after a week away** — Safari deletes them after seven days of use without a tap on the page, unless it is on the home screen ([`README`](apps/game-browser/README.md#webkit)). Decide what the player is told, and whether a game can be put there: a web manifest, `navigator.storage.persist()`, a copy of the save to keep. *owner: game-browser* · *added: 2026-12-26*
- **Not seen in Safari** — CI plays in WebKitGTK; real fingers, sound, turning and the home bar on an iPhone are untested. *owner: game-browser* · *added: 2026-12-26*
- **The Checkup does not work out who may be gone too early** — somebody who goes away, or is only there at times, still counts as giving what they give (`itemsGiven`), so a key lost that way is not told. It takes the order in which things can happen; `reach/walk.ts` only knows what is possible at all, and never that something is over. *owner: maker*
- **The Game memory panel leaves out** the markers of things taken away, the music and mood a map was given, and the rest of the player record beyond Wearing and Bag. *owner: maker*
- **State overlays beyond `actions` / `visual` / `collision`** — any other component type in a state (`dialogue`, `teleport`, `trigger`, …) is a warning and stays inert, one decision per type ([`docs/concepts/state-overlays.md`](docs/concepts/state-overlays.md)). *owner: engine + gjs*
- **`combat-action` leaves two gaps** — (a) `stats.speed` is not there: its only reader would be the `TurnOrderSystem` of `combat-turn`, and it comes with that; (b) nothing deletes the data of a system that is switched off. Dormancy is the contract, so such a row needs a decision: what it removes, whether that can be undone, what happens to a friend in the session. See [`docs/concepts/game-systems.md`](docs/concepts/game-systems.md) § Reach. *owner: engine + maker*
- **A pad for each player** — all pads and the keys feed one `InputSourceComponent`; split-screen and remote players need a source per player ([`docs/concepts/collaboration-and-multiplayer.md`](docs/concepts/collaboration-and-multiplayer.md) § 5). *owner: engine*
- **Scratchpad stripes inside Excalibur** — backdrop is currently a solid `--scratchpad-b` color (theme-aware). Bring back the diagonal stripes from the design via a tiled scratchpad actor in the editor scene. *owner: engine — needs an `EditorBackgroundLayer` actor*
- **Engine canvas transparency** — `Gtk.GLArea` `has_alpha(true)` + `Color.Transparent` clear + `.engine-canvas` CSS — all three failed on this stack. Report filed at `../../gjsify/docs/reports/webgl-bridge-resize-observer.md` (also covers the resize issue). *owner: gjsify, blocked: external release*
- **`FillContainer` resize** — switching to `DisplayMode.FillContainer` is in but Excalibur's `ResizeObserver(parent)` never fires on this stack. Same handoff report. *owner: gjsify, blocked: external release*

- **Touch run controls — follow-ups** — see `docs/concepts/runtime-modes.md` § On-screen controls. (a) **The stick is quantised to 8 directions**, so a half-tilted thumb walks at full speed — analog throttle needs `MovementComponent` to read the vector's magnitude, which no system does today; (b) **no setting** for "Automatic / Always / Never" (the hand is one of the player's options); (c) two fingers at once are measured with injected touch only, a physical touchscreen has to confirm them. *owner: engine + gjs*
- **No entry point for a wide Live Run** — `win.play` is a Test run and takes the tools away. REDESIGN § 4.6's "Play here" needs (a) an engine entry that adds `RuntimeModeComponent` and keeps `EditorModeComponent` (`TileEditorSystem.isEditingLive()` is ready for both, pinned by a spec), (b) a second item in the Play menu, and `chromeFlags` with "running" apart from "running without the editor". "Here" needs a tile the author chose, too, checked for walls (`SpawnOverrideComponent.onlyIfOpen`). *owner: engine + gjs*
- **Å, Ů and letters with a comma below lose one device pixel of in-game text** — the maker's canvas draws the built-in font with system hinting, which grows `Å Ů` upwards and `ģ ķ ļ ņ ŗ` (and their capitals) downwards by one device pixel, out of the 16 px line; a browser draws them exact. Needs hinting off in the canvas (gjsify) or a hinted font. No shipped language uses them. *owner: engine*

- **A faint line between baked and live tiles at whole zoom steps** — when the canvas has an odd
  height, the camera stands at half a pixel and `liveTileOverlap` is 0 at whole scales, so the
  background shows through a half-covered row (seen in a 360×640 window at 2×, 4× and 8×).

## Atlas / world

- **A large card in the atlas is blurry** — the baked preview is capped at `BAKE_MAX_EDGE = 512`, so a map wider than about 3 px per tile scales it up. A higher cap costs memory for every map; measure on a big project first. *owner: gjs*
- **Atlas connection follow-ups** — (a) the label of a line needs hover or a selection, so a finger only gets the popover; (b) two doors pair within one tile (`PAIR_TILE_SLACK`), a threshold of two tiles is missed; wait for a real project that has one; (c) an edge chip tapped in the very frame it appears in is missed, since its size is known only after drawing; (d) a label without room is left out, not shortened (`placeLabelOnCurve`), and a long name at 400 px can have none. *owner: gjs*
- **A door back can fail on a locked layer** — it lands on the active layer of the target map; is that locked, the flow says so in a toast and writes only the way there. It should look for a layer it may write on. *owner: gjs + maker*
- **Atlas connection editing follow-ups** — (a) every edit of a connection leaves you on the door's map, because the write is a `Command` on that map's own undo stack; doing it in place needs a way to apply a command to a map that is only loaded; (b) clearing a pair is two undo steps on two maps, for the same reason; (c) dragging a door onto a map places no door back and has no keys; the popover's "Goes to…" is the way there; (d) a drop takes any tile, also in a wall; the Checkup names it afterwards. *owner: gjs + maker*
- **No "Goes to" pill in the phone selection bar (redesign step 5.5)** — `bar_row_b` carries Delete · Edit · Copy · Move · "⌃"; at 360 px the German words leave no room even for the name, let alone a fifth pill. The phone route is Edit → the *Selected* page's "Goes to" row, which is one tap deeper but shows the current target when it gets there. Revisit if the contextual row ever becomes scrollable or two-line. *owner: gjs*
- **A new map card appears without looking for the view** — it takes the first free slot (`freeAtlasSlot`) instead of one near the middle of the view, and does not scale in (REDESIGN § 6.1). Renaming is a dialog and not in place, because the card's drag takes the press first. *owner: maker + gjs*
- **A project is parsed several times per session** — the welcome card, the atlas and the engine each have a `GameProjectResource`, about half a second each for a big game. One per open project would be the clean way. *owner: maker / engine*

## Welcome / project lifecycle

- **A renamed game keeps the folder it was made in** — "Dragon island" lies in `New game 2`. The lists show the name of the game only, so it is seen in a file window and in the tooltip of a row. Moving a folder while the game is open or shared needs a decision. *owner: maker*

- **No shipped game has the first steps yet** — the card, the store and the five tasks work for any project with `editorData.firstSteps` (`docs/concepts/editor-architecture.md`), but none in `games/` carries that mark: which game gets the sign, a chest in its Things and the mark is still to be decided. There is also no place in the editor to set the mark.

## Upstream (Excalibur, file by hand)

Found with 1.0.1, the newest release. The `dispose()` ones keep objects of an engine alive.

- **A frame over 200 ms counts as 1 ms** — `if (elapsed > 200) elapsed = 1` in `Clock.update`, with no option: on a
  device below 5 frames a second a game stands still. `steadyClock` (`services/frame-steps.ts`) hands the length in
  through the override of the protected `update()`. *owner: external*
- **A fast body goes through what blocks in a long frame** — one step and one look for walls per frame; `physics.substep`
  above 1 looks for new pairs only in the first of them, and `fixedUpdateFps` cannot be had for long frames alone.
  `MapScene.update` cuts them. *owner: external*
- **A finger that comes and goes within one frame never moved** — `PointerEventReceiver.update` hands out every `up`
  before every `move`. `TouchControlSystem` puts them back in order. *owner: external*
- **`dispose()` leaves its `visibilitychange` listener on `document`** — `const e = new ex.Engine(o); e.dispose()`:
  `BrowserEvents.clear()` is never called, and the listener holds the engine. `Engine.dispose()` in
  `packages/engine` calls it itself; drop that line once fixed. *owner: external*
- **`dispose()` leaves the keyboard's `blur` / `keyup` / `keydown` on `window`** — same reproduction. There
  is no public way to remove them; we clear the keyboard's own handlers, so only a small `Keyboard` stays
  per opened map. *owner: external*
- **`dispose()` leaves `webglcontextlost` / `webglcontextrestored` on the canvas** — harmless as long as the
  canvas goes too, as ours does. *owner: external*
- **A scene never stops listening to the pointer** — `Scene._initialize` makes an `InputHost` on the canvas and
  `e.removeScene('a')` leaves it: each later finger is worked out and written down once per scene ever shown.
  `retireScene` calls `pointers.detach()`; drop that once fixed. Its keyboard has no way out, see above. *owner: external*
- **The `Director` keeps every scene it ever showed** — `await e.goToScene('a')`, back to `root`, `e.removeScene('a')`:
  the scene stays in the private `_loadedScenes`, even emptied 0.4 MB per switched map. `retireScene`
  (`engine/scene-swap.ts`) takes it out; drop that line once fixed. *owner: external*
- **`CollisionSystem` never stops listening to a collider** — `s.add(tileMap)`, `s.remove(tileMap)`:
  `tileMap.collider.$colliderAdded.subscriptions` still has the system. Ours are used in one scene after the
  other, so `emptyScene` clears both observables. *owner: external*
- **A `Query` keeps what was removed until it is read** — after `world.remove(entity, false)` its cached
  `_entities` still has the entity; `emptyScene` gives the scene a new `World`. *owner: external*
- **`dispose()` while a loader runs logs an error** — `e.start(loader); e.dispose()`: once loaded, `onAfterLoad`
  reads the size of a canvas that is `null` by then ("Error loading resources … `this._canvas` is null").
  Only a log line; it shows when a map is left while it opens. *owner: external*

## Upstream (libadwaita and gjsify, file by hand)

- **WebGL calls whichever GL context is current** — `@gjsify/webgl` should make the context of its own `Gtk.GLArea` current before it calls; until then a texture freed by the garbage collector can leave an engine half built (`offTheCard`). *owner: gjsify*
- **`Adw.ToggleGroup` keeps the child of a removed toggle** — libadwaita 1.10: `group.add(new Adw.Toggle({ child }))`,
  `group.remove_all()`: `child` is never freed. `discardToggles` (`packages/gjs/src/utils/discard.ts`) takes the
  child out first. *owner: external*
- **GJS never frees a widget class of ours that a template makes** — GJS 1.90 and its main branch: `gjs_object_constructor()`
  (`gi/gobject.cpp`) gives an object made by native code back with a reference and not floating. `GtkBuilder` then
  calls `g_object_ref_sink()` for a `GInitiallyUnowned`, which takes a second one nobody returns. So each `$Name { }` in a
  `.blp` stays for ever (10 of 10; made with `new` 0 of 10; PyGObject 0 of 10), with the pictures it holds: about 8 MB for
  an imported drawing of 900×1200, some 0.2 MB for a visit to the page of a person. `g_object_force_floating()` there
  mended it in a trial. Not worked around here. *owner: GJS*
- **The file behind a blob URL stays** — each opened map leaves up to nine small `gjsify-blob…` files in the
  temporary directory and their names in memory; who should revoke them (Excalibur or gjsify) is not
  looked into. *owner: gjsify*
- **Every sound that was played stays in memory** — `@gjsify/webaudio` 0.65.0 and 0.66.0: `GstPlayer` calls
  `bus.add_watch()` and `_cleanup()` never takes the watch off, so the bus, the `appsrc` and its samples stay. In a test
  run of the maker 1500 sounds of half a second made 190 MB of it; a game in the browser does not use it. One line before
  the pipeline is given up, `pipeline.get_bus().remove_watch()`, mended it in a trial (81 MB before, 84 after). The same
  function stops the pipeline in an idle of `PRIORITY_LOW`, which never comes while the main loop is always busy.
  Not worked around here. *owner: gjsify*

## Cleanup / debt

- **Of one matter there is one message** — `application-window.ts` keeps five toasts by hand (`_groundHint`, `_pictureToast`, `_putItThere`, `_notErasedToast`, `_sameName`) and `WindowToasts` a sixth (`_sessionNotice`), all so that the newer one takes the place of the older and it goes when the matter is settled. `WindowToasts` could hold that rule, with the matter as a name. *owner: maker*
- **209 early returns in the logic specs leave tests out in silence** — `if (!DOM_AVAILABLE) return`,
  `hasGLibPaths` and the like, for the Node leg; the GJS leg runs them. Inside an `it` the test then
  even counts as passed. Say it with `it.skip`, as the display suites do.
- **Nothing gates a `.blp` that compiles but cannot be instantiated** — `accessible-name:` on a
  `Gtk.Button` passes the compiler, the build and every guard, then GTK rejects it and the whole
  template is missing on screen (right is an `accessibility { label: …; }` block). Either
  `scripts/smoke-open-map.mjs` fails on a `CRITICAL`, or a display test makes every template class
  once. Until then: look for `CRITICAL` in the `app.log` of a screenshot run. *owner: tooling*
- **Nothing gates a signal that is emitted or connected but never declared** — TypeScript checks the
  typed map, not `registerClass({ Signals })`; the missing name throws inside a constructor that
  GtkBuilder calls, and the app ends before its first frame. A guard could hold `this.emit(…)` and
  `this.connect(…)` against the file's own `Signals:` block, with a list of the GTK signals a
  subclass may emit. *owner: tooling*
- **The engine's node test leg breaks if `project-loader.ts` enters its graph** — a spec that imports
  `ProjectLoader` pulls Excalibur's whole bundle in, and `DisconnectGrace` then fails with `document
  is not defined`. So the refusal of a second `loadProject` at the same time has no unit test; the
  part people see is held by `engine-controller.spec.ts` and `scripts/smoke-open-map.mjs`. The node
  target would have to stub `document` or leave the bundle out. *owner: engine + tooling*
- **The smoke check only opens a map** — `scripts/smoke-open-map.mjs` is the one check in CI that
  starts the app. Cheap to add: paint a tile and look at the map data, undo and redo, leave the
  editor and come back. See `scripts/smoke/README.md`. *owner: tooling*
- **Simple view, what the tier does not reach yet** ([`entity-and-appearance-model.md`](docs/concepts/entity-and-appearance-model.md) § Simple view and Full view) — (a) a friend's tier on their chip ("Mia · Simple view"), one optional field of `AwarenessPeerInfo`; (b) the menu of the Play button bound to `full-view` once it has more ways to play; (c) a guard that `visible: bind template.full-view` sits on a row, a button or a group of rows, never on a whole other page. *owner: maker + gjs*
- **What an evening of work still leaves behind** — 24 minutes of random work (4,000 deeds of three people) left 38,000 objects and made an edit take 2.4 to 3 s; opening a game, visiting its pages and closing it left about 3 MB and 90 objects. Both were measured before the rows and the dialogs let go of theirs, and not again since. Known: the rows of the displays on Game › Look stay until the page is left.
- **What still grows while one builds** — per turn, after a collection and a rest: a test run 0.4 MB and a map change
  there and back 0.2 MB of native memory (not looked into), a map change also 0.15 MB in the GJS heap, the keyboard and pointers of its scene among it. The page of a person and an
  imported drawing are the GJS entry under "Upstream (libadwaita and gjsify)".
- **The signalling-server test suite leaks a process per run** — the relay e2e test starts the built
  bundle and nothing ends it, after success or failure. The suite must end what it started, also
  when it fails. *owner: signalling-server*
- **Project ops and command ops still share one `(peerId, seq)` counter space** — the engine
  tells the two apart (`sync/op-category.ts`; `isCoveredByWatermark` is category-aware), but `OutboundOpStamper`
  (`apps/maker-gjs/src/services/collab-op-stamper.ts`) and `SessionController`'s command counter
  both still start at 0 under the same `peerId`. Namespace the project-op sequence — stamp the
  category on the envelope, or offset the counter — so the two families cannot collide regardless
  of routing. Today only `CollabSession`'s routing keeps them apart. *owner: maker*
- **Half the `win.*` action table is not checked in CI** — `window-actions.gjs.spec.ts` installs five
  of the ten `install*Actions` modules; the others import `gettext`, which the node target cannot
  resolve. A double name is caught everywhere (`DuplicateActionError`), an action missing from
  `WINDOW_ACTION_NAMES_BY_MODULE` is not. Needs a `gettext` stub for node or entry points per
  target; `SceneNavigatorContext` could then call `showToast(_('…'))` itself. *owner: maker + gjsify*
- **`application-window.ts` has some 4,400 lines**, the largest file of the maker. `_installActions`
  belongs in `src/actions/`, which owns the registry; the move hands a wide context across a new
  seam. *owner: maker*
- **`Engine.captureCanvasPng` holds a render handler + timer through teardown** — its release path
  is the `setTimeout`, so a widget destroyed mid-capture keeps both for up to `timeoutMs`. Bounded
  and harmless; annotated with `// deferred-disconnect:` rather than fixed. *owner: gjs*
- **`.deb`/`.rpm` from `gjsify ship`, not tried** — the Flatpak is packed by `gjsify ship`, and the app
  finds its files beside the program, so the same payload should serve both. Revisit at the first
  tagged release. *owner: maker*
- **`runApplication(app, argv)` of `@gjsify/adwaita-app`** would fit `main.ts`: it says "already
  running" instead of ending silently. The rest of the package does not fit (our command line, the
  Control export and the resource order need a subclass, and its About box doubles the metainfo).
  *owner: maker*

- **`mockups/PixelRPGEditor_01.pdf`** — design PDF, untracked. Decide whether to commit (under `design/`?) or `.gitignore`. *owner: human*

- **Both tree-house interiors look broken** — `tree-house.json` and `tree-house-cozy.json` in `games/zelda-like/maps/`: their tile ids do not fit the sheet the maps name (`kokiri-forest.json` is fine). Find out which sheet each id was meant for and whether the first gid was added twice, then port both again. *owner: human + engine*

## Storybook

- **Stories that show a behaviour** — conventions such as when the inspector opens by itself live as prose in `docs/concepts/`. A kind of story with two views side by side could show them; it needs a new `StoryKind` in `@gjsify/storybook`. *owner: gjsify + maker*

## Format / breaking-change tracker

(Keep this list pruned — only entries the editor relies on but the schema doesn't fully formalise yet.)



---

> **Maintenance**: this file plus the structure / governance lines in `AGENTS.md` are the only repo-level notes. Update both in the same commit when work shifts categories or new items arise — drift between AGENTS.md ↔ TODO.md = blocked PR.
