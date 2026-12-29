# TODO

Single source of truth for *deferred* work in this repo. Keep entries terse — one line each, grouped by surface. Resolved items go in commit messages / `git log`, not in a "done" section here.

Conventions:
- **owner**: gjsify | engine | maker | gjs (widget pkg) | tooling | external
- **why**: one-line reason it's deferred
- Cross-reference to issues / PRs / commits when relevant

## Editor / tooling

- **Several at once cannot get the same way to behave** — "Choose several" has picture, speed and delete (`many-at-once.ts`); how people behave is many parts, not one value, and needs a picker of its own first. *owner: maker*
- **An enemy that becomes a friend** — "What it does" of an enemy offers only ways to be an enemy. Today: "Remove" at "Enemy", then "Fix" at "Nothing happens here in the game yet". One choice would have to take the fighting off, start the words with the button, change the choices to those of a person and lead back. *owner: maker*
- **A new picture for one thing on a map leaves its item as it was** — in the Library the item follows (`itemLikeThing`); on the map the picture is an override with its own Undo, and an item changed along with it would not go back. *owner: maker*
- **A flag that was already left behind keeps its old name** — a task's flag follows the title only while it still carries the title before this change (`hasItsOwnName`, `tasks-edit.ts`). One that fell behind earlier looks the same as a name somebody typed, so it stays until it is renamed under Game › What it remembers. A name typed exactly as "<title>: done" counts as automatic. *owner: maker*
- **Trees laid before "one walks behind a tree" stay flat** — a map keeps the tiles it has, and a game keeps its own copy of the starter's sheet, whose pictures say nothing about what is above the hero. *Library › Graphics* moves the line of each picture by hand; what is laid already has to be painted again. An offer to do both for a whole game ("Walk behind all trees", one Undo) would need to know which tiles somebody put there on purpose. *owner: human decides, then engine + maker*
- **The credits an author writes have one language** — `CreditEntry.name` is a plain string; only what the app brings along is translated (`credit-words.ts`). *owner: engine*
- **Earlier days are for own games only** — a guest's copy of a shared game and a game opened from another folder have none (`EarlierDays` asks `isOwnGame`). Every join makes a new folder, so a guest would begin anew each time; the id of the host's game would have to find the days again. *owner: maker*
- **What two people can still lose to each other in the project** — (a) The place of a map's card in the atlas is taken as it arrives. (b) A big sound on a slow line that a guest brings in just before closing the whole app: the app stays 4 s for it, then the game of the host names a file nobody there has, and says nothing. See `docs/concepts/collaboration-and-multiplayer.md` § Two people edit one record. *owner: engine + maker*
- **What the keys do not reach yet** — `docs/concepts/editor-architecture.md`, "Without a mouse". Open: (a) the handles at the edge of the map take a pointer; "Size…" in the menu of the map does the same, (b) nobody who uses a screen reader every day has tried any of it. *owner: gjs + engine*
- **The example game misses German names** — it lists `de`, so the page of a language and the checkup count the names of the game, its maps and its figures. A new game has one language and is not concerned. *owner: games*
- **Ctrl+Q drops an item form that is still open** — the form of an item stores only with its button, and quitting over it asks nothing. Whether it should store, ask or keep a draft is a decision for the owner. *owner: maker*
- **A copy of a game takes in what lies behind its links** — `copyTree` (`project-scaffold.ts`) follows a link, so in an own copy of somebody else's game a file from elsewhere on this disk is an ordinary one, and is given away when that copy is shared. A shared game itself gives nothing away (`insideGame`, `ProjectFiles`). Leaving links out would lose the pictures of whoever keeps them behind one on purpose. *owner: human decides, then maker*
- **Words may still send people to somebody deleted** — "Ask Frieda at the pond" stays after Frieda is deleted. The Checkup reads targets and conditions, not sentences. After a rename the app counts such texts (`services/old-name-in-words.ts`); after a delete it could say the same.
- **Two different files of one old name** — when a friend's edit names a file that lies unused in the other folder and is not the same one, it is left out with a log line (`SharedFiles._isNotTheirs`). New files have a mark in their name and never meet. Taking it over under a new name would mend it. *owner: maker*
- **The Flatpak may read and write the whole home folder** — `--filesystem=home`. With `xdg-documents` alone, new games and games in Documents work, but opening one elsewhere fails: the file dialog hands over `game-project.json` and nothing beside it. Asking for the folder of the game instead (`Gtk.FileDialog.select_folder`) would let the permission go; games in the list of recent ones would then need their folder kept by the document portal. *owner: maker*
- **A gamepad is not reachable in the Flatpak** — the engine reads one through Manette, and the sandbox gives no input devices. `--device=input` should do; not added, because no gamepad was there to try it. *owner: maker*
- **What can still pull two shared games apart** — a tile painted from a sheet that has not finished loading on the other side. A map that differs is fetched from the host again (`MapMender`). The project record is only compared: it has a fingerprint too, without sounds, and with a sheet only once it was edited; when it differs both are told. *owner: engine + maker*
- **"Too much recursion" once in the large-text test, cause likely but not proven** — red once in CI (29 December 2026), `leave every dialog whole and in reach (en)`, in the regular expression of `wordsIn` (`find-words.ts`) below `BrushPage.setObjectBrushes`, with nearly the whole stack left. Not seen in 19 runs of that test here, 18 of them under load, nor in those for the time limit. SpiderMonkey 140 says these words also for a regular expression that is interrupted without a reason it can find (`RegExpShared::execute`), and `JSContext::requestInterrupt` can leave that behind: another thread writes the reason first and the lowered limit second, and the main thread may clear both in between. Then any regular expression of the app may throw it, very rarely, and nothing here is to be mended; it would go to Mozilla. Not forced here. When it comes again, read both ends of the stack: a circle in it would say otherwise. *owner: maker* · *added: 2026-12-29*
- **Slow, not hung: the large-text test grows with the example** — three times red on its time limit in CI on 29 December 2026, twice on main, it looked like a hang. With "Runaway Harvest" open the window holds some 15,000 widgets, 6,460 of them in one list on a page of the Game view, and each new size of the letters styles all of them again, hidden ones too (about 0.2 s, 86 places in each of two languages). A test that is late now says where it was. When it is late everywhere, build that list only when its page is opened. *owner: maker* · *added: 2026-12-29*
- **Two faults of gjsify that mislead whoever reads a test log** — each new `WebGLBridge` or `Canvas2DBridge` replaces the global `performance` by one that starts at zero, so `@gjsify/unit` prints 1.5 s for 160 s, and two times from before and after a second engine do not fit together; and its "4 tests passed" beside a suite that ran out of time counts the tests that began. To be reported there. *owner: gjsify* · *added: 2026-12-29*
- **The code of a shared game keeps strangers out, not an attacker in the same Wi-Fi** — the guest sends a hash of the code to whoever answers for it, tries are not limited, and somebody who once saw the game in the list knows its code after it is hidden, as long as the session runs (the next one has a new code). A password-authenticated exchange (PAKE) with a limit on tries would close all three; it changes the signalling line (`lan-signalling.ts`, `session-advertisement.ts`).
- **The typed names a `.blp` exports are read by nobody** (gjsify ADR 0088) — every `.blp` has a committed `.d.blp.ts` beside it, but our widgets still write the cast, the `InternalChildren` array and the `declare` by hand. Taking the generated `Children` instead means merging it into each class and pointing `check-widget-invariants.mjs` at it: a change of the widget base class. *owner: gjs + maker*
- **Control plane: `HoverTile(x, y)`** — the engine half is `Engine.hoverTileAt`. Missing: the method in `control-iface.ts` with its kind (`mutating`) and spec row, the pause contract in `ai-collaborator.md`, the call in `ApplicationWindow` and a `hover_tile` tool in the mcp-bridge. An agent could then look at a fill before it does one. Not looked into: a synthetic tap with the eyedropper did not change `activeTile`. *owner: maker + mcp-bridge*
- **Moving a picture of an animation by touch takes many taps** — a finger scrolls the strip and does not drag, so several places are several taps on Earlier / Later. Frame lanes, events and audio cues wait for the music/animation milestone. *owner: gjs + maker*
- **"Reset to defaults" has no Undo** — it takes back every field of an ability at once; only a list that is empty after it counts as a removal (`removed-parts.ts`). *owner: maker*
- **The Game title card has no "Export…" (REDESIGN § 4.5)** — the button needs an export pipeline first: what a bundle contains, where it is written, which platforms it runs on. Also: the control plane cannot activate a row, so no driver reaches the pickers of the start map and the hero or the switch-off dialog of the rules; and "Show game folder" has the path of the project file as its subtitle. *owner: maker + engine*
- **Two bits of § 4.4's character detail are not built** — (a) the big name is a label, not a field that appears on tap: the Basics group edits it already, and two editors for one field drift; worth it once the groups collapse. (b) The "⋯" of a character sits in the detail header and not beside "Place on map". *owner: maker*
- **"Blank" has no child-facing name** — its one-line description in the "New thing" grid is in simple words, its title is not. *owner: human + maker, why: needs the product voice decided for scripts and triggers*
- **The tools lose their names while the side panel is open** (window of 1280 px): six names need some 300 px more than the bar has left. The name of the chosen tool stays, the others have a tooltip. *owner: maker, why: needs names below the signs, so another height of the bar*
- **A layer row has no drag handle** — REDESIGN § 6.3 draws a `≡` beside the name; the whole row drags instead. At 360 px a row with three 44 px buttons has no room for a fourth target, so the row needs another layout first, probably a name on two lines. *owner: gjs*
- **Preferences lacks two Editing rows of REDESIGN § 4.8** — "Zoom snaps to whole pixels" (nothing rounds a fractional zoom that it could switch off) and "Touch controls: Automatic / Always / Never" (the automatic rule is a method, not a setting). Each comes with what it configures. *owner: maker*
- **`CameraFocusComponent` is temporary** — `PlayCameraComponent` owns the zoom of a run but not yet where the camera looks. Folding the focus into it touches `PlayerSystem`, `EventActionSystem` and four spec files; the `camera-look-at` action stays as it is. *owner: engine*
- **The drawn way of a walk guesses less than the game knows** — it starts at the walker's placed tile (a patrolling walker may be elsewhere when the list runs), skips walks and flags inside an earlier `if` / `ask` or a routine, counts an earlier `wait: false` walk as finished (the game replaces it with the next one, wherever the walker is by then) and draws nothing for the player. *owner: engine + gjs*
- **Friction found while building the first shipped scenes** — each is small, none loses data:
  - **The first save of a hand-made map rewrites the whole file** — `MapFormat` orders tiles and keys its own way: about 150,000 changed lines for one new thing on a map of 176 × 148. Save every map in `games/` once, in a commit of its own. *owner: tooling*
  - **Escape ends the test run where a scene offers no skip** — in its first 1.5 s and on its last text, so a press meant for the scene throws the run away. An exported game pauses there; in the maker Escape is "back", which has to lead out by one press. Proposal: while a scene holds the hero, Escape passes over the rest of it (as Skip does) also before Skip is on screen and on the last text, and the next press stops the run. *owner: human decides, then maker*
  - **Things on a hidden layer are still solid and active in Play**. *owner: engine*
  - **The control plane cannot author logic** — no method for components, actions, routines or flags. *owner: maker*
