import { isGreen } from './colour-kinds.ts'
import type { Drawing } from './drawing.ts'
import { type Dot, patchesOf } from './pixel-map.ts'

/** A stem is no wider. Anything wider would break along a line that one sees. */
export const THIN = 3
/** What is shorter is no blade: a bush has such tips all around. */
const LEAST_BLADE = 3
/** So much of a plant that is all green is its head. */
const GREEN_HEAD = 0.3

/** A head on one thin stem, with leaves on it. */
export interface Flower {
  /** All of it goes as one. */
  readonly head: readonly Dot[]
  readonly stem: readonly Dot[]
  /** From the lowest one up. Those that stand on the ground belong to none of them. */
  readonly leaves: readonly Leaf[]
  /** What stays on the ground. */
  readonly foot: readonly Dot[]
  /** The rows of the stem. */
  readonly top: number
  readonly ground: number
}

export interface Leaf {
  readonly dots: readonly Dot[]
  /** Where it is fixed to the stem. */
  readonly row: number
}

/** Something thin that is fixed at one end: a blade of grass, a reed with its brown head, a vine. */
export interface Blade {
  readonly dots: readonly Dot[]
  /** Where it ends in the air. */
  readonly tip: number
  /** 1 for what stands, -1 for what hangs. */
  readonly down: 1 | -1
  /** So many rows from the tip on are one piece. */
  readonly head: number
  readonly length: number
}

const keyOf = (x: number, y: number) => `${x},${y}`
const rowsOf = (dots: readonly Dot[]) => Map.groupBy(dots, ({ y }) => y)

/** What lies side by side in a row, from left to right. */
function runsOf(row: readonly Dot[] = []): Dot[][] {
  const runs: Dot[][] = []
  for (const dot of row.toSorted((a, b) => a.x - b.x)) {
    const last = runs.at(-1)
    if (last?.at(-1)?.x === dot.x - 1) last.push(dot)
    else runs.push([dot])
  }
  return runs
}

const touches = (one: readonly Dot[], other: readonly Dot[]) =>
  one.some(({ x }) => other.some((dot) => Math.abs(dot.x - x) <= 1))

/** The flower `dots` are, which stand on the row `ground`. `null` where a head has no thin stem below it. */
export function flowerOf(dots: readonly Dot[], ground: number, { colours }: Drawing): Flower | null {
  const highest = Math.min(...dots.map(({ y }) => y))
  const petals = dots.filter(({ letter }) => !isGreen(colours[letter]))
  // A green head says by nothing but its size where it ends.
  const end =
    petals.length > 0 ? Math.max(...petals.map(({ y }) => y)) : highest + Math.round((ground - highest) * GREEN_HEAD)
  const first = stemBelow(dots, Math.max(highest, end) + 1, ground)
  if (!first) return null
  const top = first[0].y
  const head = dots.filter(({ y }) => y < top)
  if (!isHeldInMiddle(head, first)) return null
  const stem = stemFrom(first, dots, ground)
  const beside = patchesOf(dots.filter((dot) => dot.y >= top && !stem.includes(dot)))
  const isLow = (patch: readonly Dot[]) => patch.some(({ y }) => y >= ground)
  const leaves = beside
    .filter((patch) => !isLow(patch))
    .map((patch) => ({ dots: patch, row: heldAt(patch, stem) }))
    .sort((a, b) => b.row - a.row)
  return { head, stem, leaves, foot: beside.filter(isLow).flat(), top, ground }
}

/** The highest row from `from` on that is a stem: alone in its row, or between leaves and below something wider. */
function stemBelow(dots: readonly Dot[], from: number, ground: number): Dot[] | undefined {
  const rows = rowsOf(dots)
  const middle = dots.reduce((sum, { x }) => sum + x, 0) / dots.length
  const inMiddle = (y: number) => runsOf(rows.get(y)).find((run) => run.some(({ x }) => Math.abs(x - middle) <= 1))
  const stemAt = (y: number) => {
    const runs = runsOf(rows.get(y))
    if (runs.length === 1) return runs[0]
    return (inMiddle(y - 1)?.length ?? 0) > THIN ? inMiddle(y) : undefined
  }
  return Array.from({ length: Math.max(0, ground - from) }, (_, at) => stemAt(from + at)).find(
    (run) => run && run.length <= THIN,
  )
}

/** From its first row down to the ground, without the leaves that touch it. */
function stemFrom(first: readonly Dot[], dots: readonly Dot[], ground: number): Dot[] {
  const rows = rowsOf(dots)
  const stem = [...first]
  let above = first
  for (let y = first[0].y + 1; y <= ground; y++) {
    const run = runsOf(rows.get(y)).find((one) => touches(one, above))
    if (!run) break
    const straight = run.filter(({ x }) => above.some((dot) => dot.x === x))
    above = run.length <= first.length + 1 || straight.length === 0 ? run.slice(0, first.length + 1) : straight
    stem.push(...above)
  }
  return stem
}

