import { describe, expect, it } from '@gjsify/unit'
import { MapFormat } from './MapFormat.ts'

const read = (layers: unknown[]) =>
  MapFormat.deserialize(
    JSON.stringify({
      id: 'm',
      name: 'M',
      version: '1.0.0',
      tileWidth: 16,
      tileHeight: 16,
      columns: 2,
      rows: 2,
      spriteSets: [],
      layers,
    }),
  ).layers

const layer = (id: string, more: object) => ({ id, name: id, visible: true, sprites: [], ...more })

export default async () => {
  await describe('the layers of an old map', async () => {
    await it('are drawn over the hero when their tier was', async () => {
      expect(read([layer('top', { tier: 'overlay', zIndex: 3 }), layer('ground', {})])).toStrictEqual([
        layer('top', { plane: 'overlay' }),
        layer('ground', {}),
      ])
    })

    await it('stand in the order their z said', async () => {
      const layers = read([
        layer('high', { properties: { z: 2, note: 'mine' } }),
        layer('low', {}),
        layer('middle', { properties: { z: '1' } }),
      ])
      expect(layers).toStrictEqual([
        layer('low', {}),
        layer('middle', {}),
        layer('high', { properties: { note: 'mine' } }),
      ])
    })

    await it('stay as they are when they are of today', async () => {
      const now = [layer('a', { plane: 'overlay', properties: { note: 'x' } }), layer('b', { plane: 'ground' })]
      expect(read(now)).toStrictEqual(now)
    })
  })
}
