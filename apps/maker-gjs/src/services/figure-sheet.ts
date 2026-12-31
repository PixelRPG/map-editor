import { emptyPicture, type Picture, STEPS, WAYS, type Way, withLaidOn } from '@pixelrpg/drawing'
import type { CharacterAnimation, SpriteSetData } from '@pixelrpg/engine'

export const STEP_MS = 200

/** All a sheet says of its pictures, without whose it is. */
export type SheetLook = Omit<SpriteSetData, 'version' | 'id' | 'name' | 'image'>

/** The sheet of a walking figure: its twelve pictures in one row, in the order of `WAYS`, and how it walks with them. */
export function figureSheet(
  pictures: readonly Picture[],
  worldHeight?: number,
): { readonly picture: Picture; readonly look: SheetLook } {
  const [{ width, height }] = pictures
  const columns = pictures.length
  const laid = pictures.map((picture, i) => ({ place: { row: 0, column: i * width }, picture }))
  return {
    picture: withLaidOn(emptyPicture({ width: width * columns, height }), laid),
    look: {
      kind: 'character',
      spriteWidth: width,
      spriteHeight: height,
      ...(worldHeight !== undefined && { worldHeight }),
      columns,
      rows: 1,
      sprites: pictures.map((_picture, id) => ({ id, col: id, row: 0 })),
      characterAnimations: WAYS.flatMap((way, i) => rolesOf(way, i * STEPS)),
    },
  }
}

/** One foot, standing, the other foot, standing: as the figures of our games walk. */
function rolesOf(way: Way, first: number): CharacterAnimation[] {
  const frames = (steps: readonly number[]) => steps.map((step) => ({ spriteId: first + step, duration: STEP_MS }))
  return [
    { id: `idle-${way}`, frames: frames([0]) },
    { id: `walk-${way}`, frames: frames([1, 0, 2, 0]) },
  ]
}
