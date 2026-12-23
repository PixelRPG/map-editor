import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, GameProjectData, MapData } from '@pixelrpg/engine'

import { buildRoutineRows, openRoutineRow } from './game-routines.model.ts'

const call = (id: string, routineId: string): ActionData => ({ id, type: 'call-routine', routineId })
const runs = (id: string, routineId: string) => ({
  id,
  name: id,
  components: [{ type: 'actions' as const, actions: [call('c', routineId)] }],
})

const project = {
  entityLibrary: [],
  items: [{ id: 'bell', name: 'Bell', kind: 'thing' as const, use: { actions: [call('c', 'greet')] } }],
  routines: [
    { id: 'greet', name: 'Greeting', actions: [] },
    { id: 'night', name: 'Night', note: 'late', actions: [call('c', 'greet'), call('d', 'night')] },
  ],
} as unknown as GameProjectData

const maps = [
  {
    id: 'village',
    name: 'Village',
    objectPlacements: [
      { id: 'p-1', tileX: 0, tileY: 0, inline: runs('sign', 'greet') },
      { id: 'p-2', tileX: 1, tileY: 0, inline: runs('post', 'greet') },
    ],
  },
] as unknown as MapData[]

export default async () => {
  await describe('game-routines.model', async () => {
    const [greet, night] = buildRoutineRows({ project, maps, characterIds: [] })

    await it('lists every place that runs a routine, each with where a tap goes', async () => {
      expect(greet.usages.map((u) => [u.ownerKind, u.ownerName, u.mapName])).toStrictEqual([
        ['item', 'Bell', null],
        ['routine', 'Night', null],
        ['thing', 'sign', 'Village'],
        ['thing', 'post', 'Village'],
      ])
      expect(greet.usages.map((u) => u.link)).toStrictEqual([
        { action: 'win.edit-item', target: 'bell' },
        { action: 'win.edit-routine', target: 'night' },
        { action: 'win.focus-placement', target: ['village', 'p-1'] },
        { action: 'win.focus-placement', target: ['village', 'p-2'] },
      ])
      expect(new Set(greet.usages.map((u) => u.key)).size).toBe(4)
    })

    await it('gives a routine that runs itself no link to the page it is on', async () => {
      expect([night.note, night.usages.map((u) => u.link)]).toStrictEqual(['late', [null]])
    })

    await it('closes an open page when its routine or its project is gone', async () => {
      const model = { projectResource: { path: '/a' }, routines: [greet] }
      expect(openRoutineRow('greet', '/a', model)).toBe(greet)
      expect(openRoutineRow('night', '/a', model)).toBe(null)
      expect(openRoutineRow('greet', '/b', model)).toBe(null) // a copy of the project has the same ids
      expect(openRoutineRow('greet', '/a', null)).toBe(null)
    })
  })
}
