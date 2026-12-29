import type { Entity } from 'excalibur'
import { PlayerComponent } from '../components/player-actor.component.ts'

/** From now on `hero` is played by `playerId`. */
export function handTo(hero: Entity, playerId: string): void {
  hero.removeComponent(PlayerComponent, true)
  hero.addComponent(new PlayerComponent(playerId))
}
