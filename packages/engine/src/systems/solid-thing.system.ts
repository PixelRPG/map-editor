import {
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type Tile,
  type World,
} from 'excalibur'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'

type SolidQuery = Query<typeof CollisionComponent | typeof TileTransformComponent>

/** A tile a thing holds solid, with what it was before the first holder. */
interface Held {
  wasSolid: boolean
  holders: number
}

/**
 * Makes a placed thing that carries {@link CollisionComponent} block the
 * hero while a run is on, and only then.
 *
 * The thing's tile is marked solid in the ground plane's tile map for the
 * length of the run, so it joins the walls the region-built tile colliders
 * already make (`CollisionRegionSystem`), instead of becoming a collider of
 * its own. A body per placement was tried first: a lone 16 px box ties the
 * arcade solver after a long frame and the hero slipped through it, which a
 * tile wall never does. When the run stops every tile gets back the
 * solidity it had, so the editor never sees the change.
 *
 * Runs before the region system rebuilds, so the first frame of a run
 * already collides.
 */
export class SolidThingSystem extends System {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null
  private query: SolidQuery | null = null
  private solid = false
  private readonly tiles = new Map<Tile, Held>()
  private readonly held = new Map<Entity, Tile>()
  private readonly onAdded = (added: Entity): void => {
    if (this.solid) this.hold(added)
  }
  private readonly onRemoved = (removed: Entity): void => this.release(removed)

  private readonly subscriptions = new SubscriptionScope()

  constructor(
    private readonly mapResource: MapResource,
    private readonly events?: EventEmitter<EngineEventMap>,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.query = world.queryManager.createQuery([CollisionComponent, TileTransformComponent])
    this.query.entityAdded$.subscribe(this.onAdded)
    this.query.entityRemoved$.subscribe(this.onRemoved)
    // A walking person takes its solid tile along: the mover announces each
    // tile it claims, so nothing here looks at a person per frame. One that
    // `yields` holds none until it announces the next.
    if (this.events) {
      this.subscriptions.add(
        this.events.on(EngineEvent.NPC_TILE_CHANGED, ({ entityId, yields }) => {
          const moved = this.scene?.world.entityManager.getById(entityId)
          if (!moved || !this.solid || !moved.has(CollisionComponent)) return
          this.release(moved)
          if (!yields) this.hold(moved)
        }),
      )
    }
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.query?.entityAdded$.unsubscribe(this.onAdded)
    this.query?.entityRemoved$.unsubscribe(this.onRemoved)
    this.releaseAll()
    this.query = null
    this.scene = null
  }

  public onUpdate(): void {
    const scene = this.scene
    const query = this.query
    if (!scene || !query) return
    const run = isRuntimeModeActive(scene)
    if (run === this.solid) return
    this.solid = run
    if (run) {
      for (const entity of query.entities) this.hold(entity)
    } else {
      this.releaseAll()
    }
  }

  private hold(entity: Entity): void {
    // A friend who comes along is in nobody's way.
    if (this.held.has(entity) || entity.has(CompanionComponent)) return
    const at = entity.get(TileTransformComponent)
    const tile = at ? this.mapResource.getTileMapForPlane(DEFAULT_LAYER_PLANE)?.getTile(at.tileX, at.tileY) : null
    if (!tile) return
    const entry = this.tiles.get(tile) ?? { wasSolid: tile.isSolid, holders: 0 }
    entry.holders++
    this.tiles.set(tile, entry)
    this.held.set(entity, tile)
    if (tile.isSolid) return
    changeTile(tile, () => {
      tile.isSolid = true
    })
  }

  private release(entity: Entity): void {
    const tile = this.held.get(entity)
    if (!tile) return
    this.held.delete(entity)
    const entry = this.tiles.get(tile)
    if (!entry) return
    if (--entry.holders > 0) return
    this.tiles.delete(tile)
    changeTile(tile, () => {
      if (tile.isSolid !== entry.wasSolid) tile.isSolid = entry.wasSolid
      // What is under the thing may have changed since it took the tile (water opening or closing).
      this.mapResource.refreshTileSolidFromEditor(tile.map, tile)
    })
  }

  private releaseAll(): void {
    for (const entity of [...this.held.keys()]) this.release(entity)
  }
}

/** A thing that walks far from the hero must not cost a rebuild of the walls around them. */
function changeTile(tile: Tile, change: () => void): void {
  if (tile.map instanceof PlaneTileMap) tile.map.changeTile(tile, change)
  else change()
}
