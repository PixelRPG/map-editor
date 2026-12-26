import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, type GameProjectData, type MapData, textPlaces } from '@pixelrpg/engine'

import { firstStep, holderOf, stepOf } from './link-row.ts'

const says = (id: string, text: string) => ({ id, type: 'show-text', text })
const tim = {
  id: 'tim',
  name: 'Tim',
  components: [
    { type: 'dialogue', lines: ['Hello'] },
    {
      type: 'actions',
      actions: [
        says('a', 'First'),
        {
          id: 'if',
          type: 'if',
          condition: { type: 'flag', flag: 'f' },
          // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
          then: [
            {
              id: 'q',
              type: 'ask',
              prompt: 'Really?',
              options: [
                { id: 'no', label: 'No', actions: [] },
                { id: 'yes', label: 'Yes', actions: [says('b', 'Deep down')] },
              ],
            },
          ],
        },
      ],
    },
  ],
} as unknown as EntityDefinition

const placeOf = (words: string) => {
  const place = textPlaces({ entityLibrary: [tim] } as unknown as GameProjectData).find(({ text }) => text === words)
  if (!place) throw new Error(`nobody says ${words}`)
  return stepOf(tim, { kind: 'text', path: place.path, words: [words] })
}

export default async () => {
  await describe('the step a link is about', async () => {
    await it('says a text at any depth', async () => {
      expect(placeOf('First')).toStrictEqual({ path: [], action: 'a' })
      expect(placeOf('Deep down')).toStrictEqual({
        path: [
          { action: 'if', body: 'then' },
          { action: 'q', body: 'yes' },
        ],
        action: 'b',
      })
    })

    await it('is the question for its words and its answers', async () => {
      const question = { path: [{ action: 'if', body: 'then' }], action: 'q' }
      expect(placeOf('Really?')).toStrictEqual(question)
      expect(placeOf('Yes')).toStrictEqual(question)
    })

    await it('is none for a line somebody just says, and for one that is gone', async () => {
      expect(placeOf('Hello')).toBe(null)
      expect(stepOf(tim, { kind: 'text', path: ['components', 1, 'actions', 7, 'text'], words: [] })).toBe(null)
    })

    await it('names a flag itself: a step around it does not', async () => {
      const list = [{ id: 'r', type: 'repeat', times: 2, actions: [{ id: 's', type: 'set-flag', flag: 'open' }] }]
      const routine = { id: 'x', name: 'X', actions: list }
      expect(stepOf(routine, { kind: 'names', id: 'open' })).toStrictEqual({
        path: [{ action: 'r', body: 'actions' }],
        action: 's',
      })
      expect(stepOf(tim, { kind: 'names', id: 'f' })).toStrictEqual({ path: [], action: 'if' })
      expect(stepOf(tim, { kind: 'names', id: 'gone' })).toBe(null)
    })

    await it('is the first of all lists', async () => {
      expect(firstStep([], () => true)).toBe(null)
      expect(firstStep([[], [{ id: 'z', type: 'stop' }]], () => true)).toStrictEqual({ path: [], action: 'z' })
    })

    await it('is looked for in what the link opens', async () => {
      const stone = { id: 'p1', defId: 'tim', tileX: 0, tileY: 0, layerId: 'l' }
      const maps = [{ id: 'm', objectPlacements: [stone] }] as unknown as MapData[]
      const data = { entityLibrary: [tim] }
      expect(holderOf({ action: 'win.focus-placement', target: ['m', 'p1'] }, data, maps)).toBe(stone)
      expect(holderOf({ action: 'win.open-character', target: 'tim' }, data, maps)).toBe(tim)
      expect(holderOf({ action: 'win.edit-task', target: 'tim' }, data, maps)).toBe(null)
    })
  })
}
