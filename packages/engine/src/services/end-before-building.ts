import type { Engine, EventEmitter, Scene } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { NothingBeginsComponent } from '../components/nothing-begins.component.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { hasBlockingRun } from './blocking-run.ts'
import { closeMenu } from './menu-state.ts'
import { isPlayerBusy } from './player-busy.ts'
import { canEndWithoutThem } from './scene-under-way.ts'

/** As in `endScene`. */
const MAX_UPDATES = 1000

/**
 * The player puts the game down to build, and nobody else is in it: a talk or a scene that runs
 * comes to its end as a skip brings it there, with everything it changes, while the hero still
 * stands in it. One that asks what only the player can answer, leads to another map or ends the
 * game stays open, and goes on when they play again. No other begins.
 *
 * Not from inside a frame of `scene`.
 */
export function endBeforeBuilding(scene: Scene, engine: Engine, events: EventEmitter<EngineEventMap>): void {
  closeMenu(scene)
  const isUnderWay = () => isPlayerBusy(scene) || hasBlockingRun(scene.world.entities)
  if (!isUnderWay()) return
  SessionState.set(scene, new NothingBeginsComponent())
  for (let update = 0; update < MAX_UPDATES && isUnderWay(); update++) {
    if (!canEndWithoutThem(scene, { staysHere: true })) break
    events.emit(EngineEvent.SCENE_END_REQUESTED, { choice: 'cancel' })
    scene.update(engine, 0)
  }
  // One that began to ask on the way is played again, and not passed over.
  for (const entity of scene.world.entities) {
    const run = entity.get(ActionRunComponent)
    if (run) Object.assign(run, { skipping: false, endsBy: null })
  }
  SessionState.unset(scene, NothingBeginsComponent)
}
