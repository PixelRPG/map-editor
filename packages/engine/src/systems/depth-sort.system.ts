import { type Actor, type Query, type Scene, System, SystemPriority, SystemType, type World } from 'excalibur'
import { DepthSortComponent } from '../components/depth-sort.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { placeByFoot } from '../services/actor-depth.ts'
import { type DepthMap, depthMap } from '../services/tile-cover.ts'

type MoverQuery = Query<typeof DepthSortComponent | typeof MovementComponent>
type SortedQuery = Query<typeof DepthSortComponent>

/**
 * Keeps the z of moving actors in step with their y, so the
 * hero walks behind what stands south of him and in front of what stands
 * north. Standing things were given their z once at spawn; only actors
 * that also carry `MovementComponent` are visited, and z is written only
 * when y changed, because a z write makes Excalibur re-sort its draw list.
 * Whoever comes from a layer below the hero is looked at again when they walk
 * sideways, and everybody from there after a change of the tiles at hero height.
 * With another size of the map everything has another z.
 *
 * Not gated on runtime mode: the editor shows the same order the game does.
 */
export class DepthSortSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'
  // After motion has moved the actors this frame.
  static priority = SystemPriority.Lowest

  private query: MoverQuery | null = null
  private sorted: SortedQuery | null = null
  private seen: DepthMap | null = null

  constructor(private readonly mapResource: MapResource) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.query = world.queryManager.createQuery([DepthSortComponent, MovementComponent])
    this.sorted = world.queryManager.createQuery([DepthSortComponent])
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.query || !this.sorted) return
    const map = depthMap(this.mapResource)
    const { seen } = this
    const isResized = seen !== null && (map.top !== seen.top || map.height !== seen.height)
    if (isResized || map.cover !== seen?.cover) {
      for (const entity of this.sorted.entities) {
        const sort = entity.get(DepthSortComponent)
        if (isResized || sort.fromBelow) placeByFoot(entity as Actor, sort, map)
      }
    }
    this.seen = map
    for (const entity of this.query.entities) {
      const sort = entity.get(DepthSortComponent)
      const actor = entity as Actor
      if (!sort || !actor.pos || !hasMoved(actor, sort)) continue
      placeByFoot(actor, sort, map)
    }
  }
}

function hasMoved({ pos }: Actor, { lastY, fromBelow }: DepthSortComponent): boolean {
  return pos.y !== lastY || (fromBelow !== undefined && pos.x !== fromBelow.lastX)
}
