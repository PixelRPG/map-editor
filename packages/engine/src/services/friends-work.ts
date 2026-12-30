/**
 * Undo leaves alone what a friend has worked on since. What an undo took away
 * is remembered here, for the friend's stroke may already be on its way: when
 * it comes, the layer or thing comes back with it.
 *
 * Every answer depends on the map and on what is remembered of it alone, so
 * both sides find the same one once they have the same edits in the same order.
 */

import type { Scene } from 'excalibur'
import type { Command } from '../commands/types.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { fingerprint, stableText } from '../sync/map-digest.ts'
import type { LayerPlane } from '../types/data/LayerData.ts'
import type { LayerData, MapData, ObjectPlacement, SpriteDataMap } from '../types/data/index.ts'
import { attachLayer, detachLayer, type LayerContent, snapshotLayerContent } from './layer-content.service.ts'
import { isInBounds } from './map-bounds.ts'
import { placementById } from './map-lookup.ts'
import { attachPlacement } from './placement-store.service.ts'
import { copyTileSprite } from './map-editor-shadow.service.ts'
import { tileHistoryOf } from './tile-history.ts'

/** What an undo or redo left as it is, and what the friend had done there. */
export type FriendsWork = 'layer-drawn' | 'layer-filled' | 'layer-changed' | 'layer-moved' | 'thing-changed'

/** The layers below and above one in the list; `null` where there is none. */
export interface LayerNeighbours {
  readonly below: string | null
  readonly above: string | null
}

/** Where a layer is in the list, and in which plane. */
export interface LayerSpot extends LayerNeighbours {
  readonly plane: LayerPlane | undefined
}

/** Something an undo took off the map. */
interface Taken<T> {
  readonly what: T
  /** The undo that did it; `null` when that was before the copy of the game came here. */
  readonly by: Command | null
}

/** A layer as it was, and where. */
export type TakenLayer = LayerContent & { readonly spot: LayerNeighbours }

/** All that undos took off a map and that can come back with somebody's edit. */
export interface TakenOffMap {
  readonly layers: readonly TakenLayer[]
  readonly things: readonly ObjectPlacement[]
  /** Things somebody deleted, by their ids. No edit brings them back; an app from before does not name them. */
  readonly deleted?: readonly string[]
}

class UndoneOnMap {
  layers = new Map<string, Taken<TakenLayer>>()
  things = new Map<string, Taken<ObjectPlacement>>()
  deleted = new Set<string>()
  /** What a thing was like before the friend's first edit of it. */
  readonly thingsBefore = new Map<string, string>()
  readonly layersOfFriend = new Set<string>()
  readonly movedByFriend = new Set<string>()
  /** Told to nobody yet. */
  kept: FriendsWork[] = []
  /** Layers that came back. */
  back: string[] = []
}

const maps = new WeakMap<MapData, UndoneOnMap>()

function undoneOn(map: MapData): UndoneOnMap {
  const undone = maps.get(map) ?? new UndoneOnMap()
  maps.set(map, undone)
  return undone
}

const ownUndos = new WeakSet<Command>()
const told = new WeakSet<Command>()

/** `command` is one of the person at this screen, so they hear what became of it. */
export function markOwn(command: Command): void {
  ownUndos.add(command)
}

function tell(map: MapData, command: Command | null, work: FriendsWork): void {
  if (!command || !ownUndos.has(command) || told.has(command)) return
  told.add(command)
  undoneOn(map).kept.push(work)
}

/** What was kept on this map after the undo itself was over, and the layers that came back; each is answered once. */
export function takeNews(map: MapData): { kept: FriendsWork[]; back: string[] } {
  const undone = undoneOn(map)
  const { kept, back } = undone
  undone.kept = []
  undone.back = []
  return { kept, back }
}

/** A friend's edit is about to change these. */
export function noteFriend(
  map: MapData,
  { thingId, layerIds = [], moved }: { thingId?: string; layerIds?: readonly string[]; moved?: string },
): void {
  const undone = undoneOn(map)
  for (const id of layerIds) undone.layersOfFriend.add(id)
  if (moved !== undefined) undone.movedByFriend.add(moved)
  const thing = thingId === undefined ? undefined : placementById(map, thingId)
  if (thing && !undone.thingsBefore.has(thing.id)) undone.thingsBefore.set(thing.id, likeness(thing))
}

/** Whether the friend changed the thing, and not back again, since it was put there as `placed`. */
export function isFriendsThing(map: MapData, placed: ObjectPlacement): boolean {
  const thing = placementById(map, placed.id)
  const before = undoneOn(map).thingsBefore.get(placed.id)
  if (!thing || before === undefined) return false
  const now = likeness(thing)
  return now !== before && now !== likeness(placed)
}

export function hasFriendWorkedOn(map: MapData, layerId: string): boolean {
  return undoneOn(map).layersOfFriend.has(layerId)
}

export function hasFriendMoved(map: MapData, layerId: string): boolean {
  return undoneOn(map).movedByFriend.has(layerId)
}

