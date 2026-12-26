import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { askForGoneAnswers } from './answers-asked-for.ts'
import { buildGameCheckup } from './game-checkup.model.ts'
import { lostTaskRefs } from './lost-task-refs.ts'
import { askersFor, idsAskedFor } from './people-asked-for.ts'
import { questionChoices } from './question-choices.ts'

const answered = (askId: string, optionId: string | null, id = 'ann') => ({
  type: 'answered',
  askedBy: { kind: 'thing', id },
  askId,
  optionId,
})
const ask = (prompt: unknown) => ({
  id: 'q',
  type: 'ask',
  prompt,
  options: [
    { id: 'yes', label: { en: 'Yes', de: 'Ja' }, actions: [] },
    { id: 'no', label: { en: 'No', de: 'Nein' }, actions: [] },
  ],
})
const list = (...actions: unknown[]) => [{ type: 'actions', actions }]
const gate = (id: string, ...conditions: unknown[]) => ({
  id,
  name: id,
  components: [],
  states: conditions.map((when, i) => ({ id: `s${i}`, when, components: [] })),
})

const project = {
  languages: { default: 'de', available: ['de', 'en'] },
  entityLibrary: [
    { id: 'ann', name: 'Ann', components: list(ask({ en: 'May I?', de: 'Darf ich?' })) },
    gate('fine', answered('q', 'yes'), answered('q', null)),
    gate('open', answered('', ''), answered('q', '')),
    gate('gone', answered('q', 'later'), answered('old', null)),
    gate('nobody', answered('q', 'yes', 'bea')),
  ],
  routines: [{ id: 'party', name: 'Party', actions: [ask('Dance?')] }],
  tasks: [
    { id: 'a', title: 'A', doneWhen: answered('q', 'yes') },
    { id: 'b', title: 'B', doneWhen: answered('q', 'later') },
    { id: 'c', title: 'C', doneWhen: answered('q', '') },
  ],
  gameSystems: { tasks: { enabled: true } },
} as unknown as GameProjectData
const maps = [
  {
    id: 'town',
    name: 'Town',
    objectPlacements: [
      { id: 'p1', defId: 'ann' },
      { id: 'p2', defId: 'ann', overrides: { name: 'Bea', components: list(ask('Who?')) } },
    ],
  },
] as unknown as MapData[]
const input = { project, maps, characterIds: [] }

export default async () => {
  await describe('answers a condition asks for', async () => {
    await it('are picked by the words of the question, with who asks it', async () => {
      const shown = questionChoices(project, maps).map(({ label, detail, answers }) => [
        label,
        detail,
        answers[0].label,
      ])
      expect(shown).toStrictEqual([
        ['Darf ich?', 'Ann', 'Ja'],
        ['Dance?', 'Party', 'Ja'],
        ['Who?', 'Bea · Town', 'Ja'],
      ])
      expect(questionChoices(undefined, maps)).toStrictEqual([])
    })

    await it('are told apart where two questions have the same words: by the answer before them, or by a number', async () => {
      const sure = (id: string) => ({ ...ask('Sure?'), id })
      const first = ask('Go?')
      const options = first.options.map((option, i) => ({ ...option, actions: [sure(`in${i}`)] }))
      const nested = { ...first, options }
      const game = {
        ...project,
        routines: [],
        entityLibrary: [
          { id: 'ann', name: 'Ann', components: list(nested) },
          { id: 'bea', name: 'Bea', components: list(sure('one'), sure('two')) },
        ],
      } as unknown as GameProjectData
      expect(questionChoices(game, []).map(({ label, detail, after }) => [label, detail, after])).toStrictEqual([
        ['Go?', 'Ann', ''],
        ['Sure?', 'Ann', 'Ja'],
        ['Sure?', 'Ann', 'Nein'],
        ['Sure?', 'Bea (1)', ''],
        ['Sure?', 'Bea (2)', ''],
      ])
    })

    await it('are missed once they or their question are gone', async () => {
      const gone = askForGoneAnswers(input)
      expect(gone.map(({ ownerName }) => ownerName)).toStrictEqual(['gone', 'nobody'])
      const row = buildGameCheckup({ askForGoneAnswers: gone }).find(({ id }) => id === 'asks-for-gone-answer')
      expect([row?.severity, row?.link]).toStrictEqual(['hint', { action: 'win.open-object', target: 'gone' }])
      expect(lostTaskRefs(project, maps).map(({ taskId, kind, refId }) => [taskId, kind, refId === ''])).toStrictEqual([
        ['b', 'question', false],
        ['c', 'question', true],
      ])
    })

    await it('are named before whoever asks is deleted, and keep their id', async () => {
      expect(askersFor(input, 'ann').map(({ ownerName }) => ownerName)).toStrictEqual([
        'fine',
        'open',
        'gone',
        'A',
        'B',
        'C',
      ])
      expect([...new Set(idsAskedFor(project, maps))].sort()).toStrictEqual(['ann', 'bea'])
    })
  })
}
