import { describe, expect, it } from '@gjsify/unit'

import type { CharacterAnimation } from '../types/data/index.ts'
import { mirrorSide, sidesToMirror } from './mirrored-side.ts'

const DIRECTIONS = ['up', 'down', 'left', 'right']
const frame = (spriteId: number, mirrored = false) => ({ spriteId, duration: 100, ...(mirrored ? { mirrored } : {}) })
const role = (id: string, ...sprites: number[]): CharacterAnimation => ({ id, frames: sprites.map((s) => frame(s)) })
/** What an import makes of one drawing. */
const IMPORTED = ['idle', 'walk'].flatMap((action) => DIRECTIONS.map((direction) => role(`${action}-${direction}`, 0)))
const withRole = (anims: CharacterAnimation[], own: CharacterAnimation) => [
  ...anims.filter(({ id }) => id !== own.id),
  own,
]
const framesOf = (anims: readonly CharacterAnimation[] | null, id: string) => anims?.find((a) => a.id === id)?.frames

export default async () => {
  await describe('mirrorSide', async () => {
    await it('makes standing and walking out of the other side, with its times', async () => {
      const anims = [role('idle-right', 0), { ...role('walk-right', 1, 2), loop: false }, role('walk-up', 7)]
      const made = mirrorSide(anims, 'left')
      expect(framesOf(made, 'idle-left')).toStrictEqual([frame(0, true)])
      expect(made?.find(({ id }) => id === 'walk-left')).toStrictEqual({
        id: 'walk-left',
        loop: false,
        frames: [frame(1, true), frame(2, true)],
      })
      expect(made?.slice(0, 3)).toStrictEqual(anims)
      expect(anims).toHaveLength(3)
    })

    await it('turns a mirrored picture back into the drawn one', async () => {
      const left = [{ id: 'walk-left', frames: [frame(1, true)] }]
      expect(framesOf(mirrorSide(left, 'right'), 'walk-right')).toStrictEqual([frame(1)])
    })

    await it('has nothing to do without the other side, or twice', async () => {
      expect(mirrorSide([role('walk-left', 1)], 'left')).toBeNull()
      expect(mirrorSide([{ id: 'walk-right', frames: [] }], 'left')).toBeNull()
      expect(mirrorSide(mirrorSide(IMPORTED, 'left') ?? [], 'left')).toBeNull()
    })
  })

  await describe('sidesToMirror', async () => {
    await it('offers both ways for one drawing, whichever way it looks', async () => {
      expect(sidesToMirror(IMPORTED)).toStrictEqual(['left', 'right'])
      expect(sidesToMirror(mirrorSide(IMPORTED, 'left') ?? [])).toStrictEqual([])
    })

    await it('offers the side nobody drew', async () => {
      expect(sidesToMirror([role('walk-right', 1, 2)])).toStrictEqual(['left'])
      expect(sidesToMirror(withRole(IMPORTED, role('walk-right', 1, 2)))).toStrictEqual(['left'])
      expect(sidesToMirror(withRole(IMPORTED, role('walk-left', 1, 2)))).toStrictEqual(['right'])
    })

    await it('offers it again when the drawn side has changed', async () => {
      const once = mirrorSide(withRole(IMPORTED, role('walk-right', 1)), 'left') ?? []
      expect(sidesToMirror(once)).toStrictEqual([])
      expect(sidesToMirror(withRole(once, role('walk-right', 1, 2)))).toStrictEqual(['left'])
    })

    await it('leaves two drawn sides alone', async () => {
      expect(sidesToMirror([role('walk-left', 1, 2), role('walk-right', 3, 4)])).toStrictEqual([])
      expect(sidesToMirror([])).toStrictEqual([])
    })
  })
}
