import { type Actor, type Graphic, GraphicsGroup } from 'excalibur'
import type { FootPoint } from './actor-tile.ts'
import type { UiRect } from './ui-anchor.ts'

/**
 * The picture of a placed thing itself: it is in a group, into which nobody can look for where something is
 * drawn. In the editor the frame around the thing is in there too, before the picture.
 */
export function insideOf({ graphics: { current } }: Pick<Actor, 'graphics'>): Graphic | null {
  const last = lastOf(current)
  if (!last) return current ?? null
  return 'graphic' in last ? last.graphic : last
}

/** Where that picture is drawn, from where `actor` stands. */
export function areaOf(actor: Pick<Actor, 'graphics'>): UiRect {
  const { current, localBounds } = actor.graphics
  const { left: x, top: y, width, height } = localBounds
  const last = lastOf(current)
  if (!last || !('graphic' in last)) return { x, y, width, height }
  const { graphic, offset } = last
  return { x: x + offset.x, y: y + offset.y, width: graphic.width, height: graphic.height }
}

/**
 * The middle of the picture of a figure, from where it stands: somebody taller than a tile is held by the
 * feet. In water it is the middle of the whole figure, with what is under it.
 */
export function middleInside(actor: Pick<Actor, 'graphics'>): FootPoint {
  const { x, y, width, height } = areaOf(actor)
  const { current, anchor } = actor.graphics
  // The upper edge stays where it is when the lower part is cut off.
  const whole = current instanceof GraphicsGroup || anchor.y === 0 ? height : -y / anchor.y
  return { x: x + width / 2, y: y + whole / 2 }
}

const lastOf = (current: Graphic | null | undefined) =>
  current instanceof GraphicsGroup ? current.members[current.members.length - 1] : undefined

/** The middle of the picture of a thing that stands. */
export function middleOf({ pos, graphics }: Actor): FootPoint {
  const { left, right, top, bottom } = graphics.localBounds
  return { x: pos.x + (left + right) / 2, y: pos.y + (top + bottom) / 2 }
}
