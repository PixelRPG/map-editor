import {
  AddLayerCommand,
  type Command,
  copyTileSprite,
  type EntityDefinition,
  GameProjectFormat,
  type GameProjectResource,
  isInBounds,
  type JoinedCommand,
  type MapData,
  MapFormat,
  type ObjectPlacement,
  PaintCellsCommand,
  PlaceObjectCommand,
  RemoveLayerCommand,
  RemoveObjectCommand,
  sameCellSprites,
  sameJsonValue,
  thingTakenBack,
} from '@pixelrpg/engine'

import { cellsOf, type PaintChange } from './painted-between.ts'

/** One entry as it was and as it is; `null` where there was or is none. */
export interface Changed<T> {
  readonly before: T | null
  readonly after: T | null
}
export type PlaceChange = Changed<ObjectPlacement> & { readonly mapId: string; readonly id: string }

/** What is painted on maps that are there, and who and what stands on them: the part of a call the open app does. */
export interface BuiltOnMaps {
  readonly painted: readonly PaintChange[]
  readonly places: readonly PlaceChange[]
}

/** One call of an assistant, on its way to the app that has the game open. */
export interface BuiltStep extends BuiltOnMaps {
  /** What it is for, as the assistant says it. */
  readonly why: string
  /** It takes an earlier one back. */
  readonly isUndo?: boolean
}

type Maps = (mapId: string) => MapData | null

/** What takes `step` back. */
export const inverseOf = ({ painted, places }: BuiltOnMaps): BuiltOnMaps => ({
  painted: painted.map(({ mapId, cells, sheets, layers }) => ({
    mapId,
    cells: cells.map((cell) => ({ ...cell, sprites: cell.previousSprites, previousSprites: cell.sprites })),
    sheets: { come: sheets.go, go: sheets.come },
    layers: { come: layers.go, go: layers.come },
  })),
  places: places.map(({ before, after, ...of }) => ({ ...of, before: after, after: before })),
})

export const mapsOf = ({ painted, places }: BuiltOnMaps): string[] => [
  ...new Set([...painted, ...places].map(({ mapId }) => mapId)),
]

/**
 * The names of what is no longer as `step` found it: somebody changed the very
 * same since. What else was changed on those maps does not matter.
 */
export function changedSince({ painted, places }: BuiltOnMaps, maps: Maps, library: readonly EntityDefinition[] = []) {
  const names = new Set<string>()
  for (const { mapId, cells, layers } of painted) {
    const map = maps(mapId)
    const tiles = map ? laidSince(map, cells, layers.come) : cells.length
    if (tiles > 0) names.add(`${tiles} ${tiles === 1 ? 'tile' : 'tiles'} of ${mapId}`)
    const clash = layers.come.find(({ id }) => map?.layers.some((one) => one.id === id))
    const gone = layers.go.find(({ id }) => !map?.layers.some((one) => one.id === id) || isInUse(map, id, cells))
    for (const layer of [clash, gone]) if (layer) names.add(`the layer "${layer.name}" of ${mapId}`)
  }
  for (const change of places) {
    const now = maps(change.mapId)?.objectPlacements?.find(({ id }) => id === change.id) ?? null
    if (!isStillThere(now, change)) names.add(nameOf(now ?? change.before ?? change.after, library))
  }
  return [...names]
}

type Cell = PaintChange['cells'][number]

/** How many of `cells` are not as they were. Those on a layer that is still to come were empty. */
function laidSince(map: MapData, cells: readonly Cell[], come: PaintChange['layers']['come']): number {
  return [...Map.groupBy(cells, ({ layerId }) => layerId)].reduce((count, [layerId, those]) => {
    const layer = map.layers.find(({ id }) => id === layerId)
    if (!layer && !come.some(({ id }) => id === layerId)) return count + those.length
    const now = cellsOf(layer?.sprites)
    const isAsFound = ({ tileX, tileY, previousSprites }: Cell) =>
      sameCellSprites((now.get(`${tileX},${tileY}`) ?? []).map(copyTileSprite), previousSprites)
    return count + those.filter((cell) => !isAsFound(cell)).length
  }, 0)
}

/** Whether something is on a layer that this step does not take off it. */
function isInUse(map: MapData, layerId: string, cells: readonly Cell[]): boolean {
  const goes = new Set(cells.filter((cell) => cell.layerId === layerId).map(({ tileX, tileY }) => `${tileX},${tileY}`))
  const sprites = map.layers.find(({ id }) => id === layerId)?.sprites
  return [...cellsOf(sprites).keys()].some((at) => !goes.has(at))
}

function isStillThere(now: ObjectPlacement | null, { before, after }: PlaceChange): boolean {
  if (!now || !before) return now === before
  if (!after) return sameJsonValue(now, before)
  let isSame = true
  thingTakenBack(now, before, after, () => {
    isSame = false
  })
  return isSame
}

function nameOf(placement: ObjectPlacement | null, library: readonly EntityDefinition[]): string {
  const entity = placement?.inline ?? library.find(({ id }) => id === placement?.defId)
  return placement?.overrides?.name ?? entity?.name ?? placement?.id ?? ''
}

