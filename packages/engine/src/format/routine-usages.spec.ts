import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, MapData } from '../types'
import { findRoutineUsages } from './routine-usages.ts'

const call = (id: string, routineId: string) => ({ id, type: 'call-routine', routineId })
const actions = (...list: unknown[]) => ({ type: 'actions', actions: list })

const project = {
  entityLibrary: [
    {
      id: 'sign',
      name: 'Sign',
      components: [
        actions(
          { id: 'x', type: 'show-text', text: 'hi' },
          {
            id: 'if-1',
            type: 'if',
            condition: { flag: 'open' },
            // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
            then: [],
            otherwise: [{ id: 'rep', type: 'repeat', times: 2, actions: [call('deep', 'greet')] }],
          },
        ),
      ],
      states: [
        { id: 's0', when: { flag: 'a' }, components: [] },
        { id: 's1', when: { flag: 'b' }, components: [actions(call('in-state', 'greet'))] },
      ],
    },
  ],
  items: [{ id: 'horn', name: 'Horn', kind: 'thing', use: { actions: [call('use', 'greet')] } }],
  routines: [
    { id: 'greet', name: 'Greet', actions: [call('self', 'greet'), call('unpicked', '')] },
    { id: 'idle', name: 'Idle', actions: [null] },
  ],
} as unknown as GameProjectData

const map = {
  id: 'm',
  objectPlacements: [
    {
      id: 'p1',
      defId: 'sign',
      overrides: {
        components: [
          actions({
            id: 'ask-1',
            type: 'ask',
            prompt: 'q',
            options: [{ id: 'opt', label: 'a', actions: [call('answered', 'greet')] }],
          }),
        ],
      },
    },
    { id: 'p2', inline: { id: 'well', name: 'Well', components: [actions(call('here', 'other'))] } },
  ],
} as unknown as MapData

export default async () => {
  await describe('findRoutineUsages', async () => {
    const usages = findRoutineUsages(project, [map])

    await it('finds a call in the library, a state, an item in use, a routine and an override', async () => {
      const own = { mapId: null, placementId: null, stateIndex: null, routineId: 'greet', path: [] }
      const sign = { kind: 'thing', id: 'sign' }
      expect(usages.get('greet')).toStrictEqual([
        {
          ...own,
          owner: sign,
          path: [
            { action: 'if-1', body: 'otherwise' },
            { action: 'rep', body: 'actions' },
          ],
          actionId: 'deep',
        },
        { ...own, owner: sign, stateIndex: 1, actionId: 'in-state' },
        { ...own, owner: { kind: 'item', id: 'horn' }, actionId: 'use' },
        { ...own, owner: { kind: 'routine', id: 'greet' }, actionId: 'self' },
        {
          ...own,
          mapId: 'm',
          placementId: 'p1',
          owner: sign,
          path: [{ action: 'ask-1', body: 'opt' }],
          actionId: 'answered',
        },
      ] as never)
    })

    await it('reads inline things and leaves out routines nothing calls and calls without a routine', async () => {
      expect(usages.get('other')?.map((u) => [u.placementId, u.owner.id])).toStrictEqual([['p2', 'well']])
      expect([...usages.keys()].sort()).toStrictEqual(['greet', 'other'])
    })
  })
}
