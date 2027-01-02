import {
  Actor,
  type Entity,
  type EventEmitter,
  Logger,
  type Query,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { heroesIn, heroOf } from '../services/heroes.ts'
import {
  ActionRunComponent,
  type ActionFrame,
  type ActionRunCause,
  type FrameKind,
  type SceneChoice,
} from '../components/action-run.component.ts'
import { GameSaveStateComponent, LOCAL_PLAYER_ID } from '../components/game-save-state.component.ts'
import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { TurnComponent } from '../components/turn.component.ts'
import { DialogueComponent } from '../components/dialogue.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { RemovedFromMapComponent } from '../components/removed-from-map.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { actorFootOffset, actorTile, type TileCoord } from '../services/actor-tile.ts'
import { askerOf } from '../format/questions.ts'
import { saysNothing } from '../entity/needs-words.ts'
import { isLeaving } from '../services/door-taken.ts'
import { lacksWords } from '../services/action-word.ts'
import { handedOverFor } from '../services/handed-over.ts'
import { type BagProject, bagMenu, bagRowActions } from '../services/bag-menu.ts'
import { isPagedAsk } from '../services/paged-ask.ts'
import type { FindPlacement } from '../services/friend-home.ts'
import { isLineFullFor, LINE_IS_FULL } from '../services/friend-line.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { isNobodyThere } from '../services/building-alone.ts'
import { type HandedOver, handOver } from '../services/hand-over.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesByNumber } from '../services/whose-turn.ts'
import { seatsOf } from '../services/seats.ts'
import { bodyName } from '../services/body-name.ts'
import { listOwnerId, listWithoutBody } from '../services/defeat-list.ts'
import { isDeclaredItem } from '../services/declared-item.ts'
import { dialogueSteps } from '../services/dialogue-steps.ts'
import { lockWords } from '../services/lock-words.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { takeAway } from '../services/thing-in-run.ts'
import { ownSpeaker } from '../services/own-speaker.ts'
import { runConditionState } from '../services/run-condition-state.ts'
import { hasTimeAhead } from '../services/skip-offer.ts'
import { somebodySitsOut } from '../services/sitting-out.ts'
import { isPerceptualAction, type PerceptualAction, skipPolicyOf } from '../services/skip-policy.ts'
import {
  type ActionData,
  AS_THE_MAP,
  CAMERA_EASE_DEFAULT_MS,
  CAMERA_EASE_MAX_MS,
  CAMERA_HOLD_DEFAULT_MS,
  CAMERA_HOLD_MAX_MS,
  isHeadSign,
  TRACE_MAX_TILES,
  MAX_STEPS_PER_RUN,
  REPEAT_MAX_TIMES,
} from '../types/data/ActionData.ts'
import { type Condition, type ConditionState, evaluateCondition } from '../types/data/Condition.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { ObjectPlacement } from '../types/data/ObjectPlacement.ts'
import type { MapData } from '../types/data/MapData.ts'
import { isMapMood } from '../types/data/MapMood.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import {
  effectiveLanguages,
  inEveryLanguage,
  type LocalizedText,
  playedText,
  type ProjectLanguages,
  resolveText,
  textLanguages,
} from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { whenRunIsOver } from '../services/run-over.ts'
import { isInBounds } from '../services/map-bounds.ts'
import { placementById } from '../services/map-lookup.ts'

type AskAction = Extract<ActionData, { type: 'ask' }>
type RunQuery = Query<typeof ActionRunComponent>

type CameraLookAction = Extract<ActionData, { type: 'camera-look-at' }>
type MoveRouteAction = Extract<ActionData, { type: 'move-route' }>
type ChangeMusicAction = Extract<ActionData, { type: 'change-music' }>
type GoAwayAction = Extract<ActionData, { type: 'go-away' }>
type FriendJoinAction = Extract<ActionData, { type: 'friend-join' }>
type FriendLeaveAction = Extract<ActionData, { type: 'friend-leave' }>
type LeaveTraceAction = Extract<ActionData, { type: 'leave-trace' }>
type ShowSignAction = Extract<ActionData, { type: 'show-sign' }>

/** Heard or seen while the game goes on: nobody has to be there for it. */
const IN_PASSING: readonly ActionData['type'][] = ['play-sfx', 'show-sign']

/** What one step reports back to the sequencer. */
export type StepOutcome =
  | { kind: 'done' }
  | { kind: 'waiting' }
  | {
      kind: 'enter'
      actions: readonly ActionData[]
      /** What the pushed frame is; absent reads as `'list'`. */
      frameKind?: FrameKind
      /** Turns the pushed frame takes after its first; only a `repeat` sets it. */
      repeatLeft?: number
      /** The routine whose list this is; only a `call-routine` sets it. */
      routineId?: string
    }
  | { kind: 'end' }

/** The `ack` token of a step that waits for the text box to close. */
const DIALOGUE_ACK = 'dialogue'

/** The `ack` token of an `ask` step that waits for an answer. */
const ASK_ACK = 'ask'

/**
 * The `ack` token of a step that waits for one move route. It names the
 * route and not the actor: a route that was replaced ends as well, and so
 * does one on the map that is being left.
 */
function moveRouteAck(routeId: number): string {
  return `move-route:${routeId}`
}

const DONE: StepOutcome = { kind: 'done' }
const WAITING: StepOutcome = { kind: 'waiting' }
const END: StepOutcome = { kind: 'end' }

/** The branch an `if` with no `otherwise` takes: shared, so a skipped block allocates nothing. */
const NO_ACTIONS: readonly ActionData[] = []

/**
 * Steps one run may execute per tick. Past it the run yields and resumes
 * next tick, so a list that enters itself stutters instead of hanging
 * the frame.
 */
export const MAX_STEPS_PER_TICK = 256

/** So long another mood is on the screen before the game may end: it comes in half of that. */
const MOOD_SEEN_MS = 1200

/**
 * How much of the scene one skipped frame passes over: a frame at 60 fps,
 * so a skipped walk decides each tile when a played one would.
 */
