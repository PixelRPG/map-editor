import { describe, expect, it } from '@gjsify/unit'
import { type AskedBy, questionKey } from '../types/data/Condition.ts'
import type { EntityDefinition, MapData, ObjectPlacement } from '../types/data/index.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { askerOf, projectQuestions, withAskers } from './questions.ts'

const ask = (prompt: string, id = 'q', follows: unknown[] = []) => ({
  id,
  type: 'ask' as const,
  prompt,
  options: [
    { id: 'yes', label: 'Yes', actions: follows as never[] },
    { id: 'no', label: 'No', actions: [] },
  ],
})
const list = (...actions: unknown[]) => ({ type: 'actions', actions })
const put = (id: string, more: object) =>
  ({ id, layerId: 'l', tileX: 1, tileY: 1, ...more }) as unknown as ObjectPlacement

const guard = {
  id: 'guard',
  name: 'Guard',
  components: [list(ask('May I?', 'q', [ask('Sure?', 'q2')]))],
  states: [
    { id: 'again', when: { flag: 'f' }, components: [list(ask('May I?'), ask('Once more?', 'q2'))] },
    { id: 'late', when: { flag: 'g' }, components: [list(ask('So late?'))] },
  ],
} as unknown as EntityDefinition
const party = { id: 'party', name: 'Party', actions: [ask('Dance?')] } as unknown as RoutineDefinition
const copied = put('p1', { defId: 'guard', overrides: { components: [list(ask('May I?', 'q', [{ type: 'stop' }]))] } })
const changed = put('p2', { defId: 'guard', overrides: { components: [list(ask('Who are you?'))] } })
const hidden = put('p3', { inline: { id: 'p3', name: 'Area', components: [list(ask('Go in?'))] } })
const maps = ['town', 'copy'].map((id) => ({ id, objectPlacements: [copied, changed, hidden] })) as unknown as MapData[]
const library = [guard]

const key = (askedBy: AskedBy | null, id = 'q') => askedBy && questionKey(askedBy, id)

export default async () => {
  await describe('the questions of a project', async () => {
    await it('have a name of their own each, whoever asks and wherever', async () => {
      const found = projectQuestions({ entityLibrary: library, routines: [party] }, maps)
      const keys = found.map(({ askedBy, ask: { id, prompt } }) => [key(askedBy, id), prompt])
      expect(keys).toStrictEqual([
        ['thing/guard/q', 'May I?'],
        ['thing/guard/q2', 'Sure?'],
        ['thing/guard/again/q2', 'Once more?'],
        ['thing/guard/late/q', 'So late?'],
        ['routine/party/q', 'Dance?'],
        ['placement/town/p2/q', 'Who are you?'],
        ['placement/town/p3/q', 'Go in?'],
        ['placement/copy/p2/q', 'Who are you?'],
        ['placement/copy/p3/q', 'Go in?'],
      ])
      expect(new Set(keys.map(([name]) => name)).size).toBe(keys.length)
    })

    await it('are known by the same name in a run', async () => {
      const at = (placement: ObjectPlacement) => ({ placement, mapId: 'town', library })
      expect([
        key(askerOf(ask('May I?'), at(put('p0', { defId: 'guard' })))),
        // A list copied to one place still asks what everybody of them asks.
        key(askerOf(ask('May I?'), at(copied))),
        key(askerOf(ask('Who are you?'), at(changed))),
        key(askerOf(ask('So late?'), at(put('p0', { defId: 'guard' })))),
        key(askerOf(ask('Go in?'), at(hidden))),
        key(askerOf(ask('Dance?'), { ...at(changed), routine: party })),
      ]).toStrictEqual([
        'thing/guard/q',
        'thing/guard/q',
        'placement/town/p2/q',
        'thing/guard/late/q',
        'placement/town/p3/q',
        'routine/party/q',
      ])
    })

    await it('are nobody’s when the game made them itself', async () => {
      const at = { placement: copied, mapId: 'town', library }
      expect([
        askerOf(ask('Buy?', 'shop'), at),
        askerOf(ask('May I?'), { ...at, routine: party }),
        askerOf(ask('May I?'), { library }),
      ]).toStrictEqual([null, null, null])
    })

    await it('go along with a copy of whoever asks', async () => {
      const when = {
        type: 'answered',
        askedBy: { kind: 'thing', id: 'guard', state: 'late' },
        askId: 'q',
        optionId: 'yes',
      }
      const other = { ...when, askedBy: { kind: 'routine', id: 'guard' } }
      const moved = withAskers([when, { of: [other] }], (by) =>
        by.kind === 'thing' && by.id === 'guard' ? { ...by, id: 'guard-2' } : null,
      )
      expect(moved as unknown).toStrictEqual([
        { ...when, askedBy: { ...when.askedBy, id: 'guard-2' } },
        { of: [other] },
      ])
    })
  })
}
