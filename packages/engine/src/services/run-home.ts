import type { Engine as ExcaliburEngine, EventEmitter, Scene } from 'excalibur'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/** Where a run was begun from, and so where it leads back to. */
export enum RunHome {
  /** The title page of the game. */
  Title = 'title',
  /** The game itself, which has no title page. */
  Game = 'game',
  /** A map somebody tries out in the editor. */
  Map = 'map',
}

const homes = new WeakMap<ExcaliburEngine, RunHome>()

/** Only `Engine.openGame` says so; every other run is one on a map. */
export function setRunHome(engine: ExcaliburEngine, home: RunHome): void {
  homes.set(engine, home)
}

export function runHome(engine: ExcaliburEngine): RunHome {
  return homes.get(engine) ?? RunHome.Map
}

/** End the run for good: back to the title page where the game has one, else out of the host. */
export function leaveRun(scene: Scene, events: EventEmitter<EngineEventMap>): void {
  const home = runHome(scene.engine)
  events.emit(home === RunHome.Title ? EngineEvent.TITLE_REQUESTED : EngineEvent.QUIT_REQUESTED, {})
}
