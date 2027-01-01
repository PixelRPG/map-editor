import { type KeptRun, memorySaves, type OpenSaveStore, type SaveFile, type Seat } from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'

import { scopedLogger } from './collab-log.ts'

const log = scopedLogger('test-run')

/** The part of the engine widget a test run needs. */
export type TestRunEngine = Pick<
  Engine,
  | 'areToolsHere'
  | 'buildInRun'
  | 'friendsLeft'
  | 'goOnWith'
  | 'holdWorld'
  | 'isRunOver'
  | 'isWorldAlive'
  | 'isWorldHeld'
  | 'keepRun'
  | 'loadSave'
  | 'restart'
  | 'setRuntimeMode'
  | 'setSaveStore'
  | 'setShowBeginning'
  | 'seats'
>

/**
 * A run in the maker. It can save and load like the finished game, but only
 * into memory: the saves are there as long as the run is, Restart included,
 * and never on the disk, where the player's real ones are.
 *
 * A run "as several" begins with those who played the last such run, so nobody
 * says anew who plays with what for every small change. That is remembered here
 * alone, until another project is open; any other run is one player's.
 */
export class TestRun {
  /** The engine that has the saves; a new widget has none yet. */
  private holder: TestRunEngine | null = null
  private saves: OpenSaveStore | null = null

  private company: readonly Seat[] = []
  /** Who played at this device when the last run ended. */
  private sat: readonly Seat[] = []
  /** The run that is on was begun as several. */
  private isAsSeveral = false
  /** What the next engine goes on with, and its saves; `null` while no run waits for that. */
  private kept: { readonly run: KeptRun; readonly saves: OpenSaveStore | null } | null = null

  constructor(
    private readonly engine: () => TestRunEngine | null,
    /** Hears of every save of the run that is on, and `null` when another one begins or none is on any more. */
    private readonly saved: (text: string | null) => void = () => {},
  ) {}

  /**
   * Who plays at this device, or did in the run before while the game is being built.
   * `undefined`: one alone, or nobody.
   */
  get whoIsHere(): readonly Seat[] | undefined {
    const here = (this.holder?.seats ?? this.sat).filter(({ source }) => source.kind !== 'line')
    return here.length > 1 ? here : undefined
  }

  /** Play on the open map, or stop. */
  setPlaying(playing: boolean, asSeveral = false): void {
    const engine = this.engine()
    if (!engine) return
    this.kept = null
    if (playing) this.giveSaves(engine)
    // Ending the run forgets who sat there.
    else this.noteCompany(engine)
    this.isAsSeveral = playing && asSeveral
    engine.setRuntimeMode(playing, this.isAsSeveral ? { company: this.company } : undefined)
    if (!playing) this.dropSaves(engine)
  }

  /** Whether the person here has the tools in a run that is on: the engine's two answers, and nothing kept here. */
  get isBuilding(): boolean {
    const engine = this.engine()
    return !!engine && engine.isWorldAlive() && engine.areToolsHere()
  }

  /** Take the tools into the run that is on, or put them away and play again. */
  setBuilding(isBuilding: boolean): void {
    this.engine()?.buildInRun(isBuilding)
  }

  /** Whether the run that is on has come to its end, so that there is no world to build in. */
  get isOver(): boolean {
    return this.engine()?.isRunOver() ?? false
  }

  get isHeld(): boolean {
    return this.engine()?.isWorldHeld() ?? false
  }

  /** Hold the world while one builds alone in it, or let it go on. */
  hold(isHeld: boolean): void {
    this.engine()?.holdWorld(isHeld)
  }

  /** While one builds in it, show the map as the game begins, or the world as it is by now. */
  showBeginning(isShown: boolean): void {
    this.engine()?.setShowBeginning(isShown)
  }

  /** The last friend left a run that is built in. */
  friendsLeft(): void {
    this.engine()?.friendsLeft()
  }

  /** The engine goes with its page: what somebody plays alone goes on in the next one, see {@link takeUp}. */
  putAway(): void {
    const engine = this.engine()
    const run = engine?.keepRun() ?? null
    if (!engine || !run) return
    this.noteCompany(engine)
    this.kept = { run, saves: this.saves }
  }

  /** A new engine shows a map: the run that waits for one goes on in it, with the tools. `false` when none does. */
  takeUp(): boolean {
    const { kept } = this
    const engine = this.engine()
    this.kept = null
    if (!kept || !engine?.goOnWith(kept.run)) return false
    this.holder = engine
    this.saves = kept.saves
    engine.setSaveStore(kept.saves)
    return true
  }

  /** A new game: during a run where it began, else on the open map. `false` when none began. */
  async beginAnew(asSeveral = false): Promise<boolean> {
    const engine = this.engine()
    if (!engine) return false
    this.kept = null
    this.giveSaves(engine)
    if (!asSeveral) return engine.restart()
    // Whoever plays right now goes on; the run before may have been one player's.
    if (engine.seats.length > 1) this.company = engine.seats
    this.isAsSeveral = true
    return engine.restart({ company: this.company })
  }

  /** Go on from the save of a run that broke off, with those who played it at this device. `false` when it does not load. */
  async goOn(save: SaveFile, company?: readonly Seat[]): Promise<boolean> {
    const engine = this.engine()
    if (!engine) return false
    this.kept = null
    this.giveSaves(engine)
    // Whoever loses before the next save goes on from this one, too.
    await this.saves?.(save.projectId)?.write('auto', save)
    const why = await engine.loadSave(save, 'auto', company && { company })
    if (why === null) {
      this.isAsSeveral = company !== undefined
      return true
    }
    log.warn(`a run cannot go on: ${why}`)
    this.dropSaves(engine)
    return false
  }

  /** Another project is open: nobody knows who plays that one, and no run of it waits. */
  forgetCompany(): void {
    this.kept = null
    this.company = []
    this.sat = []
  }

  private noteCompany(engine: TestRunEngine): void {
    this.sat = engine.seats
    if (this.isAsSeveral) this.company = engine.seats
  }

  private giveSaves(engine: TestRunEngine): void {
    if (this.holder === engine) return
    this.holder = engine
    this.saved(null)
    this.saves = memorySaves(this.saved)
    engine.setSaveStore(this.saves)
  }

  private dropSaves(engine: TestRunEngine): void {
    this.holder = null
    this.saves = null
    engine.setSaveStore(null)
    this.saved(null)
  }
}
