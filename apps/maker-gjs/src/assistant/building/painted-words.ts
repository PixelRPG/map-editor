import {
  isInArea,
  type BuildingCell,
  type BuildingFinder,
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

import type { PaintChange } from '../../services/painted-between.ts'
import { boxWords, byName, partWords } from '../place-words.ts'
import type { GameFacts } from '../game-facts.ts'
import { MapCanvas, tileName, type Sheets, type Tile } from './map-canvas.ts'
import type { HouseMoved } from './move-house.ts'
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

/** What this call did with houses on one map. */
interface HousesHere {
  /** All that it put there, also those that came from elsewhere. */
  readonly built: readonly HouseThere[]
  /** Where those stood that it moved. */
  readonly leftFrom: readonly PieceArea[]
}

/** What became of all that stands above the ground. */
interface Things {
  readonly stood: ReadonlyMap<string, Standing>
  readonly come: readonly Standing[]
  readonly gone: readonly Standing[]
  /** What lost a part of itself and still stands with the rest. */
  readonly broken: readonly { readonly one: Standing; readonly lost: readonly BuildingCell[] }[]
  /** The tiles on which a house stood before. */
  readonly cleared: readonly Tile[]
  /** The tiles that are told by their ground: a house is told by its name, and not by its walls and roofs. */
  readonly painted: readonly Tile[]
}

type Canvases = readonly [old: MapCanvas, now: MapCanvas]

function told(
  { mapId, cells, sheets: used, layers }: PaintChange,
  [was, is]: readonly [MapData, MapData],
  sheets: Sheets,
  { built, movedHouses }: Houses,
): string[] {
  const canvases: Canvases = [new MapCanvas(was, sheets), new MapCanvas(is, sheets)]
  const [, now] = canvases
  const tiles = [...new Map(cells.map(({ tileX: x, tileY: y }) => [`${x},${y}`, { x, y }])).values()]
  const here = {
    built: built.filter((one) => one.mapId === mapId),
    leftFrom: movedHouses.flatMap(({ from }) => (from.mapId === mapId ? [from.area] : [])),
  }
  const { stood, come, gone, broken, cleared, painted } = thingsOn(canvases, tiles, here)
  const grounds = groundsOn(canvases, painted)
  const still = [...standingOn(now, [...grounds, ...cleared])].flatMap(([key, one]) => (stood.has(key) ? [one] : []))
  const parts = [
    ...groundWords(grounds),
    ...listed('new there', come),
    ...listed('gone', gone),
    ...clearedWords(now, cleared),
    // Under all there is on a map, and that would be a list of everything.
    ...(sameJsonValue(was.floor, is.floor) ? listed('still standing on it or above it', still) : []),
    ...layers.come.map(({ plane }) =>
      plane === 'overlay' ? 'the map got a layer above the hero for it' : 'the map got a layer for what is on a wall',
    ),
    ...(used.come.length > 0 ? [`the map draws from ${used.come.join(', ')} now as well`] : []),
  ]
  const covers = coverWords(broken, here.built)
  // A wall that was opened looks as before, and whoever opened it says so.
  const isOnlyMoved = movedHouses.some((one) => one.mapId === mapId || one.from.mapId === mapId)
  if (parts.length === 0 && (isOnlyMoved || painted.length === 0 || cells.every(looksTheSame))) return covers
  return [
    ...brokenInto(gone, come),
    ...covers,
    `Painted on ${mapId}: ${parts.length > 0 ? parts.join('; ') : 'only edges'}.`,
    ...behindWords(come),
  ]
}

function thingsOn([old, now]: Canvases, tiles: readonly Tile[], { built, leftFrom }: HousesHere): Things {
  const [stood, stands] = [standingOn(old, tiles), standingOn(now, tiles)]
  // One that was built anew in the same place is told as built.
  const isAnew = ({ from: [x, y], to: [right, bottom] }: Standing) => {
    const area = { x, y, columns: right - x + 1, rows: bottom - y + 1 }
    return built.some((one) => sameJsonValue(one.area, area))
  }
  // It is told where it went, and what was on it went along.
  const isMoved = ({ from: [x, y], to: [right, bottom] }: Standing) =>
    leftFrom.some((area) => isInArea(area, { x, y }) && isInArea(area, { x: right, y: bottom }))
  const finder = now.finder()
  const broken = [...stood.values()].flatMap((one) => {
    if (isMoved(one) || isAnew(one)) return []
    const lost = lostOf(one, finder, built)
    return lost.length > 0 ? [{ one, lost }] : []
  })
  const left = missingIn(stands, stood).filter((one) => !isAnew(one) && !broken.some((part) => part.one === one))
  const unbuilt = tiles.filter((tile) => !built.some(({ area }) => isInArea(area, tile)))
  const come = missingIn(stood, standingOn(now, unbuilt))
  const under = (houses: readonly Standing[]) => {
    const own = new Set(houses.flatMap(({ cells = [] }) => onGround(cells).map(tileName)))
    return unbuilt.filter((tile) => own.has(tileName(tile)))
  }
  const cleared = under([...left, ...[...stood.values()].filter(isMoved)])
  const ofHouses = new Set([...cleared, ...under(come)])
  return {
    stood,
    come,
    gone: left.filter((one) => !isMoved(one)),
    broken,
    cleared,
    painted: unbuilt.filter((tile) => !ofHouses.has(tile)),
  }
}

/** Those of `all` that are not among `others`. */
const missingIn = (others: ReadonlyMap<string, Standing>, all: ReadonlyMap<string, Standing>): Standing[] =>
  [...all].flatMap(([key, one]) => (others.has(key) ? [] : [one]))

/** What was taken from a house, where something of it is left as well. */
function lostOf({ cells = [] }: Standing, finder: BuildingFinder, built: readonly HouseThere[]): BuildingCell[] {
  /** Whether a new house has its walls there, and not only its ridge above the hero. */
  const isWalled = (tile: Tile) =>
    built.some(({ area, plan: { above = 0 } }) =>
      isInArea({ ...area, y: area.y + above, rows: area.rows - above }, tile),
    )
  const isLeft = ({ x, y, layerId, plane, spriteSetId, spriteId }: BuildingCell) =>
    // The same wall may be one of the new house.
    (plane === 'overlay' || !isWalled({ x, y })) &&
    finder
      .cellsAt(x, y)
      .some((one) => one.layerId === layerId && one.spriteSetId === spriteSetId && one.spriteId === spriteId)
  const lost = cells.filter((one) => !isLeft(one))
  return lost.length < cells.length ? lost : []
}

interface GroundChange extends Tile {
  readonly from: string
  readonly to: string
}

const groundsOn = ([old, now]: Canvases, tiles: readonly Tile[]): GroundChange[] =>
  tiles.flatMap((tile) => {
    const [from, to] = [groundSaid(old, tile), groundSaid(now, tile)]
    return from === to ? [] : [{ ...tile, from, to }]
  })

function groundWords(grounds: readonly GroundChange[]): string[] {
  const saidOf = fewNumbers(grounds.map(({ to }) => to))
  return [...Map.groupBy(grounds, ({ to }) => saidOf(to))].map(([name, some]) => {
    const all = some.map(({ from }) => from)
    const instead = [...new Set(all.map(fewNumbers(all)))].join(', ')
    return `${name} on ${some.length} ${some.length === 1 ? 'tile' : 'tiles'}, ${areaWords(some)}, instead of ${instead}`
  })
}

/** What was there before the building nobody knows any more. */
function clearedWords(now: MapCanvas, cleared: readonly Tile[]): string[] {
  const lies = [...new Set(cleared.map((tile) => groundSaid(now, tile)))]
  return lies.length > 0 ? [`${lies.join(' and ')} ${lies.length === 1 ? 'lies' : 'lie'} there now`] : []
}

function listed(title: string, some: readonly Standing[]): string[] {
  const said = fewNumbers(some.map(({ name }) => name))
  const all = some.map((one) => ({ ...one, name: said(one.name) }))
  return all.length > 0 ? [`${title}: ${byName(all, (one) => `${boxWords(one)}${partWords(one)}`)}`] : []
}

const coverWords = (broken: Things['broken'], built: readonly HouseThere[]): string[] =>
  broken.flatMap(({ one, lost }) => {
    const names = built
      .filter(({ area }) => lost.some((cell) => isInArea(area, cell)))
      .map(
        ({ name, area: { x, y, columns, rows } }) =>
          `${name} ${boxWords({ from: [x, y], to: [x + columns - 1, y + rows - 1] })}`,
      )
    if (names.length === 0) return []
    return [
      `${names.join(' and ')} ${names.length === 1 ? 'covers' : 'cover'} a part of ${byName([one], boxWords)}, and the rest of it still stands.`,
    ]
  })

function behindWords(come: readonly Standing[]): string[] {
  const tall = new Map(come.flatMap(({ name, above }) => (above > 0 ? [[name, above] as const] : [])))
  const behind = [...tall].map(([name, above]) => `${name} (the upper ${above === 1 ? 'row' : `${above} rows`})`)
  return behind.length > 0 ? [`One walks behind ${behind.join(', ')}.`] : []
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
