import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import { canBeSoFarApart } from './widest-picture.ts'

const mapOf = (columns: number, rows: number) =>
  ({ id: 'm', columns, rows, tileWidth: 16, tileHeight: 16, layers: [] }) as unknown as MapData
const LARGE = mapOf(200, 200)

export default async () => {
  await describe('how far apart two at one screen can be', async () => {
    await it('is a matter of the picture in a game with a fixed one', async () => {
      const small = { zoom: 'fixed', resolution: '240x160' } as const
      expect(canBeSoFarApart(LARGE, small, { width: 15, height: 0 })).toBe(true)
      expect(canBeSoFarApart(LARGE, small, { width: 16, height: 0 })).toBe(false)
      expect(canBeSoFarApart(LARGE, small, { width: 0, height: 11 })).toBe(false)
    })

    await it('is asked of every screen people have in all the others', async () => {
      expect(canBeSoFarApart(LARGE, undefined, { width: 30, height: 0 })).toBe(true)
      expect(canBeSoFarApart(LARGE, undefined, { width: 0, height: 30 })).toBe(true)
      expect(canBeSoFarApart(LARGE, undefined, { width: 100, height: 0 })).toBe(false)
      // A screen can be wide or high, but not both.
      expect(canBeSoFarApart(LARGE, undefined, { width: 40, height: 40 })).toBe(false)
    })

    await it('has no edge on a map that is whole in the picture', async () => {
      expect(canBeSoFarApart(mapOf(20, 12), undefined, { width: 19, height: 11 })).toBe(true)
    })
  })
}
