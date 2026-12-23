import { memorySaves } from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'

/** The part of the engine widget a test run needs. */
export type TestRunEngine = Pick<Engine, 'currentMapId' | 'newGame' | 'setRuntimeMode' | 'setSaveStore'>

/**
 * A run in the maker. It can save and load like the finished game, but only
 * into memory: the saves are there as long as the run is, Restart included,
 * and never on the disk, where the player's real ones are.
 */
export class TestRun {
  /** The engine that has the saves; a new widget has none yet. */
  private holder: TestRunEngine | null = null

  constructor(private readonly engine: () => TestRunEngine | null) {}

  /** Play on the open map, or stop. */
  setPlaying(playing: boolean): void {
    const engine = this.engine()
    if (!engine) return
    if (playing) this.giveSaves(engine)
    engine.setRuntimeMode(playing)
    if (!playing) this.dropSaves(engine)
  }

  /** A new game on the open map, during a run or not. `false` when none began. */
  async beginAnew(): Promise<boolean> {
    const engine = this.engine()
    if (!engine) return false
    this.giveSaves(engine)
    return engine.newGame(engine.currentMapId ?? undefined)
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
