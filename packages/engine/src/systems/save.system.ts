import { type EventEmitter, Logger, type Scene, System, SystemType, type World } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { DefeatListComponent } from '../components/defeat-list.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { TitleStateComponent } from '../components/title-state.component.ts'
import { VisitBegunComponent } from '../components/visit-begun.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { hasAutoListWaiting } from '../services/auto-list.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { hasDefeatListWaiting } from '../services/defeat-list.ts'
import { heldInTheMiddle } from '../services/end-scene.ts'
import { hasStoryEnded } from '../services/run-over.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { type SaveFailure, SaveImpossible, SaveRefusal, saveRefusal } from '../services/save-refusal.ts'
import { captureSnapshot, restHeroes } from '../services/save-snapshot.ts'
import {
  headerOf,
  isNewer,
  type SaveHeader,
  type SaveHost,
  type SaveSlotId,
  SaveWrite,
  writeRefusal,
} from '../services/save-store.ts'
import { saveSessionOfRun } from '../services/save-session.ts'
import { isPutAway, mapsOfRun, shownMapOf } from '../services/scene-life.ts'
import { isSceneUnderWay } from '../services/scene-under-way.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** So often a save that waits for another map looks there again. */
const LOOK_AGAIN_MS = 250

type SaveWish = Pick<EngineEventMap[EngineEvent.SAVE_REQUESTED], 'replace' | 'rested'> &
  Pick<EngineEventMap[EngineEvent.SAVE_WRITTEN], 'byStep'>

/**
 * Takes a save when somebody asks (`SAVE_REQUESTED`), and by itself into the
 * `auto` slot at a rest point (`SAVE_POINT_REACHED`) and after a door, when the
 * `auto` lists of the map are over. What else it saves by itself is up to
 * `MomentSaveSystem`, which asks like anybody. Every
 * request is answered by `SAVE_WRITTEN` or `SAVE_FAILED`.
 *
 * Whichever map of the run is asked takes the save of all of them, so what is under way on
 * another one holds it up as well: a save by itself waits for that. One somebody asks for
 * is refused, or if that map is held, brings it to its end first ({@link endScene}).
 *
 * It only hears events; per frame it has nothing to do but to look whether others are done,
 * while a save waits for them. The save is taken
 * when the tick that asked is over: every system is done with it then, and
 * asking twice writes once. Design: `docs/concepts/save-record.md` § Saving.
 */
