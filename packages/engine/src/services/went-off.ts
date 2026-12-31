import type { Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * What cannot go off again on this visit to the map `mapId`, by placement ids. A visit is one of
 * its map and not of a player: while several maps are played, each has its own.
 */
export function wentOffOn(scene: Scene, mapId: string | undefined): readonly string[] {
  const world = SessionState.get(scene, GameSaveStateComponent)?.world
  return (mapId !== undefined && world?.wentOff?.[mapId]) || []
}
