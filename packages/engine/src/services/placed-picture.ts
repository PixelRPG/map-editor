import { type Actor, type Graphic, GraphicsGroup } from 'excalibur'
import type { FootPoint } from './actor-tile.ts'

/** The picture of a placed thing itself: it is in a group, into which nobody can look for where something is drawn. */
export function insideOf({ graphics: { current } }: Actor): Graphic | null {
  const members = current instanceof GraphicsGroup ? current.members : []
  if (members.length !== 1) return current ?? null
  return 'graphic' in members[0] ? members[0].graphic : members[0]
}

/** The middle of the picture of a thing that stands. */
export function middleOf({ pos, graphics }: Actor): FootPoint {
  const { left, right, top, bottom } = graphics.localBounds
  return { x: pos.x + (left + right) / 2, y: pos.y + (top + bottom) / 2 }
}