const SKIPPED_FRAME_MS = 1000 / 60

/**
 * Frames one tick may skip: enough for the longest single route
 * (`MOVE_ROUTE_MAX_MS`). A skip with more to pass over goes on next tick.
 */
const MAX_SKIPPED_FRAMES_PER_TICK = 2000

/** Take `elapsed` off the time the run waits for; the wait is over when it is used up. */
function countDown(run: ActionRunComponent, elapsed: number): void {
  if (run.pending?.kind !== 'timer') return
  run.pending.remainingMs -= elapsed
  if (run.pending.remainingMs <= 0) run.pending = null
}

/** The innermost routine the run is in: an action id is unique in one list only. */
function routineOf(run: ActionRunComponent): string | undefined {
  return run.frames.findLast(({ routineId }) => routineId !== undefined)?.routineId
}

/** Whether passing over the step `run` has begun to wait for, and what follows, saves the player time. */
function worthSkipping(run: ActionRunComponent): boolean {
  if (run.pending?.kind !== 'ack') return true
  // A question is the player's to answer, and a text goes with one press: only what comes after it counts.
  return run.pending.token !== ASK_ACK && (run.pending.token !== DIALOGUE_ACK || hasTimeAhead(run))
}

/** The tile a look names, or why it cannot be looked at. */
function tileTarget({ tileX, tileY }: CameraLookAction, map: MapData): TileCoord | string {
  if (tileX === undefined || tileY === undefined) return 'no tile is picked'
  if (!isInBounds(map, tileX, tileY)) {
    return `tile (${tileX}, ${tileY}) is outside the map`
  }
  return { tileX, tileY }
}

/**
 * Runs an event's ordered {@link ActionData} list — the runtime half of
 * the event-scripting system. Design: `docs/concepts/action-sequencer.md`.
 *
 * `TRIGGER_FIRED` only STARTS a run: it attaches an
 * {@link ActionRunComponent} to the firing entity and advances it at once,
 * so a list without a waiting step still finishes inside the trigger,
 * exactly as before. A run that has to wait (`wait`) stays on the entity
 * and `onUpdate` advances it per tick; with no run in flight the query is
 * empty and `onUpdate` returns on its first line.
 *
 * Re-triggers are dropped, not queued: an entity that already runs, or
 * any blocking run in the scene, refuses a new one. A blocking run takes
 * the player's controls through {@link ControlLockComponent} while it
 * waits; the world keeps ticking.
 *
 * Each step maps onto an engine-level intent event — `TELEPORT_REQUESTED`
 * / `ITEM_PICKED_UP` (existing host wiring keeps working) plus
 * `SHOW_TEXT_REQUESTED` / `FLAG_SET` / `PLAY_SFX_REQUESTED`. Mode-gated
 * upstream: `TriggerSystem` only fires in runtime mode.
 */
