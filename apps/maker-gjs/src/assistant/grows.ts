import { type BuildingPlan, buildingStamp, NO_TILE, smallestSize } from '@pixelrpg/engine'
import { CLEAR, cutOut, type Drawing, inOneLegend, sizeOf } from '@pixelrpg/drawing'

import type { Asked } from './asked.ts'
import { shown } from './building/faults.ts'
import { tileAsked } from './building/written-map.ts'

/** How many tiles a paper has, and how many of its rows are above the hero. */
export interface TilesOfPaper {
  readonly columns: number
  readonly rows: number
  readonly above: number
}

/** What repeats as it grows, and where its door is: in tiles of the paper, counted from 0. */
export type Grows = Pick<BuildingPlan, 'wider' | 'taller' | 'door'>

export const growsFields = (call: Asked): Asked =>
  call.within('grows', ['wider', 'taller', 'door', 'windows', 'colours'])

/** `"grows"` as somebody wrote it, for a paper that has each column and row once. */
export function growsAsked(call: Asked, paper: TilesOfPaper): Grows {
  const asked = growsFields(call)
  const wider = partAsked(asked, 'wider', 'column', paper.columns)
  const taller = partAsked(asked, 'taller', 'row', paper.rows)
  if (!wider && !taller) call.refuse('grows', 'needs "wider", as "column 1-2", or "taller", as "row 2", or both')
  const door = asked.text('door')
  return {
    ...(wider && { wider }),
    ...(taller && { taller }),
    ...(door !== undefined && { door: doorAsked(asked, door, paper, { wider, taller }) }),
  }
}

/** The columns or rows a field names: `"column 1-2"`, `"1 and 3"`, `2` or `[1, 3]`. */
export function partAsked(asked: Asked, key: string, word: 'column' | 'row', count: number): number[] | undefined {
  if (!asked.has(key)) return undefined
  const value = asked.value(key)
  const text = (Array.isArray(value) ? value.join(' ') : String(value)).trim().toLowerCase()
  const parts = text
    .replaceAll(new RegExp(`\\b${word}s?\\b`, 'g'), ' ')
    .replaceAll(/,|\band\b/g, ' ')
    .replaceAll(/\s*(?:-|–|\bto\b)\s*/g, '-')
    .split(/\s+/)
    .filter(Boolean)
  const ranges = parts.map((part) => /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(part))
  if (ranges.length === 0 || ranges.includes(null)) {
    const form = word === 'column' ? '"column 1-2", or "column 1 3" for two apart' : '"row 2"'
    return asked.refuse(key, `is ${shown(value)}, and it takes ${word}s of tiles, counted from 0: ${form}`)
  }
  const all = ranges.flatMap((range) => {
    const [from, to] = [Number(range?.[1]), Number(range?.[2] ?? range?.[1])].toSorted((a, b) => a - b)
    return Array.from({ length: to - from + 1 }, (_one, i) => from + i)
  })
  const numbers = [...new Set(all)].sort((a, b) => a - b)
  const beyond = numbers.find((one) => one >= count)
  if (beyond !== undefined) asked.refuse(key, `names ${word} ${beyond}, and this paper has ${tilesThere(word, count)}`)
  return numbers
}

const tilesThere = (word: string, count: number) =>
  count === 1 ? `one ${word} of tiles, ${word} 0` : `${word}s 0 to ${count - 1} of tiles`

function doorAsked(asked: Asked, text: string, { columns, rows, above }: TilesOfPaper, { wider, taller }: Grows) {
  const door = tileAsked(text, 'grows.door')
  const refuse = (why: string) => asked.refuse('door', `is ${shown(text)}, and ${why}`)
  if (door.x < 0 || door.x >= columns) refuse(`this paper has ${tilesThere('column', columns)}`)
  if (door.y < 0 || door.y >= rows) refuse(`this paper has ${tilesThere('row', rows)}`)
  if (door.y < above) refuse('that row is above the hero, who walks behind it. A door stands on the ground')
  if (wider?.includes(door.x)) refuse(`column ${door.x} repeats, and its door with it. Give it a column of its own`)
  if (taller?.includes(door.y)) refuse(`row ${door.y} repeats, and its door with it. Give it a row of its own`)
  return door
}

/** `gets wider by columns 1-2 and taller by row 3`. */
export function growsWords({ wider, taller }: Grows): string {
  const words = (word: string, all: readonly number[]) => `${word}${all.length > 1 ? 's' : ''} ${rangesOf(all)}`
  return [
    ...(wider?.length ? [`wider by ${words('column', wider)}`] : []),
    ...(taller?.length ? [`taller by ${words('row', taller)}${taller.length > 1 ? ' in turn' : ''}`] : []),
  ].join(' and ')
}

function rangesOf(numbers: readonly number[]): string {
  const runs: number[][] = []
  for (const one of numbers) {
    const last = runs.at(-1)
    if (last && last[last.length - 1] === one - 1) last.push(one)
    else runs.push([one])
  }
  return runs.map((run) => (run.length > 1 ? `${run[0]}-${run[run.length - 1]}` : `${run[0]}`)).join(' and ')
}

/** A building whose tiles are numbered as they stand on its paper. */
export function planOfPaper(
  { columns, rows, above }: TilesOfPaper,
  grows: Grows & Pick<BuildingPlan, 'windows' | 'colours'>,
): BuildingPlan {
  const tiles = [Array.from({ length: rows }, (_row, y) => Array.from({ length: columns }, (_, x) => y * columns + x))]
  return { id: 'paper', tiles, ...(above ? { above } : {}), ...grows }
}

