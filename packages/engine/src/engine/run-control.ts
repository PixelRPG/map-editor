import { type EventEmitter, type Engine as ExcaliburEngine, vec } from 'excalibur'
import { type BuilderView, BuilderAwayComponent } from '../components/builder-away.component.ts'
import {
  GameOverStateComponent,
  PausedComponent,
  SaveSessionComponent,
  TitleStateComponent,
  VisitGoesOnComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { playersOf } from '../game-systems/how-many-players.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { hasBlockingRun } from '../services/blocking-run.ts'
import { areFriendsIn, holdWorld, isBuiltAlone } from '../services/building-alone.ts'
import { forgetBuilder } from '../services/builder-leaves.ts'
import { endBeforeBuilding } from '../services/end-before-building.ts'
import { gamepadsNow } from '../services/gamepads.ts'
import { whose } from '../services/hero-arrival.ts'
import { freePlaceNear } from '../services/hero-places.ts'
import { heroesIn, standingOf } from '../services/heroes.ts'
import { waitFor } from '../services/map-waits.ts'
import { forgetCompany, isForSeveral, noteCompany } from '../services/play-along.ts'
import { noteSeats } from '../services/keyboard-seen.ts'
import { RunHome, setRunHome } from '../services/run-home.ts'
import { isRunPaused, resumeRun } from '../services/run-pause.ts'
import { areToolsHere, isWorldAlive, setToolsHere, setWorldAlive } from '../services/runtime-mode.ts'
import { SaveLoadFailure } from '../services/save-load.ts'
import type { SaveSlotId, SaveStore } from '../services/save-store.ts'
import { wakePauseButton } from '../services/scene-touch.ts'
import { forgetSeats, seatPlayers, seatsOf } from '../services/seats.ts'
import { resolveTitle } from '../services/title-config.ts'
import { refreshWallOverlayFor } from '../services/wall-overlay.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { seatsAgain } from '../utils/coming-in.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import type { KeptRun } from './kept-run.ts'
import type { ProjectLoader } from './project-loader.ts'

const viewOf = ({ camera }: MapScene): BuilderView => ({ x: camera.pos.x, y: camera.pos.y, zoom: camera.zoom })

/** To the pixel of the map: the canvas may have got another size by the tools around it. */
const isSameView = (a: BuilderView, b: BuilderView): boolean =>
  Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.zoom - b.zoom) < 0.01

/** How a run begins, where that is not as always. */
export interface RunStart {
  /**
   * Begin it for several: these sit down again, those whose device is there and as many as the
   * game is for. While somebody is missing, or for an empty list, the run asks first who plays along.
   * Means nothing in a game for one.
   */
  readonly company?: readonly Seat[]
}

interface Turn extends RunStart {
  readonly isSilent?: boolean
  /** The next run begins at once, so nobody sees the map as the editor shows it. */
  readonly isBetweenRuns?: boolean
  /** The tools stay: nobody plays yet. */
  readonly isBuilding?: boolean
}

export interface RunControlHost {
  readonly excalibur: ExcaliburEngine
  readonly events: EventEmitter<EngineEventMap>
  readonly loader: ProjectLoader
  activeScene(): MapScene | null
  localPlayerId(): string
  project(): GameProjectResource | null
  /** The saves of the loaded project; `null` on a host that cannot save. */
  saveStore(): SaveStore | null
  /** The scene went from the editor into a run or back. */
  turned(): void
}

/**
 * Begins and ends a run: from the editor, as a new game, from the title page
 * or from a save, and as the player asks for it in a menu. {@link ProjectLoader}
 * brings the map a run needs, `setWorldAlive` and `setToolsHere` turn the scene.
 */
export class RunControl {
  private whenFree?: Array<() => void>
  /** The project was changed since the run that is on took it. */
  private hasEdits = false

  constructor(private readonly host: RunControlHost) {
    this.hearBeginRequests()
  }

  /**
   * Toggle between editor and runtime mode on the active `MapScene`.
   * Ending a run shows the map as it was made; the next one goes on from
   * what the last remembers, see {@link newGame}. No-op without an active scene.
   */
  setOn(active: boolean, start: RunStart = {}): void {
    if (!active) this.host.loader.stopped()
    else if (!this.isOn()) this.host.loader.started()
    this.turn(active, start)
    this.tellIfFree()
  }

