import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { likeness, noteFriend, takeOver } from '../services/friends-work.ts'
import { neighboursOf } from '../services/layer-place.ts'
import { setBounds } from '../services/map-edges.ts'
import { rebuildMap } from '../services/map-rebuild.ts'
import { forgetPlacement } from '../services/placement-store.service.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import { unpackHistory } from '../services/tile-history-copy.ts'
import type { MapData, ObjectPlacement } from '../types/data/index.ts'
import { type MapCopy, takeRestOfMap, unpackLayers } from '../sync/map-copy.ts'
import { receivedTaken } from '../sync/received-taken.ts'
import type { Command } from './types.ts'

/**
 * Give a guest's map the state the host has, with everything the host knows of
 * its past. No step of anybody and never sent as an edit, so it has no `KIND`
 * and is not in the registry: only the answer to a question of ours makes one.
 *
 * What is in the project's own record (name, music, sheets) stays as it is, unless the copy has the `rest` of the map.
 */
export class TakeOverMapCommand implements Command<MapCopy> {
  readonly kind = 'map.take-over'
  readonly label = 'Take over the map'

  /** `payload` has to be sound, see `mapCopyError`. */
  constructor(readonly payload: MapCopy) {}

  apply(scene: Scene): void {
    if (!(scene instanceof MapScene)) return
    const before = scene.mapResource.mapData.objectPlacements ?? []
    rebuildMap(scene, (map) => {
      this.write(map)
      if (this.payload.rest) scene.mapResource.followSheets()
    })
    const there = new Set(scene.mapResource.mapData.objectPlacements?.map(({ id }) => id))
    for (const { id } of before) if (!there.has(id)) forgetPlacement(scene, id)
  }

  revert(): void {}

  private write(map: MapData): void {
    const { objectPlacements, zones, taken, history, rest } = this.payload
    const layers = unpackLayers(this.payload)
    noteDifferences(map, layers, objectPlacements ?? [])
    if (rest) takeRestOfMap(map, rest)
    setBounds(map, this.payload)
    map.layers = layers
    if (objectPlacements) map.objectPlacements = objectPlacements
    else delete map.objectPlacements
    if (zones) map.zones = zones
    else delete map.zones
    takeOver(map, receivedTaken(taken, map))
    tileHistoryOf(map).takeOver(history ? unpackHistory(history) : undefined)
  }
}

/** What becomes another one here is the work of a friend: an undo of ours leaves it alone. */
function noteDifferences(map: MapData, layers: MapData['layers'], things: readonly ObjectPlacement[]): void {
  const isOther = (one: unknown, other: unknown) => likeness(one ?? null) !== likeness(other ?? null)
  for (const layer of layers) {
    const ours = map.layers.find(({ id }) => id === layer.id)
    if (isOther(ours, layer)) noteFriend(map, { layerIds: [layer.id] })
    if (isOther(neighboursOf(map.layers, layer.id), neighboursOf(layers, layer.id)) || ours?.plane !== layer.plane) {
      noteFriend(map, { moved: layer.id })
    }
  }
  const byId = new Map(things.map((thing) => [thing.id, thing]))
  for (const thing of map.objectPlacements ?? []) {
    if (isOther(thing, byId.get(thing.id))) noteFriend(map, { thingId: thing.id })
  }
}