/** Which column and which row of its paper each of a building shows, `steps` sizes larger than the smallest. */
function shownIn(plan: BuildingPlan, steps: Steps) {
  const { columns, rows, piece } = stampIn(plan, steps)
  const least = smallestSize(plan)
  const at = (i: number) => piece.layers.flatMap(({ cells }) => cells[i].map(({ spriteId }) => spriteId))[0] ?? NO_TILE
  return {
    across: Array.from({ length: columns }, (_, x) => at(x) % least.columns),
    down: Array.from({ length: rows }, (_, y) => Math.floor(at(y * columns) / least.columns)),
  }
}

/** How often it got wider and taller. */
interface Steps {
  readonly wider: number
  readonly taller: number
}

function stampIn(plan: BuildingPlan, steps: Steps, colours?: readonly number[]) {
  const least = smallestSize(plan)
  const wanted = {
    columns: least.columns + steps.wider * (plan.wider?.length ?? 0),
    rows: least.rows + (plan.taller?.length ? steps.taller : 0),
  }
  return buildingStamp({ plan, spriteSetId: '', ...(colours && { colours }) }, wanted)
}

/** What a building of a paper looks like, and how many tiles it has. */
export interface InSize {
  readonly drawing: Drawing
  readonly size: string
}

/**
 * The building of `paper` in its smallest size and in the next one, once wider and once taller, with its
 * windows, and the smallest one in the last colour of each part where there are others. `more` are the tiles its plan has beside those of the paper.
 */
export function sizesOf(paper: Drawing, plan: BuildingPlan, more: readonly Drawing[] = []) {
  const size = tileOf(paper, plan)
  const [{ columns, rows }, all] = [smallestSize(plan), inOneLegend([paper, ...more])]
  const own = Array.from({ length: columns * rows }, (_, at) =>
    cutOut(all[0], { column: (at % columns) * size.width, row: Math.floor(at / columns) * size.height, ...size }),
  )
  const tiles = [...own, ...all.slice(1)]
  const inSize = (steps: Steps, colours?: readonly number[]): InSize => {
    const stamp = stampIn(plan, steps, colours)
    const pixelAt = (x: number, y: number) => {
      const cell = Math.floor(y / size.height) * stamp.columns + Math.floor(x / size.width)
      const letters = stamp.piece.layers.flatMap(({ cells }) =>
        cells[cell].map(({ spriteId }) => tiles[spriteId].rows[y % size.height][x % size.width]),
      )
      return letters.findLast((letter) => letter !== CLEAR) ?? CLEAR
    }
    const drawn = Array.from({ length: stamp.rows * size.height }, (_row, y) =>
      Array.from({ length: stamp.columns * size.width }, (_, x) => pixelAt(x, y)).join(''),
    )
    return { drawing: { rows: drawn, colours: all[0].colours }, size: `${stamp.columns}x${stamp.rows}` }
  }
  return {
    least: inSize({ wider: 0, taller: 0 }),
    next: inSize({ wider: 1, taller: 1 }),
    ...(plan.colours?.length && {
      recoloured: inSize(
        { wider: 0, taller: 0 },
        plan.colours.map(({ tiles: looks }) => looks.length - 1),
      ),
    }),
  }
}

function tileOf(paper: Drawing, plan: BuildingPlan) {
  const [{ width, height }, { columns, rows }] = [sizeOf(paper), smallestSize(plan)]
  return { width: width / columns, height: height / rows }
}

/**
 * Where tiles come side by side that are not so on the paper, and do not fit: a pixel jumps
 * where neither of the two is beside what the paper has there, nor beside its own colour.
 */
export function edgeWords(paper: Drawing, plan: BuildingPlan): string[] {
  const { across, down } = shownIn(plan, { wider: 1, taller: plan.taller?.length ?? 0 })
  const [tile, { width, height }] = [tileOf(paper, plan), sizeOf(paper)]
  const columnOfPixels = (x: number) => paper.rows.map((row) => row[x]).join('')
  const lying = Array.from({ length: width }, (_, x) => columnOfPixels(x))
  return [
    ...jumpsIn(paper.rows, newNeighbours(across), tile.width).map(({ pair: [a, b], at }) =>
      jumpWords(`column ${b} beside column ${a}`, at, height, 'row'),
    ),
    ...jumpsIn(lying, newNeighbours(down), tile.height).map(({ pair: [a, b], at }) =>
      jumpWords(`row ${b} below row ${a}`, at, width, 'column'),
    ),
  ]
}

type Pair = readonly [before: number, after: number]

function newNeighbours(shown: readonly number[]): Pair[] {
  const pairs = shown.slice(1).map((after, i): Pair => [shown[i], after])
  return [...new Map(pairs.map((pair) => [pair.join(), pair])).values()].filter(([a, b]) => b !== a + 1)
}

/** In which of the `lines` of pixels the end of one tile and the beginning of the next do not go together. */
function jumpsIn(lines: readonly string[], pairs: readonly Pair[], long: number) {
  return pairs.flatMap((pair) => {
    const at = lines.flatMap((line, i) => {
      const [next, begin] = [(pair[0] + 1) * long, pair[1] * long]
      const isAsDrawn = line[begin] === line[next] || line[begin - 1] === line[next - 1]
      return isAsDrawn || line[begin] === line[next - 1] ? [] : [i]
    })
    return at.length > 0 ? [{ pair, at }] : []
  })
}

const jumpWords = (where: string, at: readonly number[], of: number, line: string) =>
  `${where}: ${at.length} of ${of} pixels at the edge jump, ${line}${at.length > 1 ? 's' : ''} ${rangesOf(at)} of the paper`