- **Atlas camera follow-ups** — (a) World is centred on the map just left but not zoomed to it (REDESIGN § 3.4); choosing a zoom for somebody needs a rule the design does not give; (b) `zoomAroundPointer` drifts a few pixels at the extremes, because the padding is computed anew and a card gets no smaller than its floor (`cardFloorAt`); (c) Fit and focus jump, they are not animated. *owner: gjs*
- **Excalibur upgrade check: region collision** — `PlaneTileMap` (P4, region-built solid-tile collision) overrides Excalibur's non-public `TileMap` internals (`_composite`, `_updateColliders`). On every Excalibur bump, confirm these still exist and behave the same; `collision-regions.spec.ts` and `collision-mode.spec.ts` must stay green. *owner: core*
- **Collision follow-ups** — (a) "Show walls" draws a circle or a polygon as its bounding box (`wall-hatch.ts`), only the shape dialog shows the real outline; (b) the shape editor cannot select a shape: one is removed or drawn again, never moved. *owner: gjs + maker, why: (a) path rendering on each surface, (b) handles*
- **The stops of a round can only be drawn on the map** — a person's behaviour is a choice of four ("What it does"), and a selected walking person shows its stops; in the inspector `waypoints` is still the JSON field of the Full view. *owner: maker + gjs*
- **Script component and built-in code editor** — phase E of [`entity-and-appearance-model.md`](docs/concepts/entity-and-appearance-model.md); everything before it is there. `ScriptRefComponent` holds its place. *owner: engine + maker + gjs*
- **What the sheet import still guesses badly** — the dialog shows the cut of `guessTiles` / `guessFigure` (`packages/gjs/src/widgets/cast/`) with up to three others, but asks `guessTiles` with 16 px instead of the project's own tile size, and "It looks the wrong way" only offers `FIGURE_ORDERS`, which has no order that swaps just left and right after "down". Gaps and a border are found when they are the same both ways and fit to the last px (`sheet-gaps.ts`); gaps in another colour than the border, or a sheet with px left over, are not. A row of twelve figures only comes up as a second suggestion. The thresholds were set on the shipped pictures and painted test sheets; try them on foreign sheets before trusting `sure` further. *owner: gjs + maker*
- **A figure's sheet stops growing at 4096 px** — "Take a drawing…" adds one row per picture to a figure that began as one drawing, 21 at 192 px each (`grownSheet`, `MAX_PICTURE_SIDE`). A second column would double it, but then every picture moves, also at a friend who adds one in that moment. Empty cells after Undo are only filled again, never taken out. *owner: engine + gjs*
- **The Selected switcher item cannot be made insensitive** — REDESIGN § 5.3 asks the sheet's switcher to grey "Selected" out with nothing selected. `Adw.InlineViewSwitcher` rebuilds its toggles from the `Adw.ViewStack` and honours only `AdwViewStackPage:visible`, not a per-toggle sensitivity, so the choice is between hiding the page outright (the switcher's item count would then jump between two and three as the selection changes) and leaving it reachable. It is left reachable, and the page carries an `Adw.StatusPage` "Nothing selected" instead. Revisit if libadwaita grows per-page sensitivity. *owner: gjs, why: upstream widget limitation*
- **Back collapses the phone sheet in one step** — `collapseSheet` goes straight to Peek from Full (`sheet-detents.ts`, `SheetDetentController`), because `resolveBackStep`'s order is pinned and the smoke `back` scenario counts one press per rung. A stepwise Full → Half → Peek needs the back list and that scenario changed together. *owner: gjs + maker*
- **Maps have no encounters / on-enter fields** — the deleted Props scene rows (and the Map settings dialog that replaced them) were never rebuilt, because `MapData` has no field for either (music landed as `MapData.music`): each would need a schema invented first, which is a product decision and not a row. The World view's map sidebar shows name and size (both can be changed), tile size, things and doors; the tile size stays read-only. *owner: maker + engine, why: needs schema*
- **What a new map size leaves as it was** — (a) the ground at the edge goes on into the new cells (`services/map-continue.ts`), but the old edge stays as it is: an end piece somebody set there by hand is an end in the middle of a path then. A map stores a cell's tile and not who laid it, so a piece of coast set by hand looks the same as one of the brush; `isBrushed` (`terrain-paint.service.ts`) can only guess. Open: accept that guess for the old edge, as painting beside it does already, or store which cells a brush laid; (b) a card that grows over its neighbour on World stays there until somebody moves one. *owner: human decides (a), then engine; gjs + maker*
- **Only maps that name their floor get it back from the eraser** — `MapData.floor` is written into the blank starter and into every new map with a floor tile; the other templates and maps made before have none, so erasing down to nothing still leaves a hole there, and holes they already have stay. Open: (a) offer "what is the ground here?" for such a map, or guess it from its commonest tile; (b) a meadow repainted as sand still gives back meadow, because the floor is one tile per map; (c) a hole on purpose in the ground layer cannot be made on such a map. *owner: human decides, then engine + maker*
- **At text one and a half times as large some words on a phone still end in "…"** — "Test in", the button of a toast, the pages of the sheet, a few rows of two buttons. All of it can be reached, and at GNOME's large text (1.25) nothing is cut; `large-text.probe.ts` looks for words at 1.25 only. *owner: maker*
- **Two zones on the map differ by their colour alone** — the one that is chosen has an outline, and the list has the names. Their names on the map would need room that small zones do not have. *owner: engine*
- **The editing pill's widths are a table, the context pill's are measured** — `STAGE_EDITING_PILL_PX` was read off one machine's fonts, so `phone-chrome.probe.spec.ts` can only hold it loosely and every new button means retuning it and four `.blp` conditions by hand. Measure the pill per rung at startup (apply the flags, `measure()`, restore) and drop the table. *owner: gjs*
- **MCP orchestrator / `org.pixelrpg.maker.Control` follow-ups** — wanted: (a) a `@gjsify/*` helper once a second app wants the same; (b) a `get_components` that serialises the components of the session singleton, instead of the hand-kept `get_status`; (c) `render_map`, a whole map as PNG through the MapPreview pipeline, without an engine; (d) an `open_scene` that waits until the engine is ready. Decided against: a composite screenshot as fallback, and push notifications. *owner: maker / gjsify*
- **Assistant pause / control-plane follow-ups** — (a) `ListActions` lists `win.toggle-assistant-paused` although Control always refuses it; a `humanOnly` flag would say so; (b) `SetAssistantCursor` reports the pause as `false`, not as a typed error; (c) the zoom and undo buttons on the canvas do nothing, silently, without an engine; (d) "Remove" says nothing when the placement is gone already. *owner: maker*
- **"Undo only the AI's changes"** would need the origin on each entry of `UndoStackComponent`. The wire carries it, and a friend's screen flashes the assistant's edits already (`peer-edit-flash.ts`). *owner: engine, why: only if somebody wants it*
- **Block body pages — follow-ups** — every block body (`if` then/otherwise, `repeat`, an `ask` answer) opens as a page in `ActionPagesDialog` ([`docs/concepts/action-sequencer.md`](docs/concepts/action-sequencer.md) § Blocks in the editor). Still open: cut / paste of actions between bodies. *owner: gjs*
- **Routines in the Game memory panel** — the panel does not list a thing’s own flag when only a routine that thing calls names it.
- **Choose another file for a picture that did not load**: the toast and the Checkup offer "Try again" only. Replacing the file needs a decision for a picture with another grid, and for the copies the other people in a session hold.
- **Two people on one tile look like one** — the Thing tool and "Move" put a thing down wherever somebody taps (`placeThing` in `systems/tile-tools.ts`, `Engine.movePlacement`), also on somebody who stands there already; the second hides the first. A person on a rug or an item on a table is wanted, so it needs a rule for what may share a tile (both walk, both block?) and an answer to the tap: say it with an Undo, or take the tile beside. *owner: human decides, then engine + maker*
- **A tap past somebody solid in a doorway or a corridor ends in front of them** — the hero looks for another way after a quarter of a second, finds none and stops, also where they would be out of the way a moment later; the next tap goes through. In the open they go round after one side step. Goes with the question who may block a way at all. *owner: human decides, then engine*
- **Typing after a click beside a line sets off the keys of the tools**: on the map a letter then takes a tool, and one rubbed out a tile without a word. It needs a rule for when a letter is meant for a field. *found by the eleventh play test*

