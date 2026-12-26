import type { EventEmitter } from 'excalibur'
import { PendingArrivalPickComponent, PendingStopsComponent, PendingWayComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { TilePoint } from '../services/map-piece.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * The questions the next tap on the map answers instead of the armed tool:
 * where a door leads to, the next stop of a round, the next tile of a way. The
 * host asks by setting a component on the scene, and does what follows.
 */

/** Whether the next tap belongs to a question, and the armed tool then neither draws nor shows a ghost. */
export function isTapSpokenFor(scene: MapScene | undefined): boolean {
  if (!scene) return false
  return (
    !!SessionState.get(scene, PendingArrivalPickComponent) ||
    !!SessionState.get(scene, PendingStopsComponent) ||
    !!SessionState.get(scene, PendingWayComponent)
  )
}

/** Hand the host `coords` as the answer to the open question; `false` when there is none. */
export function answerWithTap(scene: MapScene, events: EventEmitter<EngineEventMap>, coords: TilePoint): boolean {
  const pick = SessionState.get(scene, PendingArrivalPickComponent)
  if (pick) {
    // Before the answer: one tap is one pick, also when the host refuses the tile.
    SessionState.unset(scene, PendingArrivalPickComponent)
    const targetMapId = scene.mapResource?.mapData?.id ?? ''
    events.emit(EngineEvent.ARRIVAL_PICK_REQUESTED, { askId: pick.askId, targetMapId, coords })
    return true
  }
  // These two have more than one answer and stay open.
  const round = SessionState.get(scene, PendingStopsComponent)
  if (round) {
    events.emit(EngineEvent.ROUND_STOP_REQUESTED, { placementId: round.placementId, coords })
    return true
  }
  const way = SessionState.get(scene, PendingWayComponent)
  if (way) events.emit(EngineEvent.WAY_TILE_REQUESTED, { askId: way.draft.askId, coords })
  return !!way
}