export class EventActionSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private runs: RunQuery | null = null
  private routes: Query<typeof MoveRouteComponent> | null = null
  /** Frames the current tick has skipped so far. */
  private skippedFrames = 0
  /** How long ago a list gave the map another mood. */
  private moodAgeMs = Number.POSITIVE_INFINITY
  /** A trigger fired; what it did to the world is only finished when the tick is. */
  private triggered = false
  private scene: Scene | null = null
  /** A thing that leaves the world takes its run along; nobody else would give back what the run took. */
  private readonly onRunGone = (entity: Entity): void => {
    // `entity.scene` is cleared before the queries hear about a despawn.
    if (!entity.scene) this.release()
  }
  /** What each waiting `ask` run asked, and in which routine; the answer carries only an id. */
  private readonly asked = new WeakMap<ActionRunComponent, { ask: AskAction; routineId?: string }>()

  /** How many texts and questions there were in this scene. */
  private said = 0

  /**
   * `locale` is the language the running game shows its text in. It
   * defaults to the project default; the editor's "Test in" choice and a
   * player's language picker both set it ({@link setLocale}).
   */
  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    /** Whose run it is when a trigger does not say: the player this scene drives. */
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    /** The project's declared items: what `give-item` may give and `open-bag` lists. */
    private readonly items: readonly ItemDefinition[] = [],
    /** The project's routines; read once per run, when it starts. */
    private readonly routines: () => readonly RoutineDefinition[] = () => [],
    /** The map this scene shows; a `camera-look-at` is resolved on it. */
    private readonly map: () => MapData | undefined = () => undefined,
    /** Who everybody on the map is, for the words that name nobody. */
    private readonly people: {
      entityLibrary?: readonly EntityDefinition[]
      plainTextLanguage?: string
      findPlacement?: FindPlacement
    } = {},
  ) {
    super()
  }

  /** Switch the language the game shows its text in; `undefined` = the project default. Takes effect from the next text shown. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.runs = world.queryManager.createQuery([ActionRunComponent])
    this.runs.entityRemoved$.subscribe(this.onRunGone)
    this.routes = world.queryManager.createQuery([MoveRouteComponent])
    // Stop, Restart and the end of the game end every run. Heard rather than polled: a restart
    // leaves and re-enters within one tick.
    this.subscriptions.add(whenRunIsOver(scene, () => this.endAll()))

    this.subscriptions.add(
      this.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, by, playerId }) => {
        this.triggered = true
        const entity = world.entityManager.getById(entityId)
        if (!entity) return
        const actions = [
          ...dialogueSteps(entity.get(DialogueComponent), this.languages, this.locale),
          ...(entity.get(EventActionsComponent)?.actions ?? []),
        ]
        if (actions.length === 0) {
          if (by === 'action-button' && lacksWords(entity)) this.events.emit(EngineEvent.WORDS_MISSING, {})
          return
        }
        this.start(entity, actions, by, playerId)
      }),
    )

    this.subscriptions.add(
      this.events.on(EngineEvent.BAG_ROW_PICKED, ({ row, playerId }) => {
        if (isLeaving(scene, playerId)) return
        const record = SessionState.get(scene, GameSaveStateComponent)?.record
        const hero = this.heroOf(playerId)
        const actions = record ? bagRowActions(this.bagProject(), record, playerId, row) : []
        // The run of the pause menu's bag is the hero's own: no thing in the world offered it.
        if (typeof hero !== 'string' && actions.length > 0) this.start(hero, actions, 'bag', playerId)
      }),
      this.events.on(EngineEvent.DIALOGUE_CLOSED, () => this.acknowledge(DIALOGUE_ACK)),
      this.events.on(EngineEvent.MOVE_ROUTE_FINISHED, ({ routeId }) => this.acknowledge(moveRouteAck(routeId))),
      this.events.on(EngineEvent.SKIP_REQUESTED, () => this.skipScene()),
      this.events.on(EngineEvent.SCENE_END_REQUESTED, ({ choice }) => this.endScene(choice)),
    )

    this.subscriptions.add(
      this.events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => {
        for (const entity of this.runs?.entities ?? []) {
          const run = entity.get(ActionRunComponent)
          if (run?.pending?.kind !== 'ack' || run.pending.token !== ASK_ACK) continue
          const asked = this.asked.get(run)
          const option = asked?.ask.options.find((o) => o.id === optionId)
          if (!asked || !option) continue
          this.asked.delete(run)
          this.tellOfAnswer(entity, run, asked, optionId)
          run.pending = null
          // The chosen list runs next; when it is done the run carries on after the ask.
          if (option.actions.length > 0) {
            run.frames.push({ actions: option.actions, cursor: 0, kind: 'answer', repeatLeft: 0 })
          }
        }
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.runs?.entityRemoved$.unsubscribe(this.onRunGone)
  }

  public onUpdate(elapsed: number): void {
    this.moodAgeMs += elapsed
    const runs = this.runs
    if (!runs || runs.entities.length === 0) return
    // A list is for somebody: it goes on where it stood when a hero is here again.
    if (this.scene && isNobodyThere(this.scene)) return
    // A finishing run removes itself from the query mid-loop.
    for (const entity of runs.entities.slice()) {
      const run = entity.get(ActionRunComponent)
      if (run) this.advance(entity, run, elapsed)
    }
  }

  /** `starter`: who set it off; a list nobody did is about the first who is here ({@link firstHere}), and anybody reads on. */
  private start(entity: Entity, actions: readonly ActionData[], by: ActionRunCause, starter?: string): void {
    if (entity.has(ActionRunComponent) || this.blockingRunActive()) {
      this.logger.debug(`[EventActionSystem] dropped re-trigger (${by}) while a run is active`)
      // Whoever cannot be asked for the key now does not go through without it.
      if (!entity.has(ActionRunComponent)) this.events.emit(EngineEvent.LIST_HALTED, { entityId: entity.id })
      return
    }
    const frames: ActionFrame[] = [{ actions, cursor: 0, kind: 'list', repeatLeft: 0 }]
    const run = new ActionRunComponent(frames, true, by, starter ?? this.firstHere(), [
      // A copy: the project's array is edited in place, by id.
      ...this.routines(),
    ])
    run.turn = starter ?? null
    run.speaker = this.speakerFor(entity, by)
    entity.addComponent(run)
    this.advance(entity, run, 0)
  }

  /** The first player, or on a map they are not on the first by the seats of those who are. */
  private firstHere(): string {
    const [first] = this.scene ? heroesByNumber(this.scene) : []
    return first ? whose(first.hero) : this.localPlayerId
  }

  /** What is written on a thing from the bag is said by nobody, though its list runs on the hero. */
  private speakerFor(entity: Entity, by: ActionRunCause): LocalizedText | undefined {
    if (by === 'bag') return undefined
    const { entityLibrary = [], plainTextLanguage } = this.people
    const languages = textLanguages({ languages: this.languages, plainTextLanguage })
    return ownSpeaker(entity, entityLibrary, this.map()?.objectPlacements ?? [], languages)
  }

  private bagProject(): BagProject {
    return { items: this.items, languages: this.languages }
  }

  /** What a step waited for has happened: its run goes on with the next update. */
  private acknowledge(token: string): void {
    for (const entity of this.runs?.entities ?? []) {
      const run = entity.get(ActionRunComponent)
      if (run?.pending?.kind === 'ack' && run.pending.token === token) run.pending = null
    }
  }

  private blockingRunActive(): boolean {
    return hasBlockingRun(this.runs?.entities ?? [])
  }

  /**
   * Begin to skip the blocking run. What is on screen goes at once; what
   * the run waits for is passed over with the next update. An open question
   * is the player's to answer, so there is nothing to skip.
   */
  private skipScene(): void {
    for (const entity of this.runs?.entities ?? []) {
      const run = entity.get(ActionRunComponent)
      // A thing that was just taken away leaves with this tick, and its list with it.
      if (!entity.isActive || !run?.blocking || run.skipping) continue
      const pending = run.pending
      const token = pending?.kind === 'ack' ? pending.token : null
      if (token === ASK_ACK) continue
      run.skipping = true
      if (token === DIALOGUE_ACK) {
        this.events.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        // The box is gone, the time it is read in has still to pass.
        run.pending = pending
      }
    }
  }

  /** Skip what is under way with its questions, for nobody is there who could answer. */
  private endScene(choice: SceneChoice): void {
    for (const entity of this.runs?.entities ?? []) {
      const run = entity.get(ActionRunComponent)
      if (!entity.isActive || !run?.blocking) continue
      run.endsBy = choice
      const asked = run.pending?.kind === 'ack' && run.pending.token === ASK_ACK ? this.asked.get(run) : undefined
      if (asked) this.answerFor(run, asked.ask, choice)
    }
    this.skipScene()
    // One that no list has opened.
    if (this.scene && !this.blockingRunActive()) this.events.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
  }

  private answerFor(run: ActionRunComponent, ask: AskAction, choice: SceneChoice): void {
    const { options, cancelOptionId } = ask
    if (isPagedAsk(ask)) {
      // Nothing of the bag is picked. No answer has this name, so the page only closes.
      this.events.emit(EngineEvent.ASK_ANSWERED, { optionId: '' })
      this.asked.delete(run)
      run.pending = null
      return
    }
    const optionId = cancelOptionId ?? (choice === 'first' ? options[0]?.id : undefined)
    if (optionId !== undefined) this.events.emit(EngineEvent.ASK_ANSWERED, { optionId })
  }

  /**
   * Pass over what a skipped run waits for; whether the run may go on in
   * this tick. Only a walk can change anything in that time, so with nobody
   * on a route it is over at once. Otherwise the scene gets its frames, only
   * undrawn: the walk stays the business of `MoveRouteSystem`.
   */
  private passTime(run: ActionRunComponent): boolean {
    this.triggered = false
    while (run.skipping && run.pending) {
      if (!this.routes || this.routes.entities.length === 0) {
        run.pending = null
        break
      }
      if (this.triggered || this.skippedFrames >= MAX_SKIPPED_FRAMES_PER_TICK) return false
      this.skippedFrames++
      this.events.emit(EngineEvent.FRAME_SKIPPED, { elapsedMs: SKIPPED_FRAME_MS })
      countDown(run, SKIPPED_FRAME_MS)
    }
    return run.pending === null && !this.triggered
  }

  /** Walk the run until it waits, ends, or spends this tick's step budget. */
  private advance(starter: Entity, run: ActionRunComponent, elapsed: number): void {
    // A step may take the body away; the run is on another entity then.
    let entity = starter
    this.skippedFrames = 0
    run.elapsedMs += elapsed
    countDown(run, elapsed)
    if (run.pending && !this.passTime(run)) return

    const thing = listOwnerId(entity)
    for (let steps = 0; steps < MAX_STEPS_PER_TICK; steps++) {
      const frame = run.frames[run.frames.length - 1]
      if (!frame) {
        this.finish(entity)
        return
      }
      if (frame.cursor >= frame.actions.length) {
        // A `repeat` frame goes round again instead of popping: one
        // frame for the whole loop, so the stack depth is the authored
        // nesting depth however many turns are left.
        if (frame.repeatLeft && frame.repeatLeft > 0) {
          frame.repeatLeft--
          frame.cursor = 0
          continue
        }
        run.frames.pop()
        continue
      }
      if (run.steps >= MAX_STEPS_PER_RUN) {
        this.logger.warn(
          `[EventActionSystem] run on ${thing ?? 'an entity with no placement id'} spent ${MAX_STEPS_PER_RUN} steps and was ended`,
        )
        this.finish(entity)
        return
      }
      run.steps++
      const action = frame.actions[frame.cursor++]
      if (run.by === 'action-button' && saysNothing(action, frame.actions)) {
        this.events.emit(EngineEvent.WORDS_MISSING, {})
      }
      const outcome = this.perform(run, action, thing)
      entity = run.owner ?? entity
      switch (outcome.kind) {
        case 'done':
          break
        case 'waiting':
          if (run.blocking) this.takeControls(run)
          run.worthSkipping = worthSkipping(run)
          if (!this.passTime(run)) return
          break
        case 'enter':
          run.frames.push({
            actions: outcome.actions,
            cursor: 0,
            kind: outcome.frameKind ?? 'list',
            repeatLeft: outcome.repeatLeft ?? 0,
            ...(outcome.routineId === undefined ? {} : { routineId: outcome.routineId }),
          })
          break
        case 'end':
          this.finish(entity)
          this.events.emit(EngineEvent.LIST_HALTED, { entityId: entity.id })
          return
      }
    }
    this.logger.debug('[EventActionSystem] step budget spent, run resumes next tick')
  }

  private finish(entity: Entity): void {
    this.tellOfTalk(entity)
    entity.removeComponent(ActionRunComponent, true)
    this.release()
    // Somebody removed it from the map meanwhile, and it only waited for this.
    const removed = entity.get(RemovedFromMapComponent)
    if (removed && this.scene) takeAway(this.scene, entity, removed.home)
  }

  /**
   * Say whom the player has talked to, if the run was a talk. The list of
   * somebody defeated and a row of the bag run on nobody who is placed here.
   */
  private tellOfTalk(entity: Entity): void {
    const run = entity.get(ActionRunComponent)
    const who = entity.get(PlacementIdComponent)?.entityId
    if (!run?.hasSpoken || !who) return
    this.events.emit(EngineEvent.TALK_FINISHED, { entityId: who, playerId: run.playerId })
  }

  /** Say what the player answered, before the list goes on: what it asks next may be this. */
  private tellOfAnswer(
    entity: Entity,
    run: ActionRunComponent,
    { ask, routineId }: { ask: AskAction; routineId?: string },
    optionId: string,
  ): void {
    const { entityLibrary: library = [] } = this.people
    const askedBy =
      routineId === undefined
        ? askerOf(ask, { ...this.homeOf(entity), library })
        : askerOf(ask, { routine: run.routines.find(({ id }) => id === routineId), library })
    if (!askedBy) return
    this.events.emit(EngineEvent.QUESTION_ANSWERED, { askedBy, askId: ask.id, optionId, playerId: run.playerId })
  }

  /** Where the thing whose list runs on `entity` stands in the project: a friend on another map is still from home. */
  private homeOf(entity: Entity): { placement?: ObjectPlacement; mapId?: string } {
    const home = entity.get(CompanionComponent)?.home
    if (home && home.mapId !== this.map()?.id) {
      return { placement: this.people.findPlacement?.(home.mapId, home.placementId), mapId: home.mapId }
    }
    const placementId = listOwnerId(entity)
    return { placement: placementId ? placementById(this.map(), placementId) : undefined, mapId: this.map()?.id }
  }

  /**
   * What a scene took from the player comes back together, however the run
   * ended: the controls, and the camera.
   */
  private release(): void {
    if (this.blockingRunActive() || !this.scene) return
    SessionState.unset(this.scene, ControlLockComponent)
    SessionState.unset(this.scene, TurnComponent)
    SessionState.unset(this.scene, CameraFocusComponent)
  }

  /**
   * Drop every run and give the controls back. The camera focus goes with
   * the world (`setWorldAlive`).
   */
  private endAll(): void {
    for (const entity of this.runs?.entities.slice() ?? []) entity.removeComponent(ActionRunComponent, true)
    if (!this.scene) return
    SessionState.unset(this.scene, ControlLockComponent)
    SessionState.unset(this.scene, TurnComponent)
  }

  private takeControls(run: ActionRunComponent): void {
    if (!this.scene) return
    if (!SessionState.get(this.scene, ControlLockComponent)) SessionState.set(this.scene, new ControlLockComponent())
    this.giveTurn(run)
  }

  /** Before a text or a question is shown, for it says whose it is. */
  private giveTurn({ blocking, turn }: ActionRunComponent): void {
    if (!this.scene || !blocking || SessionState.get(this.scene, TurnComponent)?.playerId === turn) return
    SessionState.set(this.scene, new TurnComponent(turn))
  }

  /** Run one step, or pass over it when the run is being skipped and the step only shows something. */
  private perform(run: ActionRunComponent, action: ActionData, thing?: string): StepOutcome {
    if (action.once && thing !== undefined && !this.isFirstTime(run, action, thing)) return DONE
    if (run.blocking) this.wantEverybody(action)
    if (run.skipping) {
      if (isPerceptualAction(action)) return this.passOver(run, action, thing)
      if (skipPolicyOf(action.type) === 'stops-skip') this.stopSkipping(run)
    }
    return this.step(run, action, thing)
  }

  /** Whoever sits out is back before a scene shows anything: nobody is led or spoken to whom one does not see. */
  private wantEverybody(action: ActionData): void {
    const isShown = action.type === 'ask' || (isPerceptualAction(action) && !IN_PASSING.includes(action.type))
    if (isShown && this.scene && somebodySitsOut(this.scene)) this.events.emit(EngineEvent.EVERYBODY_WANTED, {})
  }

  /** Whether `action` runs for `thing` for the first time in this game; from now on it did. */
  private isFirstTime(run: ActionRunComponent, action: ActionData, thing: string): boolean {
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!this.scene || !store) return true
    if (this.wasDone(run, action, thing)) return false
    store.commit(({ world }) => {
      world.doneOnce = [...(world.doneOnce ?? []), onceKey(run, action, thing)]
    })
    SessionState.notifyMutation(this.scene, store)
    return true
  }

  /** Whether `action`, which is only for the first time, ran for `thing` in this game. */
  private wasDone(run: ActionRunComponent, action: ActionData, thing: string): boolean {
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    return store?.world.doneOnce?.includes(onceKey(run, action, thing)) ?? false
  }

  /** The player is needed again, so the camera has to be where the scene has it by now. */
  private stopSkipping(run: ActionRunComponent): void {
    run.skipping = false
    const look = run.unseenLook ?? (this.scene && SessionState.get(this.scene, CameraFocusComponent))
    run.unseenLook = null
    if (this.scene && look) {
      SessionState.set(this.scene, new CameraFocusComponent(look.mapId, look.tileX, look.tileY, 0))
    }
  }

  /** No default on purpose: a new perceptual action has to say here what is left out. */
  private passOver(run: ActionRunComponent, action: PerceptualAction, thing?: string): StepOutcome {
    switch (action.type) {
      case 'play-sfx':
      case 'show-sign':
        return DONE
      case 'show-text':
        run.hasSpoken ||= this.inPlayedLanguage(action.text).trim() !== ''
        // Waited for like any text, without a box: it takes as long as somebody walks.
        run.pending = { kind: 'ack', token: DIALOGUE_ACK }
        return WAITING
      case 'wait':
      case 'move-route':
      case 'camera-look-at':
        // They begin as always; `passTime` does not wait for them.
        return this.step(run, action, thing)
    }
  }

  private inPlayedLanguage(text: LocalizedText | undefined): string {
    return playedText(text, this.languages, this.locale)
  }

  /**
   * Run one step. Protected so a spec can supply steps no authored type
   * produces yet.
   *
   * `thing` is the stable placement id of the entity this run is
   * attached to, when it is a placement or what is left of one — the owner a `scope: 'thing'`
   * flag write is filed under (`docs/concepts/save-record.md`). The
   * sequencer reads it off the entity rather than off the run so a run
   * cannot outlive the truth: the entity is what `advance` already has.
   */
  protected step(run: ActionRunComponent, action: ActionData, thing?: string): StepOutcome {
    switch (action.type) {
      case 'show-text': {
        run.hasSpoken ||= this.inPlayedLanguage(action.text).trim() !== ''
        if (action.speaker !== undefined) run.asker = action.speaker
        return this.showText(run, action.text, action.speaker ?? run.speaker)
      }
      case 'ask': {
        run.hasSpoken = true
        this.asked.set(run, { ask: action, routineId: routineOf(run) })
        // Pending BEFORE the emit, as `show-text` does: an answer may come inside it.
        run.pending = { kind: 'ack', token: ASK_ACK }
        this.giveTurn(run)
        this.events.emit(EngineEvent.ASK_REQUESTED, {
          prompt: action.prompt,
          options: action.options.map((o) => ({ id: o.id, label: o.label })),
          cancelId: action.cancelOptionId,
          speaker: run.asker ?? run.speaker,
          number: ++this.said,
        })
        if (run.endsBy) this.answerFor(run, action, run.endsBy)
        return run.pending ? WAITING : DONE
      }
      case 'teleport':
        // Nobody picked a map yet: like every open choice, the step is passed over.
        if (!action.targetMapId) {
          this.events.emit(EngineEvent.TARGET_MISSING, {})
          return DONE
        }
        this.events.emit(EngineEvent.TELEPORT_REQUESTED, {
          targetMapId: action.targetMapId,
          targetTileX: action.targetTileX,
          targetTileY: action.targetTileY,
          facing: action.facing as never,
          playerId: run.playerId,
          takesAll: true,
        })
        // The scene that owns this run and the lock is about to be retired.
        return END
      case 'give-item':
        if (!isDeclaredItem(this.items, action.itemId)) {
          this.events.emit(EngineEvent.ITEM_MISSING, { itemId: action.itemId })
          return DONE
        }
        this.events.emit(EngineEvent.ITEM_PICKED_UP, {
          itemId: action.itemId,
          qty: action.qty ?? 1,
          playerId: run.playerId,
        })
        return DONE
      case 'take-item':
        for (const { playerId, qty } of this.takenFrom(run, action.itemId, action.qty ?? 1)) {
          this.events.emit(EngineEvent.ITEM_TAKEN, { itemId: action.itemId, qty, playerId })
        }
        return DONE
      case 'change-gold':
        this.events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: action.amount, playerId: run.playerId })
        return DONE
      case 'set-flag':
        this.events.emit(EngineEvent.FLAG_SET, { flag: action.flag, value: action.value, thing })
        return DONE
      case 'change-counter':
        this.events.emit(EngineEvent.COUNTER_CHANGED, { flag: action.flag, amount: action.amount, thing })
        return DONE
      case 'play-sfx':
        this.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: action.sound })
        return DONE
      case 'show-sign':
        return this.showSign(run, action)
      case 'leave-trace':
        return this.leaveTrace(run, action)
      case 'change-music':
        return this.changeMusic(run, action)
      case 'change-mood':
        if (action.mood !== AS_THE_MAP && !isMapMood(action.mood)) {
          return this.skip(run, `the mood "${action.mood as string}"`, 'this version does not know it')
        }
        this.events.emit(EngineEvent.MOOD_CHANGE_REQUESTED, { mood: action.mood })
        this.moodAgeMs = 0
        return DONE
      case 'wait':
        if (action.ms <= 0) return DONE
        run.pending = { kind: 'timer', remainingMs: action.ms }
        return WAITING
      case 'heal':
        for (const playerId of this.healedBy(run)) {
          this.events.emit(EngineEvent.HEAL_REQUESTED, { amount: action.amount, playerId })
        }
        return DONE
      case 'equip':
        this.events.emit(EngineEvent.EQUIP_REQUESTED, {
          itemId: action.itemId,
          playerId: action.playerId ?? run.playerId,
        })
        return DONE
      case 'unequip':
        this.events.emit(EngineEvent.UNEQUIP_REQUESTED, {
          slot: action.slot,
          playerId: action.playerId ?? run.playerId,
        })
        return DONE
      case 'save-game':
        this.events.emit(EngineEvent.SAVE_POINT_REACHED, {})
        return DONE
      case 'open-bag': {
        const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
        // The generated list is entered like an `ask` answer's: the run carries on after it.
        const record = store?.record ?? { players: {} }
        return { kind: 'enter', actions: bagMenu(this.bagProject(), record, run.playerId) }
      }
      case 'if': {
        const store = this.scene ? SessionState.get(this.scene, GameSaveStateComponent) : undefined
        const state = runConditionState(store, thing ?? null, run.playerId)
        const given = handedOverFor(action)
        const isAnswered = given !== null && thing !== undefined && this.wasDone(run, given, thing)
        const branch =
          isAnswered || evaluateCondition(action.condition, state)
            ? action.then
            : this.withLockWords(action.otherwise ?? NO_ACTIONS, action.condition, state)
        // An empty branch is a question answered and nothing to do, not a frame to push.
        if (branch.length === 0) return DONE
        return { kind: 'enter', actions: branch, frameKind: 'branch' }
      }
      case 'repeat': {
        // The validator refuses a count outside the range; the clamp is
        // the runtime's own fence against a list another build wrote.
        const times = Math.min(Math.max(Math.trunc(action.times), 0), REPEAT_MAX_TIMES)
        if (times === 0 || action.actions.length === 0) return DONE
        return { kind: 'enter', actions: action.actions, frameKind: 'repeat', repeatLeft: times - 1 }
      }
      case 'stop':
        // Every frame goes, not just this one: "stop here" is about the
        // scene the player is watching, not about the block or the
        // routine it sits in.
        return END
      case 'end-game': {
        const ms = MOOD_SEEN_MS - this.moodAgeMs
        if (ms > 0) {
          // The night before the end would never be seen under the black. Once: a skip passes the wait over.
          this.moodAgeMs = Number.POSITIVE_INFINITY
          return { kind: 'enter', actions: [{ id: `${action.id}-mood`, type: 'wait', ms }, action] }
        }
        this.events.emit(EngineEvent.ENDING_REACHED, { text: action.text ?? '' })
        return END
      }
      case 'call-routine':
        return this.callRoutine(run, action.routineId)
      case 'camera-look-at':
        return this.lookAt(run, action)
      case 'move-route':
        return this.walk(run, action)
      case 'go-away':
        return this.sendAway(run, action)
      case 'friend-join':
        return this.bringAlong(run, action)
      case 'friend-leave':
        return this.sendHome(run, action)
      default:
        // A type of a newer version, from a file or from somebody else in the session. It is kept.
        return this.skip(run, `"${(action satisfies never as ActionData).type}"`, 'this version does not know it')
    }
  }

  /** Whose bags a step takes from. */
  private takenFrom({ playerId: starter }: ActionRunComponent, itemId: string, qty: number): readonly HandedOver[] {
    const { scene } = this
    const players = (scene && SessionState.get(scene, GameSaveStateComponent)?.record.players) ?? {}
    const seats = scene ? seatsOf(scene.engine).map(({ playerId }) => playerId) : []
    return handOver(players, seats, { starter, itemId, qty })
  }

  /** Whom a step heals: who set the list off. Where nobody did, all who play, or a night in a scene would leave one of them hurt. */
  private healedBy({ turn, playerId }: ActionRunComponent): readonly string[] {
    const heroes = turn === null && this.scene ? heroesIn(this.scene).map(whose) : []
    return heroes.length > 1 ? heroes : [playerId]
  }

  /** `actions` of a lock that stays shut, saying what it misses wherever it only says that it is locked. */
  private withLockWords(
    actions: readonly ActionData[],
    condition: Condition,
    state: ConditionState,
  ): readonly ActionData[] {
    const fallback = effectiveLanguages(this.languages).default
    const names = this.items.map(({ name }) => name)
    return actions.map((action) => {
      if (action.type !== 'show-text') return action
      const { text } = action
      const said = inEveryLanguage(
        (locale) => lockWords(resolveText(text, locale, fallback), condition, state, this.items, { locale, fallback }),
        this.languages,
        [text, ...names],
      )
      return { ...action, text: said }
    })
  }

  private changeMusic(run: ActionRunComponent, { to, soundId }: ChangeMusicAction): StepOutcome {
    if (to === 'sound' && !soundId) return this.skip(run, 'other music', 'no sound is picked')
    const music = to === 'sound' && soundId ? { soundId } : to === AS_THE_MAP ? AS_THE_MAP : null
    this.events.emit(EngineEvent.MUSIC_CHANGE_REQUESTED, { music })
    return DONE
  }

  private showText(run: ActionRunComponent, text: LocalizedText, speaker?: LocalizedText): StepOutcome {
    // Pending BEFORE the emit: a box with nothing to show closes inside
    // the emit, and that close must find the step already waiting.
    run.pending = { kind: 'ack', token: DIALOGUE_ACK }
    this.giveTurn(run)
    this.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text, speaker, number: ++this.said })
    return run.pending ? WAITING : DONE
  }

  /**
   * Make somebody walk, and wait for it unless the action says not to. A
   * route that starts always reports its end, so the wait is over at some
   * point; one that does not start is skipped, because nothing would ever
   * report it.
   */
  private walk(run: ActionRunComponent, action: MoveRouteAction): StepOutcome {
    const actor = this.walker(run, action)
    if (typeof actor === 'string') return this.skip(run, 'a walk', actor)
    if (action.steps.length === 0) return this.skip(run, 'a walk', 'it has no steps')
    const routeId = this.scene
      ? startMoveRoute(this.scene, actor, action.steps, { throughWalls: action.throughWalls, starter: run.playerId })
      : null
    if (routeId === null) return this.skip(run, 'a walk', 'it could not start')
    if (action.wait === false) return DONE
    // The route's end never comes before the call above has returned.
    run.pending = { kind: 'ack', token: moveRouteAck(routeId) }
    return WAITING
  }

  /**
   * Somebody is gone for good. They may have been away already (defeated, or
   * "only there when" does not hold): then nothing changes now, and they never
   * come again.
   */
  private sendAway(run: ActionRunComponent, { target, targetPlacementId }: GoAwayAction): StepOutcome {
    const body = run.owner
    if (target === 'this' && body?.has(PlayerComponent)) return this.skip(run, 'a leave', 'it is a hero')
    const placementId = target === 'this' ? body && listOwnerId(body) : targetPlacementId
    if (!placementId) return this.skip(run, 'a leave', 'nobody is picked')
    const gone = this.placed(placementId)
    if (typeof gone === 'string' && target === 'placement' && !placementById(this.map(), placementId)) {
      return this.skip(run, 'a leave', gone)
    }
    if (body?.get(PlacementIdComponent)?.id === placementId) this.leaveBody(run, body)
    this.events.emit(EngineEvent.THING_REMOVED, { placementId })
    // With the end of the tick, like a pickup: whoever set off the list may still be walking through the things.
    if (typeof gone !== 'string') this.scene?.world.entityManager.removeEntity(gone)
    return DONE
  }

  /** The list of whoever goes away is told to its end: it moves to an entity of its own before the body leaves. */
  private leaveBody(run: ActionRunComponent, body: Entity): void {
    // Only the body knows who the talk was with.
    this.tellOfTalk(body)
    const list = listWithoutBody(body)
    this.scene?.world.add(list)
    body.removeComponent(ActionRunComponent, true)
    list.addComponent(run)
  }

  private bringAlong(run: ActionRunComponent, action: FriendJoinAction): StepOutcome {
    const who = this.walker(run, action)
    if (typeof who === 'string') return this.skip(run, 'a friend', who)
    if (who.has(PlayerComponent)) return this.skip(run, 'a friend', 'it is a hero')
    if (isLineFullFor(who, this.scene?.world.entityManager.entities ?? [])) {
      // Said by the game and not by them, so nobody has talked to them. A skipped scene shows no text.
      return run.skipping ? DONE : this.showText(run, LINE_IS_FULL)
    }
    const { playerId } = run
    this.events.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: who.id, playerId, helps: action.helps })
    return DONE
  }

  private sendHome(run: ActionRunComponent, { target, entityId }: FriendLeaveAction): StepOutcome {
    const { playerId } = run
    if (target === 'person') {
      if (!entityId) return this.skip(run, 'a goodbye', 'nobody is picked')
      this.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId, person: entityId })
    } else if (target === 'this') {
      if (!run.owner) return this.skip(run, 'a goodbye', 'the thing is gone')
      this.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId, entityId: run.owner.id })
    } else this.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId })
    return DONE
  }

  private showSign(run: ActionRunComponent, action: ShowSignAction): StepOutcome {
    const { sign, spriteSetId, spriteId = 0 } = action
    if (!isHeadSign(sign)) return this.skip(run, `the sign "${sign as string}"`, 'this version does not know it')
    if (sign === 'own' && !spriteSetId) return this.skip(run, 'a sign', 'no picture is picked')
    const body = this.meantBy(run, action)
    if (typeof body === 'string') return this.skip(run, 'a sign', body)
    const who = bodyName(body)
    if (!who) return this.skip(run, 'a sign', 'nobody is there to have it')
    const picture = sign === 'own' && spriteSetId ? { spriteSetId, spriteId } : undefined
    this.events.emit(EngineEvent.SIGN_REQUESTED, { who, sign, ...(picture && { picture }) })
    return DONE
  }

  private leaveTrace(run: ActionRunComponent, action: LeaveTraceAction): StepOutcome {
    const { spriteSetId, spriteId = 0 } = action
    const tiles = Math.min(TRACE_MAX_TILES, Math.round(action.tiles))
    if (!spriteSetId) return this.skip(run, 'a trace', 'no picture is picked')
    if (!(tiles >= 1)) return this.skip(run, 'a trace', 'it lasts for no tile')
    const { playerId } = run
    this.events.emit(EngineEvent.TRACE_REQUESTED, { playerId, picture: { spriteSetId, spriteId }, tiles })
    return DONE
  }

  /** The body a step means by its `target`, or why there is none. */
  private meantBy(
    run: ActionRunComponent,
    { target, targetPlacementId }: Pick<ShowSignAction, 'target' | 'targetPlacementId'>,
  ): Entity | string {
    if (target === 'placement') return this.placed(targetPlacementId)
    if (target === 'player') return this.heroOf(run.playerId)
    return run.owner ?? 'the thing is gone'
  }

  /** Who a `move-route` walks or a `friend-join` brings along, or why nobody. */
  private walker(run: ActionRunComponent, action: MoveRouteAction | FriendJoinAction): Entity | string {
    const found = this.meantBy(run, action)
    if (typeof found === 'string') return found
    if ((found.get(MovementComponent)?.tilesPerSec ?? 0) > 0) return found
    return `"${found.get(PlacementIdComponent)?.id ?? action.target}" cannot walk`
  }

  /** The hero this player steers here, never somebody else's. */
  private heroOf(playerId: string): Entity | string {
    const hero = this.scene && heroOf(this.scene, playerId)
    return hero ?? `player "${playerId}" has no hero on this map`
  }

  /** The live thing with this placement id on the map of the run, or why there is none. */
  private placed(id: string | undefined): Entity | string {
    if (!id) return 'no thing is picked'
    // A picked-up or defeated thing is inactive before the world drops it.
    const thing = this.scene?.world.entityManager.entities.find(
      (entity) => entity.isActive && entity.get(PlacementIdComponent)?.id === id,
    )
    return thing ?? `"${id}" is not on this map`
  }

  /**
   * Point the run camera and wait while it travels and then stands. The
   * focus stays after the wait, until the next look or the end of the run.
   * `player` is a focus too, on the hero, so the way back eases like the way
   * there. A target that is not there is skipped without waiting.
   */
  private lookAt(run: ActionRunComponent, action: CameraLookAction): StepOutcome {
    const scene = this.scene
    const map = this.map()
    if (!scene || !map) return this.skip(run, 'a camera look', 'the scene has no map')
    let at: TileCoord | null = null
    if (action.target !== 'player') {
      const found =
        action.target === 'tile' ? tileTarget(action, map) : this.placementTile(action.targetPlacementId, map)
      if (typeof found === 'string') return this.skip(run, 'a camera look', found)
      at = found
    }
    // Clamped like `repeat`: the fence against a list another build wrote.
    const easeMs = Math.min(Math.max(action.easeMs ?? CAMERA_EASE_DEFAULT_MS, 0), CAMERA_EASE_MAX_MS)
    const holdMs = Math.min(Math.max(action.holdMs ?? CAMERA_HOLD_DEFAULT_MS, 0), CAMERA_HOLD_MAX_MS)
    const focus = new CameraFocusComponent(map.id, at?.tileX ?? null, at?.tileY ?? null, easeMs)
    // A skip can take several frames: moving the camera would flash each place it passes over.
    if (run.skipping) run.unseenLook = focus
    else SessionState.set(scene, focus)
    if (easeMs + holdMs <= 0) return DONE
    run.pending = { kind: 'timer', remainingMs: easeMs + holdMs }
    return WAITING
  }

  /** The tile a thing stands on NOW (it may have walked), or why there is none. */
  private placementTile(id: string | undefined, map: MapData): TileCoord | string {
    const thing = this.placed(id)
    if (typeof thing === 'string') return thing
    if (!(thing instanceof Actor)) return `"${id}" is not on this map`
    return actorTile(thing.pos.x, thing.pos.y, actorFootOffset(thing), map.tileWidth, map.tileHeight)
  }

  /** A step that cannot do anything is done; each reason is logged once per run, however often a loop comes by. */
  private skip(run: ActionRunComponent, what: string, why: string): StepOutcome {
    const message = `skipped ${what}: ${why}`
    if (!run.skipped.has(message)) {
      run.skipped.add(message)
      this.logger.warn(`[EventActionSystem] ${message}`)
    }
    return DONE
  }

  /**
   * Enter a routine's list, or refuse the call: log why once per run and
   * treat the step as done, so a mistake in one routine never strands the
   * scene around it.
   */
  private callRoutine(run: ActionRunComponent, routineId: string): StepOutcome {
    const routine = run.routines.find((r) => r.id === routineId)
    if (!routine) return this.refuseCall(run, routineId, 'the project has no such routine')
    if (run.frames.some((frame) => frame.routineId === routineId)) {
      return this.refuseCall(run, routineId, 'it is already running, and a routine cannot call itself')
    }
    if (routine.actions.length === 0) return DONE
    return { kind: 'enter', actions: routine.actions, frameKind: 'routine', routineId }
  }

  private refuseCall(run: ActionRunComponent, routineId: string, why: string): StepOutcome {
    return this.skip(run, `the call of routine "${routineId}"`, why)
  }
}

/** What the save calls a step that is only for the first time, inside a routine with the name of that. */
function onceKey(run: ActionRunComponent, action: ActionData, thing: string): string {
  return [thing, routineOf(run), action.id].filter((part) => part !== undefined).join('/')
}