/** The edits that do `step`, each with its map: what goes off a map before what comes to one. */
export function editsOf({ painted, places }: BuiltOnMaps, maps: Maps): JoinedCommand[] {
  const on = (mapId: string, ...commands: Command[]) => commands.map((command) => ({ mapId, command }))
  const things = places.toSorted((a, b) => Number(!!a.after) - Number(!!b.after))
  return [
    ...painted.flatMap(({ mapId, layers }) => on(mapId, ...layers.come.map((layer) => new AddLayerCommand({ layer })))),
    ...painted.flatMap(({ mapId, cells: [first, ...rest] }) =>
      first
        ? on(
            mapId,
            new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'paint' }, cells: [first, ...rest] }),
          )
        : [],
    ),
    ...things.flatMap(({ mapId, id, before, after }) => {
      const now = maps(mapId)?.objectPlacements?.find((one) => one.id === id)
      if (!after) return now ? on(mapId, new RemoveObjectCommand({ placement: now })) : []
      const placement = now && before ? thingTakenBack(now, before, after) : after
      return on(mapId, new PlaceObjectCommand({ placement, ...(now ? { replaced: now } : {}) }))
    }),
    ...painted.flatMap(({ mapId, layers }) => {
      const there = maps(mapId)?.layers ?? []
      return on(
        mapId,
        ...layers.go.map((layer) => {
          const index = there.findIndex(({ id }) => id === layer.id)
          return new RemoveLayerCommand({ layer, index, placements: [] })
        }),
      )
    }),
  ]
}

/** Reads what came over the bus. `null` for what is no step; whether it fits the game is for {@link fitsGame}. */
export function readBuiltStep(value: unknown): BuiltStep | null {
  if (!isRecord(value) || typeof value.why !== 'string') return null
  const { why, painted, places } = value
  if (!isListOf(painted, isPaint) || !isListOf(places, isPlace)) return null
  return { why, painted, places, ...(value.isUndo === true ? { isUndo: true } : {}) }
}

/** Whether every tile, every thing and every layer is one a file of this game can hold. */
export function fitsGame({ painted, places }: BuiltOnMaps, game: GameProjectResource): boolean {
  const mapOf: Maps = (id) => game.maps.get(id)?.mapData ?? null
  const library = new Set(game.data?.entityLibrary?.map(({ id }) => id))
  const isSheet = (id: unknown) => typeof id === 'string' && game.spriteSets.has(id)
  const areTilesFine = painted.every(({ mapId, cells, sheets }) => {
    const map = mapOf(mapId)
    const isOn = ({ tileX, tileY, sprites }: Cell) =>
      !!map && isInBounds(map, tileX, tileY) && sprites.every(({ spriteSetId }) => isSheet(spriteSetId))
    return !!map && cells.every(isOn) && sheets.come.every(isSheet)
  })
  const arePlacesFine = places.every(({ mapId, id, after }) => {
    const map = mapOf(mapId)
    if (!map || !after) return !!map
    const isSomebody = after.inline
      ? GameProjectFormat.entityError(after.inline) === null
      : after.defId !== undefined && library.has(after.defId)
    return after.id === id && isSomebody && isInBounds(map, after.tileX, after.tileY)
  })
  const maps = mapsOf({ painted, places })
  return (
    areTilesFine && arePlacesFine && maps.length > 0 && maps.every((id) => opensAgain(id, { painted, places }, mapOf))
  )
}

/** Whether the map still opens with what is new on it. */
function opensAgain(mapId: string, { painted, places }: BuiltOnMaps, maps: Maps): boolean {
  const map = maps(mapId)
  if (!map) return false
  const come = painted.filter((one) => one.mapId === mapId).flatMap(({ layers }) => layers.come)
  const things = places.flatMap(({ mapId: on, after }) => (on === mapId && after ? [after] : []))
  const layers = [...map.layers.map(({ sprites: _, ...layer }) => layer), ...come]
  if (things.some(({ layerId }) => !layers.some(({ id }) => id === layerId))) return false
  try {
    MapFormat.validate({ ...map, layers, objectPlacements: things })
    return true
  } catch {
    return false
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isListOf = <T>(value: unknown, is: (one: unknown) => one is T): value is T[] =>
  Array.isArray(value) && value.every(is)
const isText = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number => Number.isSafeInteger(value)

const isSprite = (one: unknown): one is Cell['sprites'][number] =>
  isRecord(one) && isNumber(one.spriteId) && one.spriteId >= 0 && isText(one.spriteSetId)
const isCell = (one: unknown): one is Cell =>
  isRecord(one) &&
  isText(one.layerId) &&
  isNumber(one.tileX) &&
  isNumber(one.tileY) &&
  isListOf(one.sprites, isSprite) &&
  isListOf(one.previousSprites, isSprite)

/** What comes and what goes. */
const isBothWays = (value: unknown, is: (one: unknown) => one is unknown): boolean =>
  isRecord(value) && isListOf(value.come, is) && isListOf(value.go, is)
const isLayer = (one: unknown): one is unknown => isRecord(one) && isText(one.id) && isText(one.name)
const isPaint = (one: unknown): one is PaintChange =>
  isRecord(one) &&
  isText(one.mapId) &&
  isListOf(one.cells, isCell) &&
  isBothWays(one.sheets, isText) &&
  isBothWays(one.layers, isLayer)
const isThing = (one: unknown): boolean => one === null || (isRecord(one) && isText(one.id) && isText(one.layerId))
const isPlace = (one: unknown): one is PlaceChange =>
  isRecord(one) &&
  isText(one.mapId) &&
  isText(one.id) &&
  isThing(one.before) &&
  isThing(one.after) &&
  (one.before !== null || one.after !== null)
