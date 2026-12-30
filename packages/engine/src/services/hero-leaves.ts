import type { Actor, Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { SessionState } from '../utils/session-state.ts'
import { type ArrivalWorld, letGoOfTiles, rememberStanding, whose } from './hero-arrival.ts'
import { captureSnapshot } from './save-snapshot.ts'

/** The map a hero goes from. */
export interface LeavingWorld extends ArrivalWorld {
  readonly componentRegistry: ComponentSpecRegistry
}

/** Take `hero` off the map. What they are like now is in the save record from here on. */
export function takeHeroOff(world: LeavingWorld, hero: Actor): void {
  const { scene, componentRegistry } = world
  // Before what is theirs is written down, which it may still change.
  letGoOfTiles(world, [hero])
  if (SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) {
    rememberStanding(world, hero)
    remember(scene, whose(hero), componentRegistry)
  }
  hero.kill()
  scene.world.remove(hero, false)
}

/** Write what `playerId`'s hero is like now into their half of the record. */
function remember(scene: Scene, playerId: string, registry: ComponentSpecRegistry): void {
  const store = SessionState.get(scene, GameSaveStateComponent)
  const now = captureSnapshot(scene, registry, playerId).players[playerId]
  if (!store || !now) return
  const changed = store.commit(({ players }) => {
    players[playerId] = now
  })
  if (changed) SessionState.notifyMutation(scene, store)
}
