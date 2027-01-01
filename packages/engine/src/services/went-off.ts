import type { Entity, Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { TriggerFiredComponent } from '../components/trigger-fired.component.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * What cannot go off again on this visit to the map `mapId`, by placement ids. A visit is one of
 * its map and not of a player: while several maps are played, each has its own.
 */
export function wentOffOn(scene: Scene, mapId: string | undefined): readonly string[] {
  const world = SessionState.get(scene, GameSaveStateComponent)?.world
  return (mapId !== undefined && world?.wentOff?.[mapId]) || []
}

/**
 * `body` was built for the thing `placementId` in the middle of a visit to the map `mapId`: what
 * goes off once in a visit and has done so stays spent.
 */
export function staySpent(scene: Scene, mapId: string | undefined, placementId: string, body: Entity): void {
  if (!body.get(TriggerComponent)?.once || !wentOffOn(scene, mapId).includes(placementId)) return
  body.addComponent(new TriggerFiredComponent())
}
