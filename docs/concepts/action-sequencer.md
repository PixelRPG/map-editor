# Action Sequencer — a list that can pause

> Status: tracked in the [phase tracker](#where-this-is-implemented) — the single source of truth for what's landed vs planned.

An event's `actions` list is authored as an ordered script. Before this design, `EventActionSystem` walked the whole list inside the `TRIGGER_FIRED` subscription and returned before the next frame drew, so `wait` was a debug log and a text box could not hold the list while the player read it.

This document decides the shape that lets a list **stop in the middle and continue later**. It is the prerequisite for the text box that waits for a button press, for choices that branch into sub-lists, for cutscenes, and for a save that knows when it is safe to write.

The one sentence the rest of this doc elaborates: **the sequencer never pauses the world — it only takes the controls.**

## The run is a component on the triggering entity

A run in progress is `ActionRunComponent`, attached to the entity whose trigger fired. The entity is the natural owner: it is already the thing the list belongs to, its lifetime is the run's lifetime, and "does this sign have a run?" is the exact question the re-trigger guard asks.

```ts
interface ActionFrame {
  actions: ActionData[]   // the list this frame is walking
  cursor: number          // index of the step to run next
  kind?: FrameKind        // what pushed it: list | branch | repeat | routine | answer
  repeatLeft?: number     // turns left AFTER this one; only a `repeat` frame carries it
  routineId?: string      // the routine being walked; only a `routine` frame carries it
}

class ActionRunComponent extends Component {
  frames: ActionFrame[]          // stack; frames[0] is the triggered list
  blocking: boolean              // whether this run holds the control lock
  pending: Pending | null        // why the current step has not finished
  steps: number                  // steps spent, across every tick (see the run budget)
  by: TriggerCause               // the `by` from TRIGGER_FIRED, for debugging
  routines: RoutineDefinition[]  // the project's routines as they were when the run began
  skipped: Set<string>           // what was logged about skipped steps, so each reason is said once
  skipping: boolean              // somebody skips this run, see Skip
  unseenLook: CameraFocus | null // the last camera look a skip passed over
  elapsedMs: number              // how long the run has been going on, for the Skip control's delay
  worthSkipping: boolean         // a skip would still save time, worked out when a step begins to wait
}

type Pending =
  | { kind: 'timer'; remainingMs: number }   // `wait`
  | { kind: 'ack'; token: string }           // host said "show this", not yet "done"
```

**A stack, not a cursor.** A single index cannot express "jump into a choice's branch and come back", which is T4's whole requirement. A stack of frames can, and it costs one array. Entering a sub-list pushes a frame; a frame whose cursor reaches the end pops. The run ends when the stack empties.

**Exactly one step is live at a time**, across the whole stack — so `pending` sits on the run, not on the frame. That is also what makes "two lists do not interleave" a property of the data rather than a rule systems have to remember.

**A step reports one of three outcomes:**

| Outcome | Meaning | Sequencer does |
|---|---|---|
| `done` | the step finished within the tick | advance `cursor`, keep going this tick |
| `waiting` | the step set `pending` | stop this run until `pending` clears |
| `enter` | the step supplies a sub-list | push a frame, keep going this tick |

There is no `leave` outcome: leaving is what a cursor past the end of a frame means. Five of today's six action types return `done` unchanged; `wait` becomes the first real `waiting`, and T3's `show-text` becomes the second.

Steps keep their stable `id` from `ActionData`, so `{ frames, pending }` is enough to say where a run stands in a log or an inspector row.

## Blocks: steps that hold lists

`ask` was the first action holding lists of its own. `if`, `repeat` and `stop` are the rest of that vocabulary, and each rides machinery the sequencer already had rather than adding any:

| Block | Data | Outcome |
|---|---|---|
| `if` | `{ condition, then, otherwise? }` | `enter` with the branch the condition picks; `done` when that branch is empty |
| `repeat` | `{ times, actions }` | `enter` with `repeatLeft: times - 1`; `done` for 0 turns or an empty body |
| `stop` | `{}` | `end` — the same outcome `teleport` uses, so the whole run goes, not just the block |

`end-game { text? }` ends the run of the list with the same `end` outcome, and the game with it: [the end of a story](runtime-modes.md#the-end-of-a-story).

**What stands behind the end of a run never happens, and the editor says so.** `endsRun` (`types/data/action-ends.ts`) is the lists' side of the `end` outcome: `stop` and `end-game` always, `teleport` once it has a map; an `if` whose two branches both end, a `repeat` of at least one turn, an `ask` whose every answer ends, and a call of a routine that does. Only what is certain counts: an `if` without an "otherwise" does not, nor a routine the sequencer may refuse (one that can ask, one that comes back to itself). The steps behind it read "This never happens" and carry the "Skipped by the game" sign, the card of the step that ends the list says to move it to the bottom, and the Checkup names the first list like that (`never-happens.ts` in the maker). "Stop here" says it itself and is no finding: putting it in front of steps is a way to keep them for later.

**An "if" whose turn never comes is a finding as well** (`neverTheirTurn` in the same file): one further up asks for the same or for less, and is asked at once before it, in the "if not" of the other or behind one that ends the run. As soon as a step stands between them the world may be another one, and nothing is said.

**An action this build does not know** is kept and named in a warning, as an unknown `on` of a trigger is. `isActionData` takes any type that is not in `ACTION_TYPES`, so a thing, a routine, an item and a map with one open, are written and go on to other peers unchanged; a run passes over it, and the editor shows its row as "From a newer version". Refusing it would leave two people in one session with different games and no word about it, and holding it back from the file would lose the step for everybody. The Checkup counts it as no end: a game with such a step and without `end-game` has none yet (`endUnread`). An action of a *known* type with wrong fields, and one without an `id`, are still refused: a peer's thing with one is held back from the file, and only it (see [An entry the file does not take](editor-architecture.md#an-entry-the-file-does-not-take)).

**A loop is one frame, not one frame per turn.** The only tick-loop change is where a frame's cursor reaches the end: a frame with `repeatLeft > 0` resets `cursor` to 0 and decrements instead of popping. Stack depth is therefore the authored nesting depth however many turns are left, and a 99-turn loop costs exactly what a one-turn loop costs.

**An `if` asks about the group.** It reads `runConditionState(record, placementId)`: the world's flags as that placement sees them, plus what all who play have together; coins alone it looks for in the purse of its starter, who pays them. A state's `when` reads the same, so no list says that something is missing which has just opened the door beside it. Whom each step and each condition means is one table: [whom it means](game-systems.md#whom-a-step-or-a-condition-means).

**Three caps, in `ActionData.ts` beside `ASK_MAX_OPTIONS`:** `BLOCK_MAX_DEPTH` (8) is refused by the validator at load; `REPEAT_MAX_TIMES` (99) likewise, with a runtime clamp as the fence against a list another build wrote; `MAX_STEPS_PER_RUN` (20 000) ends a run that spends it and logs once with the entity's placement id. The last is distinct from `MAX_STEPS_PER_TICK` (256), which only decides when a run yields to the next frame — a long loop finishes across ticks, a runaway one does not freeze a tick.

### A question in an answer

An answer's list runs when its question is gone: `AskSystem` takes the rows away before it says `ASK_ANSWERED`, the text box goes with that event, and the first step of the answer comes with the next update. So an `ask` in there is a question like any other, at every level a list may have. What it takes and gives back:

- **One press, one answer.** Whatever is held as a question opens (confirm, cancel, a direction) has to be let go before it does anything there (`newAskData`), and a tap answers only the question it was made on. The tap that finishes the prompt picks nothing either: the answers were not there when it was made, whatever comes up under the finger.
- **The hero stays put** from the first box to the last: it is one run, with one control lock, and nobody hurts them in that time.
- **Cancel is the cancel of the inner question.** It picks that one's own answer, and what follows in the outer answer goes on.
- **Each answer is remembered by itself** from the moment it is given ([`answered`](game-systems.md#a-condition-about-an-answer)). An inner question nobody came to keeps what it was answered before.
- **Nobody can save in the middle,** as in any scene, so a file never has half a talk.
- **Whoever asks may go away in it.** The list is told to its end. A door, Restart and the end of the run end all of it at once. Somebody alone who [stops to build](runtime-modes.md#building-alone-in-the-same-world) ends it as a skip does, or finds it waiting.

### Blocks in the editor

An `if` row is titled with its condition ("If “Gate open” is yes") and holds the same condition rows as a state's "When" (`ConditionRows`), then one row per branch with its action count. A `repeat` row holds the number of times and the count of its body; a `stop` row says that nothing after it happens. Editing the condition or the number rewrites that field alone, so both branches and the loop body survive.

**Every body is a page, never an inline list.** The count rows ("Then · 2 actions", "Each time", "Otherwise") are the one way into a body: one tap opens it as a page, one back gesture leaves it. An `ask` works the same way — the question, each answer's text, the cancel choice and adding, moving or removing an answer stay on the ask row, and each answer's "Then" row opens that answer's list. An `if` has no "otherwise" until asked for: its card shows "Otherwise…", which adds the empty branch and opens it at once. The behaviour is the same at 360 px and at 1280 px: one interaction to design, test and explain.

**Where the pages live.** The editor of a component's own list owns an `ActionPagesDialog` — an `Adw.Dialog` holding an `Adw.NavigationView`. The first body tapped becomes its first page, a body opened from a page is pushed on top, and back (the header's button, the swipe, `Esc`) pops one level; on the first page it closes the dialog. `Esc` is the navigation view's own, so it needs the focus inside the shown page: a page takes it when shown, and a pop hands it back to the row that opened the page. libadwaita presents that dialog as a full-width bottom sheet on a phone and as a floating dialog on a desktop, so the same pages appear in every host without any host knowing about them: the map's *Selected* page (in the right inspector on wide, in the bottom sheet on phone), Library › Things, Library › Characters and an item's dialog. Each page (`ActionListPage`) holds one more `EventActionListEditor` over one sub-list, or the steps of a walk (see [Move route](#move-route)). Two alternatives were weighed and rejected:

- *A navigation view in every host, which the editor finds on its ancestors.* There are four hosts, and none has one: the *Selected* page moves between the right inspector and the bottom sheet's scroller (a navigation view inside a scroller scrolls its own header away, and the sheet's detents follow its content), the Library detail already sits in the content page of an `Adw.NavigationSplitView` (a nested view doubles the header), and the item dialog would need a third. Each would also have to teach the back order a new `pop-page`. Four integrations of one feature are four places for it to drift.
- *Drilling down inside the group itself*, swapping the list's rows for a body's with a "back" row. No real page, no back gesture, and the other components of the thing stay on screen around a list that changed meaning.

**A page says where it is.** Its title is the body's short name, or for an answer the answer's label ("Answer 1" while that is empty). Under the header a trail names every level from the thing (on a routine’s page, from the routine’s name): *Sign › If “Gate open” is yes › Then*. `action-crumbs.model.ts` builds both from the page's action-id path and the live list each time the session redraws, so there is no stored copy to fall behind when a condition, a label, a flag or the thing's name changes. At 360 px the trail wraps and never scrolls. Past about two lines (`TRAIL_BUDGET`) the outer levels become one "…", whole levels at a time and the farthest first; the thing's name, the block around the page and the page itself always stay, because they answer "where am I" and Back walks the rest. The unshortened trail is the tooltip and the accessible label. From the second page on the trail is one button, for a segment is narrower than a 48 px target: it opens a list of every level (`presentWayBackDialog`), numbered, with "This is list 3. They go down to number 8." above it, and a tap on a row goes back there. On the first page Back is the whole way.

**An empty list says what it is for.** One sentence per kind of body (then, otherwise, each time, answer, an item's use, the component's own list) and under it a full-width "Add action" row that opens the same chooser as the header's "+".

**A page edits the one value.** Every editor of a component shares one `ActionListSession` (`action-list-path.model.ts`, GTK-free). A page addresses its list by a `path` — the chain of `{ action, body }` steps from the component's own list, ids rather than indices, so a reorder or a peer's edit cannot point it at the wrong list — and edits that array in place inside the session's value. The host still hears exactly one `data-changed` per edit, carrying the whole `{ type: 'actions', actions }` component from the editor it created. Multiplayer is therefore unchanged: an action list is one last-writer-wins value, and two peers editing different blocks of it overwrite each other as they did before pages existed (`action-list-path.model.spec.ts` pins this). A value arriving from the host that is not the echo of the session's own edit redraws every open page, and a page whose path no longer resolves — its block removed here or by a peer — is closed together with everything above it. Because the dialog belongs to the editor, `EntityComponentsEditor.setEntity` refills its editors in place when a host re-sends the same entity with the same components (the Library does so after every stored edit); otherwise the pages would close under the person's finger.

**What a list may hold is decided by its place.** `resolveList` returns, with the list, its `ListPlace`: the depth (the component's own list is 0) and nothing else. A question may stand in any list, also in an answer and in what using an item does ([A question in an answer](#a-question-in-an-answer)); only a block (`if`, `repeat`, `ask`) has no room at `BLOCK_MAX_DEPTH` (`isTooDeep(type, place)`). There the page says so above its cards, and the "Add action" chooser in one dimmed row (`deepestNote`), with the way on: a scene has eight levels of its own.

**A question says what its answers ask, without being opened.** `question-outline.model.ts` gives one line for each answer that asks another question ("After “Yes”: Can you swim?"): below the title of a closed `ask` card, and at the top of a thing in "What it says", where a talk that asks has the row "Then it asks: …" with its answers. That row opens the list the question stands in. The row behind an answer or a branch names the question in there. Each goes one question further and no more: the pages show the rest.

**Adding is a chooser dialog in four sections, with a search field.** The "+" in a list's header and the row "Add action" below its last step present `presentAddActionDialog` (`add-action-dialog.ts`): one heading per section, one row per type with its icon, the row is the choice. `ACTION_SECTIONS` (`event-action-model.ts`) is a `Record<ActionData['type'], ActionSection>`, so a new action type does not compile until it is placed: *Often used* (`show-text`, `ask`, `set-flag`, `give-item`, `take-item`, `teleport`, `play-sfx`; what is here stands nowhere else), *Decide* (`if`, `repeat`, `stop`, `call-routine`), *Make it happen* (`wait`, `camera-look-at`, `move-route`, `go-away`, friends, `end-game`), *Change the game* (counters, gold, `heal`, gear, `open-bag`, `save-game`). The order inside a section is the order of `ACTION_TYPES`, so there is no second list of types; `actionMenuSections(place)` groups what `pickableActionTypes(place)` allows and drops a section the place leaves empty. The dimmed "missing" rows are the last group. It is a dialog and not a popover menu because this many 48 px entries do not fit a 360×720 window: a menu is cut at the screen edge with no sign that more follows, and one submenu per section costs two taps per action. The dialog scrolls. The field above it (`searchable-choices.ts`, the same in every picker of twelve or more) finds a type by its name and by `actionSearchWords`, translated words such as "door" for a teleport that are never shown; Enter takes the first hit. For a word that no action fits but a page of the game is called by ("Tasks"), it says where that page is. The focus starts in the field, or on the list for a finger, where a focused field would raise the keyboard over it. The dialog shares its shell (`choice-dialog.ts`) with the components editor's "Add an ability". The chooser belongs to the list's editor: the path is resolved again when a row is tapped, so a refill in between does not misplace the action, and a chooser whose editor or page goes away closes with it.

**What a question asks for is handed over by one switch.** An `if` about one item, not a key, has "Hand it over": it puts an ordinary `take-item` first in "Then" and takes it out again (`hand-over.model.ts`), and it goes along when the question asks for another item or number. A task that waited for the item stays done (`doneTasks`).

**Once is enough, or every time.** Somebody who was given an item does not ask for it again: a new "Hand it over" puts `once` on the `take-item`, and an `if` that asks for an item is answered from then on when its own `take-item` ran (`handedOverFor`). So the thanks stay, and the item is taken once. There is no new field and no flag: what the game remembers is the mark `once` always leaves (`doneOnce`), by the thing on the map and the id of the step. It goes with the step, a copy of the thing has its own, an Undo and a friend's edit carry it, and an app from before runs the same data as it always did. A question that asks for another item gets a step with a new id, so a save does not take the first gift for the second.

- **"Wants it every time"** is the other choice, for a shopkeeper. The next time "Otherwise" happens. A game from before has it on, and is left that way.
- **The reward goes along** (`isReward`: items, gold, counters): once for what is given once, every time for what is given every time. Else the thanks that stay would hand it out at every visit. That goes for what stands in "Then" when the choice is made and for a new step there. The card of each still has its own "Only the first time".
- A list no thing owns (an item's use) cannot remember, so it takes the item every time, and offers no choice.

**A condition may be saved unfinished.** A new `if` has no flag picked, and the project has to open again in that state. `isActionData` therefore accepts `isDraftCondition` (a complete condition, or one with empty flag / item ids); `evaluateCondition` still answers `false` for it, so such an `if` runs its `otherwise` branch.

## Routines: a list called by name

`call-routine` (`{ routineId }`) enters the list of a project routine (`GameProjectData.routines`) as a frame of kind `routine` and the run carries on after the call when that list is done. The list runs exactly as if it stood at the place of the call: the same player's bag and gold, the same thing for a `scope: 'thing'` flag, the same control lock.

**`stop` inside a routine ends the whole run,** not only the routine. It is the rule `stop` has inside every block, and moving a few actions out into a routine must not change what they do. A routine that should only skip its own rest puts that rest in an `if`.

**A routine never runs inside itself.** A call of a routine that is already on the run's stack is refused, whether it calls itself or comes back through others, and also from inside a block. It is the third fence against a run without an end: `BLOCK_MAX_DEPTH` bounds how deep one list nests, this rule bounds the stack (each routine is on it at most once), and `MAX_STEPS_PER_RUN` ends what is merely long, such as routines that call each other in loops without a ring. Calling the same routine twice in a row, or in a `repeat`, is no recursion.

**A routine may ask wherever it is called,** in an answer as well: the inn that takes the gold and then offers the room does both. So does what using an item does.

**A refused call is a step that is done.** The run goes on after it, and the reason is logged once per run and routine. The same holds for an unknown or removed routine and for `''`, a call nobody picked a routine for yet: `isActionData` accepts both, so neither makes a project unopenable.

**A run reads the routines it started with.** `EventActionSystem` gets the project's routines through a function (`GameSystemRuntimeContext.routines`) and copies the list once, when a run starts. An edit replaces a routine's definition and never changes it in place, so a run in progress finishes on the old lists, also for a routine it has not entered yet, and the next run reads the new ones without a reload. The same holds when a peer edits or removes a routine.

**Who calls a routine** is `findRoutineUsages(project, maps)` (`format/routine-usages.ts`): every call with its owner, map, placement, state index, the path of blocks down to it and the action's id. `ProjectStore.removeRoutine` refuses while that list is not empty.

### In the editor

**Game > Scenes** lists the project's routines with "Used in n places" (`buildRoutineRows`, `game-routines.model.ts`). "New scene…" asks for a name only and opens the routine; a name already taken opens that routine instead of making a second one. A routine's page holds its name, a note only the author sees, its actions, its "Used in" rows (each opens the thing, item or routine) and its removal, refused with the list of places while anything calls it. The page has no Save button: each edit is one `upsertRoutine`, so a peer sees it at once, and `routines-changed` refreshes the open page without closing it or moving the focus. The actions are the same `EventActionListEditor` an item's form hosts (`actionListField`).

**The card** of a `call-routine` ("Decide" in the chooser) is a picker row (`routine-picker-row.ts`): the routine's name, "⋯" to clear it, and on a tap the project's routines plus "New scene…". Nothing is typed as an id. The refusal of a run is shown before it happens (`runsItself`, `routine-picker.model.ts`): a routine whose calls come back to the one being edited (`routinesRunBy`) is dimmed, with the reason. A call that already breaks a rule (an edit elsewhere can cause that) says so on its card. Editing is never blocked.

**From the card to the routine and back.** "Change what it does" under the picker opens the routine's page over whatever is shown (`win.visit-routine` → `GameView.visitRoutine`), and closing it leads back to that row. A routine made with "New scene…" opens at once, for it is still empty; one nothing happens in says so on the row. Pages stack, each routine once: visiting one that is open already closes what lies above it. Over another dialog (an item's form) the page has no ways out, neither its "Used in" rows nor pointing at the map, because they would have to close that dialog with all it holds. A list has no such row for the routine it belongs to.

## Camera look

`camera-look-at` points the play camera at something and then waits:

```ts
{ id, type: 'camera-look-at', target: 'placement' | 'tile' | 'player',
  targetPlacementId?, tileX?, tileY?,
  easeMs?,  // travel, absent = 400, 0 to 2000
  holdMs? } // standing, absent = 600, 0 to 10000
```

The step sets `CameraFocusComponent` on the session singleton and parks on the `timer` that `wait` uses, for `easeMs + holdMs`. There is no new token and no new waiting kind; with both at 0 the step is `done` at once.

- **The camera stays** where it was sent after the wait, through the following steps, until the next look or the end of the run. However the run ends, the camera comes back with the controls (see below).
- **`player` eases back.** It is a focus without a tile: the camera travels to wherever the hero is by then and follows from there. Removing the focus instead would jump across the map. A list that just ends while the camera is away does jump, as a `stop` or a defeat does.
- **`placement` means where the thing stands when the step starts,** not where it was placed: a person may have walked. The camera does not track them afterwards. The id is looked up on the map the run is on, so a routine or a library list run elsewhere finds nothing there.
- **A target that is not there is skipped** without waiting and logged once per run and reason: nothing picked, a thing that is not on the map (removed, picked up, defeated), a tile outside the map. `isActionData` accepts the unpicked forms, so a draft never makes a project unopenable. A time outside its bounds is refused at load, like a `repeat` count.
- **A thing hidden by its state can still be looked at;** it stands where it stands.
- **Reduced motion** (`Engine.setReducedMotion`, which the GTK host sets from the desktop's animation setting) turns the travel into a jump. The wait stays `easeMs + holdMs`.
- **Several players:** each peer derives the run and moves its own camera, and `player` means the hero that screen follows. Nothing goes on the wire.

Nothing else refers to a look's target: placement ids survive a map copy, and a removed or renamed thing needs no rewrite because an unknown id is skipped.

**The card** ("Look at something" under "Make it happen" in the chooser) asks in this order:

- **Target:** a thing, a place on the map, or back to the player. Changing it drops the fields only the old target used (`setLookTarget`).
- **A thing** is picked by name (`thing-picker-row.ts`, meant for any action that names one). One row per id: the things of the list's own map first, then map by map, each with its map; two of one name on one map also show their place. A map's own list is the only one with a known map (`ComponentRefOptions.currentMap`). A picked thing that is gone, or that is only on another map than the known one, says so on the card and its row.
- **A place** is two spin rows, bounded by the map when it is known. A value outside is shown as it is, with a note.
- **How fast** (Jump, Quick, Gentle = 0, 250, 700 ms) and **how long it waits there** (0, 600, 2000, 4000 ms). Milliseconds never appear. A file's other value, the absent 400 ms speed included, is listed as one more entry, so opening a card rewrites nothing. A new look is written as Gentle.

**Names stay current.** The engine reports `PLACEMENTS_CHANGED` on every path that places, changes or removes a thing (local, undo, redo, a peer's). The map inspector then reads the open map's things from the engine, whose copy of the map is the current one.

## Move route

`move-route` makes somebody walk:

```ts
{ id, type: 'move-route', target: 'this' | 'player' | 'placement',
  targetPlacementId?,
  steps: MoveStep[],   // walk 1 to 20 tiles, face, pause (types/data/move-route.ts)
  wait?,               // absent = true: the list goes on when the walk is over
  throughWalls? }      // absent = false
```

The step hands the actor to `startMoveRoute`; how a route walks, what stops it and who yields to it is in [`game-systems.md`](game-systems.md#who-moves-an-actor).

- **Waiting** is the `ack` token `move-route:<routeId>`, released by `MOVE_ROUTE_FINISHED`. The token names the route and not the actor, because a replaced route and a route on the map being left end on the same event bus. The end never comes before `startMoveRoute` has returned, so the token is always set in time. `MoveRouteSystem` runs before the sequencer: the list goes on in the frame the walk ends. Any end releases it, whatever its `reason`; a blocked or cut walk does not stop the scene.
- **Without waiting** the step is `done` at once, so two people can walk together. Such a walk goes on after the last step, a `stop` or a defeat. Restart, the end of the run and leaving the map end it.
- **`this`** is the thing the run is attached to, the same one a `scope: 'thing'` flag is filed under. In a routine that is the thing that called it, in an item's use the thing whose list opened the bag. A sign cannot walk, so there the step is skipped.
- **`player`** is the hero of the player whose trigger started the run (`run.playerId`), never everyone. A second hero needs a second list. The others [make room](game-systems.md#who-moves-an-actor) for whoever is led.
- **`placement`** is looked up on the map the run is on, like a camera look.
- **The later walk wins.** An actor has one route. A second one, from the same list or from anywhere else, replaces the first after the tile the actor is on its way to, and a run that waited for the first goes on. So two walks of one person in a row need `wait`, or only the second is seen.
- **Skipped without waiting** and logged once per run and reason: nothing picked, no steps, a thing that is not on the map, one that cannot walk (no `movement`, or speed 0), a player without a hero here, a route that did not start. The drafts among these load, so they never make a project unopenable. A bad step is refused at load.
- **The hero under the lock.** The lock silences the controls, not the walk, and it is still there when the walk is over. A hero whose route nobody waits for cannot be steered either until it ends. Pickups on the way work as always. What has a list, and a door, waits until this run is over and goes off only for whoever [stands there then](#steps-while-a-list-runs).
- **Several players:** see [What each peer runs](#what-each-peer-runs).

**The card** ("Make someone walk" under "Make it happen" in the chooser) asks in this order:

- **Who walks:** this thing, the player, or another thing picked with `thing-picker-row.ts`. In a routine and in an item's use the row says whom "this thing" means there. Changing the walker drops the picked thing (`setMoveTarget`). A new walk starts with "this thing" where the editor knows that thing can walk, else with "another thing", nothing picked.
- **The way:** a row that says it in words, arrow and word per entry ("↑ 2 up, ← 1 left, wait", at most `WAY_SHOWN` entries and then how many more). It leads to the map, where the way is [drawn](#drawing-the-way).
- **Step by step:** the same steps as their own page, for turns and waits too. A host that cannot show a map (`askOnMap` missing) has this page only, under the name "The way".
- **Wait until the walk is over** (on when absent) and **Walk through walls** (off when absent). A field stays absent until its switch is flipped.

The row is titled by the walker alone ("Chest guard walks") with the way as its subtitle: a walk of five tiles is one entry, so a count of entries would mislead.

**The steps page** (`move-step-list.ts`) is a page of the same dialog as the block bodies, with the same session, trail, `Esc` and pruning; its path ends in `{ action, body: 'steps' }` (`resolveSteps`, `ActionListSession.isLive`). It is not an action list, so its content is its own widget. Each step is one row that reads as a sentence; it expands to its direction, tiles or how long, and its "⋯" moves, copies and removes it (the menu and the drag of the action rows, `list-row-edits.ts`). The add buttons sit in the page's bottom bar, where they stay under the thumb as the list grows: walk and turn in each of four directions, and wait. One more walk in the direction of the last one lengthens it (`addMoveStep`), so five taps read as one walk of five. A pause is "A moment", "A while" or "A long time" (600, 2000, 4000 ms); a file's other value is one more entry and is kept.

**What the game would skip is said on the card and on its header** (`moveProblems`): a removed thing, a thing on another map, a walker that cannot walk, no steps. "Cannot walk" is read from `definitionCanWalk`: `movement` with a speed above 0 in the definition or any of its states. About "this thing" the editor only speaks where it has that thing, so not in a routine or an item's use.

<a id="drawing-the-way"></a>**Drawing the way.** Each tap goes on to that tile: `withWayTo` finds the shortest way round what is in the way and adds it to the steps, so the data stays the relative steps it was. The drawing is a draft on the open map (`PendingWayComponent`, `services/way-drawing.ts`), not an edit per tap: the list may be on no map at all, and the whole drawing is one undo step. Done and `Esc` store it. Undo takes the last piece back, and after the taps of this drawing the walks that were there before, so a way can be drawn anew. A tile nobody gets to, or one the walk would not reach before `MOVE_ROUTE_MAX_MS`, adds nothing, and the bar says why.

**Where a drawn walk starts** is where the walker is placed, moved on by its earlier walks in the list. Where nothing on the map says who walks (the player, "this thing" in a routine or an item, a kind of thing that stands there more than once), the first tap says it. That start is not stored.

**The way on the map.** While a walk's card is expanded on the *Selected* page, or its steps page is open, the way is drawn from the walker's tile and follows every edit. `RouteOverlaySystem` draws it in place of the selected thing's [round](game-systems.md#a-round); the widgets say which walk is open (`walk-preview.model.ts`, the last opened or edited wins) and `Engine.previewWalk` puts it on the session singleton, so it is never saved, sent or undone.

- `traceWalk` (`services/move-route-path.ts`) follows the rules of `MoveRouteSystem`, `isRouteTileOpen` included: a blocked step is cut there (a cross bar) and the way goes on; an arrow head marks the end.
- A walk starts where the same walker's earlier walks end: those before it in its own list and around the blocks it sits in, and in an earlier `repeat` as often as that goes round. Walks inside an earlier `if` or `ask` may never happen and are not counted (`walkLineage`).
- Drawn for `this` and for a `placement` on the open map. Not for `player`, because where the hero stands when the list runs is not known, and not in a routine or an item's use, which have no map.
- Solid things that stand still cut the way like walls, each in the state it has at that step: a gate that the list has opened by then (`set-flag` before the walk, `WalkPreview.flags`) lets the walker through, as in the run. What an `if` or an answer sets is not counted. People who move are not guessed at.

## A friend

```ts
{ id, type: 'friend-join', target: 'this' | 'placement', targetPlacementId?, helps?: boolean }
{ id, type: 'friend-leave', target?: 'this' | 'person', entityId? }
```

`friend-join` ("Comes along") asks whoever has the list, or a thing picked on the map the run is on, to come along with the player who started the run. It comes behind those who do already; with three of them the game says that somebody has to go home first, and the list goes on (nothing is said while a scene is skipped). `helps` says whether they [help in a fight](game-systems.md#a-friend-who-helps): on in a new step, absent = no. `friend-leave` ("A friend goes home") says goodbye: to everybody without a `target`, to whoever has the list, or to a chosen person. A person is named by definition id, as in a condition, because they may live on another map. A new one is a goodbye of its own in the list of somebody who walks, and for everybody elsewhere. An app from before there were several reads each of them as "everybody". The sequencer only says so (`FRIEND_JOIN_REQUESTED`, `FRIEND_LEAVE_REQUESTED`) and goes on in the same tick; what a friend does is in [`game-systems.md`](game-systems.md#a-friend-who-comes-along). Without the `companion` system nobody hears it.

`this` and `placement` mean what they mean in a [move route](#move-route), and a new action picks its first target by the same rule. Nothing picked, a thing that is not on the map and the hero are skipped and logged; a thing that cannot walk does not come. The card warns first (`walkerProblem`), and while friends are switched off it says that, with a button to turn them on.

What the player last answered to an `ask` can be asked for later: [`answered`](game-systems.md#a-condition-about-an-answer).

Whether somebody comes along can be asked wherever a condition is chosen: [`comes-along`](game-systems.md#conditions-about-people).

## Somebody goes away

```ts
{ id, type: 'go-away', target: 'this' | 'placement', targetPlacementId? }
```

`go-away` ("Somebody goes away") takes somebody off the map for the rest of the playthrough: whoever has the list, or a thing picked on the map the run is on. Any thing will do, not only a person. It is remembered like a taken pickup, in [`world.removedThings`](save-record.md); what "not there" means is in [`object-system.md`](object-system.md#somebody-who-is-not-there).

- **The list goes on without its body.** Who says goodbye is mostly who goes, and what follows still has to happen. The run moves to an entity of its own, as [a list on a defeat](#lists-on-a-defeat) has from the start (`leaveBody`). "This thing" is nobody after that: a walk of theirs is skipped and logged.
- **Who is away already can go for good.** Somebody defeated or "only there when …" is not on the map now, and never comes again.
- **Skipped and logged:** nobody picked, a thing that is not on this map, and the hero.
- **It is no goodbye of a friend.** Somebody who comes along can be sent away for good with it too; `friend-leave` sends them back to their place. The two names say which is which.

## Something over a head

```ts
{ id, type: 'show-sign', target: 'this' | 'player' | 'placement', targetPlacementId?,
  sign: 'heart' | 'note' | 'exclamation' | 'question' | 'bubble' | 'own', spriteSetId?, spriteId? }
```

`show-sign` ("Show something over a head") has a small picture over somebody for a little more than a second: a sound one sees. The list goes on in the same tick, and nothing of it is kept, so whoever loads a game or joins later has missed it. Five signs come with every game (`services/head-signs.ts`, rows of letters); `own` is a picture of the game, chosen where every picture is chosen, so somebody can draw one there.

- **The sequencer only says so** (`SIGN_REQUESTED`, with the [name of the body](object-system.md)), and `HeadSignSystem` shows it. A guest hears the same event over the line.
- **Over the head, and under the feet where the picture ends above.** It is as fine as the map, never larger than two tiles, and drawn on the screen, so the night does not darken it. The drops of the players make way ([who is who](runtime-modes.md#several-players-at-one-device)). A second one over the same head takes the place of the first.
- **With less motion** it is there at once and gone at once; without, it comes up three pixels and fades.
- **Skipped and logged:** nobody and nothing picked, a thing that is not on this map, a sign of a newer version. In a skipped scene it is left out.
- **The sheet of its picture is in use there**, also in a scene of the project: it cannot be deleted (`sheetUsers`), and whoever drew it is in the credits (`shownCredits`).

## A trace

```ts
{ id, type: 'leave-trace', spriteSetId?, spriteId?, tiles: number }
```

`leave-trace` ("Leave a trace") puts a picture on the shoes of whoever set the list off: it lies on each of the next `tiles` they walk off (1 to 20), also behind a door. Flour in the bakery, mud, wet feet. The list goes on in the same tick.

- **It is a mood, not a deed, so no save has it.** What lies on the floors and what is on whose shoes is in the run (`RunRecord.traces`, `services/traces.ts`), beside the number of those who play. It stays through doors. After a load, in a new game and when the run ends, the floors are clean. No condition can ask for it, and `RunRecord.revision` does not move.
- **One picture on a tile, the last one, and 40 at most on all maps together.** Then the oldest goes.
- **It points the way they went** (`Trace.towards`): the step from one tile to the next, not where they look, for whoever is pushed goes backwards. The picture is drawn as if they went up, and every picture is turned: it lies flat and is seen from above, so a puddle has no wrong way round.
- **The first one is on the tile after the one with the list.** `LeaveTraceSystem` hears a step before `TriggerSystem` does, so whoever walks off the flour does not cover it. Another trace takes the place of the one before on the same shoes.
- **The sequencer only says so** (`TRACE_REQUESTED`), `LeaveTraceSystem` lays the pictures where the game is led, and `TraceSystem` shows those of its map, on the ground and under everybody, on every device. A guest gets the list of the map with the state, so whoever joins late sees what lies there ([what crosses](collaboration-and-multiplayer.md#what-crosses)).
- **Skipped and logged:** no picture picked, or for no tile. A skipped scene leaves it all the same.
- **The sheet of its picture is in use there**, as with a sign.

## Other music and another mood

```ts
{ id, type: 'change-music', to: 'sound' | 'silence' | 'map', soundId? }
{ id, type: 'change-mood', mood: MapMood | 'map' }
```

Both change the map the run is on, not the place the hero stands in, and it stays so for this playthrough until another such step: through doors, and in the save ([`world.mapMusic`, `world.mapMood`](save-record.md)). `'map'` gives the map back what the editor chose for it. An area with music or a mood of its own keeps it, so a step only changes what the map itself says ([the music](runtime-modes.md#the-music-of-a-run) and [the mood of a run](runtime-modes.md#the-mood-of-a-run)).

- **The sequencer only says so** (`MUSIC_CHANGE_REQUESTED`, `MOOD_CHANGE_REQUESTED`) and goes on in the same tick. `HeldMusicSystem` and `HeldMoodSystem` write it down, `AudioSystem` and `MoodSystem` act on it, so a game without sound or moods does neither. The card says that, with a button to turn it on, and adding the step turns it on by itself.
- **Skipped and logged:** no sound picked, and a mood of a newer version. A sound the bank does not have changes nothing.
- **The sound is used there** (`findSoundUsages`), so it stays in the game folder and cannot be deleted from the bank.
- **Older apps** keep the steps in the file and pass them over. They count the sound as not used, so somebody could delete it there; that is why a session with such an app is refused (`PROJECT_SNAPSHOT_VERSION` 7).

**A lock says what it wants.** The words of a new lock are "It is locked." (`LOCKED_WORDS`). Where the `otherwise` of an `if` says exactly that, in whichever language, the game adds what the question misses at that moment (`lockWords`, `services/lock-words.ts`): the item by its name, in every language of the project (`inEveryLanguage`), or that something else opens it when only a flag is missing. It is found out when it is said and never stored, so another name or another key is right at once, also in an old game. Any other words were written by somebody and are said as they are; the editor says below the bare ones that the game adds something.

## Skip

**A skip may change when things happen, never what the game state is afterwards.** `SKIP_REQUESTED` on the engine's event bus asks for it. `EventActionSystem` answers for the blocking run; a run that does not block cannot be skipped. On a map nobody is on for the moment `SCENE_END_REQUESTED` does the same and answers the questions as well ([saving from several maps](save-record.md#saving-from-several-maps)). The player asks with [the Skip control](#the-skip-control).

What a skip does to an action is one table, `SKIP_POLICIES` (`services/skip-policy.ts`). It covers every member of the `ActionData` union, also those the chooser does not offer, and a missing entry does not compile. A new `perceptual` action also has to say in `EventActionSystem.passOver` what is left out.

| Action | Policy | While a skip is on |
|---|---|---|
| `show-text` | `perceptual` | no box opens; it lasts until nobody is on a move route |
| `wait` | `perceptual` | passed over |
| `camera-look-at` | `perceptual` | travel and standing time are passed over; the camera goes there only if the skip stops |
| `move-route` | `perceptual` | walked tile by tile without being drawn |
| `play-sfx` | `perceptual` | not played |
| `show-sign` | `perceptual` | not shown |
| `ask`, `open-bag` | `stops-skip` | shown as always; the skip is over and the rest of the list is played |
| `if`, `repeat`, `stop`, `call-routine` | `state` | run as always |
| `teleport`, `set-flag`, `change-counter`, `give-item`, `take-item`, `change-gold`, `heal`, `equip`, `unequip`, `save-game`, `end-game`, `go-away`, `change-music`, `change-mood`, `leave-trace` | `state` | run as always |

**What is going on ends too.** The open text box closes when the request comes. What the run waits for is passed over in the next update.

**A look that is passed over is not shown.** A skip can take several frames, and moving the camera would flash each place on the way. The run remembers the last look instead (`ActionRunComponent.unseenLook`). When a question stops the skip, the camera jumps there; when the scene ends, nobody needs it any more.

**A skipped walk is the played walk without the picture.** While somebody is on a route, the sequencer emits `FRAME_SKIPPED` for each frame (1/60 s) it passes over, many within one real frame. `MoveRouteSystem` takes its ordinary step, `StateSystem` opens the gate a flag just opened, `PlayerSystem` reports each tile the hero enters. There is no second walker, so walls, people in the way, `throughWalls`, the time limit and the one `MOVE_ROUTE_FINISHED` per route are the same. It follows that:

- **Pickups on the way** go off. A door, and a walk-on trigger with a list, [wait](#steps-while-a-list-runs), exactly as in a played scene.
- **A skip is for one scene.** The list of a plate the hero was led onto begins after it, is told whole, and the controls stay taken until its end. Whoever wants to skip that one too asks again.
- **After a trigger the rest waits for the next real frame,** because a picked-up thing only leaves the world at the end of one. A walk over three pickups takes four frames.
- **A walk nobody waits for** gets the same time as everybody else and then goes on at its normal pace to the same tile. The skip does not land it.
- **Two walks of one person:** the second takes over at the tile it would have in the played scene, because the time between them has passed.

**A text counts as read by a patient reader:** its time is over when nobody is on a route any more. With nobody walking that is at once. It matters only where a walk without `wait` goes on during a text and something after the text depends on it. There the played scene itself depends on how fast the player reads, and a skip gives the result of the player who lets the walk finish.

**A door is never in the middle of a skip,** because it waits for the end of the scene. A `teleport` *step* ends the run.

**What a skip does not do:** the rest of the world gets none of the skipped time. People on patrol, hostiles and timers stand where the skip found them and are in the way there. In a played scene they would have moved, and a hostile could have hurt the hero.

**The limits stay.** `MAX_STEPS_PER_TICK` and `MAX_STEPS_PER_RUN` count the same steps as in a played run, and a tick passes over at most `MAX_SKIPPED_FRAMES_PER_TICK` frames, enough for the longest route. A skip with more to do goes on in the next tick. With no skip and nobody walking no `FRAME_SKIPPED` is ever emitted.

**Sound:** the hero's footsteps are silent during a skip, all tiles at once would be one bang. The sound of a thing picked up on the way is heard, once.

**Several players:** anybody may skip and it counts for everybody, like closing a text box. Today no part of a run is on the wire, so a request reaches only the run of the peer it was made on. What a host has to do later is in [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md#skipping-a-scene).

`systems/skip-scene.spec.ts` holds the contract: it plays a list and skips the same list at several points and compares the save record, health, gear, positions, facing, solidity, teleports and route ends. It runs over every list in `games/`, over written scenes and over generated ones, and fails when an action type is in none of them.

The scenes in `games/` are also played whole on their real files (`utils/shipped-game.fixture.ts`: `open` for one map, `playthrough` for a game with its doors, a save and a load). `systems/harvest.spec.ts` does the tasks of `harvest` in two orders with a save in between, and skips its baking scene and its first look at the village at several points; `systems/harvest-forest.spec.ts` does its forest the same way, with a friend who comes along through every door, and skips the scene in which he leads the way; `systems/harvest-glasshouse.spec.ts` fights its guards with the real combat systems and walks every state its switches and gates can be in, to show that nobody is ever shut in; `systems/harvest-feast.spec.ts` fights its King in three parts, skips the opening of its feast at several points, and plays the whole game from the first word to the closing one with a save and a load on every map; `systems/shipped-scenes.spec.ts` has the first look at the village of `harvest` once more with Stop, Play and Restart, its stream (walking half as fast, heard from every cell of it) and the sign of `blank-starter`, which only has two lines: the first thing a new author opens must be the simplest one, words on its own page.

### The Skip control

A button in the game, drawn like the text box and right above its place (under it where the box hangs at the top): the word "Skip" and an icon, at least 48 CSS pixels on both sides. Its spot goes with the place of the talk (`TalkPlaceComponent`) and is the same whether a box is open or not, clears what the box clears (`UiInset`), and what is drawn is what can be hit. `SkipControlSystem` puts it up and takes it down; the picture is made once and again only when the surface changes.

**When it is there:** the run blocks, has been going on for 1.5 s (`SKIP_OFFER_DELAY_MS`), and a skip would still save time (`hasTimeAhead`): a text, a wait, a walk the list waits for or a camera look lies ahead, before a question, a bag, a teleport, a `stop` or an `end-game` would end the skip anyway. An `if` counts with either branch. The page of text on screen does not count, because one press closes it. So a sign with one short text never shows the control, however long it is read; a text with further pages does.

**When it is not there:** no run or one that does not block, an open question, and once a skip is on. It leaves with the request, so one press is one request. Each run has its own delay.

**Who can ask,** and only while the control is there, which it is where [it is up to somebody](runtime-modes.md#whose-turn-it-is) at this device how the scene goes on: a tap or click on it, `Escape` in an exported game, and a back gesture (`Escape` included) in the maker. A tap on the control does nothing else, in particular it does not turn the page. `Escape` has to be pressed anew: a key held since before the control came up does not count. Without Skip on screen the same key [pauses](runtime-modes.md#pause) an exported game. The gamepad's B does not skip, since it is the button people hurry a text along with. There is no long press: nothing would show it, and holding is already the joystick.

## The lock is a component on the session singleton

`ControlLockComponent` lives on the `session-state` singleton while a blocking run is active. `InputSystem` reads it in the same place it already asks `isPlayedHere` and publishes `NEUTRAL` instead of the merged intent. One reader, one hook point, no new path through the input merge.

The lock takes **intent**, not time. People, knockback, animation and the camera keep ticking at full rate — the hero simply stops steering. **Enemies are the exception:** a hero who cannot step away cannot be hurt either, so while a text, a question, a shop, a menu or a scene has the player (`isPlayerBusy`) a chaser stays where it is and nobody hits, until 1.5 seconds after it (`SAFE_AFTER_MS` in `HostileAiSystem`). That is why a non-blocking list (`blocking: false`) is a coherent idea rather than a contradiction: it runs its steps over several ticks while the player keeps fighting.

Why a separate component rather than deriving it from "a run exists": the derivation would have to scan every entity every tick to answer a question `InputSystem` asks every tick, and it would be wrong for non-blocking runs. The lock also outlives the run by one concern — it is what a future pause menu or a modal host dialog would take — and a component that something *else* can hold is not the same object as a run.

Both components are runtime-only and are never written to a map file. They are consequences of a trigger, not authored content.

## Re-triggering while a run is active

Two guards, both in the sequencer:

1. **The entity already has an `ActionRunComponent`** → the new `TRIGGER_FIRED` is dropped. No queue, no restart. A player mashing the action button at a sign re-reads it only after the previous read ends.
2. **Any blocking run exists in the scene** → no new run starts at all, from any entity.

The second guard is not redundant. The control lock stops walk-onto triggers, because it zeroes movement — but `action-button` triggers survive it, and `auto` triggers need no movement at all. Relying on the lock to prevent interleaving would be relying on a side effect of a different feature.

### Steps while a list runs

The lock takes the controls from everybody, but only from the next frame on: two who play still make two steps in one frame, a scene leads a hero onto things, and somebody who walks in it pushes a hero aside who has no free tile to make room on. `TriggerSystem` sees to it that no list is cut short by that, and no step is lost.

- **A press is not heard,** and what it was for is not used up, `once` or not.
- **A step onto or off a thing with a list waits** until the list is over (`utils/steps-in-waiting.ts`). It goes off then if the hero still stands there and does not [sit out](runtime-modes.md#a-hero-for-everybody), and a plate comes up if nobody is on it. One step for each hero and thing, and none for what a scene only led somebody over.
- **A door waits too,** also one without a list. It opens for whoever stepped into it, or was led there by a move route. It does not take along who was only pushed onto it (`PLAYER_TILE_CHANGED.isPushed`): a map that changes after a scene, and nobody knows why. They step onto it again.
- **What has no list goes off at once,** such as a pickup. So does a pickup with a list, when a scene leads somebody over it.
- **Several things on one tile** go off one after the other, each when the list of the one before is over.
- **The end of a list can be a door, the end of the game or a new one.** Then the steps that waited are forgotten and nothing is used up. Only a plate still comes up, or it would stay down for good.

**Once a door was taken nothing begins any more** on the map that is left (`DoorTakenComponent`, from `TELEPORT_REQUESTED` until the next map is there): no press, no step, no list of its own, nothing out of the bag. The map would take it away half done, after the gold and before the sword. Nothing hurts in that time either, a hero or an enemy. If the other map does not come, all goes on. On a map beside the screen a door takes one player, and all of this holds for that one only (`isLeaving`).

Spec: `engine/scene-to-its-end-in-a-run.spec.ts`.

Note that `TeleportSystem`, `ItemPickupSystem` and `FlagSystem` subscribe to `TRIGGER_FIRED` independently, so one trigger fans out past the action list. The guards govern the sequencer's runs only. `TeleportSystem` runs after the sequencer and waits for the firing thing's own list, so a `teleport` component beside an action list is the last thing that happens. **Unless the list was stopped:** a `stop`, or a trigger dropped because another scene is running, is `EngineEvent.LIST_HALTED`, and the door stays shut. That is how a locked door says "It is locked." and leaves the hero where they are; the next step onto it asks again.

A `teleport` **step** is terminal: it ends the run (and releases the lock) because the scene that owns both is about to be retired. A new one has no map yet (`targetMapId: ''`): a run passes over it like any step with something still to choose, `endsRun` does not count it, the card carries the "Skipped by the game" sign and the Checkup names its owner.

**A teleport step is pointed like a door.** Its card has a "Goes to" row that starts the maker's `ArrivalFlow`: choose the map, tap the tile, come back to the same open action. The list only knows its `ActionPlace` (path and action id) and calls `ComponentRefOptions.askOnMap`; where the answer is written and how the action is shown again belongs to whoever owns the list (`services/action-asker.ts`: a thing on a map, a Library thing or character, a routine, an item's form). The Library page of a thing that is a way itself asks from its "Goes to" by the same call, with `place: null`, and the answer goes into its `teleport` component. One Undo takes the choice back. No door back is offered here. The tile numbers stay in Full view. For both, a tapped tile nobody can stand on becomes the nearest free one with room to walk (`services/free-arrival.ts`), and the toast says so. A door of the Library that is pointed anew takes the way back the app laid the time before along, in the same step, once the new target is stored (`wayBackOf` in `services/door-sides.ts`). The app's own is known by this: placed by the app, never changed, and but for its target a copy of the door. In doubt nothing is taken, so two doors somebody made to lead to each other both stay.

**Everything a list wants to know from a map is asked by that flow.** `ActionMapQuestion` names the three: where a teleport arrives, where the camera looks (`camera-look-at` at a tile) and [the way of a walk](#move-route). One kind of row leads there (`_mapRow`), the answer (`MapAnswer`) is put into the action by `withMapAnswer`, and the same open card comes back. A list that is on a map is answered on that map. Any other goes to where the one who walks or its thing stands (`services/walk-places.ts`), and asks which map when there are several or none.

## Lists that start by themselves

An `auto` trigger ("On entering the map" in the editor) starts its list without the hero doing anything:

- **When:** once when a run begins on the map, and once each time the run enters it, by a door included. It waits one frame, so the hero stands there and the map has been drawn. Never while editing. Restart starts it again, and Stop and Play does not, for that is [the same world](runtime-modes.md#building-alone-in-the-same-world); a loaded save goes on with the visit and does not ([loading](save-record.md#loading)).
- **Several on one map** run one after another, in the order their things were placed (the order the map file lists them). Each starts when no blocking run is left, so none is refused as a re-trigger and none interrupts another. At most one starts per frame, so a [state](state-overlays.md) switched by a flag the previous list set already holds: a thing whose state has an empty list then plays nothing.
- **Leaving the map** drops the lists still waiting, whether the first one or the hero left. They start on the next visit. A list on the map that is left ends with its scene, and the new map's lists start afresh.
- **`once`** ("Only the first time") tells the list one time in the whole game, on any map and after any save: the placement's id stands in [`world.doneOnce`](save-record.md) from the moment the list begins. A state with an empty list tells nothing and is not remembered. The editor switches it on for whoever chooses "On entering the map" (`FieldOption.sets`); a thing from before has no mark and tells it on every visit. The next Play goes on from the same record, so an author who wants to see the scene again presses Restart.

`TriggerSystem` marks what is waiting with `AutoDueComponent` and takes one mark off at a time.

## Lists on a defeat

A `defeated` trigger starts its list when the hit points of its thing are gone:

- **Without the body.** `TriggerSystem` hears `ENTITY_DEFEATED` before `DefeatSystem` removes the body, and puts what
  the list needs on an entity of its own (`DefeatListComponent`). So the list runs to its end when the body is gone, and
  a step that means "this thing" still means the enemy's placement.
- **One list per defeat.** It waits while a blocking run is active, a scene for example, and begins afterwards. Two
  defeats in one swing play one after the other.
- **`once`** means never again: an enemy that comes back has its next defeat without the list. The save record
  keeps it in [`world.defeatedOnce`](save-record.md).
- **Leaving the map** drops a list that has not begun, and such an enemy is then not written down as gone: it stands
  there on the next visit, with its list. A list that has begun ends with its scene, like any other.
- **Saving** waits until no list is waiting or running.
- **The page of an enemy says what it leaves behind** (`lootOf`, `loot.model.ts`): the items and the gold its list gives,
  and the item it drops now and then. A tap leads to the first such step, or makes a "Your hero gets an item". A person
  who became an enemy has a trigger for a talk nobody will hold, so that tap lets it wait for the defeat instead.

## Only the first time

Any action may carry `once: true`. It runs the first time the list gets to it and is passed over from then on, for the whole game.

- **Each thing remembers for itself.** The mark is `<placement id>/<action id>` in [`world.doneOnce`](save-record.md), so two people of one kind each give their sword once. Inside a routine the routine's id stands between them.
- **A list no thing owns** (an item's use) does it every time.
- **In the editor** the card offers "Only the first time" where something is handed over, and on the words that go with it (`mayBeOnce`): `give-item`, `change-gold`, `show-text`. The card's title says so. A new `give-item` on a thing comes with it switched on, except inside a `repeat`, whose number says how often; a list from before has no mark and gives every time.
- A new action has a new id. Whoever removes a gift and adds it anew gives it again, in old saves too.

## Scene unload

Nothing to clean up by hand. `Engine.loadMap` builds a fresh `MapScene` with fresh systems, and `retireScene` clears the outgoing world — runs and the lock go with it, because both are components in that world and neither is referenced from anywhere outside it. This is the reason the lock is a *component on the singleton* and not a field on `InputSystem` or a module-level flag: the latter two would survive the map the run belonged to.

Within a scene, releasing the lock uses `SessionState`'s forced removal, so the controls come back in the same tick the run ends rather than one frame later — Excalibur's own `removeComponent` is deferred.

**The camera is released with the controls.** A run may have pointed the camera somewhere (`CameraFocusComponent`, also on the singleton). `EventActionSystem.finish` removes it in the same check that releases the lock, so however a blocking run ends (last step, `stop`, `teleport`, the step limit) the player gets both back together. The other ways the camera returns are listed in [`runtime-modes.md`](runtime-modes.md#who-writes-the-camera).

**A thing that leaves the world takes its run along:** picked up, defeated, or removed by somebody editing. ([A list on a defeat](#lists-on-a-defeat) is not on the thing, so it goes on, and that of somebody who [goes away](#somebody-goes-away) leaves them first.) The rest of its list does not happen. The sequencer hears the removal and gives the controls and the camera back, because no later step will.

## What each peer runs

Per [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md), a list runs on the device that leads and nowhere else. The others hear what it says and does (a text, a question, a sound) and see what it moves; `ActionRunComponent` stays where it is. That a scene holds the game up is told to them, for the hints on their screens.

The lock is one for the scene, and the world, including combat, keeps running under it. Nobody goes on walking while one player talks: they share one screen, and the camera is with the talk.

**A run has a turn** (`ActionRunComponent.turn`): the player who set it off, `null` where nobody did. While the run holds the controls, `TurnComponent` on the session says it for everything on the screen, and it goes with the lock. Who that is in the hand, and what happens when they drop out, is in [`runtime-modes.md`](runtime-modes.md#whose-turn-it-is).

**Every text and question has a running number.** Reading on and answering are events that name it: `TEXT_READ { number, playerId? }` and `ANSWER_PICKED { number, optionId, playerId? }`. `isTheirTurn` lets one count only if it means what is open now and comes from whoever has the turn. Keys at this device go the same way, so the word of a guest who reads at their own device needs no second one: it may come late, twice, or from the wrong player, and does nothing then. A guest's word crosses as `play/reply` ([`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md#whoever-plays-along)).

**Today no part of a run is on the wire:** no trigger, no position, no walk. Each participant's test run is their own, so a routed hero has exactly one writer, the `MoveRouteSystem` of that run. A `move-route` adds no op. How places will cross is in [`collaboration-and-multiplayer.md`](collaboration-and-multiplayer.md#a-run-on-several-devices).

## Cost when idle

`EventActionSystem` stops being a subscription that does all its work in a closure and becomes a query-driven system: `world.queryManager.createQuery([ActionRunComponent])`, iterated in `onUpdate`. With no run in flight the query is empty and `onUpdate` returns on its first line — no allocation, no iteration, no event traffic. This is the same shape `StateSystem` uses.

A guard caps the steps one run may execute per tick. Without it, a list that enters a sub-list which re-enters it hangs the frame instead of stuttering, and the stack-based shape makes exactly that loop expressible.

## What this replaces

This is a migration, not an addition. Today's synchronous walk inside the `TRIGGER_FIRED` closure goes away in the same change that adds the queue — the subscription keeps only the job of *starting* a run (and the guards above). Two representations of "where the list is" must never coexist; the per-tick one is the only one afterwards.

The specs to write, each naming one behaviour that does not exist today:

- a list resumes after `wait`, at the step after it
- two lists do not interleave — a trigger during a run is dropped, not queued
- the lock releases when the run ends, and when the scene unloads
- the per-tick step guard stops a self-entering list from hanging the frame

## Open questions

- **Whether a save may be taken mid-run.** The decision for now is no: *at rest* means no blocking run is active, and the save path asks exactly that question. Allowing it would require serialising `frames` and `pending`, which pins the step vocabulary into the save format.
- **Whether non-blocking lists get an authoring switch**, or stay an internal flavour used by systems that spawn runs themselves. No authored list needs one yet.

## Where this is implemented

Phase tracker — fill in as PRs land. Anything cited here must exist in the tree at the cited path.

**Phase 0 — Today's synchronous runner (replaced by Phases 1 and 2)**: the whole list used to run inside the `TRIGGER_FIRED` subscription and `wait` only logged. That walk no longer exists.

**Phase 1 — The sequencer (landed)**:
- `packages/engine/src/components/action-run.component.ts` — `ActionRunComponent` (frame stack, `pending`, `blocking`, `by`)
- `packages/engine/src/systems/event-action.system.ts` — `TRIGGER_FIRED` only starts runs (both re-trigger guards, dropped triggers logged at debug); `onUpdate` iterates a query on `ActionRunComponent` and returns on its first line when empty; `wait` is a `timer` step; `teleport` ends the run; `MAX_STEPS_PER_TICK` caps one run per tick
- `packages/engine/src/systems/event-action.system.spec.ts` — resume after `wait`, no interleaving, lock lifetime, step cap, idle
- `packages/engine/src/types/data/ActionData.ts` — the six action types, each with a stable `id` (unchanged)
- `packages/engine/src/components/event-actions.component.ts` — the authored list (unchanged)

**Phase 2 — The control lock (landed)**:
- `packages/engine/src/components/control-lock.component.ts` — `ControlLockComponent` on the session singleton, set and released through `SessionState` (forced removal)
- `packages/engine/src/systems/input.system.ts` — publishes neutral intent when the lock is present, at the same spot it asks `isPlayedHere`; `input.system.spec.ts` pins it

**Phase 3b — Dialogue (landed)**: `dialogue` is `{ speaker?, lines[] }` (localized text). **Who says it:** a `show-text` or an `ask` without a `speaker` is said by whoever the list runs on (`ownSpeaker`): the speaker of their own dialogue, else the name of a person (`isPerson`: made from the character or the person template), as the map calls them. A sign, a thing, a routine on its own and an item have none. No `speaker` key means "never filled"; an empty text means the author took the name out, and it stays out. The editor shows the name the game would say in the empty field and writes the empty text when it is taken out (`speakerWritten`). `TriggerSystem` fires it on the action button through the facing probe, like any trigger; `EventActionSystem` turns the lines into `show-text` steps ahead of the entity's `actions`, so a dialogue blocks, locks and drops re-triggers exactly like a list. Nothing runs per frame. Spec: `packages/engine/src/systems/dialogue-speak.spec.ts`. Old `dialogueId` data is migrated on load (`format/migrate-dialogue.ts`).

**Phase 3 — Consumers**: the waiting text box (T3) landed as the first `ack` step (`show-text` parks on `DIALOGUE_ACK` until the `DialogueSystem` emits `DIALOGUE_CLOSED`); choices and branches (T4) landed as the first `enter` step: `ask` (prompt + 2-4 options, each an action list) parks on the `ask` ack token, `AskSystem` draws the rows above the text box and emits `ASK_ANSWERED`, and the sequencer pushes the picked option's list as a frame, so the run continues after the ask when it ends. The editor card for `ask` landed in the actions list; its answers' lists open as pages since Phase 5, and cannot contain another `ask`.

**Phase 4 — Blocks, engine half (landed)**: `if`, `repeat` and `stop` as data and as steps; see [Blocks](#blocks-steps-that-hold-lists) above.
- `packages/engine/src/types/data/ActionData.ts` — the three members, `BLOCK_MAX_DEPTH` / `REPEAT_MAX_TIMES` / `MAX_STEPS_PER_RUN`, `isBlockAction` + `blockBodies` (the one place the block set is named), `rawBlockBodies` + `rawBlockCondition` for the format walkers
- `packages/engine/src/components/action-run.component.ts` — `FrameKind`, `repeatLeft`, `steps`
- `packages/engine/src/systems/event-action.system.ts` — the three steps; the one tick-loop change is the `repeatLeft` branch where a frame is exhausted
- `packages/engine/src/services/run-condition-state.ts` — what an `if` and a task read
- `packages/engine/src/entity/specs/actions.ts` — depth cap, `times` range, every body validated
- `packages/engine/src/format/{flag,item}-usages.ts`, `migrate-flags.ts`, `project-texts.ts` — a flag, item or text inside a block body is found like any other
- Specs: `systems/action-blocks.spec.ts`, `services/run-condition-state.spec.ts`, `entity/specs/actions.spec.ts`

**Phase 4 — Blocks, rows (landed)**: `if`, `repeat` and `stop` are in `ACTION_TYPES`, so the "Add action" chooser offers them; see [Blocks in the editor](#blocks-in-the-editor) above.
- `packages/gjs/src/widgets/editor/event-action-list-editor.ts` — the three rows
- `packages/gjs/src/widgets/editor/condition-rows.ts` — the condition rows an `if` body and `ConditionEditor` share
- `packages/gjs/src/widgets/editor/event-action-model.ts` — defaults, titles, `blockBodyRows`, `withOtherwise`

**Phase 5 — Bodies as pages (landed)**: every block body, an `ask`'s answers included, opens as a page; the answer lists drawn inside the ask row are gone. See [Blocks in the editor](#blocks-in-the-editor).
- `packages/gjs/src/widgets/editor/action-list-path.model.ts` — `ActionPath`, `resolveList`, `ListPlace`, `ActionListSession` (the one value every page edits)
- `packages/gjs/src/widgets/editor/action-pages-dialog.ts`, `action-list-page.ts` — the dialog with its navigation view, and one page per sub-list
- `packages/gjs/src/widgets/editor/event-action-list-editor.ts` — `path`, the count rows that open a page, "Otherwise…", answers opening like any body
- `packages/gjs/src/widgets/editor/event-action-model.ts` — `pickableActionTypes(place)` + `isTooDeep(type, place)`, one rule for the chooser, its dimmed row and the note on the deepest page
- `packages/gjs/src/widgets/editor/entity-components-editor.ts` — the same entity re-sent refills its editors, so open pages survive a host's re-populate
- Specs: `action-list-path.model.spec.ts` (three-level paths, the depth cap, the single value, last writer wins), `event-action-model.spec.ts`
- `packages/gjs/src/widgets/editor/action-crumbs.model.ts` — page title, trail and its shortening (`action-crumbs.model.spec.ts`); `action-list-page.ts` shows them, `way-back-dialog.ts` lists the levels
- `packages/gjs/src/widgets/editor/question-outline.model.ts` — what a question says of the ones in its answers (`question-outline.model.spec.ts`)
- `event-action-list-editor.ts` — the empty-body rows, `setOwnerName` (fed by `entity-components-editor.ts` and the maker's item dialog)

**Phase 6 — The add menu in sections (landed)**: see [Blocks in the editor](#blocks-in-the-editor).
- `packages/gjs/src/widgets/editor/event-action-model.ts` — `ActionSection`, `ACTION_SECTIONS`, `groupBySection`, `actionMenuSections`; `add-action-dialog.ts`, `choice-dialog.ts`
- `packages/gjs/src/widgets/editor/event-action-summary.ts` — `sectionLabel`; `event-action-list-editor.ts` — `_buildAddButton`
- `packages/engine/src/types/data/ActionData.ts` — `ACTION_TYPES` is listed in section order
- Specs: `event-action-model.spec.ts` (every type in one section, stable order, an empty section dropped)

**Phase 7 — Routines, engine half (landed)**: `call-routine` as data and as a step; see [Routines](#routines-a-list-called-by-name).

**Phase 8 — Routines, editor surface (landed)**: the Game page's Routines section, the routine page and the picker row; see [In the editor](#in-the-editor).
- `packages/engine/src/types/data/ActionData.ts` — the member; `rawNamedBodies` for a walker that reports a path
- `packages/engine/src/types/data/routines.ts` — `routinesRunBy`
- `packages/engine/src/systems/event-action.system.ts` — `callRoutine`, `refuseCall`; `action-run.component.ts` — `routineId`, `routines`, `skipped`
- `packages/gjs/src/widgets/editor/routine-picker-row.ts`, `routine-picker.model.ts`, `choice-picker-row.ts` — the card's picker
- `apps/maker-gjs/src/widgets/game/routine-dialog.ts`, `routines-list.ts`, `services/game-routines.model.ts` — the Game page
- `packages/engine/src/format/routine-usages.ts`, `usage-owner.ts` — the usages, and the typed owner flag and item usages share
- `apps/maker-gjs/src/services/usage-owner.model.ts` — owner name and link in the Game page's "Used in" lists
- Specs: `systems/call-routine.spec.ts`, `format/routine-usages.spec.ts`, `types/data/routines.spec.ts`

**Phase 9 — Camera look (landed)**: `camera-look-at` as data, as a step and as a card in the chooser; see [Camera look](#camera-look).
- `packages/engine/src/types/data/ActionData.ts` — the member, `CameraLookTarget`, the `CAMERA_*` defaults and bounds
- `packages/engine/src/systems/event-action.system.ts` — `lookAt`, `placementTile`, `skip`
- `packages/engine/src/components/camera-focus.component.ts`, `runtime/play-camera.strategy.ts` — the focus on the hero
- `apps/maker-gjs/src/services/project-store-entities.ts` — `placementChoices`, the things per map
- `packages/gjs/src/widgets/editor/thing-picker-row.ts`, `thing-picker.model.ts`, `camera-look.model.ts`, `map-step-rows.ts` — the card
- `packages/engine/src/services/layer-flag-event.ts` — `placementsChange`
- Specs: `systems/camera-look-at.spec.ts`, `runtime/play-camera.strategy.spec.ts`, `entity/specs/actions.spec.ts`

**Phase 10 — Move route (landed)**: `move-route` as data, as a step and as a card in the chooser with its steps page; see [Move route](#move-route).
- `packages/engine/src/types/data/ActionData.ts` — the member, `MoveRouteTarget`; the steps are `types/data/move-route.ts`
- `packages/engine/src/systems/event-action.system.ts` — `walk`, `walker`, `moveRouteAck`, `acknowledge`; `onRunGone` for a run whose thing left the world
- `packages/engine/src/services/move-route.ts`, `systems/move-route.system.ts` — the walk itself
- `packages/gjs/src/widgets/editor/move-route.model.ts`, `move-route-words.ts`, `move-step-list.ts` — the card's rules and the steps page; `map-step-rows.ts` — the card, with those of teleport and look
- `packages/engine/src/entity/can-walk.ts` — `definitionCanWalk`; `apps/maker-gjs/src/services/project-store-entities.ts` — `walks` per placed thing
- The way on the map: `packages/engine/src/services/move-route-path.ts`, `services/route-overlay.ts`, `systems/route-overlay.system.ts`, `components/walk-preview.component.ts`; `packages/gjs/src/widgets/editor/walk-preview.model.ts`, `selected-page.ts`
- Specs: `systems/move-route-action.spec.ts`, `entity/specs/actions.spec.ts`, `widgets/editor/move-route.model.spec.ts`, `services/move-route-path.spec.ts`, `widgets/editor/walk-preview.model.spec.ts`

**Phase 11 — Skip (landed)**: see [Skip](#skip) and [The Skip control](#the-skip-control).
- `packages/engine/src/services/skip-policy.ts` — `SKIP_POLICIES`, `skipPolicyOf`, `isPerceptualAction`
- `packages/engine/src/systems/event-action.system.ts` — `skipScene`, `passTime`, `passOver`; `action-run.component.ts` — `skipping`, `unseenLook`, `elapsedMs`, `worthSkipping`
- `packages/engine/src/types/engine-events.ts` — `SKIP_REQUESTED`, `FRAME_SKIPPED`, `DIALOGUE_DISMISS_REQUESTED`
- `packages/engine/src/systems/{move-route,state,player}.system.ts` — what they do in a skipped frame; `dialogue.system.ts` closes the box, `audio.system.ts` keeps the footsteps silent
- `packages/engine/src/systems/skip-control.system.ts`, `components/skip-offer.component.ts` — the control; `services/skip-offer.ts` (when), `skip-layout.ts` (where), `skip-raster.ts` (the picture), `scene-ui.ts` (what it shares with the text box and the question)
- `apps/maker-gjs/src/services/back-order.ts` — the back step `skip-scene`; `widgets/one-per-press.ts` — a held key is one back
- Specs: `systems/skip-scene.spec.ts`, `systems/shipped-scenes.spec.ts`, `systems/harvest.spec.ts`, `systems/harvest-forest.spec.ts`, `systems/harvest-glasshouse.spec.ts`, `systems/harvest-feast.spec.ts`, `systems/skip-control.system.spec.ts`, `services/skip-{policy,offer,layout}.spec.ts`

**Phase 12 — Somebody goes away (landed)**: see [Somebody goes away](#somebody-goes-away).
- `packages/engine/src/systems/event-action.system.ts` — `sendAway`, `leaveBody`; `services/defeat-list.ts` — `listWithoutBody`
- `packages/engine/src/services/presence.ts`, `systems/presence.system.ts` — who is there, and who is remembered as gone
- `packages/gjs/src/widgets/editor/go-away.model.ts`, `event-action-list-editor.ts` — the card
- `packages/gjs/src/widgets/editor/music-and-mood.model.ts` — the cards for other music and another mood
- Specs: `engine/music-in-a-run.spec.ts`, `engine/mood-in-a-run.spec.ts`, `widgets/editor/music-and-mood.model.spec.ts`
- Specs: `engine/gone-in-a-run.spec.ts`, `systems/skip-scene.spec.ts`, `widgets/editor/go-away.model.spec.ts`

**Phase 13 — Something over a head (landed)**: see [Something over a head](#something-over-a-head).
- `packages/engine/src/systems/event-action.system.ts` — `showSign`, `meantBy`; `systems/head-sign.system.ts`, `components/head-sign.component.ts`, `services/head-signs.ts` — the sign and the five pictures
- `packages/gjs/src/widgets/editor/show-sign.model.ts`, `event-action-list-editor.ts` — the card; `utils/pixel-texture.ts` — the picture in its row
- Specs: `engine/head-sign-in-a-run.spec.ts`, `widgets/editor/show-sign.model.spec.ts`, `widgets/editor/show-sign.probe.spec.ts`

**Phase 14 — A trace (landed)**: see [A trace](#a-trace).
- `packages/engine/src/services/traces.ts` — the rules; `utils/run-record.ts` — where they are kept; `systems/leave-trace.system.ts`, `systems/trace.system.ts`, `components/trace.component.ts`
- `packages/engine/src/play-line/{led-run,led-scene,messages}.ts` — how a guest gets them
- `packages/gjs/src/widgets/editor/event-action-list-editor.ts` — `_buildTraceRows`, the card
- Specs: `services/traces.spec.ts`, `engine/trace-in-a-run.spec.ts`, `systems/harvest-rooms.spec.ts` (the flour of the bakery), `widgets/editor/show-sign.probe.spec.ts`