- **Ready-made houses come from the starter's sheet only** — `READY_MADE` (`ready-made.ts`) names cells of `roguelike.json`. The house of `games/harvest` is one piece of its own sheet (`pieces`), so one tap lays it whole, but it is not under "House" with a door in it. A sheet would have to say itself what is ready-made and where the door goes. *owner: engine + maker*
- **A door thing is one tile high** — the house of `games/harvest` has a door of two tiles. A thing shows one cell, so a door that opens would change its lower half only. There it stands open for good: both halves are tiles of the map, and the thing on the lower one has no picture and leads in. *owner: human decides, then engine + maker*
- **A chest in one place cannot say its own "already open" words** — a placement has `components` of its own but no states, so every chest made from one library entry says the same once it is open (`resolvePlacementDefinition`). A child who fills one with cookies cannot leave crumbs in it. *owner: human decides, then engine + maker*
- **The Checkup does not know who cannot walk** — a step "Somebody walks" for a person without a speed is passed over in the game. The card of the step says so (`moveProblems`), the Checkup says "ready". *owner: maker*
- **A thing larger than one cell needs one thing per cell** — a lamp of three tiles or a garland of eight that changes with a flag is placed cell by cell, each with the same condition (28 things on the square of `games/harvest`, nine of them its open gate). A piece of the sheet (`pieces`) should be able to be the picture of a thing. *owner: human decides, then engine + maker*
- **A task has no steps and cannot count** — "find four carrots" is four small tasks under one in `games/harvest`, and the number still missing is a counter with a line for each case. *owner: human decides, then engine + maker*
- **The closing words cannot name a number** — "You found 3 of 5 secrets" is six endings in `games/harvest`, one for each count, after a loop that takes the counter back to zero: there is no "set the counter to" and no counter in a text. *owner: human decides, then engine + maker*