/** Two of these are equal when the two things are. */
export function likeness(value: unknown): string {
  return fingerprint(stableText(value))
}

/** The same for what is on a layer, whatever the layer is called. */
export function layerLikeness({ layer, placements }: LayerContent): string {
  const cells = (layer.sprites ?? [])
    .map((sprite, index) => ({ sprite, index }))
    .sort((a, b) => a.sprite.y - b.sprite.y || a.sprite.x - b.sprite.x || a.index - b.index)
    .map(({ sprite: { x, y, ...rest } }) => [x, y, copyTileSprite(rest)])
  return likeness([cells, [...placements].sort((a, b) => (a.id < b.id ? -1 : 1))])
}

/** What is on a layer. The history has the last word: the canvas may show edits that were set aside. */
export function contentOf(scene: MapScene, layerId: string): LayerContent | null {
  const content = snapshotLayerContent(scene, layerId)
  if (!content) return null
  const map = scene.mapResource.mapData
  const history = tileHistoryOf(map)
  const painted = new Map(
    history
      .cellsOf(layerId)
      .filter(({ tileX, tileY }) => isInBounds(map, tileX, tileY))
      .flatMap((cell) => {
        const sprites = history.shown(cell)
        return sprites ? [[`${cell.tileX},${cell.tileY}`, { cell, sprites }] as const] : []
      }),
  )
  const sprites: SpriteDataMap[] = [
    ...(content.layer.sprites ?? []).filter(({ x, y }) => !painted.has(`${x},${y}`)),
    ...[...painted.values()].flatMap(({ cell, sprites }) =>
      sprites.map((sprite) => ({ x: cell.tileX, y: cell.tileY, ...copyTileSprite(sprite) })),
    ),
  ]
  return { ...content, layer: { ...content.layer, sprites } }
}

/**
 * Undo the coming of a layer: take it off the map, unless there is something
 * else on it than the undoer saw (`ifLike`). `anew` = it came with nothing.
 */
export function undoLayer(scene: MapScene, layerId: string, ifLike: string, by: Command, anew: boolean): void {
  const map = scene.mapResource.mapData
  const content = contentOf(scene, layerId)
  if (!content) return
  if (layerLikeness(content) !== ifLike) {
    tell(map, by, anew ? workOnNew(content) : 'layer-changed')
    return
  }
  const spot = neighboursOf(map.layers, layerId)
  detachLayer(scene, content)
  undoneOn(map).layers.set(layerId, { what: { ...content, spot }, by })
}

export function workOnNew({ layer }: LayerContent): FriendsWork {
  return layer.sprites?.length ? 'layer-drawn' : 'layer-filled'
}

/** Undo the coming of a thing, unless it is another one than the undoer saw (`ifLike`). */
export function undoThing(
  scene: MapScene,
  placed: ObjectPlacement,
  ifLike: string,
  by: Command,
  detach: () => void,
): void {
  const { id } = placed
  const map = scene.mapResource.mapData
  const thing = placementById(map, id)
  if (!thing) {
    // Cut off with its cell in the meantime: the undo of the cut must know of this one.
    const isCutOff = !isInBounds(map, placed.tileX, placed.tileY)
    if (isCutOff && likeness(placed) === ifLike) undoneOn(map).things.set(id, { what: placed, by })
    return
  }
  if (likeness(thing) !== ifLike) {
    tell(map, by, 'thing-changed')
    return
  }
  detach()
  undoneOn(map).things.set(id, { what: thing, by })
}

/** Somebody deleted this thing. A cut may still name it that was made before the word of that arrived. */
export function noteDeleted(map: MapData, thingId: string): void {
  undoneOn(map).deleted.add(thingId)
}

/** Somebody works on a layer that an undo took away: put it back. Answers whether it did. */
export function bringLayerBack(scene: Scene, layerId: string, work: FriendsWork): boolean {
  if (!(scene instanceof MapScene)) return false
  const map = scene.mapResource?.mapData
  const taken = map && maps.get(map)?.layers.get(layerId)
  if (!taken) return false
  const { layer, placements, spot, index } = taken.what
  undoneOn(map).layers.delete(layerId)
  for (const { id } of placements) undoneOn(map).things.delete(id)
  attachLayer(scene, { layer, placements, index: indexBeside(map.layers, spot, index) })
  undoneOn(map).back.push(layerId)
  tell(map, taken.by, work)
  return true
}

/** The same for a thing, which may have gone with its layer. Answers the layers that came back too. */
export function bringThingBack(scene: MapScene, id: string): string[] {
  const map = scene.mapResource.mapData
  const undone = maps.get(map)
  if (!undone) return []
  const taken = undone.things.get(id)
  if (taken) {
    undone.things.delete(id)
    attachPlacement(scene, taken.what)
    tell(map, taken.by, 'thing-changed')
    return []
  }
  const layerId = [...undone.layers.values()].find(({ what }) => what.placements.some((thing) => thing.id === id))?.what
    .layer.id
  return layerId !== undefined && bringLayerBack(scene, layerId, 'layer-changed') ? [layerId] : []
}

