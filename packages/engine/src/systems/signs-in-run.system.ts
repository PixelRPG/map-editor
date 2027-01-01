import { Actor, type Entity, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import {
  GameSaveStateComponent,
  initialSaveRecord,
  MovementComponent,
  PlacementIdComponent,
} from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { applyPlacementGraphic, isUnseenInPlay } from '../entity/placement-graphic.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { applyActorDepth } from '../services/actor-depth.ts'
import { showsBeginning, signName } from '../services/as-it-begins.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { addHomeOutline } from '../services/home-outline.ts'
import { isLayerVisible } from '../services/layer-visibility.ts'
import { isThere } from '../services/presence.ts'
import { isBuiltInRun } from '../services/runtime-mode.ts'
import { isAtHome } from '../services/things-seen.ts'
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
  /** It is there as the game begins. One that comes later is missing nowhere before. */
  readonly isFromStart: boolean
}

/**
 * Whoever builds in a run sees at once what is there now. The world shows its things as the game has them,
 * and what nobody sees in the game has its sign of the editor there. Where something was as the game began and
 * is not any more, because it walked off or was taken or broken, the tile has a faint outline and no more:
 * what is not there is quieter than what is. Which thing it is one sees by pointing at it or choosing it
 * (`services/home-mark.ts`). What only comes later in the game has nothing yet.
 *
 * With {@link showsBeginning} every thing has its sign, as the editor draws the map outside a run, and whole
 * whatever is there as the game begins: what comes later is faint.
 *
 * Draws only. What a click there means is `services/things-seen.ts`.
 */
export class SignsInRunSystem extends System {
  public readonly systemType = SystemType.Update

  private scene: MapScene | null = null
  /** `null` = it has to be read anew. */
  private placed: readonly Placed[] | null = null
  private readonly signs = new Map<string, { readonly actor: Actor; readonly of: ObjectPlacement }>()
  /** By their tile. */
  private readonly outlines = new Map<string, Actor>()
  /** Whoever walks and was seen away from home: the outline stays, or it would come and go with each round. */
  private readonly walkers = new Set<string>()
  /** What the signs were drawn from. */
  private drawn: { readonly library: readonly EntityDefinition[]; readonly isBeginning: boolean } | null = null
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
      if (this.drawn) this.clear()
      this.walkers.clear()
      return
    }
    const isBeginning = showsBeginning(scene)
    const library = scene.entityLibrary
    if (this.drawn?.library !== library || this.drawn.isBeginning !== isBeginning) this.clear()
    this.drawn = { library, isBeginning }
    this.placed ??= this.readPlaced(scene)
    const bodies = bodiesOn(scene)
    this.drawSigns(scene, this.placed, isBeginning ? null : bodies)
    this.drawOutlines(scene, isBeginning ? new Map() : this.emptyHomes(this.placed, bodies))
  }

  private readPlaced(scene: MapScene): readonly Placed[] {
    const placed = placedOn(scene)
    const ids = new Set(placed.map(({ thing }) => thing.id))
    for (const id of this.signs.keys()) if (!ids.has(id)) this.takeSign(id)
    return placed
  }

  /**
   * A stroke on the ground is an edit as well, and a map may have hundreds of signs: they stay.
   * Whatever is changed of a placed thing puts another one in its place. `bodies`: who is there now, and only
   * what nobody sees of them gets one; `null` for the map as the game begins.
   */
  private drawSigns(scene: MapScene, placed: readonly Placed[], bodies: ReadonlyMap<string, Entity> | null): void {
    const isBeginning = bodies === null
    for (const one of placed) {
      const { id } = one.thing
      const isWanted = isBeginning || (one.isUnseen && bodies.has(id))
      const of = this.signs.get(id)?.of
      if (of && (!isWanted || of !== one.thing)) this.takeSign(id)
      if (isWanted && of !== one.thing)
        this.signs.set(id, { actor: signOf(scene, one, isBeginning ? !one.isFromStart : undefined), of: one.thing })
    }
  }

  private takeSign(id: string): void {
    this.signs.get(id)?.actor.kill()
    this.signs.delete(id)
  }

  /** The tiles where something that was placed there is missing, and nothing else of them is to be seen. */
  private emptyHomes(
    placed: readonly Placed[],
    bodies: ReadonlyMap<string, Entity>,
  ): ReadonlyMap<string, ObjectPlacement> {
    const empty = new Map<string, ObjectPlacement>()
    const taken = new Set<string>()
    for (const { thing, isFromStart } of placed) {
      const tile = `${thing.tileX},${thing.tileY}`
      const body = bodies.get(thing.id)
      const isHome = isAtHome(thing, body)
      if (!isHome && body?.has(MovementComponent)) this.walkers.add(thing.id)
      if (isHome && !this.walkers.has(thing.id)) taken.add(tile)
      else if (body || isFromStart) empty.set(tile, thing)
    }
    for (const tile of taken) empty.delete(tile)
    return empty
  }

  private drawOutlines(scene: MapScene, homes: ReadonlyMap<string, ObjectPlacement>): void {
    for (const [tile, outline] of this.outlines) {
      if (homes.has(tile)) continue
      outline.kill()
      this.outlines.delete(tile)
    }
    for (const [tile, { tileX, tileY }] of homes) {
      if (!this.outlines.has(tile))
        this.outlines.set(tile, addHomeOutline(scene, scene.mapResource.mapData, tileX, tileY))
    }
  }

  private clear(): void {
    for (const { actor } of this.signs.values()) actor.kill()
    for (const outline of this.outlines.values()) outline.kill()
    this.signs.clear()
    this.outlines.clear()
    this.placed = null
    this.drawn = null
  }
}

function placedOn(scene: MapScene): readonly Placed[] {
  const { mapResource } = scene
  const begins = new GameSaveStateComponent(initialSaveRecord(scene.flags))
  return (mapResource.mapData?.objectPlacements ?? []).flatMap((thing) => {
    const def = isLayerVisible(mapResource, thing.layerId) && resolvePlacementDefinition(thing, scene.entityLibrary)
    return def ? [{ thing, def, isUnseen: isUnseenInPlay(def), isFromStart: isThere(thing, def, begins) }] : []
  })
}

/** The bodies of the placed things. Looked through once a frame for all of them: a map may have a thousand. */
function bodiesOn({ world }: Scene): ReadonlyMap<string, Entity> {
  const bodies = new Map<string, Entity>()
  for (const entity of world.entities) {
    const id = entity.isActive ? entity.get(PlacementIdComponent)?.id : undefined
    if (id !== undefined) bodies.set(id, entity)
  }
  return bodies
}

/** A thing as the editor draws it, on the tile it was placed on. */
function signOf(scene: MapScene, { thing, def }: Placed, isFaint?: boolean): Actor {
  const { mapResource } = scene
  const { id: placementId, layerId, tileX, tileY } = thing
  const { tileWidth, tileHeight, layers } = mapResource.mapData
  const sign = new Actor({
    name: signName(placementId),
    x: (tileX + 0.5) * tileWidth,
    y: (tileY + 0.5) * tileHeight,
    width: tileWidth,
    height: tileHeight,
  })
  applyPlacementGraphic(sign, def, mapResource, scene.componentRegistry, { isFaint })
  const layer = layers.find(({ id }) => id === layerId)
  applyActorDepth(sign, layer?.plane ?? DEFAULT_LAYER_PLANE, depthMap(mapResource), layer?.elevation ?? 0)
  scene.add(sign)
  return sign
}