  /**
   * Whoever is at this device takes the tools into the run that is on, or puts
   * them away and plays again. The world goes on either way, for somebody alone as
   * for those who play along from other devices. No-op without a run.
   *
   * With the tools their hero is off the map. They come back on the free tile nearest to
   * the middle of what the builder sees then, or where they were if nobody looked elsewhere.
   *
   * Not from inside a frame.
   */
  build(isBuilding: boolean): void {
    const scene = this.host.activeScene()
    if (!scene || !isWorldAlive(scene) || areToolsHere(scene) === isBuilding) return
    const seen = viewOf(scene)
    if (isBuilding) this.putDown(scene)
    else this.takeUp(scene)
    setToolsHere(scene, isBuilding)
    if (isBuilding) {
      // A scene that led the camera elsewhere gave it back as it ended, and the person wants to build where they look.
      scene.camera.pos = vec(seen.x, seen.y)
      scene.camera.zoom = seen.zoom
      SessionState.set(scene, new BuilderAwayComponent(seen))
    }
    refreshWallOverlayFor(scene)
    this.host.turned()
    this.tellIfFree()
  }

  private putDown(scene: MapScene): void {
    const { excalibur } = this.host
    // Their pause held the world for everybody, and its menu is nobody's now.
    resumeRun(scene)
    if (!areFriendsIn(excalibur)) endBeforeBuilding(scene, excalibur, scene.mapEvents)
  }

  /** While the tools are still here, so nobody comes before everything is ready for them. */
  private takeUp(scene: MapScene): void {
    holdWorld(scene, false)
    this.takeEdits(scene)
    const away = SessionState.get(scene, BuilderAwayComponent)
    const now = viewOf(scene)
    if (!away || (away.view && isSameView(away.view, now))) return
    const { tileWidth, tileHeight } = scene.mapResource.mapData
    const middle = { x: now.x / tileWidth, y: now.y / tileHeight }
    away.comesTo = freePlaceNear(scene, scene.mapResource, middle)
  }

  /**
   * What was changed of the project while somebody built alone is in the world already, as far as it can be
   * seen there. The systems of the game read the rest as they begin, so they begin anew, in the same world
   * and with the same memory. Not while a list waits that only the old ones know.
   */
  private takeEdits(scene: MapScene): void {
    if (!this.hasEdits || !isBuiltAlone(scene) || hasBlockingRun(scene.world.entities)) return
    this.hasEdits = false
    this.host.loader.updateScene(scene)
    const saving = SessionState.get(scene, SaveSessionComponent)
    SessionState.set(scene, new VisitGoesOnComponent())
    scene.renewGameSystems()
    if (saving) SessionState.set(scene, saving)
    void this.host.loader.disposeAudio()
    void this.host.loader.loadAudio()
  }

  /** The project was changed. A run that is played keeps what it began with. */
  projectChanged(): void {
    const scene = this.host.activeScene()
    if (!scene) return
    const isAlive = isWorldAlive(scene)
    if (isAlive) this.hasEdits = true
    if (!isAlive || isBuiltAlone(scene)) this.host.loader.updateScene(scene)
  }

  /** What is needed to go on later, in another engine, with the run that is on; `null` when nobody is to. */
  keep(): KeptRun | null {
    const scene = this.host.activeScene()
    const project = this.host.project()
    if (!scene || !project || !isWorldAlive(scene) || areFriendsIn(this.host.excalibur) || this.isOver) return null
    const { view = viewOf(scene), stoodOn = [] } = SessionState.get(scene, BuilderAwayComponent) ?? {}
    const onTheMap = heroesIn(scene).map((hero) => [whose(hero), standingOf(hero)] as const)
    return {
      projectId: project.data.id,
      mapId: scene.mapResource.mapData.id,
      view,
      stoodOn: new Map([...stoodOn, ...onTheMap]),
      company: seatsOf(this.host.excalibur),
      playTimeMs: SessionState.get(scene, SaveSessionComponent)?.playTimeMs ?? 0,
      ...this.host.loader.remembered(scene),
    }
  }

  /** Go on with `run` on the map that is open, with the tools. `false` when it is of another project, or a run is on. */
  goOn(run: KeptRun): boolean {
    const scene = this.host.activeScene()
    if (!scene || isWorldAlive(scene) || run.projectId !== this.host.project()?.data.id) return false
    this.host.loader.remember(run)
    this.host.loader.started()
    this.seatAgain(run.company)
    const isSameMap = run.mapId === scene.mapResource.mapData.id
    const away = new BuilderAwayComponent(isSameMap ? run.view : null)
    if (isSameMap) for (const [playerId, at] of run.stoodOn) away.stoodOn.set(playerId, at)
    SessionState.set(scene, away)
    const seated = seatsOf(this.host.excalibur).map(({ playerId }) => playerId)
    for (const playerId of new Set([this.host.localPlayerId(), ...seated])) waitFor(scene, playerId, true)
    this.turn(true, { isBuilding: true })
    const saving = SessionState.get(scene, SaveSessionComponent)
    if (saving) saving.playTimeMs = run.playTimeMs
    return true
  }

