import {
  type BuildingCell,
  type MapData,
  type PieceArea,
  pieceOfSprite,
  onGround,
  sameJsonValue,
  type SpriteSetData,
  spriteOfPiece,
  terrainCatalogForMap,
  type TileSprite,
} from '@pixelrpg/engine'
import { buildingThing, groundPictureAt, namesInPiece, type PaintedPart } from '@pixelrpg/engine/stage'

import { boxWords, byName, partWords } from '../place-words.ts'
import type { GameFacts } from '../game-facts.ts'
import { MapCanvas, tileName, type Sheets, type Tile } from './map-canvas.ts'
import type { HouseMoved } from './move-house.ts'
import type { PaintChange } from './painted.ts'
import { areaWords } from './written-map.ts'

/** A house that this call put somewhere. */
export interface HouseThere {
  readonly mapId: string
  readonly name: string
  readonly area: PieceArea
  /** So many of its rows are above the hero. */
  readonly plan: { readonly above?: number }
}

interface Houses {
  readonly built: readonly HouseThere[]
  readonly movedHouses: readonly HouseMoved[]
}

interface Standing {
  readonly name: string
  readonly from: readonly [x: number, y: number]
  readonly to: readonly [x: number, y: number]
  /** So many of its rows are above the hero. */
  readonly above: number
  readonly parts: readonly PaintedPart[]
  /** Of a building what it is made of. */
  readonly cells?: readonly BuildingCell[]
}

/** What a call painted, by names and places: the grounds, what came and went above them, and what still covers them. */
export function paintedWords(
  [before, after]: readonly [GameFacts, GameFacts],
  changes: readonly PaintChange[],
  sheets: Sheets,
  { built, movedHouses }: Houses = { built: [], movedHouses: [] },
) {
  return changes.flatMap((change) => {
    const [was, is] = [before, after].map(({ maps }) => maps.find(({ id }) => id === change.mapId))
    // A canvas may fill in what an old map lacks, and this is only to look.
    return was && is && change.cells.length > 0
      ? told(change, [structuredClone(was), structuredClone(is)], sheets, {
          built: [...built, ...movedHouses],
          movedHouses,
        })
      : []
  })
}

