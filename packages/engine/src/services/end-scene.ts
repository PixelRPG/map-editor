import type { Engine, Scene } from 'excalibur'
import type { SceneChoice } from '../components/action-run.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { takeAcross, type LeavingWorld } from './hero-leaves.ts'
import { heroesIn } from './heroes.ts'
import { saveSessionOfRun } from './save-session.ts'
import { isHeld, mapsOfRun } from './scene-life.ts'
import { canEndWithoutThem, isSceneUnderWay } from './scene-under-way.ts'

/** A list of 20000 steps takes some eighty, and each of its longest walks one more. */
const MAX_UPDATES = 1000

/**
 * Bring what is under way on a map to its end at once, while nobody is there to see it: as a skip does,
 * with everything it changes, and no time passes on the map. A question is answered by `choice`.
 *
 * A door the list leads through is taken in the save record: whoever set it off is on the other side from now on.
 *
 * @returns whether it is over. Not when a list that began on the way asks what only they can answer.
 */
export function endScene(world: LeavingWorld, engine: Engine, choice: SceneChoice): boolean {
  const { scene, events } = world
  const doors: EngineEventMap[EngineEvent.TELEPORT_REQUESTED][] = []
  const heard = events.on(EngineEvent.TELEPORT_REQUESTED, (door) => void doors.push(door))
  for (let update = 0; update < MAX_UPDATES && isSceneUnderWay(scene); update++) {
    if (choice === 'cancel' && !canEndWithoutThem(scene)) break
    events.emit(EngineEvent.SCENE_END_REQUESTED, { choice })
    scene.update(engine, 0)
  }
  heard.close()
  for (const door of doors) goThrough(world, door)
  saveSoon(scene)
  return !isSceneUnderWay(scene)
}

/** A map of the run that is held in the middle of something. */
export interface HeldMap extends Scene {
  endWhatIsUnderWay(choice: SceneChoice): boolean
}

/** The maps beside `scene` that a save has to bring to an end first. Walks the entities. */
export function heldInTheMiddle(scene: Scene): readonly HeldMap[] {
  return mapsOfRun(scene).filter((map) => map !== scene && isHeld(map) && isSceneUnderWay(map)) as unknown as HeldMap[]
}

/** The list came past a rest point, and this map cannot save by itself any more: the one on the screen does. */
function saveSoon(scene: Scene): void {
  const session = SessionState.get(scene, SaveSessionComponent)
  if (!session) return
  const isDue = session.autosaveDue
  session.autosaveDue = session.askedByStep = session.leaving = false
  const run = saveSessionOfRun(scene)
  if (run && isDue) run.momentDue = true
}

function goThrough(world: LeavingWorld, door: EngineEventMap[EngineEvent.TELEPORT_REQUESTED]): void {
  const { scene } = world
  const {
    playerId,
    takesAll,
    targetMapId: mapId,
    targetTileX: tileX = null,
    targetTileY: tileY = null,
    facing = null,
  } = door
  const who = takesAll ? [...heroesIn(scene)] : heroesIn(scene).filter((hero) => whose(hero) === playerId)
  for (const hero of who) {
    takeAcross(world, hero)
    SessionState.get(scene, GameSaveStateComponent)?.placePlayer(whose(hero), { mapId, tileX, tileY, facing })
  }
}
