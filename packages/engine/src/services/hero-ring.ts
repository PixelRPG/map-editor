import type { Graphic } from 'excalibur'
import { type PixelRows, pixelPicture } from './pixel-picture.ts'

/**
 * The colours of the players, by their number. Far apart for everybody, also
 * for people who see no red, no green or no blue: `hero-ring.spec.ts` measures it.
 */
export const PLAYER_COLOURS = ['#38b6ff', '#ff5a36', '#ffee58', '#7a2fd0'] as const

/** Wider than a figure of one tile, or it is hidden behind it. The dark edge shows on snow and sand. */
const RING = [
  '....oooooooooooo....',
  '.ooo############ooo.',
  'o###............###o',
  'o##..............##o',
  'o###............###o',
  '.ooo############ooo.',
  '....oooooooooooo....',
]
/** Whoever cannot tell the colours reads the number. */
const DIGITS: readonly (readonly string[])[] = [
  ['.d.', 'dd.', '.d.', '.d.', 'ddd'],
  ['dd.', '..d', '.d.', 'd..', 'ddd'],
  ['dd.', '..d', '.d.', '..d', 'dd.'],
  ['d.d', 'd.d', 'ddd', '..d', '..d'],
]
const DARK = '#1d1a33'
/** What is read best on each colour. */
const DIGIT_COLOURS = [DARK, DARK, DARK, '#ffffff'] as const
/** The row of the ring where the plate with the number begins: before the feet, which hide what is above. */
const PLATE_ROW = 4

/** The ring under the feet of player `number`, with their number before them. `null` where nothing can be drawn. */
export function heroRingGraphic(number: number): Graphic | null {
  return pixelPicture({ rows: heroRingRows(number), colours: coloursOf(number) })
}

/** The plate of the ring alone, to know a player by in a menu. */
export function playerPlateGraphic(number: number): Graphic | null {
  return pixelPicture(playerPlateRows(number))
}

/** The picture of {@link playerPlateGraphic}, 7 pixels each side. */
export function playerPlateRows(number: number): PixelRows {
  return { rows: ['.ooooo.', ...plateRows(number)], colours: coloursOf(number) }
}

const coloursOf = (number: number): PixelRows['colours'] => ({
  '#': PLAYER_COLOURS[number - 1],
  o: DARK,
  d: DIGIT_COLOURS[number - 1],
})

const plateRows = (number: number): string[] => [
  ...DIGITS[number - 1].map((row) => `o#${row.replaceAll('.', '#')}#o`),
  '.ooooo.',
]

/** The picture of {@link heroRingGraphic}: `#` the player's colour, `o` dark, `d` the number, `.` open. */
export function heroRingRows(number: number): string[] {
  const plate = plateRows(number)
  const width = RING[0].length
  const rows = Array.from({ length: PLATE_ROW + plate.length }, (_, y) => RING[y] ?? '.'.repeat(width))
  const left = Math.floor((width - plate[0].length) / 2)
  return rows.map((row, y) => {
    const part = plate[y - PLATE_ROW]
    return part ? row.slice(0, left) + part + row.slice(left + part.length) : row
  })
}
