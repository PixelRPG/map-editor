import {
  type Command,
  copyTileSprite,
  DEFAULT_LAYER_PLANE,
  type EntityDefinition,
  isLayerDataVisible,
  type LayerData,
  makePlacementId,
  type MapData,
  orderLayersForWalkOn,
  PaintCellsCommand,
  PlaceObjectCommand,
  sameJsonValue,
  type TileSprite,
} from '@pixelrpg/engine'

import { CARRYING, carryingRegistry, doesCarry, holeFor, withCarrying } from './carried-things.ts'
import { findEntityTemplate } from './entity-templates.ts'
import { seedThing } from './new-thing.ts'
import { nextThingName } from './new-thing-draft.ts'
import { uniqueIdFrom } from './project-store-sprite-sets.ts'
import type { ProjectStore } from './project-store.ts'
import type { PictureRef } from './sheet-users.ts'

/**
 * A bale, a barrel or a plant that is painted on a map becomes a thing the hero can carry: the
 * picture is taken off the ground, and a thing that looks the same stands there. One step of the map,
 * so one undo paints it again.
 */

/** A place of the map where the picture lies by itself, so that it can be taken off. */
export interface PaintedPlace {
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}

/** What is on one place of a layer, the lowest first. */
type Cells = ReadonlyMap<string, readonly TileSprite[]>

const placeKey = (x: number, y: number): string => `${x},${y}`

function cellsOf({ sprites = [] }: LayerData): Cells {
  return Map.groupBy(sprites, ({ x, y }) => placeKey(x, y))
}

/**
 * Everywhere on `map` where `picture` stands in the way, with the ground below it and nothing on it.
 * Not where a thing stands already, nor on a layer that is locked or hidden.
 */
export function placesOfPicture(map: MapData, picture: PictureRef, isSolid: boolean): PaintedPlace[] {
  const layers = orderLayersForWalkOn(map.layers)
    .filter((layer) => isLayerDataVisible(layer) && layer.plane !== 'overlay')
    .map((layer) => ({ layer, cells: cellsOf(layer) }))
  const things = new Set((map.objectPlacements ?? []).map(({ tileX, tileY }) => placeKey(tileX, tileY)))
  return layers.flatMap(({ layer, cells }, at) => {
    if (layer.locked) return []
    return [...cells].flatMap(([key, sprites]) => {
      const top = sprites[sprites.length - 1]
      const isIt = top.spriteSetId === picture.spriteSetId && top.spriteId === picture.spriteId
      if (!isIt || !(top.solid ?? isSolid) || things.has(key)) return []
      if (layers.slice(0, at).some((above) => above.cells.has(key))) return []
      if (sprites.length === 1 && !layers.slice(at + 1).some((below) => below.cells.has(key))) return []
      const [tileX, tileY] = key.split(',').map(Number)
      return [{ layerId: layer.id, tileX, tileY }]
    })
  })
}

/** The step that takes the picture off `places`. */
function takingOff(map: MapData, places: readonly PaintedPlace[]): PaintCellsCommand {
  const layers = new Map(map.layers.map((layer) => [layer.id, cellsOf(layer)]))
  const cells = places.map(({ layerId, tileX, tileY }) => {
    const previousSprites = (layers.get(layerId)?.get(placeKey(tileX, tileY)) ?? []).map(copyTileSprite)
    return { layerId, tileX, tileY, sprites: previousSprites.slice(0, -1), previousSprites }
  })
  return new PaintCellsCommand({ layerId: places[0].layerId, label: { verb: 'erase' }, cells })
}

/** A thing beside the hero stands at the hero's height, or it would lie flat below their feet. */
function layerForThing(map: MapData, layerId: string): string {
  const planeOf = ({ plane = DEFAULT_LAYER_PLANE }: LayerData) => plane
  const own = map.layers.find(({ id }) => id === layerId)
  if (own && planeOf(own) === 'hero') return layerId
  const fits = (layer: LayerData) => planeOf(layer) === 'hero' && !layer.locked && isLayerDataVisible(layer)
  return map.layers.find(fits)?.id ?? layerId
}

export type PaintedStore = Pick<
  ProjectStore,
  'data' | 'entities' | 'findEntity' | 'takenThingIds' | 'idMark' | 'upsertEntity' | 'setGameSystemEnabled'
>

export interface PaintedPicture extends PictureRef {
  /** What it is called, for the new thing. */
  readonly name: string
  readonly tags: readonly string[]
}

