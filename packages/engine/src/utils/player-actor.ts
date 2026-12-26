import type { Actor, Scene } from 'excalibur'
import { PlayerComponent } from '../components/player-actor.component.ts'

/** The player's actor in this scene, or `null` before it has spawned. */
export function findPlayerActor(scene: Scene): Actor | null {
  for (const entity of scene.entities) {
    if (entity.get(PlayerComponent)) return entity as Actor
  }
  return null
}
