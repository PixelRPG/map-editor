import { validateEntityDefinitionDetailed } from '../entity/validate.ts'
import { isInBounds } from '../services/map-bounds.ts'
import { addCells, sharedCells } from '../services/zone-cells.ts'
import { isLayerPlane, LAYER_PLANES } from '../types/data/LayerData.ts'
import { type MapData, mapFloorError, mapMusicError } from '../types/data/MapData.ts'
import { mapMoodWarning } from '../types/data/MapMood.ts'
import { isObjectPlacement } from '../types/data/ObjectPlacement.ts'
import { type ZoneRun, zoneError } from '../types/data/ZoneData.ts'
import type { LayerData, UnreadMapEntry, ZoneData } from '../types/data/index.ts'

/** Why one entry of a map cannot be read. */
export interface MapEntryError {
  readonly message: string
  readonly field: string
  readonly value: unknown
}

/** `null` when the entry can be read. One check goes through one list in its order, and remembers what it took. */
type EntryCheck = (entry: unknown, index: number) => MapEntryError | null

/** The lists of a map in which one bad entry says nothing about the others. */
export const MAP_LISTS = ['layers', 'zones', 'objectPlacements'] as const
/** The values of a map it can do without. */
export const MAP_VALUES = { music: mapMusicError, floor: mapFloorError } as const

/** Say it when a place has a mood this build does not know. The map opens, and the value stays in it. */
export function warnMood(place: string, mood: unknown): void {
  const warning = mapMoodWarning(mood)
  if (warning) console.warn(`[MapFormat] ${place}: ${warning}`)
}

/** A check for one list of `map`. The things ask for the layers, so the layers go first. */
export function entryCheckOf(list: (typeof MAP_LISTS)[number], map: MapData): EntryCheck {
  if (list === 'layers') return layerCheck()
  return list === 'zones' ? zoneCheck(map) : placementCheck(map)
}

function layerCheck(): EntryCheck {
  const ids = new Set<string>()
  return (entry, index) => {
    const refuse = (field: string, value: unknown, message: string) => ({
      message,
      field: `layers[${index}]${field}`,
      value,
    })
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      return refuse('', entry, `Layer at index ${index} must be an object`)
    }
    const layer = entry as LayerData
    // Said aloud: with `ground` in its place the layer would just be drawn on the wrong tilemap.
    if (layer.plane !== undefined && !isLayerPlane(layer.plane)) {
      const known = LAYER_PLANES.join(', ')
      const plane = String(layer.plane)
      return refuse('.plane', plane, `Layer "${layer.id}" has unknown plane "${plane}" — expected one of ${known}`)
    }
    // `elevation` is a typed forward declaration (see `LayerData`): the shape
    // is enforced now, the rendering is not built yet, so a storey above 0
    // loads and says why it looks flat.
    if (layer.elevation !== undefined && !(Number.isInteger(layer.elevation) && layer.elevation >= 0)) {
      return refuse('.elevation', layer.elevation, `Layer "${layer.id}" elevation must be an integer ≥ 0`)
    }
    // The tiles are kept by the id of their layer: two with one id would each be saved with the tiles of both.
    if (layer.id !== undefined && ids.has(layer.id)) {
      return refuse('.id', layer.id, `Duplicate layer id "${layer.id}"`)
    }
    ids.add(layer.id)
    warnLayer(layer)
    return null
  }
}

function warnLayer({ id, elevation, properties }: LayerData): void {
  if (elevation) {
    console.warn(
      `[MapFormat] Layer "${id}": Floor ${elevation} is not rendered yet — the elevation runtime is not built, so this layer draws at storey 0`,
    )
  }
  // The untyped `properties.z` convention was one of five ways to order tiles
  // and was deleted with the others. A file that still carries it opens
  // unchanged, but the author should hear that the key does nothing now.
  if (properties && Object.hasOwn(properties, 'z')) {
    console.warn(
      `[MapFormat] Layer "${id}" carries properties.z, which nothing reads — a layer's order inside its plane is its position in "layers"`,
    )
  }
}

/** Every zone is well formed, no id appears twice and no cell has two zones. */
function zoneCheck(map: MapData): EntryCheck {
  const ids = new Set<string>()
  let taken: ZoneRun[] = []
  return (entry, index) => {
    const refuse = (field: string, message: string) => ({
      message: `Zone at index ${index}: ${message}`,
      field: `zones[${index}].${field}`,
      value: entry,
    })
    const error = zoneError(entry, map)
    if (error) return refuse(error.field, error.message)
    const zone = entry as ZoneData
    if (ids.has(zone.id)) return refuse('id', `the id "${zone.id}" is taken`)
    const [shared] = sharedCells(taken, zone.cells)
    if (shared) {
      return refuse('cells', `the cell at column ${shared[1]}, row ${shared[0]} belongs to another zone too`)
    }
    warnMood(`Zone "${zone.id}"`, zone.mood)
    ids.add(zone.id)
    taken = addCells(taken, zone.cells)
    return null
  }
}

