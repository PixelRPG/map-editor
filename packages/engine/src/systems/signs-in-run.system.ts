import { Actor, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { PlacementIdComponent } from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { applyPlacementGraphic, isUnseenInPlay } from '../entity/placement-graphic.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import { isBuiltInRun } from '../services/runtime-mode.ts'
import { depthMap } from '../services/tile-cover.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

interface Placed {
  readonly thing: ObjectPlacement
  readonly def: EntityDefinition
  /** A hidden spot, a hidden door, the start: in a run there is never anything to see of it. */
  readonly isUnseen: boolean
}

/**
 * Whoever builds in a run finds everything that is on the map. The world shows its things as the game has
 * them, and there some have no picture and some are not there now: taken, defeated, or only there at times.
 * Each of those has its sign of the editor on the tile it was placed on, faint where the thing itself is away.
 *
 * Draws only. What a click there means is `services/things-seen.ts`.
 */
export class SignsInRunSystem extends System {
  public readonly systemType = SystemType.Update

  private scene: MapScene | null = null
  /** `null` = it has to be read anew. */
  private placed: readonly Placed[] | null = null
  private readonly signs = new Map<string, { readonly actor: Actor; readonly of: ObjectPlacement }>()
  private library: readonly EntityDefinition[] | null = null
  private readonly subscriptions = new SubscriptionScope()

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene as MapScene
    const readAnew = () => {
      this.placed = null
    }
    const drawAnew = () => this.clear()
    this.subscriptions.add(
      this.events.on(EngineEvent.COMMAND_EXECUTED, readAnew),
      this.events.on(EngineEvent.COMMAND_REVERTED, readAnew),
      this.events.on(EngineEvent.REMOTE_COMMAND_APPLIED, readAnew),
      this.events.on(EngineEvent.LAYER_FLAG_CHANGED, drawAnew),
      this.events.on(EngineEvent.LAYER_LIST_CHANGED, drawAnew),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.clear()
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const { scene } = this
    if (!scene) return
    if (!isBuiltInRun(scene) || !areObjectsVisible(scene)) {
      if (this.library) this.clear()
      return
    }
    if (this.library !== scene.entityLibrary) this.clear()
    if (!this.placed) {
      this.library = scene.entityLibrary
      this.placed = placedOn(scene)
      this.dropOld(this.placed)
    }
    const there = bodiesOn(scene)
    for (const { thing, def, isUnseen } of this.placed) {
      const isMissing = isUnseen || !there.has(thing.id)
      if (isMissing === this.signs.has(thing.id)) continue
      if (isMissing) this.signs.set(thing.id, { actor: signOf(scene, { thing, def, isUnseen }), of: thing })
      else this.take(thing.id)
    }
  }

  /**
   * A stroke on the ground is an edit as well, and a map may have hundreds of signs: they stay.
   * Whatever is changed of a placed thing puts another one in its place.
   */
  private dropOld(placed: readonly Placed[]): void {
    const now = new Set(placed.map(({ thing }) => thing))
    for (const [id, { of }] of this.signs) if (!now.has(of)) this.take(id)
  }

  private take(id: string): void {
    this.signs.get(id)?.actor.kill()
    this.signs.delete(id)
  }

  private clear(): void {
    for (const { actor } of this.signs.values()) actor.kill()
    this.signs.clear()
    this.placed = null
    this.library = null
  }
}

function placedOn(scene: MapScene): readonly Placed[] {
  const { mapResource } = scene
  return (mapResource.mapData?.objectPlacements ?? []).flatMap((thing) => {
    const def = isLayerVisible(mapResource, thing.layerId) && resolvePlacementDefinition(thing, scene.entityLibrary)
    return def ? [{ thing, def, isUnseen: isUnseenInPlay(def) }] : []
  })
}

/** Which placed things have a body by now. Asked once a frame for all of them: a map may have a thousand. */
function bodiesOn({ world }: Scene): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const entity of world.entities) {
    const id = entity.isActive ? entity.get(PlacementIdComponent)?.id : undefined
    if (id !== undefined) ids.add(id)
  }
  return ids
}

/** A thing as the editor draws it, on the tile it was placed on. */
function signOf(scene: MapScene, { thing, def, isUnseen }: Placed): Actor {
  const { mapResource } = scene
  const { id: placementId, layerId, tileX, tileY } = thing
  const { tileWidth, tileHeight, layers } = mapResource.mapData
  const sign = new Actor({
    name: `sign:${placementId}`,
    x: (tileX + 0.5) * tileWidth,
    y: (tileY + 0.5) * tileHeight,
    width: tileWidth,
    height: tileHeight,
  })
  applyPlacementGraphic(sign, def, mapResource, scene.componentRegistry, { isAway: !isUnseen })
  const layer = layers.find(({ id }) => id === layerId)
  applyActorDepth(sign, layer?.plane ?? DEFAULT_LAYER_PLANE, depthMap(mapResource), layer?.elevation ?? 0)
  scene.add(sign)
  return sign
}
