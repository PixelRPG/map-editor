import { describe, expect, it } from '@gjsify/unit'

import type { SpriteSetData } from '../types/data/index.ts'
import { freePictureIds, grownSheet, withoutUnusedPictures } from './grown-sheet.ts'

const sheet = (columns: number, count: number, more: Partial<SpriteSetData> = {}) =>
  ({
    version: '1',
    id: 'hero',
    name: 'Hero',
    spriteWidth: 20,
    spriteHeight: 30,
    columns,
    rows: Math.ceil(count / columns),
    sprites: Array.from({ length: count }, (_, id) => ({ id, col: id % columns, row: Math.floor(id / columns) })),
    ...more,
  }) as SpriteSetData

export default async () => {
  await describe('grown-sheet', async () => {
    await it('puts new pictures behind the last, below each other on a sheet of one column', async () => {
      const one = sheet(1, 1)
      expect(freePictureIds(one, 2)).toStrictEqual([1, 2])
      const grown = grownSheet(one, [1, 2], 20)
      expect([grown.columns, grown.rows, grown.spriteWidth]).toStrictEqual([1, 3, 20])
      expect(grown.sprites).toStrictEqual([0, 1, 2].map((id) => ({ id, col: 0, row: id })))
    })

    await it('leaves every picture its number and place', async () => {
      const before = sheet(4, 6)
      const grown = grownSheet(before, freePictureIds(before, 3), 20)
      expect(grown.sprites.slice(0, 6)).toStrictEqual(before.sprites)
      expect(grown.sprites.slice(6).map(({ id, col, row }) => [id, col, row])).toStrictEqual([
        [6, 2, 1],
        [7, 3, 1],
        [8, 0, 2],
      ])
    })

    await it('leaves a place out where something is drawn that has no number', async () => {
      expect(freePictureIds(sheet(4, 6), 2, null, new Set([6]))).toStrictEqual([7, 8])
      const guest = freePictureIds(sheet(4, 6), 3, 'guest')
      const taken = new Set([guest[0]])
      expect(freePictureIds(sheet(4, 6), 2, 'guest', taken)).toStrictEqual(guest.slice(1))
    })

    await it('gives two people in a session numbers that never meet', async () => {
      for (const count of [1, 2, 5, 8]) {
        const [host, guest] = (['host', 'guest'] as const).map((turn) => freePictureIds(sheet(4, count), 3, turn))
        expect(host.filter((id) => guest.includes(id) || id < count)).toStrictEqual([])
        expect(guest.filter((id) => id < count)).toStrictEqual([])
      }
    })

    await it('gives several guests numbers of their own, and none of the host', async () => {
      for (const count of [1, 2, 5, 8]) {
        const all = (['host', 0, 1, 2, 3] as const).flatMap((turn) => freePictureIds(sheet(4, count), 5, turn))
        expect(new Set(all).size).toBe(25)
        expect(Math.min(...all) >= count).toBe(true)
      }
    })

    await it('widens a cell by an even number of pixels, and never narrows it', async () => {
      expect([25, 26, 12].map((width) => grownSheet(sheet(1, 1), [1], width).spriteWidth)).toStrictEqual([26, 26, 20])
    })

    await it('drops new pictures nobody shows, and only those', async () => {
      const shown = sheet(1, 4, {
        characterAnimations: [{ id: 'walk-left', frames: [{ spriteId: 2, duration: 100 }] }],
      })
      expect(withoutUnusedPictures(shown, [2, 3]).sprites.map(({ id }) => id)).toStrictEqual([0, 1, 2])
    })

    await it('keeps the steps of a picture that moves, until that one goes too', async () => {
      const still = sheet(1, 4)
      const moves = { frames: [0, 2, 3].map((spriteId) => ({ spriteId, duration: 250 })) }
      const moving = { ...still, sprites: still.sprites.map((one) => (one.id === 0 ? { ...one, moves } : one)) }
      const left = (ids: number[]) => withoutUnusedPictures(moving, ids).sprites.map(({ id }) => id)
      expect([left([1, 2, 3]), left([0, 2, 3])]).toStrictEqual([[0, 2, 3], [1]])
    })
  })
}
