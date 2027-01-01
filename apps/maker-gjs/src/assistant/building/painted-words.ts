import { type MapData, pieceOfSprite, sameJsonValue, spriteOfPiece, terrainCatalogForMap } from '@pixelrpg/engine'
import { groundPictureAt, namesInPiece, type PaintedPart } from '@pixelrpg/engine/stage'

import { boxWords, byName, partWords } from '../place-words.ts'
import type { GameFacts } from '../game-facts.ts'
import type { Built } from './buildings.ts'
import { MapCanvas, type Sheets, type Tile, tileName } from './map-canvas.ts'
import type { PaintChange } from './painted.ts'
import { areaWords } from './written-map.ts'

interface Standing {
  readonly name: string
  readonly from: readonly [x: number, y: number]
  readonly to: readonly [x: number, y: number]
  /** So many of its rows are above the hero. */
  readonly above: number
  readonly parts: readonly PaintedPart[]
}

/** What a call painted, by names and places: the grounds, what came and went above them, and what still covers them. */
export function paintedWords(
  [before, after]: readonly [GameFacts, GameFacts],
  changes: readonly PaintChange[],
  sheets: Sheets,
  built: readonly Built[] = [],
) {
  return changes.flatMap((change) => {
    const [was, is] = [before, after].map(({ maps }) => maps.find(({ id }) => id === change.mapId))
    // A canvas may fill in what an old map lacks, and this is only to look.
    return was && is && change.cells.length > 0
      ? told(change, [structuredClone(was), structuredClone(is)], sheets, built)
      : []
  })
}

function told(
  { mapId, cells, sheets: used, layers }: PaintChange,
  [was, is]: readonly [MapData, MapData],
  sheets: Sheets,
  built: readonly Built[],
): string[] {
  const [old, now] = [new MapCanvas(was, sheets), new MapCanvas(is, sheets)]
  const tiles = [...new Map(cells.map(({ tileX: x, tileY: y }) => [`${x},${y}`, { x, y }])).values()]
  // A house is told by its name, and not by its walls and roofs.
  const isBuilt = ({ x, y }: Tile) =>
    built.some(
      ({ mapId: id, area }) =>
        id === mapId && x >= area.x && y >= area.y && x < area.x + area.columns && y < area.y + area.rows,
    )
  const painted = tiles.filter((tile) => !isBuilt(tile))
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
  const [stood, stands] = [standingOn(old, tiles), standingOn(now, tiles)]
  const without = (all: ReadonlyMap<string, Standing>, others: ReadonlyMap<string, Standing>) =>
    [...all].flatMap(([key, one]) => (others.has(key) ? [] : [one]))
  const come = without(standingOn(now, painted), stood)
  const gone = without(stood, stands)
  const still = [...standingOn(now, grounds)].flatMap(([key, one]) => (stood.has(key) ? [one] : []))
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
    // Under all there is on a map, and that would be a list of everything.
    ...(sameJsonValue(was.floor, is.floor) ? list('still standing on it or above it', still) : []),
    ...layers.come.map(({ plane }) =>
      plane === 'overlay' ? 'the map got a layer above the hero for it' : 'the map got a layer for what is on a wall',
    ),
    ...(used.come.length > 0 ? [`the map draws from ${used.come.join(', ')} now as well`] : []),
  ]
  // A wall that was opened looks as before, and whoever opened it says so.
  if (parts.length === 0 && (painted.length === 0 || cells.every(looksTheSame))) return []
  const behind = [...tall].map(([name, above]) => `${name} (the upper ${above === 1 ? 'row' : `${above} rows`})`)
  return [
    ...brokenInto(gone, come),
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

const tilesIn = ({ from: [left, top], to: [right, bottom] }: Standing): Tile[] =>
  Array.from({ length: bottom - top + 1 }, (_, r) =>
    Array.from({ length: right - left + 1 }, (_, c) => ({ x: left + c, y: top + r })),
  ).flat()

function looksTheSame({ sprites, previousSprites }: PaintChange['cells'][number]): boolean {
  const [now, before] = [sprites, previousSprites].map((all) => all.map(({ solid: _, ...picture }) => picture))
  return sameJsonValue(now, before)
}

/** What stands above the ground on `tiles`, a picture of several tiles once and as a whole. */
function standingOn(canvas: MapCanvas, tiles: readonly Tile[]): Map<string, Standing> {
  const found = new Map<string, Standing>()
  for (const tile of tiles) {
    for (const layer of canvas.open('hero', 'overlay')) {
      for (const { spriteSetId, spriteId } of canvas.spritesOn(layer, tile)) {
        const sheet = canvas.resource.getSpriteSetResource(spriteSetId)?.data
        const own = sheet?.sprites.find(({ id }) => id === spriteId)?.name ?? null
        const part = pieceOfSprite(sheet, spriteId)
        const { columns = 1, rows = 1, above = 0 } = part?.piece ?? {}
        const from = [tile.x - (part?.x ?? 0), tile.y - (part?.y ?? 0)] as const
        const to = [from[0] + columns - 1, from[1] + rows - 1] as const
        const inIt = sheet && part && namesInPiece(sheet.sprites, part.piece)
        const parts = inIt ? inIt.parts.map((one) => ({ ...one, x: from[0] + one.x, y: from[1] + one.y })) : []
        const what = `${spriteSetId}#${sheet && part ? spriteOfPiece(sheet, part.piece, 0, 0) : spriteId}`
        found.set(`${what}:${tileName({ x: from[0], y: from[1] })}`, {
          ...{ name: (inIt ? inIt.name : own) ?? what, from, to, above, parts },
        })
      }
    }
  }
  return found
}
