import type { EventEmitter, Scene } from 'excalibur'
import { BuilderAwayComponent } from '../components/builder-away.component.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { waitedForOn, waitFor } from './map-waits.ts'
import { holdWorld, isWorldHeld } from './building-alone.ts'
import { isSeatedOverLine } from './seats.ts'

/**
 * Whoever builds alone goes on building on another map of the same world, so nobody comes back to
 * this one: the tiles their heroes stood on are free now, as behind a door, and a plate comes up.
 */
export function leaveAsBuilder(scene: Scene, events: EventEmitter<EngineEventMap>): void {
  const away = SessionState.get(scene, BuilderAwayComponent)
  if (!away) return
  const stood = [...away.stoodOn]
  away.stoodOn.clear()
  away.isOver = true
  for (const [playerId, { tileX, tileY }] of stood) events.emit(EngineEvent.TILE_LET_GO, { playerId, tileX, tileY })
}

/** `scene` is where they build from now on: everybody at this device comes here with Play. A friend who is away is still waited for on the map before. */
export function arriveAsBuilder(scene: Scene, left: Scene): void {
  SessionState.set(scene, new BuilderAwayComponent())
  for (const playerId of waitedForOn(left)) if (!isSeatedOverLine(left.engine, playerId)) waitFor(scene, playerId, true)
}

/** Another run begins, or none is on any more: nobody at this device is waited for, and nothing is held. */
export function forgetBuilder(scene: Scene): void {
  if (!SessionState.get(scene, BuilderAwayComponent)) return
  SessionState.unset(scene, BuilderAwayComponent)
  holdWorld(scene, false)
  for (const playerId of waitedForOn(scene))
    if (!isSeatedOverLine(scene.engine, playerId)) waitFor(scene, playerId, false)
}

/** A world that was held stays held on the next map. */
export function handOnHold(scene: Scene, left: Scene): void {
  if (isWorldHeld(left)) holdWorld(scene, true)
}
