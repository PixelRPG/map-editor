import { coloursIn, looksOf } from '@pixelrpg/drawing'

import { cellOf, type SheetOfGame } from '../workbench.ts'
import type { BuildingPaint } from './palette.ts'

interface Seen {
  /** `light blue roof` */
  readonly called: string
  readonly looks: string
  readonly building: string
  /** Whether the name says it already. */
  readonly isPlain: boolean
}

/**
 * How the colours of `buildings` look where their names do not say it, those that look alike together:
 * `light brown: orange roof, sand wall`. Who sees no pictures takes "light blue" for blue, and it may be nearly white.
 */
export function coloursSeen(buildings: readonly BuildingPaint[], sheet: SheetOfGame): string {
  const seen = buildings.flatMap((building) => seenOn(building, sheet))
  const looksCalled = Map.groupBy(seen, ({ called }) => called)
  const told = seen.flatMap(({ called, looks, building, isPlain }) => {
    const others = looksCalled.get(called) ?? []
    const isOne = others.every((one) => one.looks === looks)
    return isPlain ? [] : [{ looks, words: isOne ? called : `${called} of ${building}` }]
  })
  return [...Map.groupBy(told, ({ looks }) => looks)]
    .map(([looks, some]) => `${looks}: ${[...new Set(some.map(({ words }) => words))].join(', ')}`)
    .join('; ')
}

function seenOn({ name: building, stamp, parts }: BuildingPaint, sheet: SheetOfGame): Seen[] {
  const { colours: tiles = [] } = stamp.building.plan
  return parts
    .filter(({ colours }) => colours.length > 1)
    .flatMap(({ id, name: part, colours }) =>
      colours.flatMap(({ name }, i): Seen[] => {
        const looks = looksOfTiles(tiles.find((one) => one.id === id)?.tiles[i] ?? [], sheet)
        if (!looks) return []
        const [said, words] = [name.toLowerCase(), looks.split(', ')[0].split(' ')]
        const isPlain = !looks.startsWith('nearly white') && said.split(' ').includes(words.at(-1) ?? '')
        return [{ called: `${said} ${part.toLowerCase()}`, looks, building, isPlain }]
      }),
    )
}

/** What there is most of on these tiles. */
function looksOfTiles(tiles: readonly number[], sheet: SheetOfGame): string | null {
  const [most] = [...coloursIn(tiles.map((tile) => cellOf(sheet, tile)))].toSorted((a, b) => b[1] - a[1])
  return most ? looksOf(most[0]) : null
}
