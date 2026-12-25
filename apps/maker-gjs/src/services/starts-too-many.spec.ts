/** Which maps have a start that does nothing. */

import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData } from '@pixelrpg/engine'

import { startsTooMany } from './starts-too-many.ts'

const project = {
  entityLibrary: [
    { id: 'start', name: 'Start', components: [{ type: 'spawn-point' }] },
  ] as unknown as EntityDefinition[],
}
const map = (id: string, starts: number): MapData =>
  ({
    id,
    objectPlacements: Array.from({ length: starts }, (_v, i) => ({ id: `${id}${i}`, defId: 'start', layerId: 'l' })),
  }) as unknown as MapData

export default async () => {
  await describe('maps with more than one start', async () => {
    await it('names each once, by the first start the hero does not use', async () => {
      expect(startsTooMany(project, [map('a', 0), map('b', 1), map('c', 2), map('d', 3)])).toStrictEqual([
        { mapId: 'c', placementId: 'c1' },
        { mapId: 'd', placementId: 'd1' },
      ])
    })
  })
}
