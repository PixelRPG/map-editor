import { describe, expect, it } from '@gjsify/unit'

import type { MapData } from '../types/index.ts'
import { receivedTaken } from './received-taken.ts'

const layer = (id: string, more: object = {}) => ({ id, name: id, visible: true, ...more })
const thing = (id: string, more: object = {}) => ({
  id,
  layerId: 'ground',
  tileX: 1,
  tileY: 1,
  defId: 'chest',
  ...more,
})
const taken = (id: string, more: object = {}) => ({
  layer: layer(id, { sprites: [{ x: 0, y: 0, spriteSetId: 'floor', spriteId: 1 }] }),
  index: 1,
  placements: [thing('lamp', { layerId: id })],
  spot: { below: 'ground', above: null },
  ...more,
})

const MAP = {
  id: 'cave',
  version: '1.0.0',
  tileWidth: 16,
  tileHeight: 16,
  columns: 8,
  rows: 4,
  layers: [layer('ground')],
} as unknown as MapData

export default async () => {
  await describe('receivedTaken', async () => {
    await it('keeps things and layers that can go onto the map again', async () => {
      // The layer of a thing may be gone too, or its cell cut off.
      const things = [thing('chest'), thing('sign', { layerId: 'gone' }), thing('lamp', { tileX: 9 })]
      const sent = { layers: [taken('roof')], things, deleted: ['jar'] }
      expect(receivedTaken(JSON.parse(JSON.stringify(sent)), MAP)).toStrictEqual(sent)
    })

    await it('leaves out what a map could not be opened with', async () => {
      const things = [
        thing('chest'),
        thing('no-cell', { tileX: 'one' }),
        thing('no-layer', { layerId: 3 }),
        null,
        'chest',
      ]
      const layers = [
        taken('sky', { layer: layer('sky', { plane: 'sky' }) }),
        taken('tiles', { layer: layer('tiles', { sprites: [{ x: 'a', y: 0 }] }) }),
        taken('elsewhere', { placements: [thing('lamp')] }),
        taken('nowhere', { spot: { below: 3, above: null } }),
        taken('no-index', { index: '1' }),
        taken('no-things', { placements: undefined }),
        { layer: null },
        null,
      ]
      expect(receivedTaken({ layers, things, deleted: [3, null] }, MAP)).toStrictEqual({
        layers: [],
        things: [thing('chest')],
      })
    })

    await it('takes anything else for nothing', async () => {
      for (const value of [undefined, null, 'all', [], { layers: 'roof', things: {}, deleted: 'jar' }]) {
        expect(receivedTaken(value, MAP)).toStrictEqual({ layers: [], things: [] })
      }
    })
  })
}
