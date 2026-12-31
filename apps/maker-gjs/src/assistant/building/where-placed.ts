import { boundsOf } from '@pixelrpg/engine'

import type { GameFacts } from '../game-facts.ts'
import { placeShown } from '../look-at-place.tool.ts'
import { placeInShort } from '../place-words.ts'
import type { Answer } from '../tool.ts'
import type { Workbench } from '../workbench.ts'
import type { Difference } from './difference.ts'

/** So many tiles around what came or changed, to each side, and on so many maps: the rest is a call of look_at_place. */
const [COLUMNS, ROWS, MAPS] = [6, 4, 2]

/** What is around the places a call changed, as the game is when it begins. */
export async function wherePlaced(
  bench: Workbench,
  { data, maps }: GameFacts,
  { places }: Difference,
): Promise<{ readonly words: string[]; readonly pictures: NonNullable<Answer['pictures']> }> {
  const byMap = [
    ...Map.groupBy(
      places.filter(({ after }) => after),
      ({ mapId }) => mapId,
    ),
  ].slice(0, MAPS)
  if (byMap.length === 0) return { words: [], pictures: [] }
  const mapData = (id: string) => maps.find((map) => map.id === id)
  return bench.onStage(
    async (stage) => {
      const seen: Answer[] = []
      for (const [id, [{ after }]] of byMap) {
        const map = mapData(id)
        if (!map || !after) continue
        await stage.begin({ map: id })
        const { x: left, y: top, columns, rows } = areaOf(map)
        const [x, y] = [Math.max(left, after.tileX - COLUMNS), Math.max(top, after.tileY - ROWS)]
        const right = Math.min(left + columns - 1, after.tileX + COLUMNS)
        const bottom = Math.min(top + rows - 1, after.tileY + ROWS)
        seen.push(placeShown(stage, { x, y, columns: right - x + 1, rows: bottom - y + 1 }, bench, placeInShort))
      }
      return { words: seen.map(({ text }) => text), pictures: seen.flatMap(({ pictures = [] }) => pictures) }
    },
    { projectData: structuredClone(data), mapData: (id) => structuredClone(mapData(id)) },
  )
}

function areaOf(map: Parameters<typeof boundsOf>[0]) {
  const { columns, rows } = boundsOf(map)
  return { x: 0, y: 0, ...map.origin, columns, rows }
}
