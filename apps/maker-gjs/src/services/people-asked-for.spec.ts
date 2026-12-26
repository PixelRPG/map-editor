import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { askersFor, askForAbsent, askForGoneTasks, askForNobody, idsAskedFor } from './people-asked-for.ts'

const talked = (entityId: string) => ({ type: 'talked-to', entityId })
// biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
const asks = (entityId: string) => ({ id: 'i', type: 'if', condition: talked(entityId), then: [] })
const list = (...ids: string[]) => ({ type: 'actions', actions: ids.map(asks) })

const project = {
  entityLibrary: [
    { id: 'granny', name: 'Granny', components: [list('granny')] },
    { id: 'gate', name: 'Gate', components: [list('gone', 'gone')], states: [{ id: 'o', when: talked('granny') }] },
    { id: 'sign', name: 'Sign', components: [list('')] },
  ],
  routines: [{ id: 'party', name: 'Party', actions: [asks('gone')] }],
  tasks: [
    { id: 'visit', title: 'Visit Granny', doneWhen: talked('granny') },
    { id: 'lost', title: 'Lost', doneWhen: talked('gone') },
  ],
} as unknown as GameProjectData
const maps = [
  {
    id: 'town',
    name: 'Town',
    objectPlacements: [
      { id: 'p1', defId: 'granny', overrides: { components: [list('granny')] } },
      { id: 'p2', inline: { id: 'cat', name: 'Cat', components: [list('granny', 'cat')] } },
    ],
  },
] as unknown as MapData[]
const input = { project, maps, characterIds: [] }

export default async () => {
  await describe('people a condition asks for', async () => {
    await it('are named with everything that asks, but not with what goes along with them', async () => {
      expect(askersFor(input, 'granny').map(({ ownerName }) => ownerName)).toStrictEqual([
        'Gate',
        'Visit Granny',
        'Cat',
      ])
      expect(askersFor(input, 'sign')).toStrictEqual([])
    })

    await it('are missed once they are gone, one row that leads there', async () => {
      const gone = askForNobody(input)
      expect(gone.map(({ ownerName }) => ownerName)).toStrictEqual(['Gate', 'Party'])
      const row = buildGameCheckup({ askForNobody: gone }).find(({ id }) => id === 'asks-for-nobody')
      expect([row?.severity, row?.link]).toStrictEqual(['hint', { action: 'win.open-object', target: 'gate' }])
      expect(row?.fact).toStrictEqual({ kind: 'asks-for-nobody', owner: gone[0], others: 1 })
      expect(buildGameCheckup({ askForNobody: [] }).some(({ id }) => id === 'asks-for-nobody')).toBe(false)
    })

    await it('are missed as well while they are in the Library and on no map', async () => {
      const on = (map: object, more = {}) =>
        askForAbsent({
          ...input,
          project: { ...project, maps: [{ id: 'town' }], ...more } as unknown as GameProjectData,
          maps: [map] as unknown as MapData[],
        })
      const [granny, cat] = maps[0].objectPlacements ?? []
      const gate = { id: 'p3', defId: 'gate' }
      const without = { ...maps[0], objectPlacements: [cat, gate] }
      const absent = on(without)
      expect(absent.map(({ ownerName }) => ownerName)).toStrictEqual(['Gate', 'Cat'])
      const row = buildGameCheckup({ askForAbsent: absent }).find(({ id }) => id === 'asks-for-absent')
      expect([row?.severity, row?.link]).toStrictEqual(['hint', { action: 'win.open-object', target: 'gate' }])
      expect(on({ ...maps[0], objectPlacements: [granny, cat, gate] })).toStrictEqual([])
      expect(on(without, { playerActorId: 'granny' })).toStrictEqual([])
      expect(on(without, { maps: [{ id: 'town' }, { id: 'unread' }] })).toStrictEqual([])
    })

    await it('and tasks that are gone are missed as well, by lists and states', async () => {
      const done = (taskId: string) => ({ type: 'task-done', taskId })
      const states = [{ id: 'o', when: done('visit') }]
      const things = [
        { id: 'gate', name: 'Gate', components: [], states: [...states, { id: 'g', when: done('gone') }] },
        { id: 'door', name: 'Door', components: [], states: [...states, { id: 'e', when: done('') }] },
      ]
      const asking = { ...input, project: { ...project, entityLibrary: things } as unknown as GameProjectData }
      const gone = askForGoneTasks(asking)
      expect(gone.map(({ ownerName }) => ownerName)).toStrictEqual(['Gate'])
      const row = buildGameCheckup({ askForGoneTasks: gone }).find(({ id }) => id === 'asks-for-gone-task')
      expect([row?.severity, row?.link]).toStrictEqual(['hint', { action: 'win.open-object', target: 'gate' }])
    })

    await it('keep their id while somebody asks for them', async () => {
      expect([...new Set(idsAskedFor(project, maps))].sort()).toStrictEqual(['cat', 'gone', 'granny'])
    })
  })
}