function told(
  { mapId, cells, sheets: used, layers }: PaintChange,
  [was, is]: readonly [MapData, MapData],
  sheets: Sheets,
  { built, movedHouses }: Houses,
): string[] {
  const [old, now] = [new MapCanvas(was, sheets), new MapCanvas(is, sheets)]
  const tiles = [...new Map(cells.map(({ tileX: x, tileY: y }) => [`${x},${y}`, { x, y }])).values()]
  const isBuilt = (tile: Tile) => built.some(({ mapId: id, area }) => id === mapId && isInArea(area, tile))
  /** Whether a new house has its walls there, and not only its ridge above the hero. */
  const isWalled = (tile: Tile) =>
    built.some(
      ({ mapId: id, area, plan: { above = 0 } }) =>
        id === mapId && isInArea({ ...area, y: area.y + above, rows: area.rows - above }, tile),
    )
  const [stood, stands] = [standingOn(old, tiles), standingOn(now, tiles)]
  const without = (all: ReadonlyMap<string, Standing>, others: ReadonlyMap<string, Standing>) =>
    [...all].flatMap(([key, one]) => (others.has(key) ? [] : [one]))
  // One that was built anew in the same place is told as built.
  const isAnew = ({ from: [x, y], to: [right, bottom] }: Standing) => {
    const area = { x, y, columns: right - x + 1, rows: bottom - y + 1 }
    return built.some((one) => one.mapId === mapId && sameJsonValue(one.area, area))
  }
  const finder = now.finder()
  /** What of a house was taken from it and what is left, where there is something of both. */
  const rest = ({ cells: own = [] }: Standing) => {
    const isLeft = ({ x, y, layerId, plane, spriteSetId, spriteId }: BuildingCell) =>
      // The same wall may be one of the new house.
      (plane === 'overlay' || !isWalled({ x, y })) &&
      finder
        .cellsAt(x, y)
        .some((one) => one.layerId === layerId && one.spriteSetId === spriteSetId && one.spriteId === spriteId)
    const lost = own.filter((one) => !isLeft(one))
    return lost.length < own.length ? lost : []
  }
  // It is told where it went, and what was on it went along.
  const isMoved = ({ from: [x, y], to: [right, bottom] }: Standing) =>
    movedHouses.some(
      ({ from }) =>
        from.mapId === mapId && isInArea(from.area, { x, y }) && isInArea(from.area, { x: right, y: bottom }),
    )
  const broken = [...stood.values()].flatMap((one) => {
    if (isMoved(one)) return []
    const lost = rest(one)
    return lost.length > 0 && !isAnew(one) ? [{ one, lost }] : []
  })
  const left = without(stood, stands).filter((one) => !isAnew(one) && !broken.some((part) => part.one === one))
  const gone = left.filter((one) => !isMoved(one))
  const unbuilt = tiles.filter((tile) => !isBuilt(tile))
  const come = without(standingOn(now, unbuilt), stood)
  const on = (all: readonly Standing[]) => {
    const own = new Set(all.flatMap(({ cells: some = [] }) => onGround(some).map(tileName)))
    return unbuilt.filter((tile) => own.has(tileName(tile)))
  }
  // A house that came or went is told by its name, and not by its walls and roofs.
  const cleared = on([...left, ...[...stood.values()].filter(isMoved)])
  const ofHouses = new Set([...cleared, ...on(come)])
  const painted = unbuilt.filter((tile) => !ofHouses.has(tile))
  const grounds = painted.flatMap((tile) => {
    const [from, to] = [old, now].map((canvas) => groundSaid(canvas, tile))
    return from === to ? [] : [{ ...tile, from, to }]
  })
  const saidOf = fewNumbers(grounds.map(({ to }) => to))
  const lines = [...Map.groupBy(grounds, ({ to }) => saidOf(to))].map(([name, some]) => {
    const all = some.map(({ from }) => from)
    const instead = [...new Set(all.map(fewNumbers(all)))].join(', ')
    return `${name} on ${some.length} ${some.length === 1 ? 'tile' : 'tiles'}, ${areaWords(some)}, instead of ${instead}`
  })
  const lies = [...new Set(cleared.map((tile) => groundSaid(now, tile)))]
  const still = [...standingOn(now, [...grounds, ...cleared])].flatMap(([key, one]) => (stood.has(key) ? [one] : []))
  const tall = new Map(come.flatMap(({ name, above }) => (above > 0 ? [[name, above] as const] : [])))
  const list = (title: string, some: readonly Standing[]) => {
    const said = fewNumbers(some.map(({ name }) => name))
    const all = some.map((one) => ({ ...one, name: said(one.name) }))
    return all.length > 0 ? [`${title}: ${byName(all, (one) => `${boxWords(one)}${partWords(one)}`)}`] : []
  }
  const parts = [
    ...lines,
    ...list('new there', come),
    ...list('gone', gone),
    // What was there before the building nobody knows any more.
    ...(lies.length > 0 ? [`${lies.join(' and ')} ${lies.length === 1 ? 'lies' : 'lie'} there now`] : []),
    // Under all there is on a map, and that would be a list of everything.
    ...(sameJsonValue(was.floor, is.floor) ? list('still standing on it or above it', still) : []),
    ...layers.come.map(({ plane }) =>
      plane === 'overlay' ? 'the map got a layer above the hero for it' : 'the map got a layer for what is on a wall',
    ),
    ...(used.come.length > 0 ? [`the map draws from ${used.come.join(', ')} now as well`] : []),
  ]
  const covers = broken.flatMap(({ one, lost }) => {
    const over = built.filter(({ mapId: id, area }) => id === mapId && lost.some((cell) => isInArea(area, cell)))
    const names = over.map(
      ({ name, area: { x, y, columns, rows } }) =>
        `${name} ${boxWords({ from: [x, y], to: [x + columns - 1, y + rows - 1] })}`,
    )
    if (names.length === 0) return []
    return [
      `${names.join(' and ')} ${names.length === 1 ? 'covers' : 'cover'} a part of ${byName([one], boxWords)}, and the rest of it still stands.`,
    ]
  })
  // A wall that was opened looks as before, and whoever opened it says so.
  const isOnlyMoved = movedHouses.some((one) => one.mapId === mapId || one.from.mapId === mapId)
  if (parts.length === 0 && (isOnlyMoved || painted.length === 0 || cells.every(looksTheSame))) return covers
  const behind = [...tall].map(([name, above]) => `${name} (the upper ${above === 1 ? 'row' : `${above} rows`})`)
  return [
    ...brokenInto(gone, come),
    ...covers,
    `Painted on ${mapId}: ${parts.length > 0 ? parts.join('; ') : 'only edges'}.`,
    ...(behind.length > 0 ? [`One walks behind ${behind.join(', ')}.`] : []),
  ]
}

