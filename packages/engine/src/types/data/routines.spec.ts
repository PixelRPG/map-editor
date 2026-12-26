import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../../format/GameProjectFormat.ts'
import { findFlagUsages } from '../../format/flag-usages.ts'
import { findItemUsages } from '../../format/item-usages.ts'
import { projectTexts } from '../../format/project-texts.ts'
import type { GameProjectData } from './GameProjectData.ts'
import {
  newRoutineId,
  type RoutineDefinition,
  routineError,
  routineIdFromName,
  routineMayAsk,
  routinesRunBy,
  sanitizeRoutines,
} from './routines.ts'

const step = { id: 'a1', type: 'wait', ms: 100 }
const greet: RoutineDefinition = {
  id: 'greet',
  name: 'Greet',
  note: 'said by both guards',
  actions: [
    { id: 'a1', type: 'show-text', text: 'Hello' },
    {
      id: 'a2',
      type: 'if',
      condition: { flag: 'met', equals: true },
      // biome-ignore lint/suspicious/noThenProperty: `then` is the schema field of an `if`
      then: [{ id: 'a3', type: 'set-flag', flag: 'met', value: true }],
      otherwise: [{ id: 'a4', type: 'repeat', times: 2, actions: [{ id: 'a5', type: 'give-item', itemId: 'gem' }] }],
    },
  ],
}

function project(extra: Partial<GameProjectData> = {}): GameProjectData {
  return {
    id: 'p',
    name: 'P',
    version: '1',
    spriteSets: [],
    maps: [{ id: 'm', path: 'maps/m.json', type: 'map' }],
    startup: { initialMapId: 'm' },
    ...extra,
  } as unknown as GameProjectData
}

