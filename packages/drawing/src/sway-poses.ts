import { isOutline } from './colour-kinds.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { type Dot, lettersThat, withPixels } from './pixel-map.ts'
import { type Blade, type Flower, isNear, pairsOf } from './plant.ts'
import { type Beat, BLADES, FLOWER, type FlowerPose, GUST, NODDING } from './wind.ts'

interface Offset {
  readonly x: number
  readonly y: number
}

/** How far each pixel of something goes at one beat. */
interface Pose {
  readonly at: (dot: Dot) => Offset
  /** The stem below a head that goes up, which is longer then. */
  readonly more?: readonly Dot[]
}

interface Part {
  readonly dots: readonly Dot[]
  /** Each two of them that touch. */
  readonly pairs: readonly (readonly [Dot, Dot])[]
  /** The letters of its dark edge. */
  readonly edge: ReadonlySet<string>
  /** Whether nothing that touches it from the side may come apart from it, as two blades may. */
  readonly isHeld: boolean
}

/** Something that moves by itself. */
export interface Moving extends Part {
  /** From the one wanted most to the simplest; where none is possible it stands. */
  readonly poses: Readonly<Record<Beat, readonly Pose[]>>
}

const NOWHERE: Offset = { x: 0, y: 0 }
/** A smaller head would only tremble if it went up and down as well. */
const LARGE_HEAD = 8
/** Only so many rows of a very long stem count: the tiles at its foot then stand, and cost nothing. */
const MOST_OF_STEM = 32

const forEachBeat = (posesAt: (beat: Beat) => readonly Pose[]): Moving['poses'] =>
  Object.fromEntries(GUST.map((beat) => [beat, posesAt(beat)])) as unknown as Moving['poses']

/** `null` where its head can go nowhere. */
export function flowerMoves(flower: Flower, drawing: Drawing): Moving | null {
  const { head, stem, leaves } = flower
  // What comes later lies over what comes before: the head over its stem.
  const dots = [...stem, ...leaves.flatMap((leaf) => leaf.dots), ...head]
  const part: Part = { dots, pairs: pairsOf(dots), edge: lettersThat(drawing, isOutline), isHeld: true }
  const inHead = new Set(head)
  const leafOf = new Map(leaves.flatMap((leaf, i) => leaf.dots.map((dot) => [dot, i] as const)))
  const xs = head.map(({ x }) => x)
  const isLarge = Math.max(...xs) - Math.min(...xs) + 1 >= LARGE_HEAD
  const towards = (by: 1 | -1) => (beat: Beat) => simpler(mirrored(FLOWER[beat], by), isLarge).map(poseOf)
  const nodding = (beat: Beat) => simpler(NODDING[beat], true).map(poseOf)
  const canMove = (posesAt: (beat: Beat) => readonly Pose[]) => {
    return posesAt('leans').some((pose) => !isNowhere(pose.at(head[0])) && fits(part, pose, drawing, new Map()))
  }
  /** To the right, or to the left where there is no room, or only down. */
  const posesAt = [towards(1), towards(-1), nodding].find(canMove)
  return posesAt ? { ...part, poses: forEachBeat(posesAt) } : null

  function poseOf(pose: FlowerPose): Pose {
    const length = Math.min(flower.ground - flower.top + 1, MOST_OF_STEM)
    const rowOf = (share: number) => flower.top + Math.round(length * share)
    const [from, to] = [rowOf(pose.stem.from), Math.min(rowOf(pose.stem.to), flower.ground)]
    const aside = (y: number) => (y >= from && y < to ? pose.stem.x : 0)
    const top = stem.filter(({ y }) => y === flower.top)
    const more = pose.head.y < 0 ? top.map((dot) => ({ ...dot, x: dot.x + aside(dot.y), y: dot.y - 1 })) : []
    const at = (dot: Dot): Offset => {
      if (inHead.has(dot)) return pose.head
      const leaf = leafOf.get(dot)
      return leaf === undefined ? { x: aside(dot.y), y: 0 } : { x: aside(leaves[leaf].row), y: pose.leaves[leaf % 2] }
    }
    return { at, more }
  }
}

const mirrored = ({ head, stem, leaves }: FlowerPose, by: 1 | -1): FlowerPose => ({
  head: { ...head, x: head.x * by },
  stem: { ...stem, x: stem.x * by },
  leaves,
})

/** What is possible of a pose where not all of it is: less and less, the head last. */
function simpler(pose: FlowerPose, isLarge: boolean): FlowerPose[] {
  const { stem } = pose
  const isLevel = { ...pose, head: { ...pose.head, y: 0 } }
  const bends = [1, 1 / 3, 1 / 8].flatMap((part) =>
    (isLarge ? [pose, isLevel] : [isLevel]).map(
      (one): FlowerPose => ({ ...one, stem: { ...stem, to: stem.from + (stem.to - stem.from) * part } }),
    ),
  )
  const withoutLeaves = bends.map((one): FlowerPose => ({ ...one, leaves: [0, 0] }))
  const onlyLeaves: FlowerPose = { ...pose, head: NOWHERE, stem: { ...stem, x: 0 } }
  return [...bends, ...withoutLeaves, onlyLeaves]
}

