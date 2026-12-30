import type { EventEmitter, Engine as ExcaliburEngine } from 'excalibur'
import { PausedComponent, TitleStateComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { forgetCompany, isForSeveral } from '../services/play-along.ts'
import { RunHome, setRunHome } from '../services/run-home.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { applyRuntimeMode, isRuntimeModeActive } from '../services/runtime-mode.ts'
import { SaveLoadFailure } from '../services/save-load.ts'
import type { SaveSlotId, SaveStore } from '../services/save-store.ts'
import { wakePauseButton } from '../services/scene-touch.ts'
import { forgetSeats } from '../services/seats.ts'
import { resolveTitle } from '../services/title-config.ts'
import { refreshWallOverlayFor } from '../services/wall-overlay.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'

export interface RunControlHost {
  readonly excalibur: ExcaliburEngine
  readonly events: EventEmitter<EngineEventMap>
  readonly loader: ProjectLoader
  activeScene(): MapScene | null
  project(): GameProjectResource | null
  /** The saves of the loaded project; `null` on a host that cannot save. */
  saveStore(): SaveStore | null
  /** The scene went from the editor into a run or back. */
  turned(): void
}

/**
 * Begins and ends a run: from the editor, as a new game, from the title page
 * or from a save, and as the player asks for it in a menu. {@link ProjectLoader}
 * brings the map a run needs, `applyRuntimeMode` turns the scene.
 */
export class RunControl {
  private atRunEnd?: Array<() => void>

  constructor(private readonly host: RunControlHost) {
    this.hearBeginRequests()
  }

  /**
   * Toggle between editor and runtime mode on the active `MapScene`.
   * Ending a run shows the map as it was made; the next one goes on from
   * what the last remembers, see {@link newGame}. No-op without an active scene.
   */
  setOn(active: boolean): void {
    if (!active) this.host.loader.stopped()
    else if (!this.isOn()) this.host.loader.started()
    this.turn(active)
    if (!active) for (const tell of this.atRunEnd?.splice(0) ?? []) tell()
  }

  /** Resolves when the run that is on ends; `null` when none is. */
  whenEnds(): Promise<void> | null {
    if (!this.isOn()) return null
    this.atRunEnd ??= []
    const waiting = this.atRunEnd
    return new Promise((resolve) => waiting.push(resolve))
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
  restart(): Promise<boolean> {
    return this.host.loader.restart(() => this.beginAnew())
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
      this.beginAnew(false)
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
   */
  loadSave(file: SaveFile, slotId?: SaveSlotId): Promise<SaveLoadFailure | null> {
    wakePauseButton(this.host.excalibur)
    return this.host.loader.loadSave(file, slotId)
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

  private beginAnew(withSound = true): void {
    if (this.isOn()) this.turn(false, false, true)
    this.host.activeScene()?.forgetRun()
    this.turn(true, withSound)
  }

  /** `isBetweenRuns`: the next run begins at once, so nobody sees the map as the editor shows it. */
  private turn(active: boolean, withSound = true, isBetweenRuns = false): void {
    const scene = this.host.activeScene()
    if (!scene) return
    const isTurning = active !== this.isOn()
    if (active && isTurning) {
      this.host.loader.updateScene(scene)
      scene.renewGameSystems()
    }
    // Who plays along does so for one run in the editor; a new game or a save goes on with everybody.
    if (!active && !isBetweenRuns && isForSeveral(this.host.excalibur)) {
      forgetCompany(this.host.excalibur)
      forgetSeats(this.host.excalibur)
    }
    // Sound lives only as long as a run: a run builds it, ending the run closes it.
    if (!active) this.host.loader.disposeAudio()
    else if (withSound) void this.host.loader.loadAudio()
    applyRuntimeMode(scene, active)
    refreshWallOverlayFor(scene)
    if (active) wakePauseButton(this.host.excalibur)
    // What was edited while the run was on waited until here.
    if (!active) this.host.loader.updateScene(scene)
    this.host.turned()
    // With them goes or comes the placement chrome (cell frames + logic
    // markers), so a playtest shows only the real sprites.
    if (isTurning && isBetweenRuns) scene.removeThings()
    else if (isTurning) scene.rebuildThings()
  }

  private isOn(): boolean {
    const scene = this.host.activeScene()
    return scene !== null && isRuntimeModeActive(scene)
  }
}
