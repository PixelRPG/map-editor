import { describe, expect, it } from '@gjsify/unit'

import type { MapData } from '../types'
import { MapFormat } from './MapFormat'

function makeMap(overrides: Partial<MapData> = {}): MapData {
  return {
    id: 'm',
    name: 'M',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 4,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true, sprites: [] }],
    spriteSets: [{ id: 's', path: '../spritesets/s.json', type: 'spriteset', firstGid: 1 }],
    ...overrides,
  }
}

export default async () => {
  await describe('MapFormat music', async () => {
    await it('accepts a map with no music, a sound id, and a sound id with volume', async () => {
      MapFormat.validate(makeMap())
      MapFormat.validate(makeMap({ music: { soundId: 'forest-ambience' } }))
      MapFormat.validate(makeMap({ music: { soundId: 'forest-ambience', volume: 0.6 } }))
    })

    await it('rejects an empty sound id, a volume outside 0..1, and a non-object', async () => {
      expect(() => MapFormat.validate(makeMap({ music: { soundId: '' } }))).toThrow()
      expect(() => MapFormat.validate(makeMap({ music: { soundId: 'a', volume: 1.5 } }))).toThrow()
      expect(() => MapFormat.validate(makeMap({ music: { soundId: 'a', volume: -1 } }))).toThrow()
      expect(() => MapFormat.validate(makeMap({ music: 'a' as unknown as MapData['music'] }))).toThrow()
    })
  })

  await describe('MapFormat floor', async () => {
    await it('accepts a map with a floor, also one whose layer is gone, and refuses half a floor', async () => {
      const floor = { layerId: 'gone', spriteSetId: 's', spriteId: 5 }
      MapFormat.validate(makeMap({ floor }))
      expect(() => MapFormat.validate(makeMap({ floor: { ...floor, spriteId: -1 } }))).toThrow()
      expect(() => MapFormat.validate(makeMap({ floor: { ...floor, layerId: '' } }))).toThrow()
      expect(() => MapFormat.validate(makeMap({ floor: 5 as unknown as MapData['floor'] }))).toThrow()
    })
  })
}
