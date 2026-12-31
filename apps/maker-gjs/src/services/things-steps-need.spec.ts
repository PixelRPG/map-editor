import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { needGoneThings, neededBy } from './things-steps-need.ts'

const walk = (id: string) => ({ id: 'w', type: 'move-route', target: 'placement', targetPlacementId: id, steps: [] })
const look = (id: string) => ({ id: 'l', type: 'camera-look-at', target: 'placement', targetPlacementId: id })
const join = (id: string) => ({ id: 'j', type: 'friend-join', target: 'placement', targetPlacementId: id })
const twice = (...actions: object[]) => ({ id: 'r', type: 'repeat', times: 2, actions })
const does = (...actions: object[]) => ({ type: 'actions', actions })

const project = {
  maps: [{ id: 'hall' }],
  entityLibrary: [
    { id: 'holm', name: 'Mr Holm', components: [does(walk('p-holm'))] },
    { id: 'scene', name: 'Hall scene', components: [does(twice(walk('p-holm')))] },
    { id: 'self', name: 'Bell', components: [does({ ...walk('p-holm'), target: 'this' })] },
    { id: 'open', name: 'Open', components: [does(walk(''))] },
  ],
  routines: [{ id: 'greet', name: 'Greet', actions: [look('p-holm')] }],
} as unknown as GameProjectData
const placed = [
  { id: 'p-holm', defId: 'holm', overrides: { components: [does(look('p-holm'))] } },
  { id: 'p-cat', inline: { id: 'cat', name: 'Cat', components: [does(join('p-holm'))] } },
]
const input = (objectPlacements: object[]) => ({
  project,
  maps: [{ id: 'hall', name: 'Hall', objectPlacements }] as unknown as MapData[],
  characterIds: [],
})
const names = (rows: readonly { ownerName: string }[]) => rows.map(({ ownerName }) => ownerName)

export default async () => {
  await describe('things the steps of a scene need', async () => {
    await it('are named with every scene that needs them, but not with their own', async () => {
      expect(names(neededBy(input(placed), 'holm'))).toStrictEqual(['Hall scene', 'Greet', 'Cat'])
      expect(neededBy(input(placed), 'scene')).toStrictEqual([])
    })

    await it('are missed once they are gone, one row that names and leads to all of them', async () => {
      expect(needGoneThings(input(placed))).toStrictEqual([])
      const gone = needGoneThings(input([placed[1]]))
      expect(names(gone)).toStrictEqual(['Mr Holm', 'Hall scene', 'Greet', 'Cat'])
      const [row] = buildGameCheckup({ needGoneThings: gone.slice(1) }).filter(({ id }) => id === 'needs-gone-thing')
      expect(row).toStrictEqual({
        id: 'needs-gone-thing',
        fact: { kind: 'needs-gone-thing', owner: gone[1], others: 2 },
        severity: 'hint',
        link: { action: 'win.open-object', target: 'scene' },
        places: gone.slice(1),
      })
      expect(buildGameCheckup({ needGoneThings: [] }).some(({ id }) => id === 'needs-gone-thing')).toBe(false)
    })

    await it('are scenes as well', async () => {
      const calls = (routineId: string) => [
        { id: 'bell', inline: { id: 'bell', name: 'Bell', components: [does({ type: 'call-routine', routineId })] } },
      ]
      const there = [...placed, ...calls('greet')]
      expect(needGoneThings(input(there))).toStrictEqual([])
      expect(names(needGoneThings(input([...placed, ...calls('gone')])))).toStrictEqual(['Bell'])
      // Not chosen yet has a row of its own.
      expect(needGoneThings(input([...placed, ...calls('')]))).toStrictEqual([])
    })

    await it('are not missed while a map did not load', async () => {
      expect(needGoneThings({ ...input([]), maps: [] })).toStrictEqual([])
    })
  })
}