export class SaveSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly logger = Logger.getInstance()
  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** The slots asked for in this tick, and what may be written over there. */
  private readonly asked = new Map<SaveSlotId, SaveWish>()
  private scheduled = false
  /** A save by itself waits for another map; `null` = none does. */
  private untilLookMs: number | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly mapResource: MapResource,
    private readonly registry: ComponentSpecRegistry,
    private readonly localPlayerId: string,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    SessionState.set(scene, new SaveSessionComponent())

    const { entityRemoved$ } = world.queryManager.createQuery([ActionRunComponent])
    const runEnded = () => this.autosaveIfDue()
    entityRemoved$.subscribe(runEnded)
    // One with nothing to do ends without a run.
    const { entityRemoved$: defeatListRemoved$ } = world.queryManager.createQuery([DefeatListComponent])
    defeatListRemoved$.subscribe(runEnded)

    this.subscriptions.add(
      () => entityRemoved$.unsubscribe(runEnded),
      () => defeatListRemoved$.unsubscribe(runEnded),
      this.events.on(EngineEvent.SAVE_REQUESTED, ({ slotId, replace, rested }) => {
        // While a door swaps the maps, the one that is left hears on for a moment. It saves nothing more.
        if (isPutAway(scene)) return
        this.asked.set(slotId, { replace: replace ?? this.asked.get(slotId)?.replace, rested })
        this.schedule()
      }),
      this.events.on(EngineEvent.SAVE_POINT_REACHED, () => {
        const session = SessionState.get(scene, SaveSessionComponent)
        if (!session || !isRuntimeModeActive(scene)) return
        session.autosaveDue = true
        session.askedByStep = true
        this.schedule()
      }),
      this.events.on(EngineEvent.MAP_LOADED, () => this.autosaveIfDue()),
      SessionState.subscribe(scene, VisitBegunComponent, () => this.autosaveIfDue()),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        const session = SessionState.get(scene, SaveSessionComponent)
        // One that still waited belongs to the run that is over.
        if (mode || !session) return
        session.autosaveDue = false
        session.askedByStep = false
        session.momentDue = false
      }),
      this.events.on(EngineEvent.TELEPORT_REQUESTED, () => this.setLeaving(true)),
      // The other side could not be loaded, so the player is still here.
      this.events.on(EngineEvent.ERROR, () => {
        this.setLeaving(false)
        this.autosaveIfDue()
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.asked.clear()
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    if (this.untilLookMs === null) return
    this.untilLookMs -= elapsedMs
    if (this.untilLookMs > 0) return
    this.untilLookMs = null
    this.autosaveIfDue()
  }

  private setLeaving(leaving: boolean): void {
    const session = this.scene && SessionState.get(this.scene, SaveSessionComponent)
    if (session) session.leaving = leaving
  }

  private autosaveIfDue(): void {
    if (this.scene && SessionState.get(this.scene, SaveSessionComponent)?.autosaveDue) this.schedule()
  }

  private schedule(): void {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.takeSaves()
    })
  }

  /** A list is running, or one of the map or of somebody defeated is about to. */
  private isListLeft(scene: Scene): boolean {
    const { entities } = scene.world
    return hasAutoListWaiting(scene) || hasBlockingRun(entities) || hasDefeatListWaiting(entities)
  }

  private takeSaves(): void {
    const scene = this.scene
    const session = scene && SessionState.get(scene, SaveSessionComponent)
    if (!scene || !session) return
    // The end of the story writes nothing: "Continue" leads back to before it, and not into it again.
    if (hasStoryEnded(scene)) session.autosaveDue = session.askedByStep = false
    const isDue = session.autosaveDue && !session.leaving && !this.isListLeft(scene)
    if (isDue && mapsOfRun(scene).some((map) => map !== scene && isSceneUnderWay(map))) {
      this.untilLookMs = LOOK_AGAIN_MS
    } else if (isDue) {
      session.autosaveDue = false
      // Without permission to write over a save of another run: nobody is there to be asked.
      // A door keeps the hearts as they are, also when another save was wanted in this tick.
      if (isRuntimeModeActive(scene)) {
        const byStep = session.askedByStep ? { byStep: true as const } : {}
        this.asked.set('auto', { replace: this.asked.get('auto')?.replace, ...byStep })
      }
      session.askedByStep = false
    }
    const run = saveSessionOfRun(scene) ?? session
    if (this.asked.has('auto')) {
      run.momentDue = false
      run.msSinceAutosave = 0
      run.movedSinceAutosave = false
    }
    const asked = [...this.asked]
    this.asked.clear()
    for (const [slotId, wish] of asked) void this.save(scene, run, slotId, wish)
  }

  private async save(
    scene: Scene,
    session: SaveSessionComponent,
    slotId: SaveSlotId,
    { replace, rested, byStep }: SaveWish,
  ): Promise<void> {
    const asker = byStep ? { byStep } : {}
    const fail = (reason: SaveFailure) => void this.events.emit(EngineEvent.SAVE_FAILED, { slotId, reason, ...asker })
    const host = this.host
    const reason = this.whyNot(scene)
    if (reason) return fail(reason)
    const store = host?.store()
    if (!host || !store) return fail(SaveImpossible.NoStore)

    let result: SaveWrite
    let header: SaveHeader | null = null
    const savedAt = new Date().toISOString()
    try {
      if (heldInTheMiddle(scene).length > 0) {
        // One that nobody asked for waits till they are back.
        if (slotId === 'auto') return fail(SaveRefusal.Busy)
        // What is over cannot be taken back, so the slot has to be free for it.
        const taken = writeRefusal(
          await store.read(slotId),
          replace ?? this.replaces(session, slotId, this.fileOf(scene, session, host, savedAt)),
        )
        const why = taken ?? this.endHeld(scene)
        if (why) return fail(why)
      }
      const file = this.fileOf(scene, session, host, savedAt)
      if (rested) restHeroes(file.record)
      header = headerOf(file)
      result = await store.write(slotId, file, replace ?? this.replaces(session, slotId, file))
    } catch (error) {
      this.logger.error(`[SaveSystem] slot ${slotId} could not be saved:`, error)
      result = SaveWrite.Failed
    }
    if (result !== SaveWrite.Written || !header) return fail(result === SaveWrite.Written ? SaveWrite.Failed : result)
    session.saves.slots.add(slotId)
    session.saves.lastSavedAt = Date.parse(savedAt)
    this.events.emit(EngineEvent.SAVE_WRITTEN, { slotId, savedAt, header, ...asker })
  }

  private whyNot(scene: Scene): SaveFailure | null {
    // Behind the title page and after the end nobody plays, and that run would take the place of a real one.
    const isPlayed =
      isRuntimeModeActive(scene) && !SessionState.get(scene, TitleStateComponent) && !hasStoryEnded(scene)
    if (!isPlayed) return SaveImpossible.NoRun
    return saveRefusal(scene, { isGuest: this.host?.isGuest() ?? false, localPlayerId: this.localPlayerId })
  }

  /** Bring what is under way on the maps that are held to its end, or say why there is no save. */
  private endHeld(scene: Scene): SaveFailure | null {
    // It took a moment to look into the slot, and the run may have gone on elsewhere.
    const reason = this.whyNot(scene)
    if (reason) return reason
    const isOver = heldInTheMiddle(scene).every((map) => map.endWhatIsUnderWay('cancel'))
    return isOver ? this.whyNot(scene) : SaveRefusal.Away
  }

  /** The player chose to go on with a newer build's save, and what this run writes stays one. */
  private replaces(
    { saves }: SaveSessionComponent,
    slotId: SaveSlotId,
    file: SaveFile,
  ): SaveWrite.HoldsNewer | undefined {
    return isNewer(file) && saves.slots.has(slotId) ? SaveWrite.HoldsNewer : undefined
  }

  private fileOf(scene: Scene, session: SaveSessionComponent, host: SaveHost, savedAt: string): SaveFile {
    const map = this.shownMapData(scene)
    return {
      // What a newer build put into the header stays there.
      ...session.saves.header,
      projectId: host.projectId,
      projectName: host.projectName,
      savedAt,
      // A rename changes the project and not the file of the map.
      mapName: (map && (host.mapName(map.id) || map.name)) || '',
      playTimeMs: Math.round(session.playTimeMs),
      playerId: this.localPlayerId,
      record: captureSnapshot(scene, this.registry),
    }
  }

  /** The map the first player is on, where a load goes on. */
  private shownMapData(scene: Scene): MapData | undefined {
    const shown = shownMapOf(scene)
    const shows = shown === scene ? this.mapResource : (shown as Scene & { mapResource?: MapResource }).mapResource
    return shows?.mapData
  }
}
