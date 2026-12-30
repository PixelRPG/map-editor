import { memorySaves, type Seat } from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'

/** The part of the engine widget a test run needs. */
export type TestRunEngine = Pick<Engine, 'restart' | 'setRuntimeMode' | 'setSaveStore' | 'seats'>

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

  private company: readonly Seat[] = []
  /** The run that is on was begun as several. */
  private isAsSeveral = false

  constructor(private readonly engine: () => TestRunEngine | null) {}

  /** Play on the open map, or stop. */
  setPlaying(playing: boolean, asSeveral = false): void {
    const engine = this.engine()
    if (!engine) return
    if (playing) this.giveSaves(engine)
    // Ending the run forgets who sat there.
    else this.noteCompany(engine)
    this.isAsSeveral = playing && asSeveral
    engine.setRuntimeMode(playing, this.isAsSeveral ? { company: this.company } : undefined)
    if (!playing) this.dropSaves(engine)
  }

  /** A new game: during a run where it began, else on the open map. `false` when none began. */
  async beginAnew(asSeveral = false): Promise<boolean> {
    const engine = this.engine()
    if (!engine) return false
    this.giveSaves(engine)
    if (!asSeveral) return engine.restart()
    // Whoever plays right now goes on; the run before may have been one player's.
    if (engine.seats.length > 1) this.company = engine.seats
    this.isAsSeveral = true
    return engine.restart({ company: this.company })
  }

  /** Another project is open: nobody knows who plays that one. */
  forgetCompany(): void {
    this.company = []
  }

  private noteCompany(engine: TestRunEngine): void {
    if (this.isAsSeveral) this.company = engine.seats
  }

  private giveSaves(engine: TestRunEngine): void {
    if (this.holder === engine) return
    this.holder = engine
    engine.setSaveStore(memorySaves())
  }

  private dropSaves(engine: TestRunEngine): void {
    this.holder = null
    engine.setSaveStore(null)
  }
}