  /** Whether the run that is on is over, or has not begun yet: then there is no world to build in. */
  get isOver(): boolean {
    const scene = this.host.activeScene()
    if (!scene) return false
    return (
      SessionState.get(scene, GameOverStateComponent) !== null || SessionState.get(scene, TitleStateComponent) !== null
    )
  }

  /** Resolves when nobody plays on the open map any more, so that everything of it may change; `null` when nobody does. */
  whenMapIsFree(): Promise<void> | null {
    if (this.isMapFree()) return null
    this.whenFree ??= []
    const waiting = this.whenFree
    return new Promise((resolve) => waiting.push(resolve))
  }

  /** The last friend left a run somebody builds in: it is theirs alone from now on. */
  friendsLeft(): void {
    this.tellIfFree()
  }

  private tellIfFree(): void {
    if (this.isMapFree()) for (const tell of this.whenFree?.splice(0) ?? []) tell()
  }

  private isMapFree(): boolean {
    const scene = this.host.activeScene()
    return !scene || !isWorldAlive(scene) || isBuiltAlone(scene)
  }

  /**
   * Begin a new game: nothing of the last run is left, neither what it
   * remembers nor what it did to the map, and the hero stands on the spawn
   * point of `mapId` (default: the map the game begins with). The open map
   * keeps its undo stack, selection and zoom.
   *
   * @returns `false` when there was nothing to begin or {@link setOn}
   * stopped it before it did. Rejects when the map cannot be loaded.
   */
  newGame(mapId?: string): Promise<boolean> {
    return this.host.loader.newGame(mapId, () => this.beginAnew())
  }

  /**
   * Begin a new game where the run that is on began: on that map, whatever
   * door or save it went through since. Without a run it begins on the open map.
   * Answers like {@link newGame}.
   */
  restart(start: RunStart = {}): Promise<boolean> {
    return this.host.loader.restart(() => this.beginAnew(start))
  }

  /**
   * What somebody who plays this project sees first: its title page, or the
   * game itself where `startup.title.skip` says so. For a host that runs a
   * finished game; an editor begins its test runs with {@link setOn}.
   * Answers like {@link newGame}.
   */
  openGame(): Promise<boolean> {
    const resource = this.host.project()
    const { skip, image } = resolveTitle(resource?.data.startup.title)
    setRunHome(this.host.excalibur, skip ? RunHome.Game : RunHome.Title)
    if (!resource || skip) return this.newGame()
    return this.host.loader.newGame(undefined, () => {
      this.beginAnew({ isSilent: true })
      const scene = this.host.activeScene()
      if (!scene) return
      SessionState.set(scene, new TitleStateComponent(image && resource.resolvePath(image.path)))
      // From here to the first page too.
      if (!isRunPaused(scene)) SessionState.set(scene, new PausedComponent(false))
    })
  }

  /** Go on from what is in a slot: {@link loadSave} with the reading before it. Never rejects. */
  async loadSlot(slotId: SaveSlotId): Promise<SaveLoadFailure | null> {
    const store = this.host.saveStore()
    const content = await store?.read(slotId).catch(() => null)
    if (content && 'file' in content) return this.loadSave(content.file, slotId)
    this.host.events.emit(EngineEvent.SAVE_LOAD_FAILED, { reason: SaveLoadFailure.NoSave, slotId })
    return SaveLoadFailure.NoSave
  }

  /**
   * Go on from a save, in the place of a run that is on or from the editor.
   * Never rejects. The answer is `null` or why not, and then nothing has
   * changed; it is also announced, as `SAVE_LOADED` or `SAVE_LOAD_FAILED`.
   *
   * @param slotId where `file` was read. A save by itself may then write over
   * a newer build's save there: it is the one the player went on with.
   * @param company those who sat at this device in the run `file` is from, where the
   * device does not know them any more. Without it whoever sits there now goes on.
   */
  loadSave(file: SaveFile, slotId?: SaveSlotId, { company }: RunStart = {}): Promise<SaveLoadFailure | null> {
    wakePauseButton(this.host.excalibur)
    return company ? this.loadWith(company, file, slotId) : this.host.loader.loadSave(file, slotId)
  }