export default async () => {
  await describe('routineError', async () => {
    await it('accepts a routine with nested lists and an empty one', async () => {
      expect(routineError(greet)).toBe(null)
      expect(routineError({ id: 'empty', name: 'Empty', actions: [] })).toBe(null)
    })

    await it('accepts an unfinished `if` draft, as entity action lists do', async () => {
      // biome-ignore lint/suspicious/noThenProperty: `then` is the schema field of an `if`
      const draft = { id: 'a1', type: 'if', condition: { flag: '', equals: true }, then: [] }
      expect(routineError({ id: 'd', name: 'Draft', actions: [draft] })).toBe(null)
    })

    await it('keeps an action of a newer version', async () => {
      const newer = { ...greet, actions: [{ id: 'f', type: 'fly', height: 3 }] } as unknown as RoutineDefinition
      expect(routineError(newer)).toBe(null)
      expect(sanitizeRoutines([newer])[0]?.actions).toStrictEqual(newer.actions)
    })

    await it('names what is wrong', async () => {
      let deep: unknown = step
      for (let i = 0; i < 9; i++) deep = { id: `r${i}`, type: 'repeat', times: 1, actions: [deep] }
      const table: [unknown, string][] = [
        [null, 'not an object'],
        [[], 'not an object'],
        [{ ...greet, id: 'No Good' }, 'id is required'],
        [{ ...greet, name: '  ' }, 'name is required'],
        [{ ...greet, name: { en: 'Greet' } }, 'name is required'],
        [{ ...greet, note: 1 }, 'note must be text'],
        [{ id: 'x', name: 'X' }, 'actions must be a list'],
        [{ ...greet, actions: [{ id: 'a', type: 'wait' }] }, 'entry 0 is not a valid action'],
        [{ ...greet, actions: [{ id: 'a', type: 'repeat', times: 1, actions: [{}] }] }, 'not a valid action'],
        [{ ...greet, actions: [step, step] }, 'duplicate action id'],
        [{ ...greet, actions: [deep] }, 'nests deeper'],
        [{ ...greet, actions: [{ id: 'q', type: 'ask', prompt: 'P', options: [] }] }, 'options'],
      ]
      for (const [value, message] of table) expect(routineError(value)?.includes(message)).toBe(true)
    })
  })

  await describe('call-routine data', async () => {
    const calls = (id: string, ...ids: unknown[]) =>
      ({
        id,
        name: id,
        actions: ids.map((routineId, i) => ({ id: `c${i}`, type: 'call-routine', routineId })),
      }) as RoutineDefinition

    await it('loads a call that is unpicked or names a routine that is gone, not one without an id', async () => {
      expect(routineError(calls('r', '', 'gone', 'r'))).toBe(null)
      expect(routineError(calls('r', undefined)) === null).toBe(false)
    })

    await it('routineMayAsk finds a question in any body and through other routines', async () => {
      const bag: RoutineDefinition = {
        id: 'bag',
        name: 'Bag',
        actions: [{ id: 'l', type: 'repeat', times: 1, actions: [{ id: 'o', type: 'open-bag' }] }],
      }
      const quiet: RoutineDefinition = { id: 'quiet', name: 'Quiet', actions: [{ id: 's', type: 'stop' }] }
      const list = [bag, quiet, calls('via', 'quiet', 'bag'), calls('ring', 'gnir'), calls('gnir', 'ring', 'quiet')]
      const may = (id: string) => routineMayAsk(list, id)
      expect(['bag', 'via', 'quiet', 'ring', 'gone', ''].map(may)).toStrictEqual([
        true,
        true,
        false,
        false,
        false,
        false,
      ])
    })

    await it('routinesRunBy lists what a call reaches, so a routine inside itself is seen before a run', async () => {
      const nested: RoutineDefinition = {
        id: 'nested',
        name: 'Nested',
        actions: [
          { id: 'r', type: 'repeat', times: 2, actions: [{ id: 'c', type: 'call-routine', routineId: 'via' }] },
        ],
      }
      const list = [
        calls('self', 'self'),
        calls('via', 'leaf', '', 'gone'),
        calls('leaf'),
        nested,
        calls('a', 'b'),
        calls('b', 'a'),
      ]
      expect(routinesRunBy(list, 'self')).toStrictEqual(['self'])
      expect(routinesRunBy(list, 'nested')).toStrictEqual(['nested', 'via', 'leaf', 'gone'])
      expect(routinesRunBy(list, 'a')).toStrictEqual(['a', 'b'])
      expect(routinesRunBy(list, '')).toStrictEqual([])
      // Calling `nested` from `leaf` would come back to `leaf`; from `a` it would not.
      expect(routinesRunBy(list, 'nested').includes('leaf')).toBe(true)
      expect(routinesRunBy(list, 'nested').includes('a')).toBe(false)
    })
  })

  await describe('sanitizeRoutines / ids', async () => {
    await it('keeps valid entries, first id wins, unknown fields stay, deep copy', async () => {
      const [out, ...rest] = sanitizeRoutines([{ ...greet, extra: 1 }, { ...greet, name: 'Again' }, { id: 'bad' }])
      expect(rest.length).toBe(0)
      expect(out).toStrictEqual({ ...greet, extra: 1 } as RoutineDefinition)
      expect(out.actions === greet.actions).toBe(false)
    })

    await it('derives stable, free ids', async () => {
      expect(routineIdFromName('greet')).toBe('greet')
      expect(routineIdFromName('Guard Greeting').startsWith('guard-greeting-')).toBe(true)
      expect(newRoutineId([greet], 'greet')).toBe('greet-2')
      expect(newRoutineId([], ' ')).toBe('routine')
    })
  })

  await describe('project routines', async () => {
    await it('survive load and save', async () => {
      const items = [{ id: 'gem', name: 'Gem', kind: 'thing' as const }]
      const json = GameProjectFormat.serialize(project({ items, routines: [greet] }))
      expect(GameProjectFormat.deserialize(json).routines).toStrictEqual([greet])
      expect(GameProjectFormat.serialize(GameProjectFormat.deserialize(json))).toBe(json)
    })

    await it('leave a project without them byte-identical', async () => {
      const json = GameProjectFormat.serialize(project())
      expect(json.includes('routines')).toBe(false)
      expect(GameProjectFormat.serialize(GameProjectFormat.deserialize(json))).toBe(json)
    })

    await it('are rejected on load when malformed or duplicated', async () => {
      expect(() => GameProjectFormat.validate(project({ routines: [{ ...greet, name: '' }] }))).toThrow()
      expect(() => GameProjectFormat.validate(project({ routines: [greet, greet] }))).toThrow()
    })

    await it('count towards flag usages, item usages and the game texts', async () => {
      const data = project({ routines: [greet] })
      expect(
        findFlagUsages(data, [])
          .get('met')
          ?.map((u) => u.owner.id),
      ).toStrictEqual(['greet', 'greet'])
      expect(
        findItemUsages(data, [])
          .get('gem')
          ?.map((u) => u.owner.id),
      ).toStrictEqual(['greet'])
      expect(projectTexts(data)).toStrictEqual(['P', 'Hello'])
    })
  })
}