/** Those with a head are seen most, so they take turns among themselves. */
export function bladesMove(blades: readonly Blade[], drawing: Drawing): Moving[] {
  const edge = lettersThat(drawing, isOutline)
  const hasHead = ({ head }: Blade) => head > 1
  return blades.map((blade, at) =>
    bladeMoves(blade, edge, blades.slice(0, at).filter((other) => hasHead(other) === hasHead(blade)).length),
  )
}

function bladeMoves(blade: Blade, edge: ReadonlySet<string>, index: number): Moving {
  const { dots, tip, down, head, length } = blade
  return {
    dots,
    pairs: pairsOf(dots),
    edge,
    poses: forEachBeat((beat) => {
      const { x, share } = BLADES[index % BLADES.length][beat]
      if (x === 0) return []
      // Its last row is where it is fixed.
      const most = (of: number) => Math.min(Math.max(head, Math.round(length * of)), Math.max(head, length - 1))
      return [...new Set([most(share), most(share / 2)])].map((rows) => ({
        at: ({ y }) => ((y - tip) * down < rows ? { x, y: 0 } : NOWHERE),
      }))
    }),
    isHeld: false,
  }
}

/** A number, as it is asked for thousands of times. No picture is so wide. */
const keyOf = ({ x, y }: Offset) => (y + 1) * 4096 + x + 1
const isNowhere = ({ x, y }: Offset) => x === 0 && y === 0
const isMirror = (pose: Pose | undefined, { dots }: Moving) => !!pose && dots.some((dot) => pose.at(dot).x < 0)

/** The picture at one beat. Where two stand close, the one in front goes first, and the other into its place. */
export function placed(drawing: Drawing, drawn: readonly Dot[], all: readonly Moving[], beat: Beat): Drawing {
  const now = new Map(drawn.map((dot) => [keyOf(dot), dot]))
  const inOrder = [
    ...all.filter((one) => !isMirror(one.poses[beat][0], one)).toReversed(),
    ...all.filter((one) => isMirror(one.poses[beat][0], one)),
  ]
  const there: Dot[] = []
  const gone: Dot[] = []
  for (const moving of inOrder) {
    for (const dot of moving.dots) now.delete(keyOf(dot))
    const pose = moving.poses[beat].find((one) => fits(moving, one, drawing, now))
    const dots = pose ? goneTo(moving.dots, pose) : moving.dots
    for (const dot of dots) now.set(keyOf(dot), dot)
    if (!pose) continue
    gone.push(...moving.dots.map((dot) => ({ ...dot, letter: CLEAR })))
    there.push(...dots)
  }
  return withPixels(drawing, [...gone, ...there])
}

/** Where its pixels are then. What moves lies over what stays, as a head does over its stem. */
function goneTo(dots: readonly Dot[], { at, more = [] }: Pose): Dot[] {
  const isMoved = (dot: Dot) => !isNowhere(at(dot))
  const order = [...more, ...dots.filter((dot) => !isMoved(dot)), ...dots.filter(isMoved)]
  return order.map((dot) => (more.includes(dot) ? dot : { ...dot, x: dot.x + at(dot).x, y: dot.y + at(dot).y }))
}

/**
 * Whether it is still the same thing in that pose: all of it in the picture, over nothing else, each pixel beside
 * those it touched before, and nothing of its dark edge covered.
 */
function fits(
  { dots, pairs, edge, isHeld }: Part,
  pose: Pose,
  drawing: Drawing,
  others: ReadonlyMap<number, Dot>,
): boolean {
  const { width, height } = sizeOf(drawing)
  const isInside = ({ x, y }: Offset) => x >= 0 && y >= 0 && x < width && y < height
  const isFree = (place: Offset) => isInside(place) && !others.has(keyOf(place))
  const to = (dot: Dot): Offset => ({ x: dot.x + pose.at(dot).x, y: dot.y + pose.at(dot).y })
  const more = pose.more ?? []
  if (!dots.every((dot) => isFree(to(dot))) || !more.every(isFree)) return false
  const grown = new Set(more.map(keyOf))
  const isJoined = (one: Offset, other: Offset) => isNear(one, other) || grown.has(keyOf({ ...other, y: other.y - 1 }))
  if (!pairs.every(([one, other]) => isJoined(to(one), to(other)))) return false
  const isApart = (dot: Dot) => beside(dot, isHeld).some((place) => others.has(keyOf(place)) && !isNear(to(dot), place))
  if (dots.some(isApart)) return false
  const darkOf = (some: Iterable<Dot>) => [...some].filter(({ letter }) => edge.has(letter)).length
  return darkOf(new Map(goneTo(dots, pose).map((dot) => [keyOf(dot), dot])).values()) === darkOf(dots)
}

/** The places that touch a pixel: above and below, and those to the sides of something that is held there. */
const beside = ({ x, y }: Dot, isHeld: boolean): Offset[] => [
  { x, y: y - 1 },
  { x, y: y + 1 },
  ...(isHeld
    ? [
        { x: x - 1, y },
        { x: x + 1, y },
      ]
    : []),
]