## Engine / runtime

- **The stream of `harvest` sounds like the forest, only quieter** — the recording it gets is still to be chosen. *owner: maintainer*
- **No step opens a shop or an inn** — both have a greeting, but a merchant who asks something, or tells a story before the list, needs a second person beside them. *owner: engine + maker*
- **Somebody whose place is taken stays away in silence** — `PresenceSystem` holds back whoever would appear under the hero (what is only to be seen comes at once), also from a neighbouring tile with one foot on it, and a "Somebody walks" for them is passed over. `games/harvest` lets its carrots come up two tiles away, and its golden door has a way in that is always there: one that came with the open leaf was not there for whoever walked straight on. The Checkup could name such a scene. *owner: engine + maker*
- **A wall that ends at the edge of the map is led on** — the ground brush takes the outside of a map for more of the same, so an outer wall gets no end there. The glasshouse of `games/harvest` has edge pieces of its own, laid by hand. *owner: human decides, then engine*
- **Whoever is beaten cannot stay as a friend** — the body goes at once, so each guard in the glasshouse of `games/harvest` has a cheerful second placement that appears with a flag. "When it is beaten" could turn it into another figure. *owner: human decides, then engine + maker*
- **No condition knows the hearts** — "only when hurt" cannot be asked, so a radish that heals is eaten with full hearts too. *owner: engine + maker*
- **A condition has one level of "all", "any" and "not"** — "before the gate is open, or after the forest and not at the feast" needs a second placement of the same person (the beetle in the garden of `games/harvest`). *owner: human decides, then engine + maker*
- **Somebody has no place that changes with the story** — each of the guests at the feast of `games/harvest` is a second placement, and the first one needs "not at the feast" in its condition. *owner: human decides, then engine + maker*
- **The word on the action button cannot be chosen** — `actionWord` reads it off the steps, so the valve in the glasshouse of `games/harvest` offers "Talk" because a cabbage can speak there; "Turn" or "Look" would fit. *owner: human decides, then engine + maker*
- **What one wears is not to be seen** — the apron of `games/harvest` gives a heart, and the hero looks the same. A piece of gear could name a sheet for whoever wears it. *owner: human decides, then engine + maker*
- **Nothing shines through a mood** — the colour of a mood lies over everything alike, so a lamp or a glowing mushroom in the night of `games/harvest` is dimmed like the grass around it. Its light is drawn on brighter to make up for it. A tile or a thing should be able to give light, a circle in which the mood is weaker. *owner: human decides, then engine + maker*
- **"If" cannot ask about money** — a list cannot say "you need three more coins". *owner: engine + maker*
- **Enemies find no way around anything** — a chaser walks straight at the hero, slides along walls and goes home after two seconds without getting closer (`hostile-ai.system.ts`). One tree in line with the hero is enough to stop it. `findWay` (`services/walk-way.ts`) knows a way, for the feet of a hero; decide after children have played. *owner: engine*
- **Pixel art may be soft on a display scale above 1** — `append_scaled_texture` first draws at one pixel per logical unit, so `PixelPicture` draws in device pixels instead. `TileSheet`, `GdkSpritePaintable`, `MapPreview` and the other callers still draw in logical units; not measured there. *owner: gjs*
- **Sounds of one's own, what is left** — see `docs/concepts/game-systems.md` § Sounds of one's own. (a) A floor's own step (`tileProperties.footstepSound`) is played and listed but can only be written by hand; it belongs beside the ground's other properties in the tileset view; (b) the sounds of the pause menu (move, confirm) and of a defeated enemy cannot be chosen, the menu has none; (c) a file over 10 MB is refused, not made smaller; and (d) a noise cannot become music or the other way round. *owner: maker + engine*
- **A pan waits for its pointer** — what is left of [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md): C1, `@gjsify/webgl` replays the last frame although a real one is on its way; C2, find where the 16 ms between two moves of a pan go. *owner: gjsify*
- **What the editor still builds unseen** — small, so left; measured in [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md) § 6.7. Entering a map fills the Layers page twice behind the closed page (15 ms); opening a game fills the starter shelf of Library › Graphics and the row of friends on the map page (5 ms each). The Layers page keeps a rename, the focus and the pick in its rows, so it needs more than `UntilShown`. *owner: maker*
- **Two thousand things still take a slow phone to 30 frames a second** — Excalibur looks at every entity in every step and frame, also at one that stands far away; `docs/design/excalibur-1.md` § 6.6 has the numbers. The way out is to build a thing when the hero comes near and take it away behind them, and states, routes, saves and companions have to agree to that. Only for maps much larger than 176 × 148. *owner: engine*
- **The bench results are older than depth sorting** — `scripts/bench/results/p0-*.json` (table in [`docs/design/excalibur-1.md`](docs/design/excalibur-1.md) § 0) were taken before it; it cost 1.6 ms of a mean frame on the large map. Take them again when convenient. *owner: engine + gjs*
- **Elevation runtime (the bridge)** — `LayerData.elevation` and `ElevationStepData` are pinned as TYPES with a validator and a written paragraph (`docs/concepts/object-system.md` § Elevation), no behaviour. The runtime is one step: per-storey ground / hero / overlay triples via `zFor(plane, elevation)`, `TileMapPlaneComponent` gaining `elevation`, an `ElevationComponent` on actors and the `ElevationStepComponent` + its system arriving TOGETHER (a component without a reader fails `check-orphan-components.mjs`, which is the right outcome), the walker's storey as a filter on `orderLayersForWalkOn`, per-storey collision groups, stamps (`tile.stamp`) and the floor switcher. *owner: engine + gjs, why: decision 4 — clean up first, elevation second*
- **Every command must converge when applied twice** — an edit the host makes while its snapshot is being read can be in the copy and also sent after it, and the guest puts its unconfirmed edits on top of the host's (`UnconfirmedOps`). Safe today for every built-in command; a future one that does not converge needs an atomic snapshot first. See `docs/concepts/collaboration-and-multiplayer.md` § "Maps are opened and left". *owner: engine + maker, why: design constraint guarding future command-vocabulary growth*
- **"Launch game" in a window of its own** — phase 4 of [`docs/concepts/runtime-modes.md`](docs/concepts/runtime-modes.md): a second window with an engine that only plays, and the same as a WebKit view of the browser bundle. *owner: engine + maker*
- **Marquee selection of things** — phase 4b of [`docs/concepts/editor-architecture.md`](docs/concepts/editor-architecture.md), the last open one. *owner: engine + maker*
- **Playing together** — editing together is there, and so is a line between a host and its guests, in the browser too, that nothing opens yet; playing together is phases 5c to 7 of [`docs/concepts/collaboration-and-multiplayer.md`](docs/concepts/collaboration-and-multiplayer.md) (several players on one screen, then several devices: game ops, prediction, joining mid-game), and phase 8 hands the session on when the host leaves. *owner: engine + maker*
- **Loro evaluation (parallel)** — separate gjsify integration test underway evaluating Loro as a CRDT option. If Loro proves stable in GJS + WebRTC-capable, we may reconsider a hybrid where the editor uses Loro for offline-merge while the game keeps op-log. Decide once the integration test reports — see open question in `docs/concepts/collaboration-and-multiplayer.md`. *owner: external (gjsify track)*
- **Lock enforcement on remote command apply** — layer `locked` now syncs as a `SetLayerLockedCommand`, so both peers' edit-input paths respect a padlock; but `Engine.applyRemoteCommand` itself doesn't re-check the flag, so an op already in flight when the lock landed still applies. Decide whether remote apply should hard-block (and how to reconcile the sender's optimistic apply). *owner: engine, why: race window only — input-side checks cover the common case*
- **`SpriteRefComponent` is read only in part** — `depth` by `applyActorDepth`, the rest only to find a figure's walking pictures. The placement graphic is built from the DEFINITION (`buildPlacementGraphic`), so writing the component at run time changes nothing; a swap of the picture would have to go through it. Its `orphan-component-ok:` note says so; `CustomDataComponent` stays unread by design. *owner: engine*
- **Saves on an iPhone go after a week away** — Safari deletes them after seven days of use without a tap on the page, unless it is on the home screen ([`README`](apps/game-browser/README.md#webkit)). Decide what the player is told, and whether a game can be put there: a web manifest, `navigator.storage.persist()`, a copy of the save to keep. *owner: game-browser* · *added: 2026-12-26*
- **Not seen in Safari** — CI plays in WebKitGTK, which has no WebRTC, so the line to another device was never tried in this engine; real fingers, sound, turning and the home bar on an iPhone are untested. *owner: game-browser* · *added: 2026-12-26*
- **The Checkup tells only the surest of who may be gone too early** — `goneTooEarly` names somebody the hero can go to with empty hands as the game begins, whose list (or somebody else's) ends with them gone for good. Not told: who is there only at times (`presence`), who is sent away later on, and where a flag decides. `reach/walk.ts` knows what is possible, never in which order, so any such row could be a false alarm: that the flag which takes them away is set only once they gave it is how most games are meant. *owner: maker*
- **The Game memory panel leaves out** the markers of things taken away, the music and mood a map was given, and the rest of the player record beyond Wearing and Bag. *owner: maker*
- **One gate on a map cannot get a switch of its own** — a placement overrides components, never `states`, and a switch opens a gate through its state. On the map the page offers other keys only and names the Library for the rest (`setStatesFixed`). *owner: engine + gjs*
- **No page shows what a thing is like later** — `states[]` can be seen and changed in neither view: a person who is drawn otherwise after a flag looks the same in the Library before and after, and Full view cannot tell either. The banner therefore says nothing of it. *owner: human decides, then engine + maker*
- **State overlays beyond `actions` / `visual` / `collision`** — any other component type in a state (`dialogue`, `teleport`, `trigger`, …) is a warning and stays inert, one decision per type ([`docs/concepts/state-overlays.md`](docs/concepts/state-overlays.md)). *owner: engine + gjs*
- **`combat-action` leaves two gaps** — (a) `stats.speed` is not there: its only reader would be the `TurnOrderSystem` of `combat-turn`, and it comes with that; (b) nothing deletes the data of a system that is switched off. Dormancy is the contract, so such a row needs a decision: what it removes, whether that can be undone, what happens to a friend in the session. See [`docs/concepts/game-systems.md`](docs/concepts/game-systems.md) § Reach. *owner: engine + maker*
- **Seats without a way to sit down** — `Engine.setSeats` gives each player at one device a source of their own, but nothing in the interface calls it: joining by a press (`FREE_GAMEPAD_PRESSED`), what the game says while a gamepad is gone (`Seat.source.isMissing`), telling two equal gamepads apart by a press after both were gone, and who of them may work a menu are open ([`docs/concepts/runtime-modes.md`](docs/concepts/runtime-modes.md#several-players-at-one-device)). *owner: engine + maker*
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

- **Thirty maps on a phone lie in no order a child can read** — the cards are pushed apart until they fit in 360 px, so Map 6 is left of Map 8 and Map 26 is below Map 14, and all are too small to tell apart by their picture. The list of maps ("Karten", top left) is the way today. *owner: gjs* · *added: 2026-12-26*
- **A large card in the atlas is blurry** — the baked preview is capped at `BAKE_MAX_EDGE = 512`, so a map wider than about 3 px per tile scales it up. A higher cap costs memory for every map; measure on a big project first. *owner: gjs*
- **Atlas connection follow-ups** — (a) two doors pair within one tile (`PAIR_TILE_SLACK`), a threshold of two tiles is missed; wait for a real project that has one; (b) an edge chip tapped in the very frame it appears in is missed, since its size is known only after drawing; (c) a label without room is left out, not shortened (`placeLabelOnCurve`), and a long name at 400 px can have none. *owner: gjs*
- **Atlas connection editing follow-ups** — (a) every edit of a connection leaves you on the door's map, because the write is a `Command` on that map's own undo stack; doing it in place needs a way to apply a command to a map that is only loaded; (b) clearing a pair is two undo steps on two maps, for the same reason; (c) dragging a door onto a map places no door back and has no keys; the popover's "Goes to…" is the way there; (d) a drop takes any tile, also in a wall; the Checkup names it afterwards. *owner: gjs + maker*
- **A new map card does not scale in** (REDESIGN § 6.1). Renaming is a dialog and not in place, because the card's drag takes the press first. *owner: maker + gjs*
- **The engine loads the sprite sets of a game a second time** — 25 to 90 ms when the first map opens, and about 2 MB (measured alone in a game of 30 maps and 10 sheets: 30 to 50 ms, 1.9 MB); maps and project data it takes from the maker. To share them, `ProjectLoader` would have to take the `SpriteSetResource`s of the World page, whose pictures then belong to two owners. Not worth it as long as the World page itself reads 40 maps in a quarter of a second. *owner: maker / engine*

## Welcome / project lifecycle

- **A renamed game keeps the folder it was made in** — "Dragon island" lies in `New game 2`. The lists show the name of the game only, so it is seen in a file window and in the tooltip of a row. Moving a folder while the game is open or shared needs a decision. *owner: maker*

- **The first-steps mark cannot be set in the editor** — `games/harvest` carries `editorData.firstSteps` (`docs/concepts/editor-architecture.md`); an author who wants the five tasks in a game of their own has to write the mark into the file. *owner: maker*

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
- **The file behind a blob URL stays until the app ends** — `ImageSource.load()` calls `URL.revokeObjectURL()` only
  when it fails, `FontSource.load()` never. So each opened map leaves up to nine small `gjsify-blob…` files in the
  temporary directory and their names in memory; gjsify deletes them when the program ends. *owner: external*

## Upstream (libadwaita and gjsify, file by hand)

- **`Adw.ToggleGroup` keeps the child of a removed toggle** — libadwaita 1.10: `group.add(new Adw.Toggle({ child }))`,
  `group.remove_all()`: `child` is never freed. `discardToggles` (`packages/gjs/src/utils/discard.ts`) takes the
  child out first. *owner: external*
- **GJS never frees a widget class of ours that a template makes** — GJS 1.90 and its main branch: `gjs_object_constructor()`
  (`gi/gobject.cpp`) gives an object made by native code back with a reference and not floating. `GtkBuilder` then
  calls `g_object_ref_sink()` for a `GInitiallyUnowned`, which takes a second one nobody returns. So each `$Name { }` in a
  `.blp` stays for ever (10 of 10; made with `new` 0 of 10; PyGObject 0 of 10), with the pictures it holds: about 8 MB for
  an imported drawing of 900×1200, some 0.2 MB for a visit to the page of a person. `g_object_force_floating()` there
  mended it in a trial. Not worked around here. *owner: GJS*

## Cleanup / debt

- **A `.blp` that compiles but cannot be instantiated is only seen where the smoke check goes** —
  `accessible-name:` on a `Gtk.Button` passes the compiler and GTK then drops the whole template.
  `scripts/smoke-open-map.mjs` is red for it on the start page, the atlas and the editor. A dialog or
  page it never opens needs a display test that makes every template class once. *owner: tooling*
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
- **Simple view, what the tier does not reach yet** ([`entity-and-appearance-model.md`](docs/concepts/entity-and-appearance-model.md) § Simple view and Full view) — (a) a friend's tier on their chip ("Mia · Simple view"), one optional field of `AwarenessPeerInfo`; (b) the menu of the Play button bound to `full-view` once it has more ways to play; (c) a guard that `visible: bind template.full-view` sits on a row, a button or a group of rows, never on a whole other page. *owner: maker + gjs*
- **What an evening of work still leaves behind** — 24 minutes of random work (4,000 deeds of three people) left 38,000 objects and made an edit take 2.4 to 3 s; opening a game, visiting its pages and closing it left about 3 MB and 90 objects. Both were measured before the rows and the dialogs let go of theirs, and not again since.
- **What still grows while one builds** — per turn, after a collection and a rest: a test run 0.4 MB and a map change
  there and back 0.2 MB of native memory (not looked into), a map change also 0.15 MB in the GJS heap, the keyboard and pointers of its scene among it. The page of a person and an
  imported drawing are the GJS entry under "Upstream (libadwaita and gjsify)".
- **The relay cannot stand on the internet yet** — no TLS, STUN or TURN, a host cannot prove that a room is
  theirs, no look at `Origin`, limits only within one process
  ([`apps/signalling-server/README.md`](apps/signalling-server/README.md) § Before it can stand on the internet). The
  maker does not open a room there either: it hosts in its own network. *owner: signalling-server*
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

## Storybook

- **Stories that show a behaviour** — conventions such as when the inspector opens by itself live as prose in `docs/concepts/`. A kind of story with two views side by side could show them; it needs a new `StoryKind` in `@gjsify/storybook`. *owner: gjsify + maker*

## Format / breaking-change tracker

(Keep this list pruned — only entries the editor relies on but the schema doesn't fully formalise yet.)



---

> **Maintenance**: this file plus the structure / governance lines in `AGENTS.md` are the only repo-level notes. Update both in the same commit when work shifts categories or new items arise — drift between AGENTS.md ↔ TODO.md = blocked PR.