  private async loadWith(
    company: readonly Seat[],
    file: SaveFile,
    slotId?: SaveSlotId,
  ): Promise<SaveLoadFailure | null> {
    const { excalibur, loader } = this.host
    let before: readonly Seat[] | null = null
    let asks = false
    const why = await loader.loadSave(file, slotId, () => {
      before = seatsOf(excalibur)
      asks = !this.seatAgain(company)
    })
    if (why !== null && before) seatPlayers(excalibur, before, this.host.localPlayerId())
    if (why === null && asks) this.host.activeScene()?.mapEvents.emit(EngineEvent.COMPANY_WANTED, {})
    return why
  }

  /** Begin a run the way the player asked for in a menu; the systems have no engine to ask. */
  private hearBeginRequests(): void {
    const begin = (beginning: Promise<boolean>) =>
      beginning.catch((error: unknown) => {
        const cause = error instanceof Error ? error : new Error(String(error))
        this.host.events.emit(EngineEvent.ERROR, { message: 'The game could not begin', cause })
      })
    this.host.events.on(EngineEvent.NEW_GAME_REQUESTED, ({ here }) => {
      void begin(here ? this.restart() : this.newGame())
    })
    this.host.events.on(EngineEvent.TITLE_REQUESTED, () => void begin(this.openGame()))
    this.host.events.on(EngineEvent.LOAD_REQUESTED, ({ slotId }) => void this.loadSlot(slotId))
  }

  private beginAnew(start: Turn = {}): void {
    if (this.isOn()) this.turn(false, { isBetweenRuns: true })
    this.host.activeScene()?.forgetRun()
    this.turn(true, start)
  }

  private turn(
    active: boolean,
    { isSilent = false, isBetweenRuns = false, isBuilding = false, company }: Turn = {},
  ): void {
    const scene = this.host.activeScene()
    if (!scene) return
    const isTurning = active !== this.isOn()
    if (isTurning && !isBuilding) forgetBuilder(scene)
    let asks = false
    if (active && isTurning) {
      this.hasEdits = false
      this.host.loader.updateScene(scene)
      // Before the systems, which put a hero for each seat where the run begins.
      asks = company !== undefined && !this.seatAgain(company)
      // Or the systems would bring somebody who builds where a run begins, and write that down.
      if (isBuilding) setWorldAlive(scene, true)
      scene.renewGameSystems()
    }
    // Who plays along does so for one run in the editor; a new game or a save goes on with everybody.
    if (!active && !isBetweenRuns && isForSeveral(this.host.excalibur)) {
      forgetCompany(this.host.excalibur)
      forgetSeats(this.host.excalibur)
    }
    // Sound lives only as long as a run: a run builds it, ending the run closes it.
    if (!active) void this.host.loader.disposeAudio()
    else if (!isSilent) void this.host.loader.loadAudio()
    // Play and Stop turn both: the tools go before the world begins and come after it has ended.
    if (active && !isBuilding) setToolsHere(scene, false)
    setWorldAlive(scene, active)
    if (!active) setToolsHere(scene, true)
    refreshWallOverlayFor(scene)
    if (active) wakePauseButton(this.host.excalibur)
    // What was edited while the run was on waited until here.
    if (!active) this.host.loader.updateScene(scene)
    this.host.turned()
    // With them goes or comes the placement chrome (cell frames + logic
    // markers), so a playtest shows only the real sprites.
    if (isTurning && isBetweenRuns) scene.removeThings()
    else if (isTurning) scene.rebuildThings()
    if (asks) scene.mapEvents.emit(EngineEvent.COMPANY_WANTED, {})
  }

  /** `false` when somebody is missing. In a game for one nobody is. */
  private seatAgain(company: readonly Seat[]): boolean {
    const { excalibur } = this.host
    const most = playersOf(this.host.project()?.data ?? {})
    if (most < 2) return true
    const pads = gamepadsNow(excalibur)
    const { seats, isEverybody } = seatsAgain(company, most, pads)
    const playerId = this.host.localPlayerId()
    seatPlayers(
      excalibur,
      seats.map((seat, i) => (i === 0 ? { ...seat, playerId } : seat)),
      playerId,
    )
    noteSeats(excalibur)
    noteCompany(excalibur, pads, null)
    return isEverybody
  }

  private isOn(): boolean {
    const scene = this.host.activeScene()
    return scene !== null && isWorldAlive(scene)
  }
}
