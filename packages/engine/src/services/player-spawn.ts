import type { Entity, World } from 'excalibur'
import { SpawnPointComponent, TileTransformComponent } from '../components/index.ts'

/** The thing on the open map that says where the hero begins, if it has one. */
export function findPlayerSpawn(world: World): Entity | undefined {
  return world.queryManager
    .createQuery([SpawnPointComponent, TileTransformComponent])
    .entities.find((entity) => entity.get(SpawnPointComponent)?.spawnId === 'player')
}
