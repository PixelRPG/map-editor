import type { Extent } from '../utils/play-camera.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/**
 * Where the marks over the heads go. Pure, and in device pixels.
 */

/** A hero on the screen, and what can be written over them. */
export interface MarkedHead {
  /** The middle of the figure. */
  readonly x: number
  /** Its highest hair and its lowest sole. */
  readonly top: number
  readonly bottom: number
  readonly face: UiRect
  /** How large each thing is one could read there, what says most first and the number last; none = only the drop. */
  readonly words: readonly Extent[]
  /** The hero of whoever sits at this device: their word gives way last. */
  readonly isMine: boolean
  /** Their mark was under the feet in the last frame. */
  readonly wasBelow: boolean
}

export interface MarkGround {
  /** What a mark stays in. */
  readonly safe: UiRect
  /** What has its place already. */
  readonly taken: readonly UiRect[]
  readonly drop: Extent
  /** The number alone: so much room is kept beside the drop, so that a word that comes moves nothing. */
  readonly number: Extent
  /** Between the head and the drop. */
  readonly gap: number
  /** Nothing is drawn so near to the edges of a word. */
  readonly air: { readonly x: number; readonly y: number }
}

export interface MarkPlace {
  readonly isBelow: boolean
  readonly drop: UiRect
  /** What is read, by its place in {@link MarkedHead.words}. */
  readonly word: { readonly at: UiRect; readonly index: number } | null
}

/** So many gaps more than it takes have to be free over a head before a mark comes back up. */
const BACK_UP = 4

/**
 * The place of each mark, `null` for one that waits: its hero is out of the picture, or
 * something else is there. Words that would lie on each other are numbers then, for
 * all of that group; the drops never move from their heads.
 */
export function placeMarks(heads: readonly MarkedHead[], ground: MarkGround): (MarkPlace | null)[] {
  const drops: ({ isBelow: boolean; at: UiRect } | null)[] = heads.map(() => null)
  for (const i of byWeight(heads)) {
    const isBelow = goesBelow(heads, i, ground)
    const at = dropAt(heads[i], isBelow, ground)
    const others = drops.flatMap((drop) => drop?.at ?? [])
    const isFree =
      isInside(at, ground.safe) && !hits(at, ground.taken) && !hits(at, facesBut(heads, i)) && !hits(at, others)
    if (isFree) drops[i] = { isBelow, at }
  }
  const words = placeWords(heads, drops, ground)
  return drops.map((drop, i) => drop && { isBelow: drop.isBelow, drop: drop.at, word: words[i] })
}

/** Mine first, then whoever stands in front: of two on one spot the first is marked. */
function byWeight(heads: readonly MarkedHead[]): number[] {
  return heads
    .map((_, i) => i)
    .sort((a, b) => Number(heads[b].isMine) - Number(heads[a].isMine) || heads[b].bottom - heads[a].bottom || a - b)
}

/** Under the feet where the picture ends over the head or somebody's face is there, as long as it is better there. */
function goesBelow(heads: readonly MarkedHead[], i: number, { safe, drop, number, gap }: MarkGround): boolean {
  const { x, top, bottom, wasBelow } = heads[i]
  const faces = facesBut(heads, i)
  const width = Math.max(drop.width, number.width)
  const height = gap + drop.height + number.height
  const isFree = (y: number, high: number) => {
    const column = { x: Math.round(x - width / 2), y, width, height: high }
    return y >= safe.y && y + high <= safe.y + safe.height && !hits(column, faces)
  }
  const high = height + (wasBelow ? BACK_UP * gap : 0)
  return !isFree(top - high, high) && isFree(bottom, height)
}

function dropAt({ x, top, bottom }: MarkedHead, isBelow: boolean, { drop, gap }: MarkGround): UiRect {
  return { ...drop, x: Math.round(x - drop.width / 2), y: isBelow ? bottom + gap : top - gap - drop.height }
}

function placeWords(
  heads: readonly MarkedHead[],
  drops: readonly ({ isBelow: boolean; at: UiRect } | null)[],
  { safe, taken, air }: MarkGround,
): MarkPlace['word'][] {
  const last = (i: number) => heads[i].words.length - 1
  const tight = ({ x, y, width, height }: UiRect): UiRect => ({
    x: x + air.x,
    y: y + air.y,
    width: width - 2 * air.x,
    height: height - 2 * air.y,
  })
  const at = (i: number, index: number): UiRect | null => {
    const [drop, size] = [drops[i], heads[i].words[index]]
    if (!drop || !size) return null
    const x = Math.round(heads[i].x - size.width / 2)
    return {
      ...size,
      x: Math.max(safe.x, Math.min(x, safe.x + safe.width - size.width)),
      y: drop.isBelow ? drop.at.y + drop.at.height - air.y : drop.at.y - size.height + air.y,
    }
  }
  const isBlocked = (i: number, rect: UiRect): boolean => {
    const others = drops.flatMap((drop, j) => (drop && j !== i ? drop.at : []))
    return !isInside(rect, safe) || [taken, facesBut(heads, i), others].some((rects) => hits(tight(rect), rects))
  }
  const chosen = heads.map((_, i) => {
    const rect = at(i, 0)
    return rect && isBlocked(i, rect) ? last(i) : 0
  })
  const rects = () => heads.map((_, i) => at(i, chosen[i]))
  const crowds = () => groupsOf(rects().map((rect) => rect && tight(rect)))
  for (const i of crowds().flat()) if (!heads[i].isMine) chosen[i] = last(i)
  for (const i of crowds().flat()) chosen[i] = last(i)

  const places = rects()
  for (const [a, b] of crowds().map((group) => group.toSorted((i, j) => heads[i].x - heads[j].x))) {
    // Two numbers side by side: a little apart, and each still over its own drop.
    const [left, right] = [places[a], places[b]]
    if (!left || !right) continue
    const shared = left.x + left.width - air.x - (right.x + air.x)
    places[a] = { ...left, x: left.x - Math.ceil(shared / 2) }
    places[b] = { ...right, x: right.x + Math.ceil(shared / 2) }
  }
  const words: MarkPlace['word'][] = heads.map(() => null)
  for (const i of byWeight(heads)) {
    const place = places[i]
    if (!place || isBlocked(i, place)) continue
    if (words.some((word) => word && overlaps(tight(word.at), tight(place)))) continue
    words[i] = { at: place, index: chosen[i] }
  }
  return words
}

/** Those that lie on each other, together with whatever lies on those; whoever has the room alone is in none. */
function groupsOf(rects: readonly (UiRect | null)[]): number[][] {
  const groups: number[][] = []
  rects.forEach((rect, i) => {
    if (!rect) return
    const touched = groups.filter((group) => group.some((j) => overlaps(rects[j] as UiRect, rect)))
    for (const group of touched) groups.splice(groups.indexOf(group), 1)
    groups.push([...touched.flat(), i])
  })
  return groups.filter(({ length }) => length > 1)
}

const facesBut = (heads: readonly MarkedHead[], i: number): UiRect[] =>
  heads.flatMap(({ face }, j) => (j === i ? [] : face))

const hits = (rect: UiRect, others: readonly UiRect[]): boolean => others.some((other) => overlaps(rect, other))

const isInside = ({ x, y, width, height }: UiRect, safe: UiRect): boolean =>
  x >= safe.x && y >= safe.y && x + width <= safe.x + safe.width && y + height <= safe.y + safe.height