/** The ground of a tile by its name, and by its number on the sheet where nobody gave it one: a bed taken off a floor. */
function groundSaid({ resource }: MapCanvas, { x, y }: Tile): string {
  const ground = groundPictureAt(resource, x, y)
  if (!ground) return 'nothing'
  const { name, spriteSetId, spriteId } = ground
  return (
    name ?? terrainCatalogForMap(resource).terrainOfSprite(spriteSetId, spriteId)?.name ?? `${spriteSetId}#${spriteId}`
  )
}

/** So many pictures without a name are told by their number. */
const MOST_NUMBERS = 6

/** Says each of `all` as it is, and only the first few of those that are numbers. */
function fewNumbers(all: readonly string[]): (one: string) => string {
  const numbers = [...new Set(all.filter((one) => /#\d+$/.test(one)))]
  return (one) => (numbers.indexOf(one) < MOST_NUMBERS ? one : 'others without a name')
}

/**
 * A bush on the trunk of a tree takes all of the tree away, for half of one is worse than none. Told first and by
 * itself, as nobody who paints one tile expects it. What was put in the place of the whole was meant.
 */
function brokenInto(gone: readonly Standing[], come: readonly Standing[]): string[] {
  return gone.flatMap((one) => {
    const tiles = tilesIn(one)
    const isIn = (other: Standing) => (tile: Tile) => tilesIn(other).some(({ x, y }) => x === tile.x && y === tile.y)
    const over = come.filter((other) => tiles.some(isIn(other)))
    if (over.length === 0 || tiles.every((tile) => over.some((other) => isIn(other)(tile)))) return []
    return [
      `${byName([one], boxWords)} is gone as a whole, for ${byName(over, boxWords)} stands on a part of it. Beside it both stay.`,
    ]
  })
}

const isInArea = (area: PieceArea, { x, y }: Tile): boolean =>
  x >= area.x && y >= area.y && x < area.x + area.columns && y < area.y + area.rows

const tilesIn = ({ from: [left, top], to: [right, bottom] }: Standing): Tile[] =>
  Array.from({ length: bottom - top + 1 }, (_, r) =>
    Array.from({ length: right - left + 1 }, (_, c) => ({ x: left + c, y: top + r })),
  ).flat()

function looksTheSame({ sprites, previousSprites }: PaintChange['cells'][number]): boolean {
  const [now, before] = [sprites, previousSprites].map((all) => all.map(({ solid: _, ...picture }) => picture))
  return sameJsonValue(now, before)
}

/** What stands above the ground on `tiles`, a picture of several tiles and a building once and as a whole. */
function standingOn(canvas: MapCanvas, tiles: readonly Tile[]): Map<string, Standing> {
  const finder = canvas.finder()
  const sheetOf = (id: string) => canvas.resource.getSpriteSetResource(id)?.data
  const buildings = finder.on(tiles)
  const told = new Set(buildings.flatMap(({ cells }) => cells))
  const found = new Map<string, Standing>()
  for (const building of buildings) {
    const { parts = [], ...box } = buildingThing(building, sheetOf(building.spriteSetId) as SpriteSetData)
    const { name, plan } = building
    const standing = { ...box, name, parts, above: plan.above ?? 0, cells: building.cells }
    found.set(`${name}:${box.from.join()}..${box.to.join()}`, standing)
  }
  for (const { x, y } of tiles) {
    for (const one of finder.cellsAt(x, y)) {
      // What else lies on the ground is what one walks on.
      if (told.has(one) || one.plane === 'ground') continue
      const { what, ...standing } = standingOf(sheetOf(one.spriteSetId), one, { x, y })
      found.set(`${what}:${standing.from.join()}`, standing)
    }
  }
  return found
}

interface PartStanding extends Standing {
  /** The picture a tile belongs to, by its first tile. */
  readonly what: string
}

function standingOf(
  sheet: SpriteSetData | undefined,
  { spriteSetId, spriteId }: TileSprite,
  { x, y }: Tile,
): PartStanding {
  const part = sheet && pieceOfSprite(sheet, spriteId)
  const what = `${spriteSetId}#${part ? spriteOfPiece(sheet, part.piece, 0, 0) : spriteId}`
  if (!part) {
    const name = sheet?.sprites.find(({ id }) => id === spriteId)?.name ?? what
    return { name, from: [x, y], to: [x, y], above: 0, parts: [], what }
  }
  const { columns, rows, above = 0 } = part.piece
  const [left, top] = [x - part.x, y - part.y]
  const { name, parts } = namesInPiece(sheet.sprites, part.piece)
  return {
    ...{ name: name ?? what, above, what },
    from: [left, top],
    to: [left + columns - 1, top + rows - 1],
    parts: parts.map((one) => ({ ...one, x: left + one.x, y: top + one.y })),
  }
}
