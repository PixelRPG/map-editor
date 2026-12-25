import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { findPersonUsages, peopleOf } from './person-usages.ts'

const along = (entityId: string) => ({ type: 'comes-along', entityId })
const asks = (entityId: string) => ({
  id: 'i',
  type: 'if',
  condition: { type: 'any', of: [{ flag: 'x' }, along(entityId)] },
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then: [],
})
const list = (entityId: string) => ({
  type: 'actions',
  actions: [{ id: 'r', type: 'repeat', actions: [asks(entityId)] }],
})

const goodbye = (who: object) => ({ id: 'l', type: 'friend-leave', ...who })

const project = {
  entityLibrary: [
    {
      id: 'gate',
      name: 'Gate',
      components: [list('ann')],
      states: [{ id: 'open', when: along('ben'), components: [] }],
    },
  ],
  items: [{ id: 'horn', use: { actions: [asks('ann'), goodbye({ target: 'person', entityId: 'cat' })] } }],
  routines: [{ id: 'party', name: 'Party', actions: [asks('ben'), goodbye({}), goodbye({ target: 'this' })] }],
  tasks: [{ id: 'visit', title: 'Visit', showWhen: along(''), doneWhen: { type: 'not', of: along('ann') } }],
} as unknown as GameProjectData
const maps = [
  {
    id: 'town',
    objectPlacements: [
      { id: 'p1', defId: 'gate', overrides: { components: [list('cat')] } },
      { id: 'p2', inline: { id: 'cat', name: 'Cat', components: [list('ann')] } },
    ],
  },
] as unknown as MapData[]

export default async () => {
  await describe('who is asked about', async () => {
    await it('is found wherever a condition is chosen, and in a goodbye to one of them', async () => {
      const found = findPersonUsages(project, maps).map(({ entityId, owner, mapId, placementId }) =>
        [entityId, owner.kind, owner.id, mapId, placementId].filter((part) => part !== null).join(' '),
      )
      expect(found).toStrictEqual([
        'ann thing gate',
        'ben thing gate',
        'ann item horn',
        'cat item horn',
        'ben routine party',
        ' task visit',
        'ann task visit',
        'cat thing gate town p1',
        'ann thing cat town p2',
      ])
    })

    await it('knows the people of the library and those made on a map', async () => {
      expect([...peopleOf(project, maps)]).toStrictEqual(['gate', 'cat'])
    })
  })
}
