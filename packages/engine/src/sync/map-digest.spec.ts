import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import { mapDigest } from './map-digest.ts'

const sprite = (x: number, y: number, spriteId: number) => ({ x, y, spriteId, spriteSetId: 'terrain' })
const map = (extra: Partial<MapData> = {}): MapData =>
  ({
    id: 'room',
    name: 'Room',
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [sprite(0, 0, 1), sprite(1, 0, 2)] }],
    ...extra,
  }) as MapData

export default async () => {
  await describe('mapDigest', async () => {
    const same = mapDigest(map())

    await it('is the same for the same map, however it was written down', async () => {
      const layers = [
        {
          sprites: [sprite(1, 0, 2), sprite(0, 0, 1)],
          locked: false,
          plane: 'ground',
          name: 'Ground',
          visible: true,
          id: 'ground',
        },
      ] as MapData['layers']
      expect(mapDigest(map({ layers, objectPlacements: [], zones: [] }))).toBe(same)
    })

    await it('leaves out what does not travel as a command', async () => {
      expect(mapDigest(map({ name: 'Other', editorData: { atlasX: 5 } }))).toBe(same)
    })

    await it('differs for a tile, the order of a pile, a thing, a zone and a layer flag', async () => {
      const layer = (sprites: MapData['layers'][number]['sprites'], rest = {}) =>
        map({ layers: [{ id: 'ground', name: 'Ground', visible: true, sprites, ...rest }] })
      const thing = { id: 't', layerId: 'ground', tileX: 1, tileY: 1, defId: 'd' }
      const zone = { id: 'z', name: 'Z', cells: [] } as unknown as NonNullable<MapData['zones']>[number]
      const all = [
        same,
        mapDigest(layer([sprite(0, 0, 1), sprite(1, 0, 3)])),
        mapDigest(layer([sprite(0, 0, 1), sprite(0, 0, 2)])),
        mapDigest(layer([sprite(0, 0, 2), sprite(0, 0, 1)])),
        mapDigest(layer([sprite(0, 0, 1), sprite(1, 0, 2)], { locked: true })),
        mapDigest(map({ objectPlacements: [thing] })),
        mapDigest(map({ objectPlacements: [{ ...thing, tileX: 2 }] })),
        mapDigest(map({ zones: [zone] })),
      ]
      expect(new Set(all).size).toBe(all.length)
    })
  })
}
