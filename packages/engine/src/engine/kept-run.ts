import type { BuilderView } from '../components/builder-away.component.ts'
import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import type { HeroStart } from '../services/hero-start.ts'
import type { Traces } from '../services/traces.ts'
import type { Seat } from '../utils/seats.ts'

/**
 * A run somebody builds alone in, while no engine plays it: the person looks at another page, and
 * the engine goes with the map. The world stands still meanwhile, and everybody who walks begins at
 * home again, as on any map one comes back to. Only in memory; what a person saves is a `SaveFile`.
 */
export interface KeptRun {
  readonly projectId: string
  /** The map they were on last. On it the hero is back where they stood while nobody looks elsewhere. */
  readonly mapId: string
  readonly view: BuilderView | null
  readonly stoodOn: ReadonlyMap<string, HeroStart>
  /** Everybody who plays at this device. */
  readonly company: readonly Seat[]
  readonly record: GameSaveRecord
  readonly traces: Traces
  readonly playTimeMs: number
}
