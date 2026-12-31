import { type PlaceLetters, ThingRole } from '@pixelrpg/engine/stage'

import { conditionWords } from './condition-words.ts'
import type { ThingThere } from './game-facts.ts'

/** So many tiles are told; who needs all of them looks at a part. */
const TOLD = 12

/**
 * The tiles more than one is put on, of whom one is not there now, with when each
 * is: the letters show one of them, and whoever moves somebody there or asks why
 * nobody answers needs the others too. `things` are those of all maps.
 */
export function sharedTileLines(
  { map, area, away }: Pick<PlaceLetters, 'map' | 'area' | 'away'>,
  things: readonly ThingThere[],
): string[] {
  const absent = new Set(away.map(({ id }) => id))
  const isShown = ({ x, y }: ThingThere) =>
    x >= area.x && y >= area.y && x < area.x + area.columns && y < area.y + area.rows
  const here = things.filter((one) => one.map.id === map && one.role !== ThingRole.Scenery && isShown(one))
  const shared = [...Map.groupBy(here, ({ x, y }) => `${x},${y}`)].filter(
    ([, some]) => some.length > 1 && some.some(({ placementId }) => absent.has(placementId)),
  )
  if (shared.length === 0) return []
  const lines = shared.slice(0, TOLD).map(([tile, some]) => {
    const told = some.map(({ name, placementId, when }) => {
      const isNow = absent.has(placementId) ? '' : ', there now'
      return `${name} [${placementId}]${isNow}${when ? `, only while ${conditionWords(when)}` : ''}`
    })
    return `${tile}: ${told.join(' | ')}`
  })
  const more = shared.length > TOLD ? [`And ${shared.length - TOLD} more such tiles; look at a part.`] : []
  return ['More than one is put on these tiles, each at its time:', ...lines, ...more]
}
