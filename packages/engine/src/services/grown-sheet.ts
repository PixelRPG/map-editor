/**
 * More pictures on a sheet that exists: every picture of a figure is on one
 * sheet, so a second drawing goes behind the first. The numbers and places that
 * are there stay as they are, because animations and things name them.
 */

import type { SpriteSetData } from '../types/data/index.ts'
import { isPictureMovement } from '../utils/picture-movement.ts'

/**
 * Which numbers one of several people takes, so that all can add a picture in
 * the same moment: the host the even ones, a guest the odd ones. Several guests
 * share those by the number of their seat (`ProjectSnapshot.seat`).
 */
export type PictureTurn = 'host' | 'guest' | number | null

/** One more than a table has places for guests: somebody may come back while their old line is still there. */
const SEATS = 4

/**
 * The numbers for `count` more pictures of `sheet`. Alone the next ones, in a session only one's own.
 * `taken`: places nobody gave a number that have something drawn in them all the same.
 */
export function freePictureIds(
  { sprites, columns }: SpriteSetData,
  count: number,
  turn: PictureTurn = null,
  taken: ReadonlySet<number> = new Set(),
): number[] {
  const start = sprites.reduce((next, { id, col, row }) => Math.max(next, id + 1, row * columns + col + 1), 0)
  const isSeated = typeof turn === 'number'
  const step = turn === null ? 1 : isSeated ? 2 * SEATS : 2
  const at = isSeated ? 2 * (turn % SEATS) + 1 : turn === 'guest' ? 1 : 0
  const first = start + ((at - (start % step) + step) % step)
  const ids: number[] = []
  for (let id = first; ids.length < count; id += step) if (!taken.has(id)) ids.push(id)
  return ids
}

/**
 * `sheet` with a place for the pictures `ids`, each at most `width` px wide. A
 * cell gets wider for a figure that spreads its legs, by an even number of
 * px: then the pictures in it stay in the middle, whoever widened it first.
 */
export function grownSheet(sheet: SpriteSetData, ids: readonly number[], width: number): SpriteSetData {
  const more = Math.max(0, width - sheet.spriteWidth)
  const added = ids
    .filter((id) => !sheet.sprites.some((sprite) => sprite.id === id))
    .map((id) => ({ id, col: id % sheet.columns, row: Math.floor(id / sheet.columns) }))
  return withRoom({
    ...sheet,
    spriteWidth: sheet.spriteWidth + more + (more % 2),
    sprites: [...sheet.sprites, ...added],
  })
}

/** `sheet` with as many rows as its pictures need, in the order of their numbers. */
export function withRoom(sheet: SpriteSetData): SpriteSetData {
  const sprites = [...sheet.sprites].sort((a, b) => a.id - b.id)
  return { ...sheet, sprites, rows: sprites.reduce((rows, { row }) => Math.max(rows, row + 1), sheet.rows) }
}

/** `sheet` without those of the pictures `ids` that no animation and no picture that stays needs as a step. Their places stay empty. */
export function withoutUnusedPictures(sheet: SpriteSetData, ids: Iterable<number>): SpriteSetData {
  const going = new Set(ids)
  const moving = sheet.sprites.flatMap(({ id, moves }) => (isPictureMovement(moves) && !going.has(id) ? [moves] : []))
  const shown = new Set(
    [...(sheet.characterAnimations ?? []), ...(sheet.animations ?? []), ...moving].flatMap(({ frames }) =>
      frames.map(({ spriteId }) => spriteId),
    ),
  )
  const gone = new Set([...going].filter((id) => !shown.has(id)))
  return gone.size === 0 ? sheet : { ...sheet, sprites: sheet.sprites.filter(({ id }) => !gone.has(id)) }
}
