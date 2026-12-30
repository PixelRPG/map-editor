import { bodyOf } from '../services/body-name.ts'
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
import type { HoldsMap } from '../utils/holds-map.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { opensTheWay } from '../entity/opens-the-way.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import { layerOpacity } from '../services/editor-view.ts'
import { cellsWithTreeInGate } from '../services/gate-picture.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { rebuildAllTileGraphics } from '../services/tile-graphics.manager.ts'
import { DEFAULT_LAYER_PLANE, LAYER_PLANES, type LayerPlane } from '../types/data/LayerData.ts'

type SolidQuery = Query<typeof CollisionComponent | typeof TileTransformComponent>

type GateQuery = Query<typeof EntityStatesComponent | typeof TileTransformComponent>

/** Where a gate stands, and whether one can go through. */
interface Gate {
  readonly tileX: number
  readonly tileY: number
  readonly isOpen: boolean
}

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
 * A thing that a state opens ({@link opensTheWay}) is more than one that no
 * longer blocks: whatever is painted on its tile is out of the way as long as
 * it is open ({@link MapResource.setGate}). A person who steps off a wall, or
 * a crate that is taken away, leaves the wall there.
 *
 * Runs before the region system rebuilds, so the first frame of a run
 * already collides.
 */
export class SolidThingSystem extends System implements HoldsMap {
  static priority = SystemPriority.Highest
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private scene: Scene | null = null
  private query: SolidQuery | null = null
  private solid = false
  private readonly tiles = new Map<Tile, Held>()
  private readonly held = new Map<Entity, Tile>()
  private gateQuery: GateQuery | null = null
  private readonly gates = new Map<Entity, Gate>()
  private readonly onAdded = (added: Entity): void => {
    if (!this.solid) return
    this.setGate(added, this.gateOf(added, false))
    this.hold(added)
  }
  private readonly onRemoved = (removed: Entity): void => {
    this.release(removed)
    if (this.gates.has(removed)) this.setGate(removed, this.gateOf(removed, true))
  }
  private readonly onGateAdded = (added: Entity): void => {
    if (this.solid) this.setGate(added, this.gateOf(added, !added.has(CollisionComponent)))
  }
  private readonly onGateRemoved = (removed: Entity): void => this.setGate(removed, null)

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
    this.gateQuery = world.queryManager.createQuery([EntityStatesComponent, TileTransformComponent])
    this.gateQuery.entityAdded$.subscribe(this.onGateAdded)
    this.gateQuery.entityRemoved$.subscribe(this.onGateRemoved)
    // A walking person takes its solid tile along: the mover announces each
    // tile it claims, so nothing here looks at a person per frame. One that
    // `yields` holds none until it announces the next.
    if (this.events) {
      this.subscriptions.add(
        this.events.on(EngineEvent.NPC_TILE_CHANGED, ({ who, yields }) => {
          const moved = bodyOf(scene, who)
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
    this.gateQuery?.entityAdded$.unsubscribe(this.onGateAdded)
    this.gateQuery?.entityRemoved$.unsubscribe(this.onGateRemoved)
    this.releaseAll()
    this.query = null
    this.gateQuery = null
    this.scene = null
  }

  /** Taken again, everything is held anew from the next step on. */
  public holdMap(isHeld: boolean): void {
    if (isHeld) return
    this.releaseAll()
    this.solid = false
  }

  public onUpdate(): void {
    const scene = this.scene
    const query = this.query
    if (!scene || !query) return
    const run = isRuntimeModeActive(scene)
    if (run === this.solid) return
    this.solid = run
    if (run) {
      // One can be open from the first frame on, and then nobody ever held its tile.
      for (const entity of this.gateQuery?.entities ?? []) this.onGateAdded(entity)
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
    for (const entity of [...this.gates.keys()]) this.setGate(entity, null)
  }

  private gateOf(entity: Entity, isOpen: boolean): Gate | null {
    const states = entity.get(EntityStatesComponent)
    const at = entity.get(TileTransformComponent)
    if (!states || !at || !opensTheWay(states.baseComponents, states.states)) return null
    return { tileX: at.tileX, tileY: at.tileY, isOpen }
  }

  /** Remember what `entity` is as a gate now, and bring its tile in line. */
  private setGate(entity: Entity, gate: Gate | null): void {
    const cell = gate ?? this.gates.get(entity)
    if (!cell) return
    if (gate) this.gates.set(entity, gate)
    else this.gates.delete(entity)
    const { tileX, tileY } = cell
    const there = [...this.gates.values()].filter((other) => other.tileX === tileX && other.tileY === tileY)
    const wasGate = this.mapResource.hasGate(tileX, tileY)
    const isOpen = there.length === 0 ? null : there.some((other) => other.isOpen)
    if (!this.mapResource.setGate(tileX, tileY, isOpen)) return
    // The ground last: the hero's plane asks for the ground below it anew.
    for (const plane of LAYER_PLANES.toReversed()) this.refreshWalls(plane, tileX, tileY)
    if (wasGate !== there.length > 0) this.redraw(tileX, tileY)
  }

  private refreshWalls(plane: LayerPlane, tileX: number, tileY: number): void {
    const map = this.mapResource.getTileMapForPlane(plane)
    const tile = map?.getTile(tileX, tileY)
    if (!map || !tile) return
    changeTile(tile, () => {
      this.mapResource.refreshTileSolidFromEditor(map, tile)
      // Somebody else may stand in the open gate.
      if (this.tiles.has(tile)) tile.isSolid = true
    })
  }

  /** Where a tree stands in the gate, its cell and those that show the crown. */
  private redraw(tileX: number, tileY: number): void {
    const cells = cellsWithTreeInGate(this.mapResource, tileX, tileY)
    if (cells.length === 0) return
    const scene = this.scene
    const opacityFor = scene ? layerOpacity(scene) : () => 1
    for (const plane of LAYER_PLANES) {
      const map = this.mapResource.getTileMapForPlane(plane)
      for (const cell of cells) {
        const tile = map?.getTile(cell.tileX, cell.tileY)
        if (map && tile) rebuildAllTileGraphics(map, this.mapResource, tile, (ref) => opacityFor(ref.layerId))
      }
    }
  }
}

/** A thing that walks far from the hero must not cost a rebuild of the walls around them. */
function changeTile(tile: Tile, change: () => void): void {
  if (tile.map instanceof PlaneTileMap) tile.map.changeTile(tile, change)
  else change()
}
