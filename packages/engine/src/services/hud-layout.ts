import type { HudAnchor, HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import type { Extent } from '../utils/play-camera.ts'
import { overlaps, placeUi, type UiOffset, type UiRect } from './ui-anchor.ts'

/** Distance to the edge of the safe area and between two slots, in UI pixels. */
const MARGIN = 8
const GAP = 2
/** One row of pips, and the narrowest row worth squeezing in beside something. */
const PIP_ROW = 16
const PIP_ROOM = 80

/** Where HUD slots may go, in UI pixels. */
export interface HudGround {
  readonly safe: UiRect
  /** What keeps its place: a slot moves along its stack past it. */
  readonly fixed?: readonly UiRect[]
  /** The on-screen buttons: a slot moves off them by the shortest way. */
  readonly buttons?: readonly UiRect[]
  /** By slot id, what on the map it speaks of: only that slot moves off it. */
  readonly figures?: ReadonlyMap<string, readonly UiRect[]>
  /** By slot id, the one of its `figures` a slot that is `near` stands beside. */
  readonly beside?: ReadonlyMap<string, UiRect>
  /** The hero, whom a line of news does not cover when it comes up. */
  readonly hero?: readonly UiRect[]
  /** By slot id, where a line of news that is being read is. */
  readonly kept?: ReadonlyMap<string, UiRect>
}

/** How wide a slot may be drawn. */
export function hudSlotRoom({ kind, anchor }: HudSlotSpec, ground: HudGround): number {
  if (kind !== 'pips') return ground.safe.width - 2 * MARGIN
  return pipRoom(anchor, ground.safe, takenAtFirst(ground))
}

/**
 * Where each slot goes, `slots` in drawing order: those at one anchor stack away
 * from the edge, and none covers another. A slot without a size is not drawn
 * and takes no place. `blocks` is the ground each stack stands on. Pure.
 */
export function placeHudSlots(
  slots: readonly HudSlotSpec[],
  sizeOf: (id: string) => Extent | undefined,
  ground: HudGround,
): { places: Map<string, UiRect>; blocks: UiRect[] } {
  const { safe, fixed = [] } = ground
  const { kept = new Map<string, UiRect>(), hero = [] } = ground
  const read = slots.flatMap(({ id }) => (sizeOf(id) ? (kept.get(id) ?? []) : []))
  const taken = [...takenAtFirst(ground), ...read.map(withGap)]
  const places = new Map<string, UiRect>()
  const depth = new Map<HudAnchor, number>()
  // A stack counts as one block, so nothing squeezes in beside its shorter slots.
  const stacks = new Map<HudAnchor, UiRect>()
  const blocks: UiRect[] = []
  const figureOf = ({ id, near }: HudSlotSpec) => (near ? ground.beside?.get(id) : undefined)
  // What comes and goes with the map moves nothing at the edge, so it looks for its place last.
  const inOrder = [...slots.filter((slot) => !figureOf(slot)), ...slots.filter(figureOf)]
  const stacked = (anchor: HudAnchor, size: Extent, off: readonly UiRect[]) => {
    const x = anchor === 'top' || anchor === 'bottom' ? 0 : MARGIN
    const y = clearOf(fixed, anchor, size, { x, y: depth.get(anchor) ?? MARGIN }, safe)
    return { y, at: placeUi(anchor, size, { x, y }, safe, [...taken, ...off]) }
  }
  for (const slot of inOrder) {
    const { id } = slot
    let { anchor } = slot
    const size = sizeOf(id)
    if (!size) continue
    const reading = kept.get(id)
    if (reading) {
      places.set(id, reading)
      blocks.push(reading)
      continue
    }
    const figure = figureOf(slot)
    const spot = figure && besideOf(figure, size, safe, [...taken, ...(ground.figures?.get(id) ?? [])])
    if (spot) {
      places.set(id, spot)
      taken.push(spot)
      continue
    }
    let { y, at } = stacked(anchor, size, ground.figures?.get(id) ?? [])
    if (slot.kind === 'line' && slot.news && hero.some((rect) => overlaps(rect, at))) {
      const other = stacked('bottom', size, hero)
      if (![...taken, ...hero].some((rect) => overlaps(rect, other.at))) {
        anchor = 'bottom'
        ;({ y, at } = other)
      }
    }
    places.set(id, at)
    taken.push(at)
    stacks.set(anchor, around(stacks.get(anchor) ?? at, at))
    depth.set(anchor, y + size.height + GAP)
  }
  return { places, blocks: [...stacks.values(), ...blocks] }
}

/** Over `figure`, else under it, else to its right or left; `null` where none of them is free. */
function besideOf(figure: UiRect, { width, height }: Extent, safe: UiRect, taken: readonly UiRect[]): UiRect | null {
  const middleX = Math.round(figure.x + (figure.width - width) / 2)
  const middleY = Math.round(figure.y + (figure.height - height) / 2)
  // At the edge of the screen it moves along the thing rather than away from it.
  const x = Math.min(Math.max(middleX, safe.x), safe.x + safe.width - width)
  const spots = [
    { x, y: figure.y - height },
    { x, y: figure.y + figure.height },
    { x: figure.x + figure.width, y: middleY },
    { x: figure.x - width, y: middleY },
  ].map((at) => ({ ...at, width, height }))
  const isFree = (spot: UiRect) => isInside(spot, safe) && !taken.some((rect) => overlaps(rect, spot))
  return spots.find(isFree) ?? null
}

const isInside = (a: UiRect, b: UiRect): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

const takenAtFirst = ({ fixed = [], buttons = [] }: HudGround): UiRect[] => [...fixed, ...buttons]

const withGap = ({ x, y, width, height }: UiRect): UiRect => ({ x, y: y - GAP, width, height: height + 2 * GAP })

function around(a: UiRect, b: UiRect): UiRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

/**
 * How far from its edge a slot starts, past everything `fixed` in its way. It moves along
 * its stack first: a slot at the top right hangs under a toolbar there, not beside it.
 */
function clearOf(fixed: readonly UiRect[], anchor: HudAnchor, size: Extent, offset: UiOffset, safe: UiRect): number {
  let y = offset.y
  for (const _ of fixed) {
    const at = placeUi(anchor, size, { x: offset.x, y }, safe)
    const hit = fixed.find((rect) => overlaps(rect, at))
    if (!hit) break
    y = anchor.startsWith('top') ? hit.y + hit.height - safe.y : safe.y + safe.height - hit.y
  }
  return y
}

/**
 * How wide a row of pips may be. It keeps to its half of the screen, because the other
 * corner has slots too, and wraps earlier beside something in its way. Where that leaves
 * no row worth having, `placeUi` moves the slot instead.
 */
function pipRoom(anchor: HudAnchor, safe: UiRect, taken: readonly UiRect[]): number {
  const half = Math.floor(safe.width / 2) - MARGIN
  if (anchor === 'top' || anchor === 'bottom') return half
  const y = anchor.startsWith('top') ? safe.y + MARGIN : safe.y + safe.height - MARGIN - PIP_ROW
  const beside = taken
    .filter((rect) => rect.y < y + PIP_ROW && rect.y + rect.height > y)
    .map((rect) =>
      anchor.endsWith('left') ? rect.x - safe.x - MARGIN : safe.x + safe.width - MARGIN - rect.x - rect.width,
    )
    .filter((room) => room >= PIP_ROOM)
  return Math.min(half, ...beside)
}
