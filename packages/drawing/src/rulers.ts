import { type Drawing, sizeOf } from './drawing.ts'
import { nameOf } from './letters.ts'

/** So many letters stand together between two blanks. */
const GROUP = 8

const grouped = (row: string) => row.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join(' ') ?? ''

/**
 * The letters with the number of each row in front and of each column above, to
 * be read: `7| ..oppwop ppowpso.`.
 */
export function withRulers(drawing: Drawing): string {
  const { width, height } = sizeOf(drawing)
  const margin = String(height - 1).length
  const digits = (of: (column: number) => string) => grouped(Array.from({ length: width }, (_, x) => of(x)).join(''))
  const tens = digits((x) => (x % 10 === 0 ? String(Math.floor(x / 10) % 10) : '_')).replaceAll('_', ' ')
  return [
    ...(width > 10 ? [`${' '.repeat(margin)}  ${tens}`.trimEnd()] : []),
    `${' '.repeat(margin)}  ${digits((x) => String(x % 10))}`,
    ...drawing.rows.map((row, y) => `${String(y).padStart(margin)}| ${grouped(row)}`),
  ].join('\n')
}

/** What each letter is, and how many pixels it has: `g #4da843 green 41`. */
export function legendLines({ rows, colours }: Drawing): string[] {
  const counts = new Map<string, number>()
  for (const letter of rows.join('')) counts.set(letter, (counts.get(letter) ?? 0) + 1)
  return Object.entries(colours).map(([letter, colour]) => {
    return `${letter} ${colour} ${nameOf(colour)} ${counts.get(letter) ?? 0}`
  })
}
