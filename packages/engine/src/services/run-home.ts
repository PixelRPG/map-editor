import type { Engine as ExcaliburEngine, EventEmitter, Scene } from 'excalibur'
import { canQuit } from './host-quit.ts'
import { looksOn } from './looks-on.ts'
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

/** End the run for good: back to the title page where the game has one, else out of the host. The run of another device is only left. */
export function leaveRun(scene: Scene, events: EventEmitter<EngineEventMap>): void {
  const home = looksOn(scene) ? RunHome.Map : runHome(scene.engine)
  events.emit(home === RunHome.Title ? EngineEvent.TITLE_REQUESTED : EngineEvent.QUIT_REQUESTED, {})
}

/** Whether {@link leaveRun} leads anywhere. A page in a browser that skips its title has nowhere to go to. */
export function canLeaveRun(scene: Scene): boolean {
  const { engine } = scene
  return canQuit(engine) || (runHome(engine) === RunHome.Title && !looksOn(scene))
}
