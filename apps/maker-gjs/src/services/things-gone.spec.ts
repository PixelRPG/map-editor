import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, GameProjectFormat, type MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { thingsGone } from './things-gone.ts'

const map = (id: string, ...defIds: (string | null)[]) =>
  ({
    id,
    objectPlacements: defIds.map((defId, i) =>
      defId ? { id: `${defId}${i}`, defId } : { id: `own${i}`, inline: { id: 'own', name: 'own', components: [] } },
    ),
  }) as unknown as MapData

export default async () => {
  await describe('things whose entry in the Library is gone', async () => {
    await it('are counted on each map, and one with its own words is none of them', async () => {
      const project = { entityLibrary: [{ id: 'sign', name: 'Sign', components: [] }] } as unknown as GameProjectData
      const maps = [map('yard', 'sign', null), map('cave', 'lamp', 'sign', 'lamp', 'cat')]
      expect(thingsGone(project, maps)).toStrictEqual([{ mapId: 'cave', count: 3 }])
    })

    await it('are not those whose entry a newer app wrote', async () => {
      const project = GameProjectFormat.open(
        JSON.stringify({
          ...{ id: 'game', name: 'Game', version: '1.0.0', startup: { initialMapId: 'yard' }, spriteSets: [] },
          maps: [{ id: 'yard', name: 'Yard', path: 'maps/yard.json', type: 'map' }],
          entityLibrary: [{ id: 'robot', name: 'Robot', components: [{ type: 'motor' }] }],
        }),
      )
      expect(project.entityLibrary?.map(({ id }) => id)).toStrictEqual(['robot'])
      expect(thingsGone(project, [map('yard', 'robot')])).toStrictEqual([])
    })

    await it('are one hint about all the maps, which leads to each', async () => {
      const rows = buildGameCheckup({
        maps: [
          { id: 'yard', name: 'Yard' },
          { id: 'cave', name: 'Cave' },
        ],
        thingsGone: [
          { mapId: 'yard', count: 2 },
          { mapId: 'cave', count: 1 },
        ],
      })
      const row = rows.find(({ id }) => id === 'things-gone')
      expect(row?.severity).toBe('hint')
      expect(row?.fact).toStrictEqual({ kind: 'things-gone', mapName: 'Yard', count: 2, others: 1 })
      expect(row?.places?.map(({ link }) => link?.target)).toStrictEqual(['yard', 'cave'])
    })
  })
}
