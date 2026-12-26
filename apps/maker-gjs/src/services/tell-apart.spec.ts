import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData } from '@pixelrpg/engine'

import { marksOf } from './tell-apart.ts'

const door = (targetMapId: string) => ({ components: [{ type: 'teleport', targetMapId }] })
const thing = (id: string, name: string, more = {}) => ({ id, name, components: [], ...more }) as EntityDefinition
const map = (id: string, name: string, placed: [defId: string, overrides?: object][]) =>
  ({
    id,
    name,
    objectPlacements: placed.map(([defId, overrides], i) => ({ id: `${id}${i}`, defId, overrides })),
  }) as unknown as MapData

export default async () => {
  await describe('telling the things of a long list apart', async () => {
    const maps = [
      map('m1', 'Village', [['mum1'], ['mum1'], ['tree'], ['door'], ['door', door('m3')]]),
      map('m2', 'Forest', [['mum1'], ['mum2']]),
      map('m3', 'Cave', []),
    ]

    await it('says for things of one name where they stand, and nothing for the others', async () => {
      const things = [thing('mum1', 'Mum'), thing('mum2', 'mum '), thing('mum3', 'Mum'), thing('tree', 'Tree')]
      expect([...marksOf(things, maps)]).toStrictEqual([
        ['mum1', { leadsTo: [], standsOn: ['Village', 'Forest'] }],
        ['mum2', { leadsTo: [], standsOn: ['Forest'] }],
        ['mum3', { leadsTo: [], standsOn: [] }],
      ])
    })

    await it('says where a door leads, on its maps or by itself', async () => {
      const things = [
        thing('door', 'Door', door('m2')),
        thing('gate', 'Gate', door('m3')),
        thing('odd', 'Odd', door('x')),
      ]
      expect([...marksOf(things, maps)]).toStrictEqual([
        ['door', { leadsTo: ['Forest', 'Cave'] }],
        ['gate', { leadsTo: ['Cave'] }],
      ])
    })
  })
}
