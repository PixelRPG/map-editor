import type { HeadOnScreen } from './head-on-screen.ts'
import type { PixelRows } from './pixel-picture.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/** More are not counted in a fight. */
const MOST_HEARTS = 10

export interface Hearts {
  readonly filled: number
  readonly total: number
}

/**
 * How much an enemy that was hit still has. `null` for one that a single heart
 * keeps up: it is there or it is gone. An enemy with more than ten shows ten
 * that stand for all, and one that is still there has at least one.
 */
export function enemyHearts(hp: number, maxHp: number): Hearts | null {
  if (maxHp <= 1 || hp <= 0) return null
  if (maxHp <= MOST_HEARTS) return { filled: Math.min(hp, maxHp), total: maxHp }
  return { filled: Math.min(MOST_HEARTS, Math.ceil((hp / maxHp) * MOST_HEARTS)), total: MOST_HEARTS }
}

/** Red with a light upper edge, grey for what is gone, and a dark line round it all: one of them is seen on any ground. */
export const BAR_COLOURS = { '#': '#ff5a47', '+': '#ffb9a6', '-': '#4a4460', o: '#1d1a33' } as const
const INNER_HEIGHT = 3
/** A heart is that wide where there is room. */
const WIDEST_HEART = 3
/** Narrower than this in pixels of the bar, one notch runs into the next on a phone. */
const NARROWEST_NOTCH = 2

/**
 * A bar with a notch for each heart, at most `room` pixels wide. Where they would be too narrow, a
 * notch stands for two hearts or more, and still each heart that goes takes a piece of the bar. With
 * less room than that it has no notches.
 */
export function heartsBar({ filled, total }: Hearts, room: number): PixelRows {
  const { heart, each } = notchesFor(total, room - 2) ?? { heart: 0, each: total }
  const inner: string[] = []
  for (let i = 0; i < total && heart > 0; i++) {
    if (i > 0 && i % each === 0) inner.push('o')
    inner.push(...Array<string>(heart).fill(i < filled ? '#' : '-'))
  }
  if (heart === 0) {
    const wide = Math.max(2, room - 2)
    // Neither full after a hit nor empty while it stands.
    const left = filled === total ? wide : Math.max(1, Math.min(wide - 1, Math.round((filled / total) * wide)))
    for (let x = 0; x < wide; x++) inner.push(x < left ? '#' : '-')
  }
  const row = `o${inner.join('')}o`
  const edge = `.${'o'.repeat(inner.length)}.`
  const rows = Array.from({ length: INNER_HEIGHT }, (_, y) => (y === 0 ? row.replaceAll('#', '+') : row))
  return { rows: [edge, ...rows, edge], colours: BAR_COLOURS }
}

/** How wide a heart is, and how many of them one notch stands for; `null` where no notch has the room. */
function notchesFor(total: number, room: number): { heart: number; each: number } | null {
  for (let each = 1; each < total; each++) {
    const lines = Math.ceil(total / each) - 1
    const heart = Math.min(WIDEST_HEART, Math.floor((room - lines) / total))
    if (heart * each >= NARROWEST_NOTCH) return { heart, each }
  }
  return null
}

/** What the bar has to mind, in device pixels. */
export interface BarGround {
  /** What it stays in. */
  readonly safe: UiRect
  /** All others, whole: it lies on nobody where it can. */
  readonly figures: readonly UiRect[]
  /** Their faces, and the bars that have their place already: more important than the rest of a figure. */
  readonly taken: readonly UiRect[]
  /** Between the figure and the bar. */
  readonly gap: number
  /** It was under the feet in the last frame, and stays there as long as it can. */
  readonly wasBelow: boolean
}

export interface BarPlace {
  readonly x: number
  readonly y: number
  readonly isBelow: boolean
}

/**
 * Over the highest thing on the enemy, or under its feet where the picture ends above or somebody
 * is there. `null` for an enemy that is out of the picture.
 */
export function barPlace(
  { x: middle, top, bottom }: HeadOnScreen,
  size: { readonly width: number; readonly height: number },
  { safe, figures, taken, gap, wasBelow }: BarGround,
): BarPlace | null {
  const [right, end] = [safe.x + safe.width, safe.y + safe.height]
  if (middle < safe.x || middle > right || bottom < safe.y || top > end) return null
  const x = Math.round(Math.max(safe.x, Math.min(middle - size.width / 2, right - size.width)))
  const at = (isBelow: boolean): BarPlace => ({ x, y: isBelow ? bottom + gap : top - gap - size.height, isBelow })
  const isInside = ({ y }: BarPlace) => y >= safe.y && y + size.height <= end
  const isClearOf = (others: readonly UiRect[]) => (place: BarPlace) =>
    !others.some((other) => overlaps({ x, y: place.y, ...size }, other))
  const places = [at(wasBelow), at(!wasBelow)].filter(isInside)
  return (
    places.find(isClearOf([...figures, ...taken])) ??
    places.find(isClearOf(taken)) ??
    places.find(({ isBelow }) => !isBelow) ??
    places[0] ??
    null
  )
}
