import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData } from '@pixelrpg/engine'

import { ownOnMaps } from './own-on-maps.ts'

const anna = {
  id: 'anna',
  name: 'Anna',
  components: [
    { type: 'visual', spriteSetId: 'people', spriteId: 1 },
    { type: 'dialogue', lines: [''] },
    { type: 'trigger', on: 'action-button' },
  ],
} as unknown as EntityDefinition

const map = (name: string, ...overrides: (object[] | null)[]) =>
  ({
    ...{ id: name, name, columns: 9, rows: 9, layers: [] },
    objectPlacements: overrides.map((components, i) => ({
      ...{ id: `${name}-${i}`, layerId: 'l', tileX: i, tileY: 0, defId: 'anna' },
      ...(components ? { overrides: { components } } : {}),
    })),
  }) as unknown as MapData

const of = (...maps: MapData[]) => Object.fromEntries(ownOnMaps(anna, maps))

export default async () => {
  await describe('what a thing has for itself on a map', async () => {
    await it('is what differs from the Library, with the names of the maps', async () => {
      const talks = { type: 'dialogue', lines: ['Hello'] }
      const looks = { type: 'visual', spriteId: 2 }
      expect(of(map('Meadow', [talks], [talks]), map('Wood', null), map('Cave', [talks, looks]))).toStrictEqual({
        dialogue: ['Meadow', 'Cave'],
        visual: ['Cave'],
      })
    })

    await it('counts words that moved to the actions', async () => {
      const actions = [{ id: 'a', type: 'show-text', text: 'Do you like cake?' }]
      expect(
        of(
          map('Meadow', [
            { type: 'dialogue', lines: [''] },
            { type: 'actions', actions },
          ]),
        ),
      ).toStrictEqual({
        dialogue: ['Meadow'],
      })
    })

    await it('is nothing for a thing that is there as it is in the Library', async () => {
      expect(of(map('Meadow', null, [{ type: 'visual', spriteId: 1, spriteSetId: 'people' }], []))).toStrictEqual({})
    })
  })
}
