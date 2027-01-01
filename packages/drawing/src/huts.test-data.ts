/** Huts as somebody might draw them, for the specs of what may come again. */

import { type Picture, pictureOf } from './picture.ts'

const TILE = 16
const COLOURS = {
  o: '#4a2c24',
  w: '#e8cfa0',
  d: '#ceb080',
  r: '#c84a3e',
  b: '#805232',
  g: '#84c4e2',
  f: '#968c84',
}

export interface Hut {
  readonly columns: number
  readonly rows: number
  /** The column of its door. */
  readonly door?: number
  /** Columns with a window in the row above the ground. */
  readonly windows?: readonly number[]
  /** Lines over the whole wall, at a distance that does not fit into a tile. */
  readonly hasPlanks?: boolean
}

/** A wall with an outline, a roof that is narrower at the top, and a door. */
export function hut({ columns, rows, door, windows = [], hasPlanks = false }: Hut): Picture {
  const [width, height, eaves] = [columns * TILE, rows * TILE, TILE + 4]
  const dots = Array.from({ length: height }, () => Array<string>(width).fill('.'))
  const fill = (left: number, top: number, right: number, bottom: number, inside: string, edge = 'o') => {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        dots[y][x] = x === left || x === right || y === top || y === bottom ? edge : inside
      }
    }
  }
  fill(2, eaves, width - 3, height - 1, 'w')
  if (hasPlanks) for (let y = eaves + 6; y < height - 5; y += 6) dots[y].fill('d', 3, width - 3)
  for (let y = height - 4; y < height - 1; y++) dots[y].fill('f', 3, width - 3)
  for (let y = 1; y <= eaves; y++) {
    const left = Math.round(((eaves - y) * 9) / (eaves - 1))
    dots[y].fill('r', left, width - left)
    if (y === 1 || y === eaves) dots[y].fill('o', left, width - left)
    dots[y][left] = dots[y][width - 1 - left] = 'o'
  }
  for (const x of windows) fill(x * TILE + 3, eaves + 7, x * TILE + 12, eaves + 15, 'g')
  if (door !== undefined) fill(door * TILE + 2, height - 15, door * TILE + 13, height - 1, 'b')
  return pictureOf({ rows: dots.map((row) => row.join('')), colours: COLOURS })
}

/** Three tiles: posts at both ends, and rails that go on. */
export function fence(): Picture {
  const row = (rail: string) =>
    Array.from({ length: 3 * TILE }, (_, x) => ([1, 2, 45, 46].includes(x) ? 'o' : rail)).join('')
  return pictureOf({
    rows: Array.from({ length: TILE }, (_, y) => row(y === 5 || y === 10 ? 'b' : '.')),
    colours: COLOURS,
  })
}
