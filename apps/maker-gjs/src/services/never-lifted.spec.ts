import { describe, expect, it } from '@gjsify/unit'
import { type ComponentData, effectiveGameSystems, type GameProjectData, type MapData } from '@pixelrpg/engine'

import { offeredTemplates } from './entity-templates.ts'
import { neverLifted } from './never-lifted.ts'

const ready = (offeredTemplates(null).find(({ id }) => id === 'carriable')?.components ?? []) as ComponentData[]
const found = (more: readonly ComponentData[], gameSystems: GameProjectData['gameSystems'], states?: unknown) =>
  neverLifted(
    { gameSystems, entityLibrary: [{ id: 'one', name: 'One', components: [...ready, ...more], states }] } as never,
    [
      {
        id: 'wood',
        objectPlacements: [{ id: 'p', layerId: 'l', tileX: 0, tileY: 0, defId: 'one' }],
      } as unknown as MapData,
    ],
  ).map(({ mapId, placementId, name }) => `${mapId} ${placementId} ${name}`)
const ON = { carrying: { enabled: true } }

export default async () => {
  await describe('what is never lifted', async () => {
    await it('is what has another word for the button', async () => {
      expect(effectiveGameSystems({ gameSystems: ON }).some(({ id }) => id === 'carrying')).toBe(true)
      expect(found([], ON)).toStrictEqual([])
      expect(found([{ type: 'dialogue', lines: ['Hello'], speaker: 'Mia' }], ON)).toStrictEqual(['wood p One'])
      // Read with the one button, and lifted with the other.
      expect(found([{ type: 'dialogue', lines: ['Hello'] }], ON)).toStrictEqual([])
      expect(found([{ type: 'dialogue', lines: [''] }], ON)).toStrictEqual([])
    })

    await it('is not what can be lifted once it has said everything, nor what a switched off part does', async () => {
      const done = [{ id: 'done', when: { flag: 'f' }, components: [{ type: 'actions', actions: [] }] }]
      const talk = { type: 'actions', actions: [{ id: 'a', type: 'show-text', text: 'Hi', speaker: 'Mia' }] }
      expect([found([talk], ON, done), found([talk], ON)]).toStrictEqual([[], ['wood p One']])
      const shop = { type: 'shop', stock: [] }
      expect(found([shop], ON)).toStrictEqual([])
      expect(found([shop], { ...ON, economy: { enabled: true } })).toStrictEqual(['wood p One'])
    })

    await it('is nothing while nothing can be lifted at all', async () => {
      expect(found([{ type: 'dialogue', lines: ['Hello'], speaker: 'Mia' }], {})).toStrictEqual([])
    })
  })
}
