import { BENEATH, CLEAR, checkSameSize, type Drawing, sizeOf } from './drawing.ts'
import { nameOf } from './letters.ts'

/** So many letters stand together between two blanks. */
const GROUP = 8

const grouped = (row: string) => row.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join(' ') ?? ''

/**
 * The letters with the number of each row in front and of each column above, to
 * be read: `7| ..oppwop ppowpso.`. With a picture `under` it that one stands to
 * the right in its own letters, and `,` marks where something of it shows through.
 */
export function withRulers(drawing: Drawing, under?: Drawing): string {
  const { width, height } = sizeOf(drawing)
  if (under) checkSameSize(sizeOf(drawing), sizeOf(under))
  const margin = String(height - 1).length
  const digits = (of: (column: number) => string) => grouped(Array.from({ length: width }, (_, x) => of(x)).join(''))
  const tens = digits((x) => (x % 10 === 0 ? String(Math.floor(x / 10) % 10) : '_')).replaceAll('_', ' ')
  const ones = digits((x) => String(x % 10))
  const beside = (own: string, other: string) => (under ? `${own}   ${other}` : own)
  return [
    ...(width > 10 ? [`${' '.repeat(margin)}  ${beside(tens, tens)}`.trimEnd()] : []),
    `${' '.repeat(margin)}  ${beside(ones, ones)}`,
    ...drawing.rows.map((row, y) => {
      const below = under?.rows[y] ?? ''
      return `${String(y).padStart(margin)}| ${beside(grouped(withBeneath(row, below)), grouped(below))}`
    }),
  ].join('\n')
}

const withBeneath = (row: string, below: string) =>
  [...row].map((letter, x) => (letter === CLEAR && (below[x] ?? CLEAR) !== CLEAR ? BENEATH : letter)).join('')

/** What each letter is, and how many pixels it has: `g #4da843 green 41`. */
export function legendLines({ rows, colours }: Drawing): string[] {
  const counts = new Map<string, number>()
  for (const letter of rows.join('')) counts.set(letter, (counts.get(letter) ?? 0) + 1)
  return Object.entries(colours).map(([letter, colour]) => {
    return `${letter} ${colour} ${nameOf(colour)} ${counts.get(letter) ?? 0}`
  })
}