const middleOf = (dots: readonly Dot[]) => {
  const xs = dots.map(({ x }) => x)
  return (Math.min(...xs) + Math.max(...xs)) / 2
}

/** A frame has something wide on something thin as well, but at its corner. */
function isHeldInMiddle(head: readonly Dot[], stem: readonly Dot[]): boolean {
  const width = new Set(head.map(({ x }) => x)).size
  return Math.abs(middleOf(head) - middleOf(stem)) <= Math.max(1, width / 4)
}

/** The row in the middle of where a leaf touches its stem. */
function heldAt(leaf: readonly Dot[], stem: readonly Dot[]): number {
  const near = leaf.filter(({ x, y }) => stem.some((dot) => Math.abs(dot.x - x) <= 1 && Math.abs(dot.y - y) <= 1))
  const ys = near.map(({ y }) => y).sort((a, b) => a - b)
  return ys[Math.floor(ys.length / 2)] ?? leaf[0].y
}

/**
 * The blades of a tuft or of reeds, from the left to the right. Each goes down from its tip to where it grows
 * together with others or gets wider. A head that is not green, as that of a reed, goes with the blade below it.
 */
export function bladesOf(dots: readonly Dot[], { colours }: Drawing, down: 1 | -1 = 1): Blade[] {
  const isPetal = ({ letter }: Dot) => !isGreen(colours[letter])
  const heads = down === 1 ? patchesOf(dots.filter(isPetal)) : []
  const strands = strandsOf(heads.length > 0 ? dots.filter((dot) => !isPetal(dot)) : dots, down)
  const taken = new Set<Dot[]>()
  const withHeads = heads.flatMap((head) => {
    const low = Math.max(...head.map(({ y }) => y))
    const bottom = head.filter(({ y }) => y === low)
    const stalk = strands.find((one) => one[0].y === low + 1 && touches([one[0]], bottom))
    if (!stalk) return []
    taken.add(stalk)
    return [bladeOf([...head, ...stalk], 1, low - Math.min(...head.map(({ y }) => y)) + 1)]
  })
  const plain = strands.filter((one) => !taken.has(one)).map((one) => bladeOf(one, down, 1))
  return [...withHeads, ...plain.filter(({ length }) => length >= LEAST_BLADE)].sort(
    (a, b) => Math.min(...a.dots.map(({ x }) => x)) - Math.min(...b.dots.map(({ x }) => x)),
  )
}

function bladeOf(dots: readonly Dot[], down: 1 | -1, head: number): Blade {
  const ys = dots.map(({ y }) => y)
  const [least, most] = [Math.min(...ys), Math.max(...ys)]
  return { dots, tip: down === 1 ? least : most, down, head, length: most - least + 1 }
}

/** Each way from a tip down, as long as it is thin and touches no other one. */
function strandsOf(dots: readonly Dot[], down: 1 | -1): Dot[][] {
  const rows = rowsOf(dots)
  const order = [...rows.keys()].sort((a, b) => (a - b) * down)
  const strands: Dot[][] = []
  let open: { strand: Dot[]; last: Dot[] }[] = []
  for (const y of order) {
    const runs = runsOf(rows.get(y))
    const next: typeof open = []
    for (const run of runs) {
      const above = open.filter(({ last }) => last[0].y === y - down && touches(run, last))
      const isAlone = above.every(({ last }) => runs.filter((one) => touches(one, last)).length === 1)
      if (run.length > THIN || above.length > 1 || !isAlone) continue
      const isFixed = above.length === 0 && dots.some((dot) => dot.y === y - down && touches([dot], run))
      if (isFixed) continue
      const one = above[0] ?? { strand: [], last: run }
      if (above.length === 0) strands.push(one.strand)
      one.strand.push(...run)
      next.push({ strand: one.strand, last: run })
    }
    open = next
  }
  return strands
}

/** Where two lie beside each other, corner to corner too. */
export const isNear = (one: { x: number; y: number }, other: { x: number; y: number }) =>
  Math.abs(one.x - other.x) <= 1 && Math.abs(one.y - other.y) <= 1

/** Each two that touch in `dots`, side by side or one below the other. */
export function pairsOf(dots: readonly Dot[]): [Dot, Dot][] {
  const at = new Map(dots.map((dot) => [keyOf(dot.x, dot.y), dot]))
  return dots.flatMap((dot) =>
    [at.get(keyOf(dot.x + 1, dot.y)), at.get(keyOf(dot.x, dot.y + 1))].flatMap((next): [Dot, Dot][] =>
      next ? [[dot, next]] : [],
    ),
  )
}
