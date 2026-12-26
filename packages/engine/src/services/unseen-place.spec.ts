import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Entity, type Scene } from 'excalibur'
import type { MapData } from '../types/data/MapData.ts'
import { isUnseenPlace } from './unseen-place.ts'

const TILE = 16
const map = (columns: number, rows: number) => ({ columns, rows, tileWidth: TILE, tileHeight: TILE }) as MapData
const at = (tileX: number, tileY: number) => ({ x: (tileX + 0.5) * TILE, y: (tileY + 0.5) * TILE })
const heroOn = (tileX: number, tileY: number) =>
  Object.assign(new Entity(), { pos: at(tileX, tileY) }) as unknown as Actor

/** A screen 10 by 8 tiles large with that tile in its middle. */
const looksAt = (tileX: number, tileY: number) =>
  ({
    camera: at(tileX, tileY),
    engine: { drawWidth: 10 * TILE, drawHeight: 8 * TILE, screen: { resolution: { width: 160, height: 128 } } },
    world: { entityManager: { entities: [] } },
  }) as unknown as Scene

export default async () => {
  await describe('a place nobody looks at', async () => {
    const place = { tileX: 20, tileY: 20 }

    await it('is off the screen, with what reaches over the tile', async () => {
      const isUnseen = (tileX: number, tileY: number) =>
        isUnseenPlace(looksAt(tileX, tileY), map(60, 60), [heroOn(tileX, tileY)], place)
      expect([isUnseen(20, 20), isUnseen(14, 20), isUnseen(20, 15)]).toStrictEqual([false, false, false])
      expect([isUnseen(13, 20), isUnseen(20, 14), isUnseen(28, 20)]).toStrictEqual([true, true, true])
    })

    await it('is some tiles away from everybody where it never leaves the screen', async () => {
      const corner = { tileX: 9, tileY: 7 }
      const isUnseen = (...heroes: [number, number][]) =>
        isUnseenPlace(
          looksAt(5, 4),
          map(10, 8),
          heroes.map(([x, y]) => heroOn(x, y)),
          corner,
        )
      expect([isUnseen([8, 7]), isUnseen([5, 4]), isUnseen([4, 4])]).toStrictEqual([false, false, true])
      expect(isUnseen([4, 4], [9, 6])).toBe(false)
    })
  })
}
