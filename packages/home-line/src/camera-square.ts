/*
 * The square a phone reads with its camera (ISO/IEC 18004), in the one size an
 * address of the home network needs: version 2, 25 by 25 fields, letters in
 * capitals, and a seventh of it may be covered or blurred (level M).
 */

const SIZE = 25
const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'
/** What fits in with this size and level. */
const MOST_LETTERS = 38
const DATA_BYTES = 28
const CHECK_BYTES = 16

type Field = boolean | null
type Grid = Field[][]

/**
 * `text` as rows from the top, `#` for a dark field. Throws for a text that is
 * too long, or has a letter outside of the few this kind of square knows: no
 * small ones.
 */
export function cameraSquare(text: string): readonly string[] {
  const data = dataOf(text)
  const bits = bitsOf([...data, ...checkBytes(data)])
  const drawn = MASKS.map((mask, number) => draw(bits, mask, number))
  // The one a camera finds its way in best.
  const costs = drawn.map(cost)
  const best = drawn[costs.indexOf(Math.min(...costs))]
  return best.map((row) => row.map((isDark) => (isDark ? '#' : ' ')).join(''))
}

function dataOf(text: string): readonly number[] {
  const values = [...text].map((letter) => LETTERS.indexOf(letter))
  if (values.includes(-1) || values.length > MOST_LETTERS)
    throw new RangeError('this text does not fit into the square')
  let bits = `0010${binary(values.length, 9)}`
  for (let i = 0; i < values.length; i += 2) {
    const isPair = i + 1 < values.length
    bits += isPair ? binary(values[i] * 45 + values[i + 1], 11) : binary(values[i], 6)
  }
  bits = bits.padEnd(Math.min(bits.length + 4, DATA_BYTES * 8), '0')
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0')
  const bytes = (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2))
  const filler = [0xec, 0x11]
  return Array.from({ length: DATA_BYTES }, (_, i) => bytes[i] ?? filler[(i - bytes.length) % 2])
}

const binary = (value: number, length: number): string => value.toString(2).padStart(length, '0')
const bitsOf = (bytes: readonly number[]): string => bytes.map((byte) => binary(byte, 8)).join('')

/** Times two in the field of 256 numbers the check is worked out in. */
const twice = (value: number): number => (value << 1) ^ (value & 0x80 ? 0x11d : 0)

function times(a: number, b: number): number {
  let [sum, factor] = [0, a]
  for (let rest = b; rest > 0; rest >>= 1) {
    if (rest & 1) sum ^= factor
    factor = twice(factor)
  }
  return sum
}

/** Reed and Solomon's: what is left when the data are divided by (x - 1)(x - 2)(x - 4)… */
function checkBytes(data: readonly number[]): readonly number[] {
  let divisor = [1]
  let root = 1
  for (let i = 0; i < CHECK_BYTES; i++) {
    const by = root
    divisor = [...divisor, 0].map((value, at) => value ^ (at > 0 ? times(divisor[at - 1], by) : 0))
    root = twice(root)
  }
  const rest = [...data, ...Array<number>(CHECK_BYTES).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i]
    divisor.forEach((value, at) => {
      rest[i + at] ^= times(value, lead)
    })
  }
  return rest.slice(data.length)
}

/** Which data fields are turned over, so that no large patch has one colour. */
const MASKS: ReadonlyArray<(y: number, x: number) => boolean> = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (_, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
]

function draw(bits: string, mask: (y: number, x: number) => boolean, number: number): Grid {
  const grid = marks()
  writeFormat(grid, number)
  let next = 0
  // Two columns at a time from the right, up and down in turn, past the dotted one.
  for (let pair = 0; pair < (SIZE - 1) / 2; pair++) {
    const right = SIZE - 1 - 2 * pair - (pair >= 9 ? 1 : 0)
    for (let step = 0; step < SIZE; step++) {
      const y = pair % 2 === 0 ? SIZE - 1 - step : step
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue
        grid[y][x] = (bits[next++] === '1') !== mask(y, x)
      }
    }
  }
  return grid
}

/** What is the same in every square of this size: `null` where data go. */
function marks(): Grid {
  const grid: Grid = Array.from({ length: SIZE }, () => Array<Field>(SIZE).fill(null))
  const ring = (cy: number, cx: number, reach: number, isDark: (far: number) => boolean) => {
    for (let y = cy - reach; y <= cy + reach; y++)
      for (let x = cx - reach; x <= cx + reach; x++)
        if (grid[y]?.[x] !== undefined) grid[y][x] = isDark(Math.max(Math.abs(y - cy), Math.abs(x - cx)))
  }
  for (let i = 0; i < SIZE; i++) {
    grid[6][i] = i % 2 === 0
    grid[i][6] = i % 2 === 0
  }
  ring(SIZE - 7, SIZE - 7, 2, (far) => far !== 1)
  for (const [y, x] of [
    [3, 3],
    [3, SIZE - 4],
    [SIZE - 4, 3],
  ])
    ring(y, x, 4, (far) => far !== 2 && far !== 4)
  return grid
}

/** The level and the mask, twice, with a check of their own. */
function writeFormat(grid: Grid, mask: number): void {
  let rest = mask << 10
  for (let bit = 14; bit >= 10; bit--) if (rest & (1 << bit)) rest ^= 0x537 << (bit - 10)
  const format = ((mask << 10) | rest) ^ 0x5412
  for (let i = 0; i < 15; i++) {
    const isDark = ((format >> i) & 1) === 1
    // Down the eighth column, and from the right along the eighth row; the dotted lines stay.
    grid[i < 6 ? i : i < 8 ? i + 1 : SIZE - 15 + i][8] = isDark
    grid[8][i < 8 ? SIZE - 1 - i : i === 8 ? 7 : 14 - i] = isDark
  }
  grid[SIZE - 8][8] = true
}

/** What makes a square hard to read, by the four rules of the standard. */
function cost(grid: Grid): number {
  const rows = grid.map((row) => row.map((isDark) => (isDark ? '1' : '0')).join(''))
  const columns = rows.map((_, x) => rows.map((row) => row[x]).join(''))
  let sum = 0
  for (const line of [...rows, ...columns]) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) sum += run.length - 2
    for (const like of ['10111010000', '00001011101'])
      for (let at = line.indexOf(like); at >= 0; at = line.indexOf(like, at + 1)) sum += 40
  }
  for (let y = 1; y < SIZE; y++)
    for (let x = 1; x < SIZE; x++)
      if (new Set([rows[y][x], rows[y - 1][x], rows[y][x - 1], rows[y - 1][x - 1]]).size === 1) sum += 3
  const dark = rows.join('').replaceAll('0', '').length / SIZE ** 2
  return sum + 10 * Math.floor(Math.abs(dark - 0.5) * 20)
}
