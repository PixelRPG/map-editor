import { describe, expect, it } from '@gjsify/unit'

import { type ArrivalPlace, withArrivals } from '../format/arrivals.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { waysWith } from './move-house.ts'

const teleport = (targetMapId: string, targetTileX: number, targetTileY: number) => ({
  type: 'teleport',
  targetMapId,
  targetTileX,
  targetTileY,
})
const door = (id: string, [tileX, tileY]: readonly [number, number], to: string): ObjectPlacement => ({
  id,
  layerId: 'things',
  tileX,
  tileY,
  inline: { id, name: id, components: [teleport(to, 3, 5)] },
})

/** A house of 5x4 with one row above the hero, from 2,2 to 10,6 on the same map. */
const ways = waysWith(
  {
    mapId: 'village',
    from: { area: { x: 2, y: 2, columns: 5, rows: 4 }, above: 1 },
    to: { mapId: 'village', x: 10, y: 6 },
    things: [door('front', [4, 5], 'room')],
  },
  [],
)
const ledTo = (to: readonly [number, number], onMaps: readonly string[], mapId = 'village') => {
  const way = ways(onMaps)({ mapId, tileX: to[0], tileY: to[1] })
  return way && `${way.mapId} ${way.tileX},${way.tileY}`
}

export default async () => {
  await describe('the ways into a house that is moved', async () => {
    await it('go along from behind its door, and into the house from everywhere', async () => {
      expect(ledTo([4, 6], ['room'])).toBe('village 12,10')
      expect(ledTo([4, 4], ['forest'])).toBe('village 12,8')
      expect(ledTo([4, 4], [])).toBe('village 12,8')
    })

    await it('stay where somebody else comes out before it, behind its ridge or on another map', async () => {
      expect(ledTo([4, 6], ['forest'])).toBe(null)
      expect(ledTo([5, 6], ['room'])).toBe(null)
      expect(ledTo([4, 2], ['room'])).toBe(null)
      expect(ledTo([4, 6], ['room'], 'forest')).toBe(null)
    })
  })

  await describe('arrivals that are led elsewhere', async () => {
    const east = ({ mapId, tileX, tileY }: ArrivalPlace) =>
      mapId === 'village' ? { mapId, tileX: tileX + 1, tileY } : null

    await it('are found in steps inside steps, and all else stays as it is', async () => {
      const inChoice = { type: 'choice', options: [{ text: 'Go', actions: [teleport('village', 1, 2)] }] }
      const thing = { id: 'a', components: [{ type: 'actions', actions: [inChoice, teleport('room', 1, 2)] }] }
      const moved = JSON.stringify(withArrivals(thing, east))
      expect(moved).toBe(JSON.stringify(thing).replace('"targetTileX":1', '"targetTileX":2'))
    })

    await it('leave what has none the very same', async () => {
      const thing = { id: 'a', components: [teleport('room', 1, 2)], tags: ['x'], at: null }
      expect(withArrivals(thing, east) === thing).toBe(true)
    })
  })
}