/** For somebody who joins: a copy of what can come back, or `null`. The map itself no longer has it. */
export function takenOff(map: MapData): TakenOffMap | null {
  const { layers, things, deleted } = maps.get(map) ?? new UndoneOnMap()
  if (layers.size + things.size + deleted.size === 0) return null
  const all = <T>(taken: ReadonlyMap<string, Taken<T>>) => [...taken.values()].map(({ what }) => what)
  const ids = deleted.size > 0 ? { deleted: [...deleted] } : {}
  return structuredClone({ layers: all(layers), things: all(things), ...ids })
}

/** The other side of {@link takenOff}: the map was copied, and this goes with it, in the place of what was known. */
export function takeOver(map: MapData, taken: TakenOffMap): void {
  const undone = undoneOn(map)
  undone.layers.clear()
  undone.things.clear()
  undone.deleted = new Set(taken.deleted)
  for (const layer of taken.layers) undone.layers.set(layer.layer.id, { what: layer, by: null })
  for (const thing of taken.things) undone.things.set(thing.id, { what: thing, by: null })
}

export function isLayerTaken(map: MapData, layerId: string): boolean {
  return maps.get(map)?.layers.has(layerId) ?? false
}

/** Whether somebody deleted this thing, or an undo took it off the map just as it is here, and nobody has brought it back. */
export function isThingTaken(map: MapData, thing: ObjectPlacement): boolean {
  const undone = maps.get(map)
  if (undone?.deleted.has(thing.id)) return true
  const taken = undone?.things.get(thing.id)
  return taken !== undefined && likeness(taken.what) === likeness(thing)
}

/**
 * Answers what puts back all that is remembered now, in the scene that shows
 * the map by then. What an undo had taken by now is off the map again then.
 */
export function rememberTaken({ mapResource }: MapScene): (on: MapScene) => void {
  const undone = undoneOn(mapResource.mapData)
  const layers = new Map(undone.layers)
  const things = new Map(undone.things)
  const deleted = new Set(undone.deleted)
  return (on) => {
    for (const layerId of layers.keys()) {
      const content = snapshotLayerContent(on, layerId)
      if (content) detachLayer(on, content)
    }
    for (const id of things.keys()) putThing(on, id, undefined)
    undone.layers = new Map(layers)
    undone.things = new Map(things)
    undone.deleted = new Set(deleted)
  }
}

/** Give a thing back the state it had, or none. It stays selected: it is about to come back. */
export function putThing(scene: MapScene, id: string, thing: ObjectPlacement | undefined): void {
  if (thing) {
    forgetTaken(scene.mapResource.mapData, { thingId: id })
    attachPlacement(scene, thing)
    return
  }
  const map = scene.mapResource.mapData
  if (!placementById(map, id)) return
  map.objectPlacements = map.objectPlacements?.filter((other) => other.id !== id)
  scene.despawnPlacement(id)
}

/** These are on the map again. */
export function forgetTaken(map: MapData, { layerId, thingId }: { layerId?: string; thingId?: string }): void {
  const undone = maps.get(map)
  if (layerId !== undefined) undone?.layers.delete(layerId)
  if (thingId === undefined) return
  undone?.things.delete(thingId)
  undone?.deleted.delete(thingId)
}

export function neighboursOf(layers: readonly LayerData[], layerId: string): LayerNeighbours {
  const at = layers.findIndex(({ id }) => id === layerId)
  return { below: layers[at - 1]?.id ?? null, above: at < 0 ? null : (layers[at + 1]?.id ?? null) }
}

/** Where a layer goes to be beside the one it was beside. `layers` without it; `index` when neither is there. */
export function indexBeside(layers: readonly LayerData[], { below, above }: LayerNeighbours, index: number): number {
  const lower = below === null ? -1 : layers.findIndex(({ id }) => id === below)
  if (lower >= 0) return lower + 1
  const upper = above === null ? -1 : layers.findIndex(({ id }) => id === above)
  if (upper >= 0) return upper
  if (below === null) return 0
  return above === null ? layers.length : Math.max(0, Math.min(index, layers.length))
}

/** Whether the layer is still where it was: in its plane, beside one of the two it was between. */
export function isStillAt(layers: readonly LayerData[], layerId: string, spot: LayerSpot, plane: LayerPlane): boolean {
  const layer = layers.find(({ id }) => id === layerId)
  if (!layer || (layer.plane ?? plane) !== (spot.plane ?? plane)) return false
  const now = neighboursOf(layers, layerId)
  const has = (id: string | null) => id === null || layers.some((other) => other.id === id)
  if (!has(spot.below) && !has(spot.above)) return true
  return (has(spot.below) && now.below === spot.below) || (has(spot.above) && now.above === spot.above)
}

/** An undo or redo found that the friend had changed the same on the thing. */
export function tellThingKept(map: MapData, by: Command): void {
  tell(map, by, 'thing-changed')
}

/** An undo found that the friend had moved the layer. */
export function tellMoved(map: MapData, by: Command): void {
  tell(map, by, 'layer-moved')
}