export interface ThingInstead {
  readonly entityId: string
  /** `null` when the library had one just like it. */
  readonly made: EntityDefinition | null
  readonly turnedOn: boolean
  /** The step of the map, as an undo takes it back. */
  readonly step: Command
  readonly placementIds: readonly string[]
}

/** Does a command on the open map, as a part of the step `partOf` where that is given. */
export type DoOnMap = (command: Command, partOf?: Command) => void

/**
 * Put a thing on each of `places` of the open map instead of the picture there, as one step. The
 * thing goes into the library, unless there is one just like it. Where the game does not carry yet, it does from now on.
 */
export function thingInstead(
  store: PaintedStore,
  { map, places, run }: { readonly map: MapData; readonly places: readonly PaintedPlace[]; readonly run: DoOnMap },
  { name, tags, ...picture }: PaintedPicture,
  translate: (msgid: string) => string,
): ThingInstead | null {
  const { data } = store
  if (!data || places.length === 0) return null
  const seed = seedOf(name || translate('Something to carry'), picture, animationAt(map, places[0]))
  if (!seed) return null
  const registry = carryingRegistry(data)
  const like = withCarrying(
    seed,
    registry,
    holeFor(seed, () => tags),
  )
  const known = store.entities().find((one) => !one.states?.length && sameJsonValue(one.components, like.components))
  const turnedOn = !doesCarry(data)
  // The system and the thing first: a peer must know both when it stands on the map.
  if (turnedOn) store.setGameSystemEnabled(CARRYING, true)
  const made = known ? null : named(store, like)
  if (made) store.upsertEntity(made, 'game')
  const entityId = known?.id ?? made?.id ?? ''
  const placements = places.map(({ layerId, tileX, tileY }) => ({
    id: makePlacementId(tileX, tileY),
    layerId: layerForThing(map, layerId),
    tileX,
    tileY,
    defId: entityId,
  }))
  const step = takingOff(map, places)
  run(step)
  for (const placement of placements) run(new PlaceObjectCommand({ placement }), step)
  return { entityId, made, turnedOn, step, placementIds: placements.map(({ id }) => id) }
}

/** Something to carry with this picture, without a place in the library yet. */
function seedOf(name: string, picture: PictureRef, animationId: string | undefined): EntityDefinition | null {
  const template = findEntityTemplate('carriable', { gameSystems: { [CARRYING]: { enabled: true } } })
  if (!template) return null
  const seed = seedThing('', template, name, { spriteSetId: picture.spriteSetId, ids: [picture.spriteId] })
  const components = seed.components
    // Given anew, for only then it knows what it leaves.
    .filter(({ type }) => type !== 'carriable')
    .map((one) => (one.type === 'visual' && animationId ? { ...one, animationId } : one))
  return { ...seed, components }
}

function animationAt({ layers }: MapData, { layerId, tileX, tileY }: PaintedPlace): string | undefined {
  const sprites = layers.find(({ id }) => id === layerId)?.sprites ?? []
  return sprites.findLast(({ x, y }) => x === tileX && y === tileY)?.animationId
}

function named(store: PaintedStore, thing: EntityDefinition): EntityDefinition {
  const name = nextThingName(
    thing.name,
    store.entities().map((one) => one.name),
  )
  return { ...thing, name, id: uniqueIdFrom(name, store.takenThingIds(), 'object', store.idMark()) }
}

/** What undo and redo of such a step need of the project. */
export type MadeStore = Pick<ProjectStore, 'findEntity' | 'upsertEntity' | 'removeEntity' | 'mapsWith'>

/**
 * The things of the library that came with a step of a map. They go and come back with it: the library
 * is no part of a map, so its history cannot do that.
 */
export class ThingsMade {
  private readonly things = new WeakMap<Command, EntityDefinition>()

  constructor(private readonly store: MadeStore) {}

  made(step: Command, thing: EntityDefinition): void {
    this.things.set(step, thing)
  }

  /** `step` is about to be done again. The thing comes first, or nobody would know what stands there. */
  beforeRedo(step: Command | null): void {
    const thing = step && this.things.get(step)
    if (thing && !this.store.findEntity(thing.id)) this.store.upsertEntity(thing, 'game')
  }

  /** `step` was undone. One that stands somewhere else by now stays, and so does one that somebody has worked on. */
  undone(step: Command | null): void {
    const thing = step && this.things.get(step)
    if (!thing || !sameJsonValue(this.store.findEntity(thing.id), thing)) return
    if (this.store.mapsWith(thing.id).length === 0) this.store.removeEntity(thing.id, 'game')
  }
}
