import { Actor, CollisionType, type Graphic, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { CarriableComponent, type LeftBehind } from '../components/carriable.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { LeftBehindComponent } from '../components/left-behind.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { leftBehind } from '../entity/specs/carriable.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { depthSpan, depthZ } from '../services/depth-sort.ts'
import { holePicture } from '../services/hole-picture.ts'
import { isThere } from '../services/presence.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { SpriteRef } from '../types/MenuPage.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'

export interface LeftBehindWorld {
  readonly mapResource: MapResource
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry?: ComponentSpecRegistry
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
}

/** A thing of the map that leaves something behind. */
interface Leaver {
  readonly placement: ObjectPlacement
  readonly definition: EntityDefinition
  readonly leaves: Exclude<LeftBehind, 'nothing'>
  readonly breaks: boolean
}

/**
 * Shows what stays behind where the map has a thing that somebody took away (`carriable.leaves`), on the
 * ground, under everybody who walks there.
 *
 * It asks where the thing is now, and that is all: no save and no line knows of a hole, and it goes when
 * the thing stands there again. Another thing that was put there covers it, too: on a flat layer it would lie
 * below the hole. A thing in pieces is not there either. One that is not there because of its
 * own "only there when" was never pulled out, and leaves nothing.
 */
export class LeftBehindSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private scene: Scene | null = null
  private things: Query<typeof CarriableComponent | typeof PlacementIdComponent> | null = null
  /** `null` until a run asks: the author may change the map between two of them. */
  private leavers: readonly Leaver[] | null = null
  private readonly drawn = new Map<string, Actor>()

  constructor(private readonly game: LeftBehindWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.things = world.queryManager.createQuery([CarriableComponent, PlacementIdComponent])
  }

  public dispose(): void {
    this.clear()
    this.scene = null
    this.things = null
  }

  public onUpdate(): void {
    const { scene } = this
    if (!scene) return
    if (!isRuntimeModeActive(scene)) {
      this.clear()
      return
    }
    this.leavers ??= this.findLeavers()
    if (this.leavers.length === 0) return
    const standing = this.things?.entities.filter(({ isActive }) => isActive) ?? []
    const bodies = new Map(standing.map((thing) => [thing.get(PlacementIdComponent).id, thing]))
    const covered = new Set(standing.map((thing) => tileName(thing.get(TileTransformComponent))))
    for (const leaver of this.leavers) {
      const { id } = leaver.placement
      const isSeen = !covered.has(tileName(leaver.placement)) && (bodies.has(id) || this.isInPieces(leaver))
      if (isSeen && !this.drawn.has(id)) this.draw(scene, leaver)
      else if (!isSeen) this.erase(id)
    }
  }

  private findLeavers(): Leaver[] {
    const { mapResource, entityLibrary, componentRegistry } = this.game
    if (componentRegistry && !componentRegistry.carriable) return []
    return (mapResource.mapData?.objectPlacements ?? []).flatMap((placement) => {
      const definition = resolvePlacementDefinition(placement, entityLibrary)
      const carriable = definition?.components.find(({ type }) => type === 'carriable')
      const leaves = carriable ? leftBehind(carriable) : 'nothing'
      if (!definition || leaves === 'nothing') return []
      return [{ placement, definition, leaves, breaks: carriable?.breaks === true }]
    })
  }

  /** Whether it has no body because it broke: every device knows that from the record and from what is there. */
  private isInPieces({ placement, definition, breaks }: Leaver): boolean {
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!breaks || !store) return false
    return store.world.removedThings.includes(placement.id) || isThere(placement, definition, store)
  }

  private draw(scene: Scene, { placement: { id, tileX, tileY }, leaves }: Leaver): void {
    const picture = leaves === 'hole' ? holePicture() : this.game.sprite?.(leaves)
    if (!picture) return
    const { mapData } = this.game.mapResource
    const actor = new Actor({
      name: 'left-behind',
      x: (tileX + 0.5) * mapData.tileWidth,
      // A picture higher than a tile stands on it, as the thing did.
      y: (tileY + 1) * mapData.tileHeight - Math.max(picture.height, mapData.tileHeight) / 2,
      z: depthZ({ plane: 'hero', depth: 'behind', footY: 0, map: depthSpan(mapData) }),
      collisionType: CollisionType.PreventCollision,
    })
    actor.addComponent(new LeftBehindComponent(id))
    actor.graphics.use(picture)
    scene.add(actor)
    this.drawn.set(id, actor)
  }

  private erase(id: string): void {
    this.drawn.get(id)?.kill()
    this.drawn.delete(id)
  }

  private clear(): void {
    for (const id of [...this.drawn.keys()]) this.erase(id)
    this.leavers = null
  }
}

const tileName = (at: Pick<ObjectPlacement, 'tileX' | 'tileY'> | undefined): string =>
  at ? `${at.tileX},${at.tileY}` : ''
