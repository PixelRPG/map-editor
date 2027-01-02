# Game Systems

> Status: tracked in the [reach table](#reach--what-the-frame-must-not-preclude) — the single source of truth for what's landed vs planned.

A **game system** is the thing a user switches on: "my game has fighting", "my game has shops". It is not an ECS `System`. Keeping the two apart is the whole point of this document, because they are one word away from each other and one letter away from being merged.

| | ECS `System` (Excalibur) | Game system (`GameSystemSpec`) |
|---|---|---|
| What it is | a per-tick unit of logic | a bundle a user turns on |
| Who decides it exists | the engine | the project |
| Granularity | `TriggerSystem`, `PlayerSystem` | `core`, `inventory`, `combat-action`, `carrying`, `swimming`, `tasks`, `companion`, `audio` |
| Lives in | `packages/engine/src/systems/` | `packages/engine/src/game-systems/` |

One game system owns components, editor templates and *several* ECS systems.

## The spec

```ts
interface GameSystemSpec {
  id: string                              // stable wire + save key
  editor: { label, kidLabel, icon, base? }
  requires?: readonly string[]
  provides?: string                       // 'combat' — one provider per capability
  components: readonly ComponentSpec[]    // exactly one owner per component type
  reads: GameSystemReads                  // what else in a project is there for it: actions, a mood, a task, a sound …
  templates?: readonly EntityTemplate[]
  hud?: readonly HudSlotSpec[]            // what it shows at the edge of the screen
  pausePages?: readonly PausePage[]       // the pages of the pause menu it fills
  runtime: (ctx: GameSystemRuntimeContext) => System[]
}
```

`packages/engine/src/game-systems/game-system-spec.ts`. Registered in `BUILT_IN_GAME_SYSTEMS` (`game-systems/registry.ts`), the same discipline as `BUILT_IN_COMMANDS` and for the same reason: an id that is not in the registry cannot be reconstructed on a peer, so a project naming it has to degrade predictably rather than half-work.

`kidLabel` is not decoration. It is the sentence a nine-year-old reads instead of the label, and every system has to be able to produce one — a system whose purpose cannot be said in one sentence is the wrong size.

**Shown in the example game.** `games/harvest` is the game that shows what the engine can do. A new step, component, field, setting, mood or kind gets a place in it where the story has use for it, or a line with an honest reason in `NOT_SHOWN` (`packages/engine/src/systems/harvest-shows.spec.ts`). The spec reads the registries and is red for whatever has neither, and for a line that is no longer true.

**Texts and translation.** Every string a game system or component spec shows a person (labels, `kidLabel`, template names and descriptions, field and option labels) is an English msgid wrapped in `N_()` (`utils/i18n.ts`). The specs and every model derived from them carry the msgid; the widget that shows it calls `_()`, once. `game-systems/catalogue.spec.ts` fails on a text that is not in the catalogue.

## Who uses a system: one answer

`gameSystemUses(spec, { project, maps, spriteSets })` (`game-systems/uses.ts`) lists everything in a project that belongs to a system, once per thing, placement, item, routine, task, map and area. Game › Rules ("Used by") shows all of it. The question before switching off and the Checkup are about what does nothing while the system is off (`'what-stops'`); `missedGameSystems` is the Checkup's half: systems that are off and missed.

It knows no system by name. A system owns its components already, and declares the rest in `reads`: its `actions` (looked for at any depth, in things, states, routines and item uses), and small tests for what it reads off other data (`component`: a pickup's sound; `task`; `place`: a map's or area's mood and music; `tile`: water, footsteps). `reads.asWell` names what belongs to it too but goes on in its own way without it: a person who follows the hero ("Friends"), water that is a wall until one can swim. `reads` is required, so a new system cannot leave it out, and `registry.spec.ts` fails unless **every action type is claimed by exactly one system** and every switchable system names something that is there for it.

## Ownership: a component cannot exist without a system

Every `ComponentSpec` carries `system: string`, the id of the game system that owns it. `game-systems/registry.spec.ts` fails the build unless:

1. every discovered game system is registered under its `id`, with no stale entries;
2. **every component spec in the repo is owned by exactly one game system**, and by the one its own `system` field names;
3. `requires` closes over registered ids and has no cycle;
4. a `templates[].components[].type` is always reachable from its system (own components ∪ `requires`' ∪ `core`'s) — a template may not seed a component its system cannot render;
5. the base layer is exactly `core`, `stats`, `inventory` and `game-ui` (the game's own menus, [`runtime-modes.md`](runtime-modes.md#menus)) — pinned, because a base system is always on and therefore costs every project its components and its runtime; and **every base system contributes at least one ECS system**, because an always-on bundle that runs nothing is the "declared but nobody reads it" shape with a UI row in front of it. `stats` joined this layer only in the commit that gave it a reader; `time` is still out of it for the same reason `stats` used to be.

Discovery is the same barrel trick `entity/registry.spec.ts` uses: every `game-systems/specs/*.ts` export passing `isGameSystemSpec`, with `check:barrels` guaranteeing the barrel is complete and every spec that is there runs (`scripts/specs.mjs`).

`BUILT_IN_COMPONENT_SPECS` is therefore derived — discovered from the `entity/specs/` barrel rather than hand-listed (`entity/registry.ts`). Assertion 2 is what makes that safe: a spec nobody claims fails CI.

> **Why derived-by-discovery rather than "the union of every system's `components`", as the design first put it.** That union would make `entity/registry.ts` import `game-systems/registry.ts`, which imports `specs/core.ts`, which imports the ECS systems it contributes — and `WalkOnTileSystem` imports `MapScene`, which imports the spawn pipeline, which imports `entity/registry.ts`. A module-init cycle through a top-level `const`, i.e. a `ReferenceError` whose occurrence depends on which file an entry point touches first. Assertion 2 delivers the same guarantee with an acyclic graph.

## The effective registry

```ts
effectiveGameSystems(project)      // base systems + enabled ones + their `requires` closure
effectiveComponentRegistry(project) // the union of those systems' components
```

That registry — not `BUILT_IN_COMPONENT_SPECS` — is what the four call sites that already took a registry parameter are handed, plus the two new ones:

| Consumer | Where |
|---|---|
| `validateEntityDefinition` / `validateEntityDefinitionDetailed` | `entity/validate.ts` |
| `buildPlacementEntity`, `placementSpawnWarnings` | `entity/spawn-placement.ts` |
| `markerColorFor`, `buildPlacementGraphic` | `entity/placement-graphic.ts` |
| `ObjectSpawnSystem` | `systems/object-spawn.system.ts` (constructor argument) |
| `MapScene` | `scenes/map.scene.ts` (`MapSceneOptions.componentRegistry`) |
| `EntityComponentsEditor` | `packages/gjs/.../entity-components-editor.ts` (`setRegistry`) |

`ProjectLoader.buildScene` is where a project's switches become runtime: the effective system list contributes its ECS systems, the effective registry gates what the spawn pipeline builds.

## What MapScene composes

Two layers, in this order:

1. **The editor's own systems** — pointer gestures, camera, tile editor, selection highlighting, placement spawning. Always present whatever the project switched on: they are how the editor works, not rules of the game.
2. **Each effective game system's `runtime(ctx)`**, in registry order.

`ObjectSpawnSystem` sitting in layer 1 is what keeps the spawn-point entity in the world before `PlayerSystem` (layer 2) queries for it.

`GameSystemRuntimeContext` carries the project's **effective** `componentRegistry` alongside the map resource and the entity library. A system that spawns entities of its own at runtime — a dropped item, a respawned enemy, the hero itself — must build them through that and never through `BUILT_IN_COMPONENT_SPECS`, or a switched-off system's components would come back to life on a respawn while staying dormant everywhere else.

A system that gives the player something to press declares its on-screen button: `touchButtons: [{ verb: 'attack', order: 0 }]`. `MapScene` collects them from the effective systems and hands them on in the context; `core` draws and reads them and imports no other system. `order` is the rank, the lowest rests under the thumb; `registry.spec.ts` allows two in all, each its own verb and rank. A new verb needs an icon of that name on the skin sheet and a line in `TouchControlSystem`.

A system that fills a page of the pause menu names it: `pausePages: ['bag']`. The context hands all of them on, and `MenuSystem`, which builds the pages, shows a row for each that has something on it ([runtime-modes.md § Pause](runtime-modes.md#pause)).

### Shows, senses or decides

Every ECS system of a run says what it is there for (`RunSystem.kind`), so that several devices can play one run that one of them leads, and several maps of a run can be played at a time:

| `kind` | Runs | Does |
|---|---|---|
| `shows` | on every device, wherever the map is played | builds what follows from the save record, moves heroes, holds a text or a question open. It may draw as well, but the run would not go on without it |
| `senses` | only where somebody sees the map | is there for the eyes, ears and hands of whoever is at this device: draws, plays sounds, says what is new, hears keys and fingers |
| `decides` | only where the run is led | writes the save record, moves others, deals hits, runs lists of steps, saves |

`MapSceneOptions.looksOn` says that a scene only shows a run another device leads. `systemsOf` then leaves out every system that `decides`. `MapSceneOptions.isOutOfSight` says that nobody at this device sees the map: every system that `senses` is left out, and the editor's own but the one that puts the things on the map. The player of such a map is at another device: their hero is steered by what comes over the line, and what they read and answer comes as `TEXT_READ` and `ANSWER_PICKED`. `ProjectLoader.lookOn` sets it, for [a run on several devices](collaboration-and-multiplayer.md#a-run-on-several-devices).

**Two at once** is the one that is needed in more places, and the system asks `looksOn(scene)` before it decides. Eight do, because the halves share what they work with:

| System | On every device | Only where the run is led |
|---|---|---|
| `PlayerSystem` | shows and moves the heroes | writes down where they are |
| `DialogueSystem` | the text, which everybody reads on by themselves | closes the box |
| `AskSystem` | the answers | chooses one |
| `StatsSystem` | the hearts, what gear adds | hits, healing, experience |
| `EquipmentSystem` | puts the thing into the hand | what is worn |
| `EconomySystem` | the gold | opens shops and inns |
| `TaskSystem` | says what is done | writes it down |
| `MeleeAttackSystem` | the swing of the player at this device, and the button for it | whom a swing hits |

**A map may come into sight or go out of it while it is played** (`MapScene.setOutOfSight`). It is not built anew: the systems that sense, and the editor's, are put in or taken out, and run in the order they have in a map that was in sight from the start. So such a system
- finds in the state of the scene what is there when it begins (an open text, a pause, where the hero stands), and does not count on an event it may have missed;
- takes off the scene in `dispose` what it has put there, and lets go of what it held: with `InputSystem` go the keys, so nobody walks on by the last one.

The systems that go on are found by their class, so each is in a scene once, and none listens or says anything before `onInitialize` (`systems/out-of-sight.spec.ts`).

What only lasts a moment is not brought back: the bar over an enemy shows again at its next hit. Spec: `engine/comes-into-sight.spec.ts`.

**What is remembered must not hang on somebody seeing it.** So the mood and the music an action gives a map are written down by systems of their own that decide (`HeldMoodSystem`, `HeldMusicSystem`), and `MoodSystem` and `AudioSystem` only sense.

`PresenceSystem` only decides: who comes and goes also depends on lists of steps and on where the heroes stand, so whoever looks on is told who is there.

What a scene that looks on may say on the event bus is where its own hero is and what its player asks for. `systems/looks-on.spec.ts` holds all of it: a system without a kind fails with a sentence that says what to write, and a scene that looks on runs over every map of `games/harvest` without changing the save record. `systems/out-of-sight.spec.ts` plays the story of `games/harvest` with its lists, fights and shops on maps nobody sees, and asks that the same is remembered.

## Off means dormant, never destructive

The most important line here: **disabled data is preserved and inert; unknown data is named as an error.** Merging the two either makes a typo silent or makes a switch destructive.

| Situation | Behaviour |
|---|---|
| Component of a **known but disabled** system | `validateEntityDefinitionDetailed` returns it in `dormant`, not `errors`; the spawn pipeline skips its `build`; its fields are not validated (an incomplete dormant component must not block a spawn); the components editor renders no inspector but **never rewrites the data**. |
| Component **no system knows** | A loud failure in `entity/validate.ts`, and in `validate` / `deserialize` of the project, which check the games we ship: the guard for typos. In a game somebody builds or opens it is the work of a newer maker ([old games](old-games.md#an-entity-of-a-newer-maker)). |
| Project naming a **game system this build does not have** | `GameProjectFormat.validate` reports it (`unknownGameSystemIds`) and the project still opens, with that system's components dormant. A template made in a newer editor must open. |
| A peer that predates a system | Ignores the unknown `__project/*` kind and keeps editing as if the system were off — which *is* the dormant behaviour, so nothing diverges beyond "that peer sees fewer rows". |

Switching a system off writes `enabled: false` and removes no component. A switch also counts [in a run that goes on](#on-and-off-while-somebody-plays). Nothing is lost, so switching off asks only when something in the project uses the system, and says that nothing is deleted.

### On and off while somebody plays

Somebody builds, friends play, and a switch in Game › Rules counts for all of them (`MapScene.takeRules`, on every map of the run that is alive).

- **Only what is another one is exchanged.** The scene builds the systems its rules ask for, keeps those whose class is there already, puts in and takes out the rest and puts all of them in order. That is the same exchange as for a map that comes into sight (`exchangeSystems`). A system that begins in a run that goes on finds heroes, friends and things there, so it looks at them in `onInitialize` and does not wait for `PLAYER_ARRIVED`.
- **It waits until nobody is in the middle of anything** (`mayRulesChange`, `engine/rules-in-run.ts`): for a talk, a scene or a shop on any map of the run, and a system that goes off for whoever is in the middle of it. That it says itself: `isInUse`, for who swims, carries, strikes or sits out. The leader looks again with each frame while something waits. Settings (`config`) do not wait: a system asks for them each time.
- **Things and heroes follow.** A thing with a component of that system is built anew by the [rules for a thing in a run](runtime-modes.md#building-while-friends-play-on), a hero as soon as they stand still (`isOutdated`). Hearts, places and what was opened stay.
- **What the run remembers stays**, also of a system that is off: coins, tasks, who came along. With `companion` off a friend stands at home, and is back beside their hero when it goes on again.
- **How many can play** is a setting of `game-ui` and waits for the next run, for it was asked at the door.

What a system shares with others is asked for and never copied: the registry stays the same object, and `hudSlots`, `touchButtons`, `pausePages` and `config` of the context are looked up each time. Spec: `engine/rules-in-a-run.spec.ts`.

## Where the enabled set lives, and how it moves

```ts
GameProjectData.gameSystems?: Record<string, { enabled: boolean; config?: Record<string, unknown> }>
```

Absent — or an absent entry — means off, so a project written before a system existed opens with it off rather than silently gaining it.

Project-level data, so it rides the `__project/*` channel, not a `Command`: **`__project/systems.set`**, carrying the whole record and the one `before`, so two people can flip two switches in the same moment (the same discipline as `__project/meta.update`). `ProjectStore.setGameSystemEnabled` is the single owner — persist, broadcast, remote-apply — per the transport-ready-primitives rule in `AGENTS.md`.

The per-system `config` bag is plumbed end to end (file → op → `runtime(ctx).config`) but no system declares a list of its settings yet (the rows for `heroGetsUp` and for `players` of `game-ui`, how many can play together, are made by hand); a value a newer build wrote round-trips untouched.

## The activation UI

Game page → **Game rules**: one `Adw.ExpanderRow` per switchable system with `show-enable-switch`, so the switch is the on/off and the body is the expert surface — a child flips the switch without ever expanding, an expert expands without ever flipping. Below it, an **Always on** group listing the base layer as insensitive rows, because there is nothing to decide about them.

The model is built in `apps/maker-gjs/src/services/game-rules-model.ts` (pure, unit-tested) and rendered in `widgets/data-view.ts`. A system another enabled system `requires` has its switch locked and says by whom. The group still hides itself when a build has no switchable system at all — an empty titled group with a description reads as broken — but that is no longer the shipped state: `combat-action` puts one switch on the page.

## Conditional states and the flag store

The base layer's payload this round is the thing that makes the simple view able to build a real game: a key sets a flag, a locked door opens only when that flag is set.

- **Flags are project data** (`GameProjectData.flags`: `id`, `name`, `kind`, `initial`, `scope`); every `set-flag` and `when` names the flag's **id**. A playthrough starts from each flag's `initial`. `scope: 'game'` is one memory for the whole game; `scope: 'thing'` is one memory per placement, so two chests sharing the flag "Chest is open" remember separately — see [`save-record.md`](save-record.md). Old projects migrate on load (`format/migrate-flags.ts`); removing a flag a door, chest or state still names is refused. `findFlagUsages` (`format/flag-usages.ts`) lists every read and write per flag; Game › What it remembers shows that list, one row per place, each a link to the thing.
- **Items are project data** (`GameProjectData.items`: `id`, `name` as `LocalizedText`, `note`, `kind` `thing | key | gear`, `icon`, `price`, `stack`); the `item` component's `itemId`, a hostile's and a carriable's `dropItemId`, a line of a shop's `stock`, `give-item` and `has-item` name the item's **id**. Declaring is separate from using: `findItemUsages` (`format/item-usages.ts`) lists every naming, and `ProjectStore.removeItem` refuses while that list is not empty. `use` is declared (below), and so are `slot` and `modifiers`, which only a `gear` item honours (below): another kind that carries them validates with a warning and stays inert. Loading a project adopts every id it names into a definition (`migrate-items.ts`: name humanised from the id, `kind: 'thing'`); idempotent, the shipped games name none. Edits ride `__project/item.upsert` / `__project/item.remove`. Authors make them in Game › Items (name, kind, picture, price; removal is undoable and refused while something names the item), and every place that names one — the `item` component, a hostile's drop, `give-item`, `has-item` — is an item picker (`item-picker-row.ts`, the `item` field input): a list of the items with their pictures, "New…" first and a search from twelve on. A thing and its item share one picture: a new one for either goes to the other, unless somebody chose another there (`item-picture.ts`). The bag is in the save record, not in the project: `players[id].bag` (item id → count) and `.gold`, written by `InventorySystem` — see [`save-record.md`](save-record.md). `give-item` and a pickup add (clamped at the item's `stack`). One that names no item yet, or one the project does not declare, gives nothing and announces nothing: it emits `item-missing` instead, which the maker's test run shows as a toast and the published game ignores, `take-item` removes (clamped at what the bag holds), `change-gold` moves gold (never below zero); `has-item` reads the bag (below). **Using an item:** `ItemDefinition.use` is `{ consumed?, actions }`. Picking the item in the bag pushes its list onto the run's frame stack exactly as an `ask` answer does (`bag-menu.ts` `useActions`); `consumed: true` appends one `take-item`, so the bag is written after the list ends and only through `InventorySystem`. The one pure `canConsume(item)` says a `key` is never used up (use, and later shop and drop, call it). `heal { amount | 'full' }` emits `HEAL_REQUESTED`, which `StatsSystem` folds into the hero's live hit points, capped at the maximum. `open-bag` runs `bagMenu(project, record, playerId)` — one `ask` whose prompt names what is in use ("You are holding the Stick and wearing the Cloak"; plain "Your bag" when nothing is), with four answers at most, "More…" paginating and a friendly line for a bag with nothing to do; an id nobody declared is skipped. Gear answers are verbs for the slot (Hold, Wear, Put on; Take off for the one in use) and run `equip` / `unequip`, so `EquipmentSystem` stays the one writer; a usable item keeps its name as the answer. The pure `equippedRows(record, playerId, project)` beside it gives one row per slot (name or "Nothing yet") and feeds the header; later panels read it too. A pause button or menu can call the same generator. Authors edit the list in the item dialog ("What happens when you use it"). A letter or a note has no field of its own: "What is written on it" in the same dialog is the `show-text` its list begins with (`item-words.ts`), so it is read from the bag and translated like any other text.
- **Routines are project data** (`GameProjectData.routines`: `id`, `name`, `note`, `actions`; absent = none). A routine is one named action list kept once, held to the same rules as an entity's `actions` component (`actionListErrors`, `types/data/action-list.ts`). `name` is a plain string: only the author sees it. Edits go through `ProjectStore.upsertRoutine` / `removeRoutine` and ride `__project/routine.upsert` (the whole definition) / `routine.remove`. What a routine names counts as used: `findItemUsages`, `findFlagUsages` and the project's text collector walk routines too. The `call-routine` action runs one (rules for recursion, questions and edits: [`action-sequencer.md`](action-sequencer.md#routines-a-list-called-by-name)); `findRoutineUsages` lists every call, and a routine something calls cannot be removed. They are made on the Game page’s Scenes section and picked in a “Play a scene” card ([In the editor](action-sequencer.md#in-the-editor)).
- **A usage names its owner by kind.** `FlagUsage`, `ItemUsage` and `RoutineUsage` carry `owner: { kind: 'thing' | 'item' | 'routine', id }` (`format/usage-owner.ts`), because an id is unique per kind only: what an item does when used and what a routine does are usages too, and neither is a thing to open in the Library.
- **`GameSaveStateComponent`** (session singleton) holds the save record: `world` (game-scoped flag values, thing-scoped values by placement id, removed things) and `players[playerId]`. `FlagSystem` folds `FLAG_SET` into it, routed by the flag's scope — the event `EventActionSystem` has emitted since the action list shipped, heard by nobody until the store existed. See [`save-record.md`](save-record.md).
- **`EntityStatesComponent`** is attached by the spawn pipeline when a definition declares `states`, carrying the authored states, the entity's base components and the revision it last resolved at.
- **`StateSystem`** (priority `Highest`, registered before the collision systems) resolves the first matching state and rebuilds the overlaid components of that entity (`entity/state-overlay.ts`): the same Actor, only `actions`, `visual` and `collision` replaced. It compares the save record's `revision` with the entity's `seenRevision` and does nothing while they match. Resolved by a compare rather than event-driven: it covers entities spawned after a flag was set, needs no ordering agreement with `FlagSystem`, and cannot miss an event. Gated on `RuntimeModeComponent` — the editor always shows the base composition.

**A small typed condition union** (`types/data/Condition.ts`), read by one pure `evaluateCondition(condition, flags)` that `StateSystem` and the editor both use: `flag-is` (yes-no or text flag equals a value), `counter` (number flag compared with `=`, `≠`, `<`, `≤`, `>`, `≥`), `has-item` (`itemId`, `qty` default 1 and a whole number ≥ 1: holds when the bag carries at least that many; an id nobody declared never holds), `comes-along` and `talked-to` ([about people](#conditions-about-people)), `task-done` ([about a task](#a-condition-about-a-task)), `answered` ([about an answer](#a-condition-about-an-answer)), `has-gold` ([about coins](#a-condition-about-coins)). A condition reads `{ flags, bag, gold, friends, talkedTo, doneTasks, answers }`. Everybody who asks is handed what the group has together, and a list the purse of its starter ([whom it means](#whom-a-step-or-a-condition-means)); for `StateSystem` it is built once per record revision — `INVENTORY_CHANGED` is a `commit`, so a bag change costs each stateful thing one integer compare. The groups `all`, `any`, `not` hold leaves only — one level of nesting, no tree. The old `{ flag, equals? }` stays valid and is read as `flag-is`; nothing rewrites author data. A missing flag, a kind mismatch or any other shape evaluates false and never throws, so a project from a newer editor opens with reduced behaviour instead of an error. The `change-counter` action adds an amount (negative subtracts) to a number flag through `COUNTER_CHANGED` → `FlagSystem`, which re-emits `FLAG_SET` with the total. The first matching state still wins.

### Whom a step or a condition means

Several may play ([runtime-modes.md](runtime-modes.md#several-players-at-one-device)), and each has a bag, gold, hearts and gear of their own. Three words say whom a list means:

- **The starter** set the list off: pressed the button, stepped on it, struck the last blow. Where nobody did, as with a list that begins by itself, it is the first player, or on a map they are not on the first by the seats of those who are (`EventActionSystem.firstHere`).
- **The group** is everybody in the save record, also whoever has stopped playing, or a key would go home with them.
- **The turn** reads on, answers and skips ([whose turn it is](runtime-modes.md#whose-turn-it-is)).

| Step | Means |
|---|---|
| `show-text` | everybody sees it, the turn reads on |
| `ask` | everybody sees it, the turn answers |
| `give-item`, `change-gold`, `equip`, `unequip`, `open-bag` | the starter |
| `take-item` | the starter first, then the others of the group |
| `heal` | the starter; everybody who plays where nobody set the list off |
| `move-route` | the starter’s hero, where it says the player |
| `friend-join` | the starter; three at most for the group |
| `friend-leave` | whoever it names, whoever they walk with; all = all of the group |
| `teleport`, `save-game`, `end-game` | everybody |
| `set-flag`, `change-counter`, `go-away` | the world, once for all |
| `play-sfx`, `change-music`, `change-mood`, `camera-look-at`, `wait` | everybody at this screen |
| `show-sign` | everybody at this screen; over the starter’s hero, where it says the player |
| `leave-trace` | the starter |
| `if` | as the table below; what is in it keeps the starter |
| `repeat`, `stop`, `call-routine` | keeps the starter |

At a shop and an inn the starter buys, pays and sleeps.

| Condition | Is asked of |
|---|---|
| `flag-is`, `counter` | the world |
| `has-item` | the group, all bags together |
| `has-gold` | the starter; outside a list whoever has the most |
| `comes-along` | the group: with anybody |
| `talked-to` | the group: anybody has |
| `task-done` | the group |
| `answered` | the group: the last answer anybody gave |
| `players` | everybody with a hero in the game now, also who sits out |

**One answer everywhere:** a list, a state, a task and a lock ask the same (`runConditionState`, `heldView`). A door and the person beside it look with the same step, so if a list asked its starter alone, one child would have the spoon, the task would be ticked, and Granny would tell the other child that it is missing. The price: "If you have no sword, here is one" gives one sword to the group.

- **Bags are added up**, because nobody can hand an item over. With three mushrooms here and two there a game with five of them could never be finished otherwise.
- **`take-item` empties bags in one order** (`services/hand-over.ts`): the starter's, the others' by their seats, then of whoever has stopped.
- **Two who answer the same question differently:** the last one counts. Writing an answer takes the same question out of the other records.
- **Coins are the one thing a list asks its starter for,** because `change-gold` takes them from that purse alone: a toll that looked into another one would open for nothing. A door, a picture, a task and who is only there at times have no starter, so there the fullest purse counts.
- **Hearts and gear have no condition.** Only the bag and an inn look at them, and they ask one player.

`engine/whom-it-means-in-a-run.spec.ts` holds these two tables against the types: a new step or condition does not compile without a row there, is red without one here, and each step is played by two.

**In the editor** a line below the step says it where one could guess wrong, only in a game for several: `whom-it-means.model.ts` for the steps the starter alone gets something from, for all bags and for a hero who walks. Where a list begins on entering the map it names player 1, or everybody for `heal`. `whom-it-means.model.spec.ts` compares it with these tables, so other words here ask for a decision there.

### A condition about coins

```ts
{ type: 'has-gold', amount, equals?: boolean }
```

A toll, a beggar, a wish for a coin: `amount` coins or more, or (`equals: false`) fewer. A whole number of at least 1.

- **It takes nothing.** What is to be paid is a `change-gold` in the branch behind it.
- **Whose purse** is in the table above. A list hands its starter to `runConditionState`; `heldView` has the fullest purse of the group.
- **A lock says it by itself**: "It is locked. You need 5 coins." (`lockWords`).
- **A game without any coins:** the Checkup names everything that waits for some, unless it has another way to hold (`askForGoldInVain`). Whether there are enough of them is not asked: what can be had again and again nobody can count.
- **An app that does not know it** loses nothing, as with [how many play](#a-condition-about-how-many-play), and cannot join a session (`PROJECT_SNAPSHOT_VERSION` 12).

Spec: `types/data/condition.spec.ts`, `engine/whom-it-means-in-a-run.spec.ts`, `services/gold-in-vain.spec.ts` of the maker.

### Conditions about people

```ts
{ type: 'comes-along', entityId, equals?: boolean }
{ type: 'talked-to', entityId, equals?: boolean }
```

- **`entityId` is the person, not the place.** It names a definition: one of the library, or one made on a map for that place alone. The same person placed on two maps is one person, and either of them counts.
- **`equals: false` asks for the no** and works inside `all` and `any` too, where a `not` cannot stand. Absent = yes.
- **Whose friend or talk counts:** anybody's of the group. "Not yet" means nobody has.
- **Read from the record** (`friendsOf(players[id])` and `.talkedTo`), so the answer changes in the same tick as the step "Comes along" or "Goes home" and with the end of a talk, holds through a door and is right in a loaded save.
- **What a talk is.** The list of a placed thing that said or asked something, in a scene, a shop or an inn too; a sign counts like a person. It counts when it is over, so the first talk still finds "not yet": at the end of the list, at "Stop here", at the end of the game, when it is skipped, and when a door takes the player away in the middle. A question that is put aside counts as well, because its list goes on to the end.
- **What is none:** a list without a word, the words of somebody defeated, a row of the bag, and a test run that is stopped in the middle.
- **No flag is made for it.** `EventActionSystem` says `TALK_FINISHED`, `FlagSystem` writes it, and the maker shows it as "People" in the [Game memory](save-record.md#writing-a-value-during-a-run).
- **An unpicked or missing person** never comes along and is never talked to; the Checkup says so. A save made while they did come along keeps the name in the record, so there the condition stays true although nobody walks beside the hero.
- `findPersonUsages` (`format/person-usages.ts`) lists every condition that asks about a person.

Who can be picked: `definitionCanWalk`, `definitionCanTalk`. Spec: `engine/friend-in-a-run.spec.ts`, `engine/talking-in-a-run.spec.ts`, `types/data/condition.spec.ts`.

### A condition about an answer

```ts
{ type: 'answered', askedBy, askId, optionId: string | null }
askedBy: { kind: 'thing', id, state? } | { kind: 'placement', mapId, id, state? } | { kind: 'routine', id }
```

- **The game remembers the last answer to each question by itself**, in `players[id].answers`. No flag is made for it. A question asked again gets its new answer; closing the box counts as the answer it stands for. `EventActionSystem` says `QUESTION_ANSWERED` before the answer's own list begins, `FlagSystem` writes it.
- **`optionId: null` = the player has not been asked yet.** It is a choice of its own and not "was not yes", which would hold both before the question and after "no". "Something else than yes" is the group `not`, or `any` of the others.
- **`askedBy` tells two questions apart** (`format/questions.ts`). The id of an action is unique in its list only, so `askId` alone says too little.
  - `thing`: a thing of the Library asks. All its copies on the maps ask the same question.
  - `routine`: a question in a scene is the scene's, whoever plays it.
  - `placement`: a hidden door, an area or a scene on entering a map was made for one place, so that place asks, and `mapId` tells a copied map from the first. A list changed at one placed copy only asks for itself where its words or answers are others; a question that only came along with the copied list is still the Library's.
  - `state`: the question stands in the list of that state, and its words are not those of the list below it.
- **Copies ask themselves** (`withAskers`): a copied thing, placement, piece or map that asks about its own answers asks about those the copy gets.
- **Whose answer counts:** the last one anybody of the group gave; `null` when nobody has been asked.
- **What is no question here:** those the game makes itself, of a shop, an inn or the bag (`askerOf` says `null`).
- **A question or an answer that is gone** is never true again unless a save still has it; the Checkup names who asks. A save made by an older app keeps the key.
- **An app that does not know it** sets the thing, the scene or the task aside and says so; it cannot join a session (`PROJECT_SNAPSHOT_VERSION` 8).

Spec: `format/questions.spec.ts`, `engine/answers-in-a-run.spec.ts`, `types/data/condition.spec.ts`.

### A condition about a task

```ts
{ type: 'task-done', taskId, equals?: boolean }
```

- **It reads what the player was told**, `players[id].doneTasks`, not the task's own `doneWhen`: a task whose fish was handed over stays done. It is enough that anybody of the group has done it.
- **One task can wait for another** in `showWhen` or `doneWhen`. `TaskSystem` goes round again while a round has a new one done, so both are told at the same moment.
- **What is asked for has to come from somewhere in the game.** `listsInGame` (maker) is what a player can meet: everything on a map as it is there, the hero, the use of items, and the routines somebody of those calls. A thing of the Library that stands on no map gives nothing. A task whose item nobody there gives, sells or drops says so in the Checkup (`tasksNeverDone`), and so does a lock, a state or a question that waits for one (`itemsNobodyGives`) or for a value no step gives a flag (`flagsNeverSet`). Two gates that each use up the same key, with one key in the game, say so too (`tooFewKeys`): only where every key is given once and every gate opens in no other way. It says nothing while a map did not open, for the item may be there.
- **Tasks that wait for each other, or for themselves, are never done.** `tasksNeverDone` (maker) begins with none that can be done and adds those that can until nothing changes, so a ring is found however long it is. The Checkup names them.
- **Whether the game can be finished** is asked with the order in it: `whyNoEnd` (maker, `services/reach/`), see [`editor-architecture.md`](editor-architecture.md#can-the-game-be-finished). All of them ask one leaf the same way, `leafCan`.
- **It is a use of `tasks`** wherever it stands (a state, an `if`, an item's use, a routine): with the system off nothing is ever done, and the Checkup says that it is missed (`GameSystemReads.question`).
- **An app that does not know it** does not open a game that has one, and cannot join a session: `PROJECT_SNAPSHOT_VERSION` is 5 since then.

### A condition about how many play

```ts
{ type: 'players', atLeast, equals?: boolean }
```

A door for two, somebody who only stands there while one plays alone, other words for a group.

- **Who counts** (`howManyPlay`): everybody with a hero in the game now, one at least. Also who [sits out](runtime-modes.md#a-hero-for-everybody) and whose gamepad is gone, for a flat battery must not shut a gate. Not somebody at another device from whom nothing comes any more; their hero is off the map, too.
- **It is asked anew whenever somebody comes or goes.** Gates, pictures and people who are only there at times follow at once, and no gate shuts on whoever stands in it. A list that runs stays on the branch it took; its next question is a new one. A task that was done stays done.
- **A gate that is to stay open** needs "The game remembers": let it be set the first time, or whoever goes on alone the next day stands before a shut gate.
- **It is in no save.** The number lies beside the record in `GameSaveStateComponent.playing` and moves its `revision`, for that is what tells everybody who asks to look again. A map knows it before its things are built (`MapSceneOptions.playing`), so nobody flashes up behind a door. A device that looks on is told the number, see [A run on several devices](collaboration-and-multiplayer.md#a-run-on-several-devices).
- **A lock says it by itself**: "It is locked. At least 2 have to play." (`lockWords`).
- **The editor offers it only in a game for several**, last of the single questions, and where it is asked already. In a game for two there is no number to choose.
- **More than can play:** the Checkup names everything that waits for it, unless it has another way to hold (`askForTooMany`). When the game is made for fewer, nothing is changed by itself.
- **An app that does not know it** loses nothing: it saves the game as it was. But while it plays, a thing or a scene whose list asks this is missing, a task is not shown, and a state stays off. It cannot join a session (`PROJECT_SNAPSHOT_VERSION` 11).

Spec: `engine/how-many-play-in-a-run.spec.ts`, `types/data/condition.spec.ts`.

**What is an ability.** "Add an ability" lists components, but nobody calls a dog that comes along "Actions". So the list begins with a few actions under "What it does" (`stepAbilities`): choosing one adds the list, what starts it and the step at once, in one Undo.

**What the editor suggests.** A new question ("Say something else when…", a state's "When", an `if`) begins with a kind the game has something for: an item, else a task, else somebody to talk to, a question or who comes along, else a flag. Which one is left open ("Not chosen yet"; the Checkup names it), for the first there is would look like a choice. Only what the page itself knows is filled in: on the page of somebody who talks "Say something else when…" asks whether one has talked to them, and a task takes its own flag. The list of kinds has the same order. A task's own conditions keep theirs: item, talk, then the rest (`condition-model.ts`).

**Overlayable types: `actions`, `visual`, `collision`.** A state overlaying any other component type validates with a warning and stays inert. The rebuild keeps the Actor and its runtime companions (`TriggerFiredComponent`), rebuilds the picture and re-derives depth from it; `collision.blocking: false` makes a door stop blocking. See [`state-overlays.md`](state-overlays.md).

## An actor's tile is where its feet are

The hero's sprite is taller than a tile and only its 8 px foot box collides (`services/build-hero.ts`), so the actor's centre sits a row above the ground it stands on. Terrain, and a solid thing (`SolidThingSystem` marks the thing's tile solid for the length of a run), meet that foot box, so every reader of "which tile is the hero on" must ask the same point. `services/actor-tile.ts` is the single source: `actorTile` maps a position plus the foot offset to a tile, `actorSpawnPosition` is its inverse. `playerTile` in the status snapshot, `PLAYER_TILE_CHANGED` (and through it walk-on triggers, pickups, teleporters, footsteps and the save record's position), the spawn and the teleport landing, and the distance and blocking checks of `NpcMovementSystem` all go through it. A teleport to tile (x, y) lands the feet on (x, y); saving at rest and reloading puts the hero on the same tile, never a row lower. Things that are not the hero keep centre = tile, because they have no foot offset. That holds for a hostile or a person with a picture taller than a tile too: a placement stands on the middle of its tile, whatever is drawn there.

What differs for such a person is where the *picture* is held (`figureAnchorY`, set as the graphics anchor by `applyPlacementGraphic`): by the feet, so in play its lower edge is on the same line as the hero's and two who look level are on one row. Somebody is a figure when they carry `movement` or their sheet has walking pictures; a tall door or tree is held by its middle as before, and so is a figure no taller than a tile. Only the drawing knows: no position, tile or file changes. The editor draws a picture larger than a tile at the same size and held at the same point (`buildPlacementGraphic`), with the frame around the tile it stands on: that tile is what is tapped, moved and copied, and the picture is not part of the bounds. Only a picture no larger than a tile is fitted into the frame.

Combat measures between the same points (`actorFoot`): the swing starts at the hero's feet and ends `reachTiles` past their edge, and a hostile's aggro range, chase, waypoints and contact all go from feet to feet.

**What a swing hits is a body, not a point** (`isInSwing`, `utils/combat.ts`). In front of the hero's edge it is enough to touch the box of ¾ of a tile that everybody who walks freely is; on the hero's own spot only the feet of the target count, so nobody at their side is hit. A hero is stopped by the *tile* an enemy holds, up to most of a tile off its line. By its feet alone such an enemy could neither be hit nor come closer to. For the same reason **a swing throws straight** the way the hero faces, not away from their feet: thrown aside, the enemy would leave the line it was hit on. It comes to rest where the push ends, not on the middle of a tile, and holds the tile its middle is on, so the hero can always step after it. A body slam still throws from feet to feet.

**Whoever strikes means the enemy beside them** (`MeleeAttackSystem.turnToEnemy`). A hit throws the hero past the enemy, or it walks round them, and the next blow would go into the air. So the hero turns to the nearest hostile in reach as the button goes down, unless one is in front already, and never against the way the player walks. A friend is nobody to turn to. It is the same for the key, the button on the screen and the gamepad.

## Who moves an actor

A moving actor has one writer at a time: the system that sets its velocity, its tile and, for the hero, the way it faces. Which one that is follows from what the actor carries, never from a flag beside it.

| Who | Moves | Yields when |
|---|---|---|
| `MoveRouteSystem` | any actor carrying a `MoveRouteComponent` | never |
| `PlayerSystem` | every hero, from their `InputSourceComponent`; they pass through each other | the hero carries a `MoveRouteComponent`; it then only shows the matching picture |
| `HostileAiSystem` | things with `hostile` | the thing carries a `MoveRouteComponent`; touching it still hurts |
| `NpcMovementSystem` | things with an `npc-route` whose `behavior` is not `still` | the thing carries a `MoveRouteComponent` or a `CompanionComponent`, or is a hostile. Somebody who is spoken to (`ActionRunComponent`) finishes their step, turns to the hero who spoke to them and stands until the talk is over, however it ends. Whoever a move route led somewhere stands there until no list holds the game up |
| `CompanionSystem` | [the friend who comes along](#a-friend-who-comes-along), also to an enemy and back | it carries a `MoveRouteComponent` |

`KnockbackSystem` is no mover: it overrides the velocity for the length of a hit, and the mover writes it again afterwards. Somebody who walks from tile to tile (`NpcWalkComponent`) is not pushed: off its line it would never arrive.

**The edge of the map is a wall for everybody**, answered in `services/tile-entry.ts`: `isInsideEdge` for whoever goes from tile to tile (`isTileOpen` and a route through walls ask it), `holdInsideEdge` for the hero, whom `PlayerSystem` puts back before the frame is drawn, walked or thrown. The hero's edge is no collider: somebody who stands beside the map (a thing placed there, a door that leads there) may go anywhere no further off, so they can come in, and a collider would shut them out or throw them about. The outermost tiles are ordinary ones; doors and triggers on them work. For several heroes on one screen the picture they share has an edge as well, asked in the same place ([`runtime-modes.md`](runtime-modes.md#one-picture-for-a-group)). The edge is the map's own `columns` × `rows`, which all its layers share.

**What is in the way.** The hero has a collider. Everybody else asks the map: `isTileOpen` (`services/tile-entry.ts`), which says no for a wall, a tile with shapes of its own and a tile a solid thing holds, on any plane. A tile is open or closed as a whole. A fence over half a tile stops a person or an enemy at the edge of that tile, while the hero walks up to the fence itself.

- **People and routes** ask before they claim a tile.
- **Enemies and pushed things** move by pixels (`PlacedStepper`, `services/placed-stepper.ts`). `MotionSystem` moves them first; the owner's update then takes back what went into a closed tile, each axis on its own, before anything is drawn. So a step, a late frame and any number of pushes obey one rule. What is checked is a box of ¾ of a tile around the point they stand on, whatever the size of the picture.
- **A bridge opens what lies below it.** A picture with `TileProperties.carries` is walked on instead of whatever is painted under it, in its own layer, a lower one or a lower plane (`fromBridgeUp`, `resource/tile-collision.ts`). Everything else is a union: one solid picture closes the tile, and a flower on the water opens nothing. What is painted above the bridge still counts, and on the plane over the hero the mark says nothing, because one walks under that. In the starter's sheet the piers, stairs, ladders, open doors and open gates carry. Any tile becomes one in Library › Graphics: with the switch "This is a bridge" below "Can the hero walk here?", or several at once with the bridge brush (`SheetEdits.setTileBridges`). A whole wall becomes free by that, and a tile made a whole wall is no bridge any more. A game made before has a copy of the sheet with walls there. The Checkup says so and mends it on a press, if the picture is one the app came with, no tile of the sheet carries yet and such a wall is painted on a map; tiles somebody changed stay (`services/old-bridges.ts` in the maker). In a test run the maker says it as well, once, when such a tile stops the hero: the engine reports where nobody gets on with `WAY_BLOCKED`, `services/bridge-notice.ts` looks whether "Fix" would open that very tile, and after "Fix" the same run goes on over it. A finished game says nothing.
- **A ground on water is no bridge by itself.** The ground brush keeps the water under a path, so the path looks like a bridge and stops the hero. The app says it at the stroke and asks whether the tiles of that ground should be bridges (`services/ground-on-water.ts` in the maker). It is the same `carries` and no second rule: it works on every sheet, also one somebody brought, and no older map changes unasked. After that every path of this sheet carries. It is silent while the hero swims.
- **The tile a thing holds moves with it** (`NPC_TILE_CHANGED`), with one exception: an enemy takes no tile a hero has a foot on, or the hero would stand in a wall. Until the hero steps off, it holds none (`HostileRuntimeComponent.yields`): the tile it came from would stay closed behind it, and with a chest or the edge of the map on the other sides the hero could not get away from it.

**A move route is the claim itself.** `startMoveRoute(scene, actor, steps, { throughWalls, starter })` (`services/move-route.ts`) attaches `MoveRouteComponent`, and taking it off gives the actor back. The steps are `MoveStep` (`types/data/move-route.ts`): walk 1 to 20 tiles, face a direction, pause. The component has no `ComponentSpec`, so it is never saved and never sent. The authored way to start one is the [`move-route`](action-sequencer.md#move-route) action.

- **Tile by tile.** Each tile is checked before it is claimed. A wall, a solid thing or a tile on which the hero stands who began the scene ends the *step*, and the route goes on with the next one. With `throughWalls` only the edge of the map does.
- **Each tile and each pause is a timer**, and the velocity is what brings the actor to the tile's centre in that time. A shove cannot keep a route from ending, and the tiles it takes depend neither on the frame rate nor on where inside its tile the actor stood. They follow from the steps, the start tile, the map and who stands in the way, which every peer has. No random number, no clock.
- **`MOVE_ROUTE_MAX_MS` (30 s of game time)** is charged when a tile or pause begins. A tile that no longer fits is not entered, so a route that is cut short stands on a tile, the same one for everyone.
- **The body does not collide on a route.** The tile check has already decided, and the hero's foot box standing off centre would catch on a corner. The end of the route gives the body its collision type back.
- **Distance does not matter.** `NpcMovementSystem` lets people further than 20 tiles from every player stand, unless the view shows them. A route walks there too, because a scene may be waiting for it; when it is over the person stands still again if nobody is near.
- **A skipped scene** passes many frames within one (`FRAME_SKIPPED`): the route takes the same steps in the same order, undrawn. See [Skip](action-sequencer.md#skip).
- **`face` turns everybody** whose sheet has a picture for that side, see [Looking and walking](#looking-and-walking).

**The hero.** A scene drives one hero, and a route walks only the one it is given: the player whose trigger started the scene. While a list blocks, `ControlLockComponent` already silences the controls. A route nobody waits for can outlive that lock, so `InputSystem` treats a hero on a route as locked as well: no steering, no action button, no attack; menus still answer. Walk-on triggers and doors on the way fire as they always do, but not while a list blocks: then a list or a door goes off after it, and only the one the hero stands on at the end ([Steps while a list runs](action-sequencer.md#steps-while-a-list-runs)).

**Other heroes in the way.** A game for one is written with one hero in mind, so only the `starter`'s stops somebody who is led, and nobody else's may spoil the scene.

- **Whoever stands on a tile that is claimed steps aside** (`makeRoom`, `services/make-room.ts`), by a move route of their own, and then looks where they looked. Also for a route through walls, which would shove them.
- **Where to** is the nearest free tile by the rule for everybody who arrives ([`hero-places`](runtime-modes.md#a-hero-for-everybody)): no wall, no water, nothing that goes off, no other hero, and inside the picture all share. Nor a tile the way still goes over. Where there is none they stay.
- **Only while a scene holds everybody.** Beside a walk nobody waits for they steer themselves.
- **Heroes never stop each other**, on a route as little as when they walk.
- Spec: `engine/led-past-others-in-a-run.spec.ts`.

**Every end is announced once**, as `MOVE_ROUTE_FINISHED { routeId, entityId, reason }`, so nothing that waits for a route is left waiting. `routeId` is what `startMoveRoute` returned; when it returned `null`, nothing started and no event follows.

| What ends it | `reason` | Seen by |
|---|---|---|
| the last step | `completed` | `MoveRouteSystem`, at the tile |
| the time limit | `time-limit` | `MoveRouteSystem`, before the next tile |
| the actor leaves the world | `despawned` | the query's removal |
| another route on the same actor | `replaced` | the query's removal; the new route finishes the tile first |
| The run ends, or Restart | `stopped` | the end of the world of the run (`whenWorldTurns`), heard at once because a restart begins the next run in the same tick |
| the map is left | `map-changed` | the system's `dispose` |

**Handing back.** `NpcMovementSystem` hears the event and decides afresh from the tile the person stands on: a patrol goes on to its next stop, a follower follows, a wanderer wanders around that tile. When the run ends, everything that was moved goes back to the tile it was placed on. `HomeTileComponent` remembers that tile, attached by whichever system moves the thing first, and `NpcMovementSystem` puts them back.

### A round

Somebody who walks a round goes from stop to stop and starts again: a person whose `npc-route.behavior` is `route`, or a hostile whose `behaviour` is `patrol`. Both read the stops from `npc-route.waypoints` (`entity/round.ts`).

- **The stops belong to the one on the map**, in its overrides, because they are tiles of that map. Stops a kind carries itself are walked by every placement without its own; the first tap copies them into the placement and leaves the kind alone. An override replaces the whole component, so from then on `behavior` and `facing` of that one no longer follow the kind.
- **A copy walks the same round**, and a thing that is moved keeps its stops: they are places on the map, not steps from where it stands.
- **One tap is one operation** (`EditOperations.tapRoundStop`, a `PlaceObjectCommand` of the same id), so it is one undo step and a peer sees the round grow. A tap on a stop takes it away; the next tap then goes into its place in the order, which is how a stop is moved.
- **A stop nobody gets to is allowed and drawn as a cross** (`missedStops`): in a wall, behind one, or off the map. People take exactly the steps the check takes; an enemy slides along walls, so for it the check is a close guess. A stop off the map is dropped by the next tap.
- **Without stops they stand still.** The *Selected* page says "No stops yet" and the Checkup names them (`walkersWithoutStops`).

### How far an enemy sees

`RouteOverlaySystem` also draws a red ring around the selected enemy, as wide as `hostile.aggroTiles`, and `object-preview.ts` draws it around one that is about to be placed. `sightOf` (`entity/abilities.ts`) says who has one: only an enemy that chases. At runtime it is the `SightComponent` the enemy's spec attaches; the search for a place to begin reads it too and so knows nothing about combat. The ring is what `HostileAiSystem` measures, straight from tile to tile and through walls. An enemy on the first map that sees the hero on the start tile is a hint in the Checkup (`seenAtTheStart`), not an error: some games want that.

`npc-route.facing` is the way somebody stands until they first turn or walk: `standingPicture` (`services/figure-picture.ts`) gives the first picture of `idle-<facing>` in the editor and in a run. A sheet without that side, or a pose of its own such as sleeping, keeps the authored picture.

## Looking and walking

People and enemies show the eight roles of their sheet (`idle-*`, `walk-*`, `CharacterAnimationRole`) as the hero does. Core, no switch, no data of its own: any figure whose sheet has the roles does it.

- **Whoever moves a figure says so** through `services/figure-picture.ts`: `walkFigure`, `standFigure`, `turnFigure`. Only a change swaps the picture, so somebody who stands costs nothing per frame. `FigureComponent` holds what is shown; it is made when a figure first walks or turns, and it is runtime only.
- **People and routes** go from tile to tile and know their direction. Between two steps without a rest the feet go on.
- **Enemies** move by pixels, so the way they really went decides, after walls and others took back their part (`utils/gait.ts`). Speed is smoothed over about 60 ms, and the other axis has to be 1.4 times as strong before the figure turns. So an enemy looks along the wall it slides on, does not flicker on a diagonal, and stands still where it is stuck. A push turns nobody and moves no feet.
- **A figure that stands** keeps looking where it went. One that has not moved shows the authored picture, or the way its `npc-route.facing` says.
- **A picture of its own** (`visual.animationId` that is no role, or a sprite that is in none of them) comes back whenever the figure stands. A `face` step goes before it until the next walk.
- **What the sheet lacks:** a direction with only a walk stands on its first picture; one with only a standing picture turns without moving the feet. A direction without either shows the authored picture. So does one that still has the single picture an import puts into all roles; turned round for one side (`mirrored`) it is another picture, and that side shows it. The hero's placeholder squares never show here.
- **Another look by a state** goes on the same way at once. The end of the run builds every thing anew, and with it the authored picture.
- **Reduced motion** changes nothing: walking is what happens, not decoration. The hero does the same.
- **A shared session** sends nothing for it. Each side works the picture out from the walk it computes.

Specs: `engine/figures-in-a-run.spec.ts`, `utils/gait.spec.ts`.

### People look at whoever comes near

`npc-route.looksUp` ("Looks at whoever comes near"): somebody turns to a hero within two tiles, turns with them, and 0.8 s after the hero is gone looks where they looked before. Data without the field keeps still, so no older game changes; the template of a person has it on. `LookUpSystem` decides it.

- **Nothing is measured while nobody is near.** A look begins with a step (`PLAYER_TILE_CHANGED`, `NPC_TILE_CHANGED`) or an arrival (`PLAYER_ARRIVED`: through a door, after a load). Only then the person gets a `LookingUpComponent`, and only who has one is asked each frame whether the hero is still there.
- **With several heroes** they stay with the first, until that one is gone or another one speaks to them.
- **Somebody on their way** stops for 1.2 s, looks and goes on, once for each visit: a hero who stays beside them holds nobody up. Who follows the hero has no need of it.
- **A scene goes first.** While a list holds the game up nobody turns by themselves. A move route ends the look, and what it turned somebody to stays until the next step near them.
- **Who keeps their look:** a picture of their own, such as somebody asleep; a sheet with pictures for one side only; a friend who comes along; an enemy, who shows no switch.
- **Nothing new is saved or sent.** Which way somebody looks crosses the line as it always did.

Specs: `engine/look-up-in-a-run.spec.ts`, `systems/harvest-people.spec.ts`.

## The ground under the hero

`swimming` is switchable and owns no component: what is water is what the tile says (`TileProperties.surface`), read through `tilePropertiesAt` (`services/tile-surface.ts`), the lookup footsteps use too. `SwimSystem` puts `GroundEffectComponent { speedFactor, sunkPx }` on the hero while it stands on water. `PlayerSystem` multiplies its walking velocity by the factor and leaves the lowest `sunkPx` of its picture out ([Standing in the ground](entity-and-appearance-model.md#standing-in-the-ground)), without knowing why. The component has no `ComponentSpec`, so it is never saved or sent; each peer's own game decides it for its own hero.

Water is often a wall (`solid: true`). A tile that also says `TileProperties.swimmable` is a wall only for someone who cannot swim: `SwimSystem` opens those tiles for the length of a run (`MapResource.setSwimming`), so the editor and a game with swimming switched off keep the wall. It opens them before `PlayerSystem` is set up (`SystemPriority.Highest`): that one asks at once whether the hero can stand where they were saved. The blank starter's water is marked so, and a new game starts with swimming off: a lake is a lake, and the hero stays on its shore. The maker says so once per person, when the first water is painted, with a button for the other way (`services/water-hint.ts`). Choosing "wall" or "free" for a tile by hand drops the mark.

It is asked in two places. A step is `WALKED_ONTO_TILE`. An arrival has no step, so `PlayerSystem` emits `PLAYER_ARRIVED` when a run begins on a tile (start, restart, door, loaded save, "Play here"), before it reads the first input. Ending the run takes the component off.

- **Water that is a wall stays a wall**; the hero never stands on it.
- **What lies on top counts first.** An island or a bridge over water is dry when its tile has `tileProperties`; a tile that says nothing about itself lets the water below answer, as for footsteps.
- **The hero sinks in open water only**, half a tile deep: `sunkPx` is 0 unless all eight tiles around are water too (`isSurroundedBySurface`). Half of a shore tile is grass, no data says which half, and a hero cut off there sticks in the meadow. Next to land, an island or a bridge it therefore wades: slow, but whole. A brook two tiles wide is all shore. Beyond the edge of the map the water goes on.
- **A move route keeps its own pace** (its legs are timers) and **a hit throws as far as on land** (`KnockbackSystem` writes the velocity itself).
- **Only the hero swims**, and [a friend](#a-friend-who-comes-along) with them, and `services/tile-entry.ts` is where that is said. For everybody else a `swimmable` tile stays the wall it is without swimming (`isTileOpen` without `swims`): for people, enemies, pushes, and a scene's route unless it goes through walls. A hero's route swims.
- **Water that is no wall** is open ground to `isTileOpen`, so there it depends on who chose the way (`keepsAshore`). Who wanders, follows, chases or is pushed stays ashore. A patrol and a scene's route were drawn over the water by the author and go on as drawn. Who was placed in water, or was led into it, may move in it: otherwise a duck would leave its pond once and never return. With `swimming` off, water is only a picture and nobody minds it.
- People and enemies in the water are not slowed and do not sink in.

## Carrying things

`carrying` is switchable and owns `carriable`: whoever has it can be lifted. Its fields say whether it breaks when it is thrown, what is in it then, what it does to an enemy it hits, and what stays behind where it stood. The action button lifts what one faces, and throws what one has over the head; the attack button puts it down gently. `CarrySystem` decides, `CarriedLookSystem` shows what is over a head and `ThingsOnTheWay` (`services/things-on-the-way.ts`) what is on its way from or to a tile, and `services/carrying.ts` is what both a hero and a scene use.

**Nothing is ever lost.** Whatever happens to its hero, a thing is in one pair of hands or on a tile somebody can walk to, on its own map. That rests on two answers that everybody asks:

- **Where it goes** is `placeFor` (`services/set-down.ts`): the tile in front, else the sides, behind, and then the nearest within three steps. Never water, a door, a tile something needs or may come back to (a gate, somebody with a condition, the home of who walks about), or a tile a hero stands on. The search does not go through walls, but it goes over other things that can be carried, so nobody is shut in between two. Where there is no such tile the button has no word and does nothing. A throw asks the same tiles (`throwGoal`, `services/throw-way.ts`): straight ahead, three at most, only over ground one can walk on and past heroes, ending before the first tile with anything else, also when that is an enemy it hits or the shore of [water it falls into](#thrown-into-water). So whoever threw it can walk the same way. Both get the same look at the map (`groundFor`), made once for each press or tap, because it goes through all things there are. Only when a thing *has* to go somewhere is the whole map searched. Where even that finds nothing, it goes home, or to the nearest free tile beside that when something or somebody is there.
- **Where it is** is in the save record from the lift on (`world.components[placementId].carriable`, `services/moved-things.ts`), and follows the hero: always the tile it would be put on now. So a door, a save, a crash and Stop need nothing of their own, and nobody has full hands after a load. It keeps the tile the map had it on, too: when the author has moved the thing since, or put another there, the map counts. The thing is built on its tile, not moved there after, so a saved hero finds theirs free.

**A carried thing is on no tile**: it has no `TileTransformComponent`, so it blocks nothing, goes off for nobody and has no word, without anybody asking whether it is carried. `CarriesComponent` on the hero holds it.

**Who wins.** Whatever the button did before, it does still: "Lift" is the last word `actionWord` gives. A thing to lift that one faces wins against somebody merely beside, or a stone in a narrow way beside a sign would lock it. With something over the head only what one faces counts, or nobody could put anything down in a village, and [right before a well](#thrown-into-water) not even that. There is no swing meanwhile: the attack button puts the thing down. With no tile to throw it to, the action button puts it down too, and its word says so. What has no word for the button does not count then, though it has a trigger: nothing would come of the press. All of this is one answer (`loadByAction` and `loadByOther`, `services/press.ts`) for whoever leads and for the device of whoever presses, and `engine/what-a-press-does.spec.ts` is the table of it.

**What is read can be lifted, too.** A sign or a note keeps the action button for its words, and the *attack* button lifts it (`isReadAndLifted`, `services/action-word.ts`; `liftedByOther`, `services/other-button.ts`). Over the head and where it lies later it is the same thing with the same words, and can be read again.

- **Both words stand there**: "Space: Read" and "X: Lift", the second in a HUD slot of its own (`other-prompt`). A finger taps the word, so a game without a second button on the screen can do it as well. A gamepad is told the button by its place ("Left button"), because every maker gives it another name. The icon is a hand, and the sword that is on the button for whoever has something to strike with.
- **A blow is never lost for it.** Whoever has something to strike with (`ArmedComponent`) strikes while an enemy is within four tiles, and the word goes away. Whoever has nothing lifts it all the same.
- **Only what really is no more than words**: a dialogue without a speaker, or a list in which every step on every way only says or shows something (`onlyTalks`, `entity/only-talks.ts`). A question is no such step, for its answer is remembered. People, enemies, friends, whoever wears something, doors, shops, items, a gate that is shut and every list that changes the game stay closed. A trigger that goes off once only does not count here, or the words would be gone with the first reading.
- **Why not the same button.** That a press after the last page lifts it was built and tried: whoever presses once more than there are pages has the sign over the head without meaning to, at every pace between 250 and 900 ms. That it is read from the front and lifted from the other sides would take the reading away in games that exist, and nobody would be told.

**What stays behind** (`carriable.leaves`): nothing, a hole, or a picture of the author's own. `LeftBehindSystem` shows it on the tile the map has the thing on, as long as nothing that can be carried stands there. It lies on the ground, and one walks over it. **It follows from where the thing is**, so no save and no line knows of it, every device works it out, and it comes and goes with the thing: it is there where a pot broke, until the pot is whole again at home. A thing that is away because of its own "Only there when" was not pulled out, and leaves nothing. The hole (`services/hole-picture.ts`) is drawn in letters, with an edge that lets the ground through.

An app that does not know either keeps what the file says and leaves the sign where it is; it cannot join a session or play along (`PROJECT_SNAPSHOT_VERSION` 16, `LINE_VERSION` 5).

**In the maker** there are two ways to it, and nobody is ever sent there: no hint, no first step and no row of the Checkup asks for something to carry.

- **The list of the game** (`win.carried-things`, the row below the switch "Carrying"; `CarriedThingsDialog`, `services/carried-things.ts`): everything that stands about, with its picture, how often it is there and a switch. One switch is for all that is *loose*: one bumps into it, it is a picture by itself, and the game neither changes it nor makes it come and go. Everything else that could be lifted is folded away below, because a lamp or a puddle can be, but hardly anybody means it. What cannot says why in a few words (`NotCarried`). Eight lamps of one map that look the same are one row. With the system off every switch is off, and the first one pressed turns it on.
- **"Can be carried" in the menus of the map.** At a thing it changes the thing in all its places, or the one that only this map has. At something painted (`services/painted-to-thing.ts`) the picture comes off the ground, and a thing that looks the same stands there: one step of the map, so one Undo, and a friend gets it as one. The library has it once, however often that is done, and it goes with the last Undo (`thingMade`, in the same list as a room behind a door, `MadeWithSteps`), as the system does (`BroughtSystems`). It is offered where the picture stands in the way by itself, with ground below it; not for a part of a larger picture, the ground or a house (`pictureKind`). If the picture is there more than once, the maker asks which are meant. Whatever stands behind a treetop is neither counted nor taken: nobody sees it, and "Lift" would stand at a bare tree. `hiddenOn` (`services/hidden-on.ts`) finds that in the pictures themselves: less than a third of what is drawn looks out from under the layers over the hero. Glass and a thin vine hide nothing.

What grows and what was put into the earth leaves a hole, a pot does not: the tags of the picture say it (`leavesHole`). In a game that carries, a new sign can be pulled out from the start (`carriedWhenNew`); a barrel or a plant is made with "Something to carry".

**A thrown thing is where it lands at once.** Its tile and the record change in the moment of the throw, so nobody walks in there, and a save or a door in between is never wrong. That it flies is only seen: `THING_THROWN` says who threw what and how far, and each device draws the bow and the shadow (`services/seen-flight.ts`). `FliesComponent` keeps it from being lifted meanwhile. No hero, friend or person is ever hit by it.

**At an enemy.** With an enemy in the way the thing flies at them (`ThrowGoal.aim`), while its own tile, and with it the record, is the last free one before them, or one beside whoever throws. Behind an enemy that never goes away nobody would get to it. The device that leads looks in each frame whom the flight meets (`whoIsHit`), also one who runs into it only now:

- **It meets somebody:** `THING_HIT` says so, and the thing falls to its tile from there (`comeDown`), or breaks right there, and what was in it lies on that tile.
- **The enemy has stepped away:** nobody is hit, and the thing lies where it was thrown, if it can.

`carrying` knows no fight. It sees `ThrowTargetComponent`, which every enemy has and which counts for nothing on one who has become a friend, and `ThrownHitSystem` of `combat-action` answers the event: the enemy sees stars for two seconds (`SeesStarsComponent`), in which it stands still and hurts nobody, and loses a heart. The author can choose the stars alone, or nothing (`carriable.hit`). An enemy without `hurtbox` sees the stars all the same. The hit is that of whoever threw, so a beaten enemy pays them; it pushes nobody. `SeenStarsSystem` draws the stars on each device; with reduced motion they stand still. The word at the thing before them keeps clear of whoever sees stars (`ActionPromptSystem`).

<a id="thrown-into-water"></a>
**Into water.** What is thrown over a shore falls into the water behind it (`ThrowAim.into`), on any tile that says `surface: 'water'`, whether one swims there, wades, or is stopped (`isOpenWater`, `services/open-water.ts`). It goes over dry ground as always and then on as long as there is water, three tiles in all, and never down on the other shore. A bridge is dry ground. Something solid in the water, somebody who goes about, an item and a door end the way; a hero who swims is flown past. An enemy goes first: the thing hits them and lies on dry ground.

- **What only is there sinks** and is at home again on the next visit, as if it had broken, but whole and with what is in it (`awayTillNextVisit`, `services/away-things.ts`).
- **Whatever has something to say or to give swims back** to the last free tile before the water, or beside that when it is taken by then (`endInWater`, `services/into-water.ts`, which knows what it takes to sink, so a component of tomorrow swims). In a game with one map the next visit may never come, and nobody shall lose a letter.
- **Nothing in the record is new.** Till it is in the water it is on the shore, with what goes for any throw: a save, a door or Stop is never wrong. Who leads decides in the moment of the splash, and looks then whether the water is still there (`endAt`, which the picture of it asks, too). `THING_THROWN` says what becomes of it, and every device shows the splash at the end of its own flight.
- **The attack button never puts anything into water**, and at a shore the word of the other one is "Throw". That is meant so: throwing in from two steps away is the fun of it, a stone that sank is back on the next visit, and whoever wants a path of stones along the shore lays them down with the attack button.

**Into a well.** Water can be in a wall, too: a tile that is solid and says `surface: 'water'` is a well or a fountain (`openWaterAt` calls it `walled`). What is thrown there falls in by the same rules, and whatever swims back comes to the dry tile before it. A thing whose picture is water is the same, such as the gap in a bridge (`isWaterThing`), until it goes away.

- **Nobody gets in.** To swim takes `swimmable`, and the surface of a tile is asked only of the ground under somebody's feet, which a wall never is. So no step sounds different, and the Checkup finds no way through. The whole tile has to be a wall: one with a shape of its own is waded into where it is free.
- **Full hands throw, free hands wish.** Right before such water the button says "Throw" for whoever has something over the head, whatever else one can do there: a child who carries a bale to the fountain wants it in there, and not to read of a purse (`pressTargets`, `services/press.ts`, which the word, the press and a guest's own device ask). With free hands it is for what is there, such as the wish, and its word comes once the water is calm, or it would lie on the splash. Somebody solid in the water, a lid, and all that is at other water keep their word. No condition asks what somebody has over the head; one that did would have to go first.
- **Somebody's own well** takes one setting: "Surface: Water" in the menu of its tile, where a wall says what that is for. In `games/harvest` the well, the fountain and the gaps of the bridge have it; the upper half of the well has not, as one walks behind that, nor have the glass tank and the waterfall.

`Splashes` (`services/splashes.ts`) draws the thing itself while it is in the water, cut at the line of the water and never fading, with rings and drops. A shore tile is water by what it says and half grass by what one sees, so the rings ask the picture (`waterPicture`, by the colours of `isWaterInLight` in `packages/drawing`, which leave out the dark wall inside a well); a tile with hardly any blue, such as lava, counts as a whole. Tiles side by side are one water, and the splash goes to the roomiest spot near the middle of the tile, so never onto the pillar of a fountain. In a well the thing goes down behind the front rim, and is drawn before the posts and the roof over it (`depthOf`). With reduced motion the thing is half under, then gone or on the shore, and one still ring fades.

**In the air and in the water it has no word** at the button, on any device (`isBusy`, `services/action-target.ts`), though its tile is right in front of whoever threw it.

**A thing that breaks** (`carriable.breaks`) does so where it lands, never when it is put down gently (`breakApart`, `services/breaking.ts`). What is in it (`dropItemId`) lies there as an enemy's drop does. Nothing of that can be lost, or got twice: only once somebody has taken it the thing is gone for good (`DroppedThing.from` names it for `THING_REMOVED`). Till then it is whole again at home, with everything in it, on the next visit, after a load and after Stop; an empty one always is. Where somebody has left another thing on its tile at home, it is whole again where it broke, and that tile is kept for it (`isLeftOn`, `isSpokenFor`). `AwayThingsComponent` keeps it away for the rest of this visit. `THING_BROKE` lets each device show four pieces of its picture flying apart (`BrokenLookSystem`); with reduced motion they lie and fade.

**It is put down by itself** before a door, on the shore before the first stroke, after a hit, and when its hero sits out, stops playing or is taken off the map. It stays over the head in a talk, a menu and a scene.

**It gives way** to whoever a scene leads (`MoveRouteSystem` asks `moveAside`, off all the rest of their way) and to a hero who arrives where it stands. Somebody on a round of their own (`NpcMovementSystem`) walks past it, and where they find no way it goes aside for them, too. Whoever wanders only turns elsewhere.

**Over a line** the place of a hero says what they have over the head, and whether there is room to throw it or to put it down (`Place.carries`, [What crosses](collaboration-and-multiplayer.md#what-crosses)). A device that looks on has the same components from that, so the solid tile, the word at the button and the look come by themselves. Where a thing stands is its own place, told from the first lift on. Whoever plays along lifts with their own button and sees it at once. The leader decides, and what they have otherwise is put right ([Whoever plays along](collaboration-and-multiplayer.md#whoever-plays-along)).

**How it looks** follows from where things are, and for a flight from that one event: `CarriedLookSystem` fixes the picture over the head (`carried`), with two small hands in the colour of its face (`raisedHands`), so that every figure can carry without a drawing for it. The face is what is on both sides of the eyes. With reduced motion the thing does not hop, and flies straight.

**How it sounds.** A lift, a throw, a thing that breaks or falls into water, and an enemy who sees stars each have a sound the author can choose ([Sounds of one's own](#own-sounds)). `AudioSystem` hears the four events, and a lift by what a hero has over the head since this frame, so every device has it without a message. A throw that takes a heart is heard as a hit and not as stars too. Putting a thing down is silent.

**A figure can be drawn with its arms up.** Its own sheet may have six more animations, all optional: `carry-down`, `carry-left`, `carry-up` for standing and `carry-walk-down`, `carry-walk-left`, `carry-walk-up` for the walk (`CarryAnimationId`). In the maker the page of a figure has places for them below standing and walking, "With something in the hands", for everybody a player is while `carrying` is on, and for whoever has such pictures already. None of them counts as missing, and an empty side says when it is the other one in a mirror. An assistant makes them, too ([more pictures for a figure](assistant-tools.md#more-pictures-for-a-figure)). It takes effect at the next Play. What is missing is filled in as with clothes (`drawnSide`, `utils/drawn-side.ts`):

- `carry-right` and `carry-walk-right` are the left ones in a mirror, unless somebody drew them.
- Without the walk the standing picture goes up and down with the head of the usual walk. Without the standing one the first step does.
- A side without any, and a figure without any, looks as it does without a thing.

Draw them without the thing, with the head where it is in the usual picture and the arms no higher than it, for the highest thing drawn counts as the head: the thing, a hat and clothes find their place by the head and need no picture of their own. The two small hands are drawn over it in any case, so the arms only have to lead there. An older app keeps the names and shows the usual pictures.

`services/hero-picture.ts` is the one place that says which picture a hero shows. The order is short, because nothing competes: water, a hit, sitting out and a door each take the thing out of the hands first, and the arms are up only while the hands are at it, from the frame in which they take hold to the one in which they let go. Heroes only: nobody else carries.

**By a finger** it needs no button: a tap on a stone goes there and lifts it, one on the tile in front puts it down, and one on the word that says what the button does ("Lift", "Throw", also "Talk") is that button ([A tap on the ground](runtime-modes.md#a-tap-on-the-ground)). A tap on water throws it in, from as near as need be. A tap on any other tile is a way there, with the stone.

**In the maker** "New thing" has "Something to carry" and "Something to break", ready to be placed, and picking it switches the system on. "Can be carried" makes any other thing one, and brings what it needs. `canBeLifted` (`entity/can-be-lifted.ts`) says of a definition what `isLiftable` says of a thing in a run. A picture to stay behind that nobody has picked yet is an unfinished thing there (`services/unfinished-things.ts`). The Checkup asks `canBeLifted` twice: what can be lifted is no wall for [its walk through the game](editor-architecture.md#can-the-game-be-finished), and what has another word for the button at all times gets a hint (`services/never-lifted.ts`), for nobody will ever lift it.

Specs: `engine/lift-in-a-run.spec.ts`, `engine/put-down-in-a-run.spec.ts`, `engine/throw-in-a-run.spec.ts`, `engine/read-and-lift.spec.ts`, `engine/left-behind-in-a-run.spec.ts`, `engine/throw-at-an-enemy.spec.ts` and `engine/throw-into-water.spec.ts`; `engine/throw-into-water-over-a-line.spec.ts` and `engine/carry-over-a-line.spec.ts` (whole engines, and `carryOverALine` at random over a line that loses messages); `engine/carry-at-random.spec.ts` holds the rule at the top against two and three who do whatever comes to their mind, pots with something in them and signs that leave a hole among the things and an enemy between them, more of it at night (`node scripts/random-games.mjs carryThree 1-200`).

## HUD slots

What the player sees at the edge of the screen is a **slot** a game system declares as data in
`GameSystemSpec.hud` (`HudSlotSpec`, `game-systems/hud-slot-spec.ts`): an `id`, an `anchor`, an
`order` among the slots at that anchor, a skin `icon` and a `kind`. `pips` shows so many of a total,
`counter` an icon and a number, `prompt` an icon and one short line, `line` a sentence of up to three lines about what has just
happened. `stats` declares `health`, `economy` declares `gold`, `core` declares `prompt` and `tasks`
declares `tasks`.

- **The owner writes, one system draws.** The owner calls `setHudSlot(scene, id, value)`
  (`services/hud-slot.ts`) where its number changes. The value sits in `HudStateComponent` on the
  session singleton with a set of dirty slots, and only a value that differs marks one. `null` takes
  the slot off the screen. `HudSystem` knows the kinds and no owner. How it draws is in
  [`runtime-modes.md`](runtime-modes.md) § "The HUD slots".
- **`core` registers `HudSystem`.** Any system may declare a slot, and `core` is the one every game
  has; in the system of one owner the others' slots would go away with its switch. `core` runs first,
  so `HudSystem` has a lower priority than the rest and shows a hit in the frame it lands.
- **`MapScene` collects the slots of the enabled systems** into `GameSystemRuntimeContext.hudSlots`.
  A system that is off declares nothing, so its slot is not there, whatever value is left behind.
- **The project has the last word on a slot.** `GameProjectData.ui.hud` maps a slot id to
  `{ hidden?, anchor? }` and rides `__project/ui.set` as a section of its own, beside `skin`.
  `chosenHudSlots` (`services/hud-choices.ts`) lays it over the declared slots and is the only place
  that does; a hidden slot is neither drawn nor given a place, and its owner goes on writing it.
  `uiHudErrors` refuses a malformed value. A slot id no enabled system declares stays in the file and
  does nothing, so switching a system off and on keeps the choice. A run reads the project's present
  value (`GameSystemRuntimeContext.hud`), so an edit shows in the next frame.
- **`stats` writes `health` for the hero**, or for each player while several play, after a spawn, a hit, a heal, a level-up, a change of gear
  and the start of a run, and clears it when the hero leaves. A hero without a stat block has no
  hearts. A door takes hit points, level and experience along
  ([`save-record.md`](save-record.md) § "Component data").
- **`inventory` writes `gains`**, one line at the top about what came into the local player's bag or
  purse (`GainNewsSystem`): what really fitted, so a full bag says nothing. More of the same adds up,
  several things come one after the other (`GainNewsComponent`), and like the line about tasks it waits
  while a text or a menu is up and goes through a door. A gate of this map that opens outside the picture
  is told in the same line (`WAY_OPENED` from `StateSystem`): "Something opened somewhere", unless the
  hero or a scene has seen it by the time the line can begin. The maker shows no message of its own for it.
- **`economy` writes `gold`**, the local player's purse, whenever the save record changes; where several share
  one picture, that of the buyer during a sale only. That covers
  a new game and a door as well as a purchase. Without `economy` there is no counter, even if actions
  give gold.
- **`core` writes `prompt`** (`ActionPromptSystem`): the word for what the action button would do now. It stands beside that thing (`near: true`). `other-prompt` does the same for the attack button, before [what is read and can be lifted](#carrying-things).
  It asks `actionTargets` (`services/action-target.ts`), the question `TriggerSystem` fires by, so the word and
  the press never disagree. It looks again when the hero steps or turns (`PLAYER_FACING_CHANGED`), a
  thing comes, goes, moves, is used up or swaps its list, the controls are taken or given back, a run
  begins or the language changes; several of these in a frame are one look. The slot is empty while a
  text, a question or a scene holds the controls and where a press would do nothing.
  Where several share the picture each has a prompt of their own (`HudSlotSpec.copies`, `slotOfPlayer`): see
  [hints for each](runtime-modes.md#a-hero-for-everybody).
- **The word comes from what a thing is made of** (`actionWord`, `services/action-word.ts`), first match
  wins: `shop` Shop, `inn` Rest, `item` Take, `teleport` Enter, a thing that speaks with a speaker or
  walks Talk, any other `dialogue` Read, then its action list: Open for a list that gives or leads
  somewhere on a thing with states it has not entered yet, Talk for one in which a named speaker says
  something (also inside a block), Enter for one that teleports, Take for one
  that gives, Look for the rest. `ACTION_WORDS` carries them in every language the engine ships. No
  component has a field for an author's own word yet.
- **`core` writes `together`** (`GatherHeroesSystem`): one line for several who play on one screen, when the edge
  of their picture holds one of them or somebody is brought along
  ([`runtime-modes.md`](runtime-modes.md#one-picture-for-a-group)). Like the news about players it is there only in a game for more than one (`forSeveral`).
- **It is playtest state**: scene-lifetime, never in a save, on the wire or on the undo stack.

## Tasks

`tasks` is switchable, off unless a project says so, and owns no component. A task is project data (`GameProjectData.tasks`, `types/data/TaskData.ts`): `id`, `title`, an optional `note`, `showWhen` (absent = the player knows about it from the start) and `doneWhen`, two [conditions](#conditional-states-and-the-flag-store). It gives the pause a page and the HUD a line.

- **Done stays done.** `taskStatuses` (`services/task-list.ts`) reads how a task stands from the flags, the bag and the people each time the save record changes: `hidden`, `open` or `done`. The first time a task the player knows about is done, `TaskSystem` keeps its id in the record of the first player (`doneTasks`, [who writes what](save-record.md#who-writes-what)), so it does not open again when the ticket is given away or the key is used up. There is one list for all who play, and what is in anybody's record is done; a new game has none. `hidden` comes before `done`: a task the player has not heard of stays unknown, even if it is done already, and it is not kept as done before they know of it. One they did know may be done while it is not shown any more (`TaskNewsComponent.known`): "Bring Inga the fish", shown as long as one has the fish, ends as it is handed over.
- **It is about the group**, as every condition: what one has or did counts for all. A flag that belongs to a thing has no value here, because no thing is asking.
- **The line has no queue.** `TaskSystem` compares how the tasks stand with what the player was last told (`TaskNewsComponent.told`), so a task that opened and was done in one scene is one line and nothing is said twice. What is done comes first, then what is new, three seconds each.
- **The line waits** while a text, a question, a scene, a menu or the end of the game is up, and a moment after it. Covered before it could be read it comes again in full. When it stops being true it goes at once.
- **A run begins knowing how things stand**, a new one and one from a save, so it says nothing old. A door hands `TaskNewsComponent` on: a change on the way out is told on the other side.
- **A condition that names something gone counts as "no"** and the run goes on. The checkup names the task and what it asks for (`lostTaskRefs` in the maker). While something is named by a task, its removal is refused as for any other use.
- **Ops:** `__project/task.upsert` and `__project/task.remove`, one task each. The upsert also carries the task as it was before the edit, so two people can edit one task and both edits stay (see `collaboration-and-multiplayer.md`, "Two people edit one record"). The list's order is the author's and rides `__project/task.order`, which carries ids only, so a move never overwrites a text somebody else is writing.
- **The page in the maker** (Game › Tasks; `widgets/game/tasks-page.ts` and `task-dialog.ts`, the edits in `services/tasks-edit.ts`) asks for a title and nothing else. A new task waits for an item that is still to be chosen, because "bring me this" is what most tasks say, and "Has an item" is the first kind in its list. It also gets a flag of its own (`<task id>-done`, shown as the title plus "done"), the first one offered when somebody picks "The game remembers" for a task that is ticked off with the action "Remember something". When the page closes and the task waits for something else, that flag goes again (`dropLeftoverFlag`), unless somebody named it or uses it. The first task switches `tasks` on and says so.
- **The flag follows the task.** A new title renames it unless a person has renamed the flag, also when a friend with another language made it (`TASK_FLAG_NAMES`); the new name is in the language of whoever renamed the task. The id stays. Deleting the task removes the flag only when nothing else uses it, and Undo brings back both, at the old place.

## A friend who comes along

`companion` is switchable, off unless a project says so, and owns no component. Somebody the hero talks to comes along, also through doors, and goes home again ([the two actions](action-sequencer.md#a-friend)). Who may: whoever is placed on a map and has `movement` with a speed above 0. Who does is `PlayerRecord.friend` of whoever asked them, in the [save record](save-record.md#the-record), written by `CompanionSystem` alone. Up to three at a time, one behind the other (`MAX_FRIENDS`, `services/friend-line.ts`): with the hero a line of four, which can still be told apart on a phone. Nobody is sent home for a new one. Whoever is one too many stays, and the game says so in a text box (`LINE_IS_FULL`); the list goes on after it. `npc-route` with `follow` is something else: any number of people, each on the map they were placed on. It ends at a door, and its card says so and names the action.

- **The first steps onto the tile the hero has just left** (`PLAYER_TILE_CHANGED.previous`), the second onto the one the first has left, and so on. Each has the hero's whole way before them (`trail`) and leaves the last `place` tiles of it to the others (`followHero`), so nobody depends on where the one in front is. A friend needs no way finder and meets no wall, and it cannot get stuck. It takes up to twice the hero's pace with tiles to catch up on, and cuts a loop short where the way passes by it again.
- **It blocks nobody.** A hero who turns back changes places with whoever they step onto, who is the first in line from then on; the others wait where they are, so each keeps a tile of their own and the line comes out the other way round. On one tile the hero is drawn in front.
- **Whatever moves the hero**, the friend goes after the tiles they were on: steering, a scene (also a skipped one), a push, a hero who gets up again. Thrown over more than a tile in one frame, the hero leaves no way between, and the friend is put on the next tile. Where nobody stepped (`PLAYER_ARRIVED`: a run begins, a door, a loaded save) they stand around the hero, one step off (`roomBeside`): behind them first, then at their sides, never ahead, in a wall, on water or where a thing or somebody is. Whoever finds no room stands on the hero's tile and comes into view as the hero walks.
- **Each has one body.** `CompanionSystem` builds it wherever the hero arrives, on its own map too, and the scene leaves its place at home empty (`ObjectSpawnSystem`). Its solid tile, trigger and list are therefore where it is, and a scene that names it by id finds it beside the hero. On another map a scene cannot name it, as with any thing of another map.
- **A scene that walks the friend goes first.** The friend stays where the walk ends until the hero's next step, then goes back the way it came.
- **It can be talked to** and runs the same list as at home; asked to come along again, nothing happens and the list goes on. What stands beside the hero is found before a friend, and so is what is on the same tile as one (`actionTargets`). Being stepped on starts nothing, and an `auto` list does not begin where it arrives.
- **It swims like the hero, and nobody hits it**, even if it is an enemy at home. [Helping in a fight](#a-friend-who-helps) is a switch of its own.
- **A goodbye is for everybody, for one's own list, or for a chosen person.** Without a `target` it is everybody, which is what it said while there was one friend. **Whoever went stands where they are** until the next door, and can come along again; the others move up with the hero's next step. The record has already forgotten it, so from the next map on it is at home.
- **[A round](#a-round) it walks ends when it comes along**, for a person and for a patrolling enemy: it still gets to the tile it has taken. A walk that an action gave it runs to its end first. Neither a goodbye nor the end of a later walk brings the round back. After the next door it is at home and begins the round from there.
- **Taken away by the author** (the person, their map, or somebody else in their place), a save loads without a friend (`friendsOfPlayer`). The record keeps the name, so an undo in the editor brings them back, as long as nobody else needs the place. A renamed map keeps its id and changes nothing.
- **Several who play at one device** ([a hero for everybody](runtime-modes.md#a-hero-for-everybody)) have a line each (`CompanionComponent.playerId`):
  - A friend goes with whoever asked them, and stays there when somebody else asks. A goodbye is for the friends it means, whoever they walk with and whoever says it.
  - Three is the most for all together, or four heroes and twelve friends would fill the picture. `LINE_IS_FULL` says so to anybody.
  - **When a player stops, their friends go on with the first hero** (`takeOver`), beside them at once, and stay there when the player comes back. Else a friend would be with nobody, and "comes along" would still say yes. The same goes for a save of two that one goes on with alone.
- **Switched off**, both actions do nothing and a friend in a save stands at home; the save keeps them. The first use of an action switches `companion` on and says so with Undo (`win.use-game-system`).

Where: `systems/companion.system.ts` (who comes along), `services/friend-walk.ts` (how they walk), `components/companion.component.ts`, `services/friend-home.ts`, `game-systems/specs/companion.ts`. Spec: `engine/friend-in-a-run.spec.ts`, `engine/friends-in-a-run.spec.ts`, `engine/friends-of-two-in-a-run.spec.ts`.

### A friend who helps

`helps` on the step "Comes along" is asked per person, offered while the game has fighting, and kept in the save (`FriendRecord.helps`). A new step has it on. Absent means no, so the friends of an existing game stay as they are until somebody turns the switch. An older build keeps the field and its friends only follow.

- **They go for the nearest enemy within three tiles of the hero they walk with**, hit it from the tile beside it and walk back into the line. `FriendFightSystem` only says where to stand (`CompanionComponent.post`); `CompanionSystem` walks them there and back, so a friend has one mover.
- **Straight or not at all.** There is no way finder. With a wall, water or a thing between (`services/clear-way.ts`), or with every side taken, they stay with the hero. The way back is the way they went.
- **One heart every two seconds** (`FRIEND_DAMAGE`, `FRIEND_HIT_EVERY_MS`), measured on the combat clock, so a slow device changes nothing. The weakest hero does that with each swing, four times a second. Several friends take turns (`FRIENDS_TAKE_TURNS_MS`), so each hit is seen. A friend may finish an enemy; a hero without a sword gets past it that way. The blow counts as that of the player they walk with (`ENTITY_DEFEATED.playerId`), who gets what it is worth.
- **The hit is a `DAMAGE_DEALT` like the hero's.** What the enemy drops, what it is worth, its "when beaten" list and what the world remembers follow from there. It neither pushes the enemy nor gives it a moment of grace, or a friend's hit would throw it out of the hero's reach or swallow the hero's next one.
- **Enemies see only the hero.** Nobody hunts a friend and nothing hurts them.
- **Whoever is at an enemy cannot be talked to** (`actionTargets`): they often stand right in front of the hero, and a talk would stop the fight.
- **They hold still while somebody talks or a scene plays** (`ControlLockComponent`): the list of an enemy beaten then would not run.

Where: `systems/friend-fight.system.ts`, which belongs to `combat-action`. Spec: `engine/friend-fight-in-a-run.spec.ts`, `services/clear-way.spec.ts`.

## The first switchable system: `combat-action`

Realtime fighting, the shape of an action adventure. It exists as much to *prove the frame* as to
provide fighting: everything it needed was a registration, and the diff touched no framework
mechanism except to add one field to the runtime context.

**What it owns.** `weapon` (damage, reach, swing time, knockback, animation, sound, and whether it wants something in the hand), `hostile`
(behaviour, aggro radius, contact damage, attack interval, drop, respawn, experience reward),
`hurtbox` (presence means "can be hit"), `invulnerable` (the post-hit grace period).

**What it reuses, and why that is the point.** Hit points are `stats`. The enemy's look is
`visual`, its speed `movement`, its patrol `npc-route`, its solidity `collision` (read by `SolidThingSystem`, which marks the placement's tile solid for the run), its drop
`inventory`'s `item`. A second hp field on `hostile` would have been the failure: the composition
model only pays off when the second system to want a number reads the first system's.

Two consequences fall out of that reuse. `movement` stopped being data-only — `HostileAiSystem`
drives ordinary placements and has no `CharacterDefinition` to read a speed off, so `movementSpec`
now builds a `MovementComponent`. And `PlayerSystem` now composes the hero from its own
`EntityDefinition` through the effective registry: the player is persisted as a library entity but
handed to that system as a flat view model carrying only a look and a speed, so a stat block or a
weapon authored on the hero used to be silently dropped. Because it goes through the *effective*
registry, a dormant component stays dormant on the hero exactly as it does on a placement.

**A first enemy, ready to play.** A hero is not born with a weapon, so an enemy alone would be a
game nobody can win. Two taps mean "I want fighting": picking "Enemy" in the "New thing" chooser,
which offers it while the system is off, and the switch in Game › Rules. Both go through
`hero-kit.ts` in the maker: it gives the hero whichever of `stats`, `weapon`, `hurtbox` and
`invulnerable` is missing, with the defaults of its spec, and never touches one that is there. The
toast's Undo takes back what was added, but leaves a part somebody edited in the meantime. With
fighting already on, a hero without a weapon is a hint in the Checkup with a button. Opening a
project never gives anybody anything: a hero without a weapon can be meant. `weapon` itself is not
offered while the system is off.

**A weapon that is found later.** `weapon.needsHeldItem` ("Only with something in the hand") is for a hero who
begins with empty hands. `weaponAtHand` (`utils/combat.ts`) is the one rule for the blow, the line about the
key and the button on a touch screen: `MeleeAttackSystem` takes that button away (`offerTouchVerb`) while
there is nothing to swing, so it comes with the first sword, and nobody who has no weapon sees one. While there
is an enemy and nobody in the game gives anything for the hand, the Checkup says so (`heroWithoutSwing`).

**A system that came with an action goes with it.** "Comes along" switches on Friends, and a message
says so. `BroughtSystems` in the maker remembers that: with the last thing that needs the system it is
off again, and an Undo that brings the action back brings the system back too. A switch somebody
touched by hand is theirs from then on.

**A touch takes what the page of the enemy says**: `hostile.contactDamage` less the defence of the hero. The `attack` in its
`stats` is not added, that one is for the swing of the hero; the field says so with `unusedBeside`, and an enemy shows no
"Attack" row. Games made before keep the number in their file. An enemy with one hits less hard there than it did, never harder.

The template enemy is made for a first fight: "Easy" (`entity/enemy-level.ts`), one heart of damage, five seconds between two hits and no respawn ("Comes back", in Simple view). Three hearts so last ten seconds after the first touch for a hero who
does nothing. **"How strong it is"** on the page of an enemy (Easy, Normal, Hard) sets the pace, the time between two hits and the hearts, and is
not written down: whoever has the numbers of a level is on it, anybody else has numbers of their own. "Normal" is what an enemy without numbers has, so no older game changes. Enemies take turns: after a touch nobody hurts the hero for the interval of the one that did (`HeroFightComponent.safeUntilMs`, each hero for themselves),
so two beside the hero hurt no faster than one. The 1.5 seconds after a text are the same rule, and the longer of the two counts. `invulnerable` alone does not do that, its grace is over after 0.8 seconds. A chaser stops 0.65 tiles from the hero (`CHASE_STOP_TILES`): inside the contact
distance, but still in front of the hero, where it is seen and where a swing reaches it. One that stands is a wall and
holds the hero further off than that, so there it is enough to be against its tile (`isHeroAgainstTile`).

**"Enemy" is a whole enemy.** A spec names what it `needs` and what it `startsAs` (`entity/component-spec.ts`):
`hostile` needs `hurtbox`, and `hurtbox` needs a `stats` block of three hearts. `withAbility` (`entity/abilities.ts`)
gives an ability together with what it lacks, `withoutAbility` takes back what it brought, unless somebody changed it,
another ability needs it, or it was there before. The page of a thing and the template of a new enemy both ask there, so a
person who becomes an enemy can be beaten like a new one, in one step with one Undo.

- **Who walks a round goes on walking it** (`patrol`) and hurts by touch. Everybody else begins to chase the hero.
- **A chaser is not talked to.** `hostile` marks one with `WontTalkComponent` and `triggerAt` gives the action button nothing there, so there is no "Talk" on somebody who
  comes to hurt the hero, and their words say so in the editor. One who stands or walks a round still talks.
- **Nobody hits while the player reads**, answers, shops, looks at a menu or watches a scene, nor for 1.5 seconds after it; a chaser waits where it is
  ([`action-sequencer.md`](action-sequencer.md)).
- **Words and actions bring what sets them off.** `dialogue`, `actions`, `shop` and `inn` need a `trigger` (the action button), `item` and `teleport` one that
  waits for a step, and on an enemy it waits for the defeat. The page names what came along. The hero gets none: nobody presses the button at themselves.
  For things made before, `missingTrigger` says what is missing. Their page and the Checkup offer to mend it (`services/silent-things.ts` in the maker). Only the
  trigger of a thing starts its lists; routines, items and tasks are no things. "Never" was chosen, and a trigger in one of the states is enough.
  One that waits for the defeat of somebody who is no enemy any more counts as none, and mending puts the action button in its place.
- **Older games** may have an enemy that lacks these parts. The Checkup names it and gives it what is missing
  (`services/half-enemies.ts` in the maker). One that is an enemy on its map only is named with the way to it.

**Enemies and the world.** `HostileAiSystem` walks in a straight line to its goal and finds no way
around anything. It slides along what is in the way and lines itself up with a gap it stands half in
front of; without that, one waits beside a doorway forever because the hero stands a few pixels off
its middle. When it has come no closer for two seconds (`GIVE_UP_MS`), a chaser goes home and stays
there until the hero has moved more than a tile, and a patrol goes for its next waypoint. An enemy
that waits behind another one gives up in the same way.

**Beaten for good.** A hostile with `respawn: false` emits `THING_REMOVED` when it is defeated, like a
pickup that was taken, so it is gone after a door and in a loaded save. One that comes back is written
down nowhere. It comes back after five seconds at the earliest, and only where nobody has it before
their nose (`isUnseenPlace`): off the screen, or, where the place never leaves the screen, five tiles
from every hero. A drop lies on the last tile
the enemy held.

**Finding the attack.** While an enemy is within 4 tiles, `AttackHintSystem` writes the slot
`attack-hint`: "Press X to hit", or "Click the enemy to hit" to somebody who clicked last. After the first swing it is quiet for the rest of the run;
`LearnedComponent.swung` remembers that for each player and the loader hands it on through a door. Where
several play it is [told to one after the other](runtime-modes.md#a-hero-for-everybody). It says nothing
during a talk, to a hero without a weapon, or to somebody who plays with fingers, because then the button is on
the screen. A device with a touchscreen counts as played with fingers until a key or a mouse is used: the
maker asks the seat (`hasTouchscreen`), the browser page asks `navigator.maxTouchPoints`. A gamepad's button is
named by its place.

**When it is defeated.** A trigger with `on: 'defeated'` starts the thing's list when its hit points are
gone ("When… › It is defeated" in the editor, offered only on a thing with `hostile`). The enemy template
brings the trigger and an empty list. The list says it as well, right under its title ("This happens when it
is defeated."), because the trigger stands far below it. The body goes at once; the list goes on without it, see
[lists on a defeat](action-sequencer.md#lists-on-a-defeat).

**One language for a hit: whoever hits moves, whoever is hit blinks, and it is heard.** It is the same for the
hero, a friend and an enemy. `LungeSystem` draws the picture of whoever hits back a little, pushes it a third of a tile
ahead and lets it come back: the hero with each swing and for as long as it takes, the others with each hit in 200 ms.
The way is `hitStep` in `services/hit-step.ts`. It is out there within 90 ms, for the hit counts with the press. Only the picture moves
(`moveFigure`, see [what is fixed to a figure](object-system.md)), the feet stay, so no rule notices it, and nothing of it crosses a line or is saved.

**The thing in the hand** is seen while a hero swings: the picture of the item (`itemPicture`), swept from behind the
shoulder past the front (`handAt`). Item pictures point anywhere, and an imported one keeps no convention, so the
picture itself is asked, once per item (`farEndOf`, `services/picture-axis.ts`): of a thing clearly longer than wide the
higher end is the far one and points away from the body all along the sweep, the lower one is in the hand. A thing drawn
with its handle up, as the broom and the gold key of the starter packs, is so held by the wrong end. Everything else, as a can, is tipped
from the way it is drawn, and turned over for a hit downwards. It is before the hero, or behind one who strikes upwards. An empty hand and an item without a picture show nothing.

**The rest of the time it is in the hand as well**, so that a new thing is seen at once: one that comes into an empty
hand is taken by itself (`EquipmentSystem`). `GearLookSystem` (of `inventory`, for one also holds things where nobody fights) lays it behind the hero in
all four directions, so it never lies on a face. Item pictures fill a tile and so does a child, so it is made smaller,
at most 0.7 of the height of the hero, once per item (`heldPicture`, `services/held-picture.ts`). Each small pixel has the
colour that fills most of it and no mixture: it stays pixel art. A long thing is held by its near end. Everything else hangs
from its top, by the side it does not point to: held by the middle, all one sees of a can from the side is a strip. It
points away from the body and is never lower than the feet. A swing shows the whole picture, and the small one is back
in the frame after. Whoever swims, lies on the ground or carries something shows nothing in the hand.

**A hat is seen on the head**, whatever somebody holds and also while they swim or lie on the ground: the picture of the item, a
little narrower than the head seen from the front, the same from all sides, with its lower edge in the hair (`hatLayer`,
`services/hat-picture.ts`). It rises and sinks with the head in each step, and what stands over a head stands on the hat (`topOf`).
What a hero wears is on them as `WornGearComponent`, by the place, as the thing in the hand is as `EquippedHandComponent`;
`EquipmentSystem` keeps both.

**A wrong guess is put right on the sheet.** The hand is three quarters down the figure at its edge and the head is the highest
thing drawn, which suits people and not every beetle or dragon. `SpriteSetData.points` says otherwise, by the side somebody looks to:
`points.left.hand` = `{ x, y }` in pixels of one picture, `x` from its middle and `y` from its upper edge, and `head` in the same way.
Only what somebody moved is stored; all the rest is still the guess. A side that is drawn as the other one in a mirror takes the points
of that one mirrored. `figurePoints` is the one reader (`withSetPoints`, `services/set-points.ts`), and the points go up and down with
each step like the guess. They belong to the sheet, so whoever wears it has them, and they go to a friend as
`__project/spriteset.update`, merged point by point (`editedPoints`). In the maker it is "Hand and head" under Looks on the page of a
hero, one dot on each drawn side; "As guessed" gives it back to the game. The page follows
what a friend or an assistant (`keep_picture` with `points`) puts right meanwhile. An older app keeps the points and guesses.

**Clothes and charms are seen where somebody drew them.** A picture of an apron on a belly is no apron, so nothing is guessed:
`ItemDefinition.look.sheets` names a sheet for each figure it was drawn for (`{ figure, spriteSetId }`, `figure` = the id of that
figure's own sheet), and on any other figure nothing is seen. Such a sheet has `kind: 'clothes'` and the roles of a figure; it is
neither painted with nor worn as a look. Three pictures are enough: front, side and back (`idle-down`, `idle-left`, `idle-up`).
`wornFrame` (`services/worn-picture.ts`) chooses by role and step, never by the cell: the side nobody drew is the other one in a
mirror, and in a step without a picture of its own the standing one goes up and down with the head. It is chosen while the figure
is drawn (`FigureLayer.ofStep`), so an apron is never a frame behind the legs, and it is cut at the waterline. A hat with a sheet
for the figure is that sheet; without one it stays its small picture.

**Friends and enemies wear and hold things, too**, and only to look at. They have no bag and no slots, so their author says it with the
ability "Wears and holds" (`outfit`, of `inventory`): one item for each place. `OutfitComponent` carries it, `GearLookSystem` draws it
with the same rules as on a hero, and `LungeSystem` swings what is in the hand with each hit that lands. Nothing else reads it: no strength, no
reach, nothing to take away. So nothing of it crosses a line or is saved; each device has it from the project. Whoever has a picture of
their own, like one asleep, keeps the hat and has no clothes on, for those are drawn for standing and walking. On the map in the
editor they are dressed as well (`MapScene.refreshOutfits`); the small pictures of maps, lists and the cast show them bare. In the form each place
offers only items for it. It says so when the game has none yet, and when nobody sees the chosen one on this figure.

**Drawing them.** A tap on a figure in the form of the item opens [the drawing page](drawing-page.md) with that figure faintly
below, from the front, the side and the back (`services/draw-clothes.ts`, `clothes-drawing.ts`); what it wears already is there to
go on with. The first ones become a sheet of their own when somebody presses "Done". From then on one draws on that sheet itself:
each stroke is in the game at once, also when the form is cancelled later, and its Undo lasts as long as the game is open. When
another figure or another item wears the same sheet the page asks "Everywhere" or "Only here", and "only here" is a new sheet; so is
a sheet from elsewhere in which two sides share a picture or one is a mirror (`sidesInPlace`). When the form closes, a sheet that was drawn in it and that nothing uses goes
again (`drawn-in-form.ts`); what the form held last can be brought back for a month, for somebody may have closed it by mistake. A
sheet the item had before stays in the game and can be chosen again. When all three are wiped the item goes without, and the empty
sheet goes with the form unless something still names it. One cannot
draw on clothes with steps of their own, for those would be lost, nor for a figure larger than 64 px.

`ItemDefinition.look.isHidden` takes one item out, at rest and in the swing ("Seen in the hand", "Seen on the head" or "Seen when somebody wears it" in the item dialog): a
letter in the hand is no sword. Absent it is seen, so the things of older games are, too. Nothing of it crosses a line or is saved: what each
player holds is in the record every device has.

No sheet can name pictures for a hit: the roles are standing and walking (`CharacterAnimationRole`), and
`weapon.animation` is passed through and played by nobody. So every figure hits without new drawings.

With reduced motion nobody steps and nothing is swung, and a friend or an
enemy who hits has the still streak of the hero's swing instead. The sound is the one
the game has chosen for a hit (`hurt` until somebody does, see [Sounds of one's own](#own-sounds)),
once for a swing that meets several (`services/hit-sound.ts`); a bank without it has silent hits.

**The hero falls.** The last hit stops the world in that very frame. So whoever hits is out there at once then: the enemy
is seen leaning at the hero, and the hero lies on the ground until the run ends. With `heroGetsUp` nobody falls, nor does who
[sits out](runtime-modes.md#a-hero-for-everybody) while others play on.

**Seeing the fight.** `HitEffectSystem` draws a short white arc with a dark edge in front of the hero while a
swing reaches out, and lets what was hit blink twice. The arc is as wide as the swing reaches and stands at the
hero's foot, so it fits a sheet of any height. It begins when the hero has drawn back, and to the left it is the one to
the right in a mirror, so it goes the way of the hand. It shows in the hero's own plane: over the walking pictures, but
behind the hero who strikes upwards. With reduced motion each of the two is one still picture. Both
are drawn and forgotten: nothing of them is saved or sent. The last hit shows no blink, because the body goes.
The hero blinks too, slower, for as long as nothing hurts them (`InvulnerableUntilComponent`): after a hit and on getting
up with `heroGetsUp`, and on coming back from sitting out. The two seconds after going on from a save do not show (`isShown`): no hit came before them.

**How much an enemy still has.** `EnemyHeartsSystem` shows a bar over an enemy for 1.5 seconds after each hit, whoever
deals it (`services/enemy-hearts.ts`). An enemy with one heart shows none: it is there or it is gone. More than ten hearts
are shown as ten that stand for all, and one stays until the end.
- **A notch is a heart**, red while it is there and grey once it is gone. The bar is never wider than the enemy or than one
  tile, so it lies on nobody beside it. Where the notches would be too narrow to be told apart on a phone, one stands for two
  hearts or more, and still each hit takes a piece of the bar: ten hearts on one tile are five notches.
- **It stands on `topOf`**, over a hat or a thing that is carried. Where the picture ends above, or a hero, a friend or
  another enemy is there, it is under the feet, and stays there as long as it can. With somebody on both sides it rather
  lies on a body than on a face.
- **It is as fine as the pictures of the map**, but never finer than two device pixels, and it is drawn on the screen, so the
  night does not darken it. The mark of a hero gives way to it.
- There is no switch: it says nothing a player could not count, and it is away again after the fight.

**Eleven ECS systems, and the order is load-bearing.** `FightClockSystem` (first: it advances the
shared clock the others read), `MeleeAttackSystem`, `HostileAiSystem`, `FriendFightSystem`
([friends](#a-friend-who-helps)), `KnockbackSystem` (after both velocity
writers, so its pushback survives the frame), `DefeatSystem`, `SittingOutSystem`, `LungeSystem`,
`HitEffectSystem`, `EnemyHeartsSystem`, `AttackHintSystem`.

**The clock.** Excalibur hands systems an elapsed delta, not a timestamp. A swing cooldown, an
i-frame window and a respawn timer that each kept their own would drift apart, so one `nowMs` lives
on `CombatSessionComponent` and `FightClockSystem` advances it. That system `shows`: a device that only
looks on decides nothing in a fight, but what it shows (a blink, a lunge, the bar over an enemy) has to end there too.

**Where the boundary between `stats` and `combat-action` runs.** `StatsSystem` says *hp reached
zero* and emits `ENTITY_DEFEATED`. `DefeatSystem` decides what that means — drop, experience,
respawn, and for a hero that they [sit out](runtime-modes.md#a-hero-for-everybody) or, when nobody else stands, `GAME_OVER`, whose
[page](runtime-modes.md#the-end-of-a-game) belongs to `game-ui`. Keeping the second out of the first is what
lets `combat-turn` later reuse the same hit points without inheriting the realtime rules.

**A hero who gets up again.** `gameSystems["combat-action"].config.heroGetsUp: true` keeps a game
without an end: the hero stands up on the spot with full hit points and cannot be hurt for two
seconds. For small children, or a game that is not about losing. The default is the end of the game.
It holds for every hero who plays.
Game › Rules has a row for it under the switch for fighting: "When the hearts are empty". The
default is not written down, and a choice stays while fighting is off.

**Nothing in the fight is a `Command` or a project op.** A drop, a respawn and the HUD are
*playtest* state: scene-lifetime, rebuilt from the map on the next load, and deliberately absent
from the undo stack and the wire, because playing a game is not editing it. The precedent is
`PlayerSystem`, which `scene.add`s the hero the same way. The map's `objectPlacements` is read for
respawn and never written. The only thing this system persists is its own on/off switch, which
rides `__project/systems.set` like every other.

Two rules follow for anything spawned mid-play. It is built with `runtime: true`, so it never
wears the editor's cell frame or marker diamonds — `MapScene.refreshPlacementGraphicsForMode`
cannot fix that afterwards, because it only walks placements that exist in the map and a drop's
placement is synthetic. And its appearance comes from the entity library: `hostile.dropItemId` is
a bare id, so an author who makes an entity of that id with a `visual` gets it on the ground.
Without a match it has the picture of the item (`DroppedLookSystem`), and only an item without one
cannot be seen.

**Input.** `InputSourceComponent` on the hero has `attackHeld`, and `InputSystem` maps X / J
and the left button of a gamepad to it.
Transport rule 3 is unchanged: combat reads the component, never a keyboard. Attack is a second
button rather than an overload of the action button because the two mean opposite things to the
same tile — action *talks to* what is in front of you, attack *hits* it.

**The hearts are not combat's.** `stats` owns hit points, so it declares and writes their
[HUD slot](#hud-slots), with a line for each player while [several play](runtime-modes.md#a-hero-for-everybody). A game without fighting whose hero has a stat block shows them as well.

**The combat boundary.** Nothing outside `combat-action` imports combat. `stats` and `inventory` are
reused by later systems, so a base file that reaches into the realtime set would drag the realtime rules
into them. The spec says so with `provides: 'combat'` (the only capability shipped; the list is pinned
in `GAME_SYSTEM_CAPABILITIES`), and `effectiveGameSystems` never yields two providers of one
capability: a project enabling a second one opens with the later one off and a `conflictingProviders`
load report. `scripts/check-combat-boundary.mjs` (CI) owns `COMBAT_MODULES` — the combat components
(including `hostile` and `hostile-runtime`), the four systems, `utils/combat.ts` and the four combat
entity specs — and fails when any other file imports one, by path or by naming one of their exports
through a barrel. Generated `index.ts` barrels are skipped as files (they only `export *`); the
importer through them is what counts. A crossing needs a `combat-boundary-ok:` marker in the file AND
an `EXPECTED_EXEMPTIONS` entry; the one left is `npc-movement.system.ts` (it skips hostiles by
`HostileComponent`).


<a id="own-sounds"></a>
## Sounds of one's own

**Where a sound is chosen.** Every place uses `soundPickerRow` / `presentMusicPicker` over the project's bank: a `play-sfx`
action, a `change-music` action, a pickup, a weapon, the music of a map and of an area. What no thing says for itself is chosen once for the whole
game, in the settings of `audio` (`gameSystems.audio.config`, `services/sound-roles.ts`): `hit`, `step`, `door` (every
teleport) and `words` (a text window opens), and where `carrying` is on also `lift`, `throw`, `break`, `splash` and `stars`
(`soundRolesOf`). An absent key is the shipped sound (`hurt`, `step`, none, none; `step`, `step`, `bump`, `splash`, `hurt`), `''` is
silence. The shipped bank has no sound for a lift, a throw or stars, so what stands in is bent (`STAND_INS`). A game whose bank is
older than `splash` has a bent step for it, too, till somebody adds the sound. A step that stands in has no caption, which would say "Footstep". A chosen sound is played as it is. A floor's own `footstepSound` still wins over `step`, and its `surface` still bends the pitch.

**Where the own ones are.** Game › Sounds lists what somebody put into the bank (every path that is no `builtin:`), with
where each is played (`findSoundUsages`, the same walk that decides whether it may go). One in use stays and says where,
like a sheet of pictures. A sound taken out keeps its file, for Undo and for a friend who has just chosen it.
The next time the game is opened alone, `putLeftOversAway` (`apps/maker-gjs/src/services/left-over-files.ts`) moves the
files of `sounds/`, `ui/` and `title/` that carry the app's own mark, are older than a day and are named in no JSON file
of the game into `left-over/` in the app's cache. They are deleted there after 30 days.

**Recording.** `SoundMaker` (one per window) opens `RecordSoundDialog`; `SoundRecorder` holds the microphone between two
taps, and closing the dialog, another page, a run and the end of the app let go of it. The recording is cut and made louder
in memory (`services/recording.ts`) and becomes a file only at "Take this": **MP3**, mono, 96 kbit/s, because every browser
has played it for longest, while Safari learned Ogg late. Three seconds are about 37 kB. A recording gets no line in the
credits; a file does.

**What is taken as a file** (`services/sound-file-check.ts`): the five endings, at most 10 MB (also the most a friend is
sent), beginning like what its ending says, with a sound in it, and 30 seconds at most as a noise (`MOST_NOISE_SECONDS`
in the engine, where the sounds of a friend have the same limit), which is decoded whole when a run begins. Size and ending are asked before a byte is read.

## Reach — what the frame must not preclude

| Item | Status |
|---|---|
| `GameSystemSpec` + registry + ownership guard | **landed** |
| Derived `BUILT_IN_COMPONENT_SPECS`, `effectiveComponentRegistry` threaded to every consumer | **landed** |
| Base layer `core` / `stats` / `inventory` / `game-ui` | **landed** |
| Flag store, `EntityState.when` runtime, actions-only overlays | **landed** |
| `__project/systems.set` + the Game-rules page | **landed** |
| `stats` — the spec (`maxHp`, `hp`, `attack`, `defense` basic; `level`, `exp`, `expToNext` Full view), live values as a runtime component, `DAMAGE_DEALT` / `ENTITY_DEFEATED` / `EXPERIENCE_GAINED` / `LEVEL_UP` and `StatsSystem` | **landed**, in the same commit as its reader |
| `audio` — switchable, on in both templates, owns no component: reads `play-sfx`, `change-music`, `item.pickupSound`, `weapon.sound` against the sound bank; `AudioService` (one `SoundManager`, `music` + `music-b` + `sfx` channels) decodes effects at project load and streams music; silent in the editor (the pickers preview through a small `AudioService` of their own: `input: 'sound'` fields and the `play-sfx` row show the bank name, with a ▶ preview and "Add a sound…" that copies a file to `sounds/` and adds a credits line); **footsteps**: `WALKED_ONTO_TILE` → tile `footstepSound`, else `surface` (`services/footstep-sound.ts`; the starter bank has one `builtin:step`, so surfaces differ by pitch/gain, an unknown surface gets the plain step), ±80 cents per-step jitter from a counter, volume 0.4; **people and friends** by `NPC_TILE_CHANGED`, heard up to 5 tiles from the hero, at 0.4 of the hero's step right beside them and less further off, one person at a time (150 ms), so a line of friends is no louder than one; no caption, no step of an enemy or a pushed thing; **a hit**: `DAMAGE_DEALT` → the bank's `hurt` | **landed** (sfx + music per map and per zone: the hero's tile → `musicAt` → `planMusic` keep/start/stop/crossfade, 600 ms crossfade, a cut under reduced motion, see [the music of a run](runtime-modes.md#the-music-of-a-run); music streams through an `HTMLAudioElement` into the channel gain while effects decode, because decoding a minutes-long file would block the main loop; over a network it is let go only once it has loaded, `endStream` and hold it all in memory) |
| `swimming` — switchable, off unless a project says so, owns no component: half speed on `surface: 'water'`, sunk in where the water is open ([The ground under the hero](#the-ground-under-the-hero)) | **landed** |
| `carrying` — switchable, off unless a project says so, owns `carriable`: a hero lifts a thing, carries it over the head, and throws it or puts it down ([Carrying things](#carrying-things)) | **landed** in a run, at one device and over a line, and in the maker |
| `tasks` — switchable, off unless a project says so, owns no component: a page of the pause and a line at the top, both read from flags and the bag ([Tasks](#tasks)) | **landed**: data, run and the maker's page |
| `companion` — switchable, off unless a project says so, owns no component: up to three friends follow the hero ([A friend who comes along](#a-friend-who-comes-along)) | **landed** in the data, in a run, on the team page and in the maker; the first "Comes along" switches the system on |
| `atmosphere` — switchable, off unless a project says so, owns no component: the mood of a map or zone as a colour over the world ([The mood of a run](runtime-modes.md#the-mood-of-a-run)) | **landed** in the data, in a run and in the maker: a "Mood" row on a map (World) and on a zone; the first mood switches the system on |
| `combat-action` — `weapon` / `hostile` / `hurtbox` / `invulnerable`, melee, aggro, knockback, defeat + drops + respawn, `GameSystemSpec.templates` | **landed** — the first switchable system |
| `NpcMovementSystem` — `npc-route.behavior` (`still` / `wander` / `route` / `follow`), arrival-driven, host-simulated, still outside 20 tiles of every player unless the view (plus 2 tiles) shows them | **landed**, in `core` |
| `LookUpSystem` — `npc-route.looksUp`: [people look at whoever comes near](#people-look-at-whoever-comes-near) | **landed**, in `core` |
| Move routes, runtime half: `MoveRouteSystem`, `startMoveRoute`, `MOVE_ROUTE_FINISHED`, the `MoveStep` type and its validator (see [Who moves an actor](#who-moves-an-actor)) | **landed**, in `core`; the authored action, its editor and the map overlay are planned |
| Author-facing choice — "What it does" (`BehaviourChoiceGroup`: four radio rows for a person, three for an enemy) on the Things detail and the new-thing dialog's name page; the detail's component editor hides `npc-route.behavior` and `hostile.behaviour` so the field has one control. `RouteOverlaySystem` draws the stops and legs of the selected person's or enemy's round in edit mode (built when the selection, the round or the map changes, nothing per frame, gone in a run); the stops are tapped onto the map (see [A round](#a-round)) | **landed**, editor-side |
| `inventory` bag — `players[id].bag` / `.gold` in the save record, whose it is by `PlayerComponent.playerId` on the hero, `InventorySystem` as the single writer (from one player to another: [`LeftThingsSystem`](runtime-modes.md#whoever-stops-leaves-their-things)), `INVENTORY_CHANGED` / `GOLD_CHANGED`, the `take-item` and `change-gold` actions, item `use`, `heal` and `open-bag`; the [bag page of the pause menu](runtime-modes.md#pause) | **landed** |
| `has-item` reading the bag (union view, `qty`) | **landed** |
| [Conditions about people](#conditions-about-people): `comes-along`, `talked-to` | **landed** |
| [A condition about a task](#a-condition-about-a-task): `task-done` | **landed** |
| [A condition about an answer](#a-condition-about-an-answer): `answered` | **landed** |
| [A condition about how many play](#a-condition-about-how-many-play): `players` | **landed** |
| [A condition about coins](#a-condition-about-coins): `has-gold` | **landed** |
| `equipped`, its writer and the bag's gear answers | **landed** |
| `stats.speed` | planned, with `combat-turn`'s speed-sorted `TurnOrderSystem` — its only reader |
| The end of a game: `GAME_OVER`, `GameOverSystem` in `game-ui`, `heroGetsUp` | **landed** |
| `combat-turn` — a second Excalibur scene, encounter tables, party, skills (`GameSystemSpec.scenes`); declares `provides: 'combat'`, so it and `combat-action` are mutually exclusive | planned |
| `economy` — `shop` (stock, price falls back to the item's own, no price = skipped with a load warning) and `inn` components, both with a greeting (`line`), `EconomySystem` (event-driven: the action button at a thing carrying either generates the list through `services/shop-menu.ts` on `paged-ask.ts`, the paging the bag shares), templates `shop` and `inn`; buying and resting are `give-item` / `change-gold` / `heal` actions, so `InventorySystem` stays the only writer of bag and purse; selling takes non-key items at half price, rounded down (`canSell`, keys never). The purse is the HUD slot `gold` | **landed** (inspector: `shop-stock-editor.ts` — one item-picker row and one price spin per line, a ⋯ menu to move or remove, "Take the goods of another shop…" (`goodsToTake`, `services/shops-in-game.ts`) for the lines missing here with their prices, one edit with Undo and only while another shop has some, "Add something to sell"; an inn is a price spin and a localized greeting row) |
| `time` — crop, tool, stamina, the clock, `schedule`, `GameClockComponent` | planned |
| Zones as a map primitive (`MapData.zones`): `audio` reads a zone's `music`, `atmosphere` its `mood`. A zone gets another field once a system reads it | **landed** in the data and in a run, painted on the canvas; listed, named, given music and a mood, and deleted on the Zones page |
| "It is defeated", the arc of a swing, the blink of a hit, the row for `heroGetsUp` | **landed** |
| `GameSystemSpec.config` field lists, per-map `mapFields`, `starter` packs | planned, each once a renderer exists for it |
| State overlays: `actions`, `visual`, `collision` (live sprite + collider swap) | **landed** — [`state-overlays.md`](state-overlays.md) |
| User-defined component schemas and the TypeScript script tier | planned |

Each planned row is a registration rather than a refactor — that is what the frame buys. None of them is declared in the type today, because a field nothing renders or runs is the shape the deletion milestone removed.

**People without words.** A person or a sign from "New thing" has an empty line until somebody writes one, and the game
makes up none. Its hero goes beside them on a tap, as beside everybody (`deedOf`), and the finished game stays silent; a test
run says "No words yet" (`words-missing`), the page of the thing says so above the empty line, and the Checkup names those who
stand on a map and leads there (`services/without-words.ts`). All three ask what `needsWords` (`entity/needs-words.ts`) or
its live side `lacksWords` asks: a place for words and nothing else that answers. Who has no `dialogue` is silent on purpose.
A single line can be missing, too: "Say something else when…" begins with an empty one. The first line of a list without any
words (`saysNothing`, same file) is missed in the same three places, and the link leads into that line (`emptyLines`). An
empty line beside others is passed over, as in a talk without conditions.

**Coins nobody can get.** The Checkup names a shop or an inn on a map that wants coins in a game where no step gives any
and no shop buys something the hero can have for nothing (`services/gold-in-vain.ts` in the maker). It is no solver:
whether the hero ever gets to such a step is not asked.

**Gear in four slots.** `ITEM_SLOTS = ['hand', 'head', 'body', 'charm']` (`types/data/slots.ts`, pinned beside `ACTION_TYPES`). `head` came last; an older build keeps it in a save and leaves such an item in the bag, with a warning. A `gear` item declares `slot` and `modifiers: { attack?, defense?, maxHp? }` (whole numbers, ±99). The bag is what a player owns, a slot is what they use: `players[id].equipped` maps a slot to an item id that must be in **that player's bag**, never a copy. `EquipmentSystem` (contributed by `inventory`, no per-frame work) is the single writer. It refuses an item the bag does not hold, one without a slot, a body item sent to the hand, and an unknown player; a full slot is a swap and the old item stays in the bag; equipping moves no quantity. It hears `INVENTORY_CHANGED`: when the last copy leaves a bag the slot empties, and a gear item arriving in an EMPTY matching slot equips itself once (one line, "Now using …", instead of two); a second one waits in the bag. Every change ends in `EQUIPMENT_CHANGED { playerId, slot, itemId | null }`. `StatsSystem` re-sums the modifiers of the EQUIPPED items on that event and on nothing else: `StatsComponent.attack` and `.defense` are now authored base plus `gear`, so `MeleeAttackSystem` and the hit calculation read the sum without changing; a `maxHp` rise lifts the live maximum and never refills `hp`. Authors use the `equip { itemId, playerId? }` and `unequip { slot, playerId? }` actions, which only emit the request events; both count as item usages. The `combat-action` `weapon` template is an item pickup, and "New thing > Weapon" makes the item with it: Gear for the hand with the attack bonus of the form (`createThing`, `itemFor`), or one of that name the game has already. Its picture is found by the name; else a sword comes along (`games/blank-starter/spritesets/sword.json`, a `companion` pack); a swing still needs a `weapon` component on the swinger: it is the licence to swing and the source of damage.

**The item dialog.** For gear it shows "Where does it go?" (Nowhere, In a hand, On the head, On the body, A lucky charm) under the kind row; once it goes somewhere "What it does" adds three spins (Stronger attacks, Better defence, More hearts), and for a hand item one "How does it swing?" row (Quick and close, Steady, Slow but reaches further) and for one in a hand or on a head the switch "Seen in the hand" / "Seen on the head". Under a hat, clothes and a charm it shows the heroes with the thing on, from the front, the side and the back (`wearer-rows.ts`, `services/clothes.ts`): "Nobody sees this yet" until one draws it or chooses clothes of their size, and "Wear it too" with everybody else such a picture fits, each with a preview. The switch comes for clothes once there is something to see. "Nowhere" stores no slot and no modifiers. Rows are decided by the pure `itemDialogRows` (`items-edit.ts`); the save (`saveItemForm`) puts only what was changed in the dialog onto the item as it is today, and travels as the ordinary `__project/item.upsert`, so one undo takes back that change and nothing a friend did. An item that somebody removed meanwhile is said in the dialog and cannot be saved.

**How a hand item swings.** A `gear` item with `slot: 'hand'` may carry `swing: 'quick' | 'steady' | 'long'` (`ITEM_SWINGS`, pinned beside `ITEM_SLOTS`; absent = `steady`). `SWING_PRESETS` gives reach, swing time and knockback: quick 1 tile / 150 ms / 0.3, steady 1 / 250 / 0.5 (the `weapon` defaults), long 2 / 400 / 0.6. `swingOf(item)` is pure and total: an unknown id round-trips untouched, resolves to steady and warns on load; a swing on anything but hand gear is ignored with a warning. The hand reaches combat as neutral data: `EquipmentSystem` keeps a runtime-only `EquippedHandComponent { itemId, reachTiles, swingMs, knockbackTiles }` on the hero whose `PlayerComponent` names the player (set on `EQUIPMENT_CHANGED` for the hand, and once on the first frame that finds a new hero, so a loaded save is ready before the first swing). `MeleeAttackSystem` takes reach and cooldown from it, `KnockbackSystem` the push, each falling back to the swinger's own `weapon` when the hand is empty; damage stays `modifiers.attack`. No new combat-boundary exemption.

**Why `stats` waited, and what let it in.** Its only reader is a combat system. Registering it earlier would have put eight editable fields — Max HP, HP, Attack, Defense, Speed, Level, Experience, Experience to next — in front of a child, under an always-on row, where setting HP to 10 changed nothing about the game. It therefore shipped in the same commit as `combat-action`, and the rule generalises one level down: **a field earns its place the same way a component does.** Seven of those eight fields have a reader here — `maxHp` draws the heart row, `hp` seeds the live block, `attack` is added to a swing, `defense` is subtracted from a hit, and `level`/`exp`/`expToNext` are the fold a defeated enemy pays into. `speed` does not, so it is **not shipped**: its only reader is `combat-turn`'s speed-sorted `TurnOrderSystem`, and in realtime combat a character's movement rate is already `movement.tilesPerSec`. It arrives with its reader, like everything else in the reach table.

`time` is still out of the base layer for exactly the reason `stats` used to be: its only reader, a clock-driven system, is deferred.

## Cross-references

- [`entity-and-appearance-model.md`](entity-and-appearance-model.md) — the component model these systems own components in.
- [`object-system.md`](object-system.md) — placements, spawn flow, the event bus these systems talk over.
- [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md) — the `__project/*` channel `systems.set` rides.
- [`runtime-modes.md`](runtime-modes.md) — the `isWorldAlive` gate `StateSystem` respects.
