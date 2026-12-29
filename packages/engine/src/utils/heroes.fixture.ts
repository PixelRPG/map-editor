import { Entity, type Scene } from 'excalibur'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { LOCAL_PLAYER_ID } from '../components/index.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { heroOf } from '../services/heroes.ts'

/** From now on `hero` is played by `playerId`. */
export function handTo(hero: Entity, playerId: string): void {
  hero.removeComponent(PlayerComponent, true)
  hero.addComponent(new PlayerComponent(playerId))
}

/** A hero with nothing to them but what they are asked to do, for a spec about the asking. */
export function bareHero(playerId = LOCAL_PLAYER_ID): Entity {
  return new Entity([new PlayerComponent(playerId), new InputSourceComponent()])
}

/** What the hero of `playerId` is asked to do in this frame. */
export function steeringOf(scene: Scene, playerId = LOCAL_PLAYER_ID): InputSourceComponent | null {
  return heroOf(scene, playerId)?.get(InputSourceComponent) ?? null
}

/** The tile the hero of `playerId` was last seen on. */
export function lastTileOf(scene: Scene, playerId = LOCAL_PLAYER_ID): readonly (number | null | undefined)[] {
  const pc = heroOf(scene, playerId)?.get(PlayerActorComponent)
  return [pc?.lastTileX, pc?.lastTileY]
}
