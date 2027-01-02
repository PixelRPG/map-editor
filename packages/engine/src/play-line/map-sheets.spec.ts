/** The sheets of a map as the leader of a run says them. */

import { describe, expect, it } from '@gjsify/unit'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetReference } from '../types/reference/SpriteSetReference.ts'
import { sheetsOf, takeMapSheets } from './map-sheets.ts'

const ref = (id: string, firstGid: number): SpriteSetReference => ({
  id,
  firstGid,
  type: 'spriteset',
  path: `../spritesets/${id}.json`,
})
const GRASS = ref('grass', 1)

function map(...spriteSets: SpriteSetReference[]) {
  const followed = { times: 0 }
  const mapData = { id: 'cave', spriteSets }
  return { map: { mapData, followSheets: () => void followed.times++ } as unknown as MapResource, mapData, followed }
}

export default async () => {
  await describe('the sheets of a map over a line', async () => {
    await it('are the ones of the leader, and the map follows', async () => {
      const [here, there] = [map(GRASS), map(ref('wood', 65536), ref('sea', 131072))]
      takeMapSheets(here.map, JSON.parse(JSON.stringify(sheetsOf(there.map.mapData))))
      expect(here.mapData).toStrictEqual(there.mapData)
      expect(here.followed.times).toBe(1)
      takeMapSheets(here.map, sheetsOf({ ...there.map.mapData, spriteSets: undefined }))
      expect(here.mapData.spriteSets).toStrictEqual([])
    })

    await it('stay as they are where what is said is no list', async () => {
      const here = map(GRASS)
      for (const payload of [null, 7, [], {}, { spriteSets: 'all' }, { spriteSets: { length: 1 } }])
        takeMapSheets(here.map, payload)
      expect([here.mapData.spriteSets, here.followed.times]).toStrictEqual([[GRASS], 0])
    })

    await it('are without those that could not be used', async () => {
      const here = map(GRASS)
      const bad = [
        ...[null, 7, {}, { ...GRASS, id: '' }, { ...GRASS, id: '../x' }, { ...GRASS, id: 7 }],
        ...[
          { ...GRASS, firstGid: 'one' },
          { ...GRASS, path: '/etc/passwd' },
          { ...GRASS, path: '../../x.json' },
        ],
      ]
      takeMapSheets(here.map, { spriteSets: [...bad, ref('wood', 65536)] })
      expect(here.mapData.spriteSets).toStrictEqual([ref('wood', 65536)])
    })
  })
}
