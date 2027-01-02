/** The music and the mood of a map as the leader of a run says them. */

import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/MapData.ts'
import { airOf } from '../types/data/MapAir.ts'
import { takeAir } from './map-air.ts'

const map = (air: object = { music: { soundId: 'rain', volume: 0.5 }, mood: 'evening' }) =>
  ({ id: 'cave', ...air }) as MapData

export default async () => {
  await describe('the music and the mood of a map over a line', async () => {
    await it('are taken over as they are there, also when there are none any more', async () => {
      const [here, there] = [map(), map({ music: { soundId: 'wind' }, mood: 'night' })]
      takeAir(here, JSON.parse(JSON.stringify(airOf(there))))
      expect(here).toStrictEqual(there)
      takeAir(here, airOf(map({})))
      expect(here).toStrictEqual(map({}))
    })

    await it('stay as they are where what is said makes no sense', async () => {
      const broken = [
        ...[null, 7, 'night', [], {}],
        ...['rain', 7, [], {}, { soundId: '' }, { soundId: 7 }, { soundId: 'a', volume: 2 }].map((music) => ({
          music,
        })),
        ...[7, {}, [], '', '../x', 'a b'].map((mood) => ({ mood })),
      ]
      const changed = broken.filter((payload) => {
        const here = map()
        takeAir(here, payload)
        return JSON.stringify(here) !== JSON.stringify(map())
      })
      expect(changed).toStrictEqual([])
    })

    await it('take nothing else along', async () => {
      const here = map()
      takeAir(here, { music: { soundId: 'wind', url: 'https://example.org' }, mood: 'night', name: 'Mine', id: 'x' })
      expect(here).toStrictEqual(map({ music: { soundId: 'wind' }, mood: 'night' }))
    })
  })
}
