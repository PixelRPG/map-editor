/** Whether two people have the same game, and where they have not. */

import GLib from '@girs/glib-2.0'
import {
  GameProjectFormat,
  getSpritesAt,
  mapBottom,
  type MapData,
  MapEditorComponent,
  MapFormat,
  mapLeft,
  mapRight,
  mapTop,
  tileHistoryOf,
} from '@pixelrpg/engine'

import { readBinaryFile } from './file-io.ts'
import type { ProjectStore } from './project-store.ts'
import type { Person } from './random-game.test-data.ts'
import type { Side } from './two-games.test-data.ts'

/** Whether a file of the game has not come to this person. */
export function lacks(store: ProjectStore, path: string): boolean {
  return markOf(store, path).startsWith('no file')
}

/** Where the games of two people are not the same. */
export function compare(host: Person, guest: Person): string[] {
  for (const { side } of [host, guest]) side.collect()
  const [ours, theirs] = [host, guest].map(({ store }) => ({
    ...store.data,
    // Two new ones at once stand in the order each side heard of them.
    maps: Object.fromEntries((store.data?.maps ?? []).map((map) => [map.id, map])),
  }))
  // The tile numbers of a sheet belong to each computer, and so does the order.
  const [sheets, theirSheets] = [host, guest].map(({ store }) =>
    Object.fromEntries((store.data?.spriteSets ?? []).map(({ id }) => [id, sheetAsSaved(store, id)])),
  )
  const found = [...differences({ ...ours, spriteSets: sheets }, { ...theirs, spriteSets: theirSheets }, 'project')]
  for (const { id } of host.store.data?.maps ?? []) {
    const [one, other] = [host, guest].map(({ store }) => store.mapDatas().find((map) => map.id === id))
    if (one && other) found.push(...differences(mapAsSaved(one), mapAsSaved(other), id))
    else found.push(`${id}: ${one ? 'there' : 'missing'} | ${other ? 'there' : 'missing'}`)
  }
  for (const { side, store } of [host, guest]) {
    const files = [
      ...store.sounds().map(({ path }) => path),
      ...[...(store.resource?.spriteSets.values() ?? [])].flatMap(({ data }) =>
        data?.image ? `spritesets/${data.image.path}` : [],
      ),
    ]
    for (const path of files) if (lacks(store, path)) found.push(`${side.name} has ${markOf(store, path)}`)
    const parts = [
      () => GameProjectFormat.validate(store.data),
      ...store.mapDatas().map((map) => () => MapFormat.validate(map)),
    ]
    for (const validate of parts) {
      try {
        validate()
      } catch (error) {
        found.push(`${side.name} could not open it again: ${error}`)
      }
    }
  }
  return found
}

/** Where two values are not the same, as `path: one | other`. */
function* differences(one: unknown, other: unknown, path = ''): Generator<string> {
  const isDeep = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
  if (isDeep(one) && isDeep(other)) {
    for (const key of new Set([...Object.keys(one), ...Object.keys(other)])) {
      yield* differences(one[key], other[key], `${path}/${key}`)
    }
  } else if (one !== other) yield `${path}: ${JSON.stringify(one)} | ${JSON.stringify(other)}`
}

/** What a sheet says, and what is in its picture on disk. */
function sheetAsSaved(store: ProjectStore, id: string): object {
  const { image, ...data } = store.resource?.spriteSets.get(id)?.data ?? {}
  return { ...structuredClone(data), mark: image && markOf(store, `spritesets/${image.path}`) }
}

/** What is in a file of the game, in short. */
function markOf(store: ProjectStore, path: string): string {
  const bytes = readBinaryFile(`${GLib.path_get_dirname(store.resource?.path ?? '')}/${path}`)
  return bytes ? GLib.compute_checksum_for_data(GLib.ChecksumType.MD5, bytes) : `no file ${path}`
}

/** What a map is, without the order of what has none. */
function mapAsSaved(map: MapData): object {
  const sorted = <T>(list: readonly T[] | undefined, key: (entry: T) => string) =>
    [...(list ?? [])].sort((a, b) => key(a).localeCompare(key(b)))
  return JSON.parse(
    JSON.stringify({
      ...map,
      objectPlacements: sorted(map.objectPlacements, ({ id }) => id),
      zones: sorted(map.zones, ({ id }) => id),
      layers: map.layers.map((layer) => ({
        ...layer,
        sprites: sorted(layer.sprites, ({ x, y }) => `${x},${y}`),
      })),
    }),
  )
}

/**
 * The tiles of a layer by cell, as they are on screen. Read and not collected:
 * in the app painted tiles reach the data only now and then, and a fault that
 * needs some which have not must still show here.
 */
function tilesOf(side: Side, mapId: string, layer: MapData['layers'][number]): (x: number, y: number) => string {
  const tileMaps = [...(side.engine?.gameProjectResource?.getMapResource(mapId)?.tileMaps() ?? [])]
  const editors = tileMaps.flatMap((tileMap) => tileMap.get(MapEditorComponent) ?? [])
  if (editors.length > 0) {
    return (x, y) => textOf(editors.flatMap((editor) => getSpritesAt(editor, x, y, layer.id)))
  }
  const tiles = Map.groupBy(layer.sprites ?? [], ({ x, y }) => `${x},${y}`)
  return (x, y) => textOf(tiles.get(`${x},${y}`) ?? [])
}

const textOf = (tiles: readonly { spriteId: number }[]) => tiles.map(({ spriteId }) => spriteId).join('+')

/**
 * The first cell on which the tiles of a map are not what its history says, or
 * `null`. The two go together with every edit, so this names the moment of a
 * fault that a difference between two people shows only much later.
 */
export function tornCell({ side }: Person): string | null {
  // Halfway through a map change nobody can say.
  if (side.engine?.whenSettled()) return null
  for (const id of ['room', 'cave']) {
    const map = side.map(id)
    const history = tileHistoryOf(map)
    for (const layer of map.layers) {
      const shownAt = tilesOf(side, id, layer)
      for (const cell of history.cellsOf(layer.id)) {
        const isOutside = cell.tileX < mapLeft(map) || cell.tileX >= mapRight(map)
        if (isOutside || cell.tileY < mapTop(map) || cell.tileY >= mapBottom(map)) continue
        const [shown, known] = [shownAt(cell.tileX, cell.tileY), textOf(history.shown(cell) ?? [])]
        const at = `${id}/${layer.name}/${cell.tileX},${cell.tileY}`
        if (shown !== known) return `${side.name}: ${at} shows ${shown}, its history says ${known}`
      }
    }
  }
  return null
}
