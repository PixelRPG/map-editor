import type { MapData } from '@pixelrpg/engine'

import type { GameFacts } from '../game-facts.ts'
import type { Difference } from './difference.ts'
import type { Sheets } from './map-canvas.ts'
import { Palette } from './palette.ts'

/** So many names of a kind are told to somebody who did not ask; the starter's sheet has over 200. */
const UNASKED = 24

/**
 * What one can paint on a map a call made and left empty, from the sheet of its
 * ground: that is what comes next, and one would have to ask for it. Once for all
 * maps of a call that have the same.
 */
export function paintsForBareMaps({ maps }: GameFacts, { maps: made }: Pick<Difference, 'maps'>, sheets: Sheets) {
  const bare = made.flatMap(({ id, before, after }) => {
    const map = maps.find((one) => one.id === id)
    return map && after && !before && isBare(map) ? [map] : []
  })
  return [...Map.groupBy(bare, (map) => new Palette(map, sheets).ofItsOwn(UNASKED))]
    .filter(([words]) => words !== '')
    .map(([words, some]) => {
      const isAll = words === new Palette(some[0], sheets).ofItsOwn()
      const rest = isAll ? '' : ` All of them: ${JSON.stringify({ paint: some[0].id })}.`
      return `To paint ${some.map(({ id }) => id).join(' and ')} with: ${words}${rest}`
    })
}

/** Whether there is nothing but the one ground it was made with. */
export function isBare({ layers }: Pick<MapData, 'layers'>): boolean {
  const lying = layers.flatMap(({ sprites = [] }) => sprites)
  return new Set(lying.map(({ spriteSetId, spriteId }) => `${spriteSetId}#${spriteId}`)).size <= 1
}