function placementCheck(map: MapData): EntryCheck {
  const ids = new Set<string>()
  const layerIds = new Set(map.layers.map(({ id }) => id))
  return (entry, index) => {
    const refuse = (field: string, value: unknown, message: string) => ({
      message,
      field: `objectPlacements[${index}]${field}`,
      value,
    })
    if (!isObjectPlacement(entry)) return refuse('', entry, `Invalid object placement at index ${index}`)
    const { id, layerId, inline, tileX, tileY } = entry
    if (ids.has(id)) return refuse('.id', id, `Duplicate object placement id "${id}"`)
    if (!layerIds.has(layerId)) {
      return refuse('.layerId', layerId, `Object placement "${id}" references unknown layer "${layerId}"`)
    }
    // Registry-aware check for an inline definition: reject unregistered
    // component types loudly (the guard above only checks component shape).
    const { errors, warnings } = inline ? validateEntityDefinitionDetailed(inline) : { errors: [], warnings: [] }
    if (errors.length > 0) {
      return refuse('.inline', inline, `Object placement "${id}" inline definition is invalid: ${errors[0]}`)
    }
    for (const warning of warnings) console.warn(`[MapFormat] ${warning}`)
    // An off-map placement (hand-edited data or a map predating the bounds
    // guard) spawns an entity the player can't reach. The map still loads and
    // saves; the editor's placeObjectAt guard prevents new ones.
    if (!isInBounds(map, tileX, tileY)) {
      console.warn(
        `[MapFormat] Object placement "${id}" at (${tileX}, ${tileY}) is outside the ${map.columns}×${map.rows} map bounds`,
      )
    }
    ids.add(id)
    return null
  }
}

/**
 * Take what this build cannot read out of `map`, in place, so that the rest of
 * it opens. It goes to {@link MapData.unread}, from where
 * {@link withUnreadMapEntries} puts it back when the map is written. Answers
 * why, one reason each.
 */
export function setUnreadMapEntriesAside(map: MapData): string[] {
  const unread: UnreadMapEntry[] = []
  const reasons: string[] = []
  const aside = (entry: UnreadMapEntry, reason: string) => {
    unread.push(entry)
    reasons.push(reason)
  }
  for (const list of MAP_LISTS) {
    const entries: unknown = map[list]
    if (entries === undefined) continue
    if (!Array.isArray(entries)) {
      aside({ list, entry: entries }, `${list} must be an array`)
      delete (map as Partial<MapData>)[list]
      continue
    }
    const check = entryCheckOf(list, map)
    const read = entries.filter((entry: unknown, index) => {
      const error = checked(check, entry, index)
      if (error) aside({ list, index, entry }, error)
      return !error
    })
    if (read.length < entries.length) Object.assign(map, { [list]: read })
  }
  for (const list of ['music', 'floor'] as const) {
    const error = map[list] === undefined ? null : MAP_VALUES[list](map[list])
    if (!error) continue
    aside({ list, entry: map[list] }, error)
    delete map[list]
  }
  if (unread.length > 0) map.unread = [...unread, ...(map.unread ?? [])]
  return reasons
}

/** A check looks into an entry that can be anything. */
function checked(check: EntryCheck, entry: unknown, index: number): string | null {
  try {
    return check(entry, index)?.message ?? null
  } catch (cause) {
    return `cannot be checked: ${String(cause)}`
  }
}

/**
 * `map` as it is written: with every entry that was put aside back in its
 * place. A value or a whole list goes back only where there is no other by now;
 * else it stays in `unread`, so the file does not lose it.
 */
export function withUnreadMapEntries(map: MapData): MapData {
  if (!Array.isArray(map.unread)) return map
  const { unread, ...whole } = map
  const left: unknown[] = []
  const lists: Record<string, unknown> = {}
  // In the order of the file, so each finds the ones before it in their place.
  for (const one of unread as unknown[]) {
    if (!isUnreadMapEntry(one)) {
      left.push(one)
      continue
    }
    const { list, index, entry } = one
    const now = lists[list] ?? whole[list]
    if (index === undefined) {
      if (now === undefined) lists[list] = entry
      else left.push(one)
    } else if (now === undefined || Array.isArray(now)) {
      const entries: unknown[] = Array.isArray(now) ? [...now] : []
      entries.splice(index, 0, entry)
      lists[list] = entries
    } else left.push(one)
  }
  return { ...whole, ...lists, ...(left.length > 0 && { unread: left }) } as MapData
}

/** A friend or a file by hand can bring anything. */
function isUnreadMapEntry(value: unknown): value is UnreadMapEntry {
  const { list, index } = (value ?? {}) as Partial<Record<keyof UnreadMapEntry, unknown>>
  if ((MAP_LISTS as readonly unknown[]).includes(list)) {
    return index === undefined || (Number.isInteger(index) && (index as number) >= 0)
  }
  return (list === 'music' || list === 'floor') && index === undefined
}

/** What was put aside when this map was opened. */
export function unreadMapEntriesOf(map: MapData | null | undefined): readonly UnreadMapEntry[] {
  return Array.isArray(map?.unread) ? map.unread.filter(isUnreadMapEntry) : []
}
