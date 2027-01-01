import { boundsOf, type ObjectPlacement, sameJsonValue } from '@pixelrpg/engine'

import type { PaintChange } from '../../services/painted-between.ts'
import type { GameFacts } from '../game-facts.ts'
import { placeShown } from '../look-at-place.tool.ts'
import { placeInShort, placeOfNewMap } from '../place-words.ts'
import type { Answer } from '../tool.ts'
import type { Workbench } from '../workbench.ts'
import type { Difference } from './difference.ts'
import type { Tile } from './map-canvas.ts'
import { boxAround } from './written-map.ts'

/** So many tiles around what came or changed, to each side, and on so many maps: the rest is a call of look_at_place. */
const [COLUMNS, ROWS, MAPS] = [6, 4, 2]
/** Of a new map so much is told; it is all of one ground where nobody painted. */
const [LARGEST_COLUMNS, LARGEST_ROWS] = [40, 30]
/** What was painted is told whole, with so many tiles around it. */
const AROUND = 2

/** What is around the places a call changed, as the game is when it begins. */
export async function wherePlaced(
  bench: Workbench,
  { data, maps }: GameFacts,
  { maps: changed, places, painted, sizes = [] }: Difference,
): Promise<{ readonly words: string[]; readonly pictures: NonNullable<Answer['pictures']> }> {
  const placed = Map.groupBy(
    places.flatMap(({ mapId, before, after }) =>
      after && !isOnlyNamed(before, after) ? [{ mapId, x: after.tileX, y: after.tileY }] : [],
    ),
    ({ mapId }) => mapId,
  )
  // Another size is seen whole as well: only then one knows where the new edges are.
  const made = new Set([...changed.flatMap(({ id, after }) => (after ? [id] : [])), ...sizes.map(({ mapId }) => mapId)])
  const byMap = [...new Set([...made, ...painted.filter(isSeen).map(({ mapId }) => mapId), ...placed.keys()])].slice(
    0,
    MAPS,
  )
  if (byMap.length === 0) return { words: [], pictures: [] }
  const mapData = (id: string) => maps.find((map) => map.id === id)
  return bench.onStage(
    async (stage) => {
      const seen: Answer[] = []
      for (const id of byMap) {
        const map = mapData(id)
        if (!map) continue
        await stage.begin({ map: id })
        const { x: left, y: top, columns, rows } = areaOf(map)
        const tiles = tilesOf(painted.find(({ mapId }) => mapId === id))
        const [first] = placed.get(id) ?? []
        const wanted = boxAround([
          ...(made.has(id) ? cornersOf(left, top, columns, rows) : []),
          ...tiles.flatMap(({ x, y }) => around(x, y, AROUND, AROUND)),
          ...(first ? around(first.x, first.y, COLUMNS, ROWS) : []),
        ])
        const words = changed.some((one) => one.id === id && !one.before) ? placeOfNewMap : placeInShort
        const [x, y] = [Math.max(left, wanted.left), Math.max(top, wanted.top)]
        const right = Math.min(left + columns - 1, wanted.right)
        const bottom = Math.min(top + rows - 1, wanted.bottom)
        seen.push(placeShown(stage, { x, y, columns: right - x + 1, rows: bottom - y + 1 }, bench, words))
      }
      return { words: seen.map(({ text }) => text), pictures: seen.flatMap(({ pictures = [] }) => pictures) }
    },
    { projectData: structuredClone(data), mapData: (id) => structuredClone(mapData(id)) },
  )
}

/** Whether a door only got the new name of its map, which one does not see. */
function isOnlyNamed(before: ObjectPlacement | null, after: ObjectPlacement): boolean {
  const unnamed = ({ inline, ...rest }: ObjectPlacement) => ({ ...rest, inline: { ...inline, name: '', names: {} } })
  return before !== null && sameJsonValue(unnamed(before), unnamed(after))
}

const isSeen = ({ cells }: PaintChange) => cells.length > 0
const tilesOf = (change?: PaintChange): Tile[] => change?.cells.map(({ tileX: x, tileY: y }) => ({ x, y })) ?? []
/** The two corners of what is so far around a tile. */
const around = (x: number, y: number, columns: number, rows: number): Tile[] => [
  { x: x - columns, y: y - rows },
  { x: x + columns, y: y + rows },
]

const cornersOf = (x: number, y: number, columns: number, rows: number): Tile[] => [
  { x, y },
  { x: x + Math.min(columns, LARGEST_COLUMNS) - 1, y: y + Math.min(rows, LARGEST_ROWS) - 1 },
]

function areaOf(map: Parameters<typeof boundsOf>[0]) {
  const { columns, rows } = boundsOf(map)
  return { x: 0, y: 0, ...map.origin, columns, rows }
}
