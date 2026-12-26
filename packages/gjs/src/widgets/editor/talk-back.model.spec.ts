import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, ComponentData, Condition, EntityDefinition } from '@pixelrpg/engine'

import { asPlainWords } from './other-words.model.ts'
import { isTalkMissing, takenTalk, TalkOrder, withTalkBack } from './talk-back.model.ts'
import { talkOf, withCase, withoutCase, withWords } from './talk.model.ts'

const BELL: Condition = { type: 'has-item', itemId: 'bell' }
const say = (id: string, text = id, more: object = {}) => ({ id, type: 'show-text', text, ...more }) as ActionData
const when = (id: string, then: ActionData[], otherwise: ActionData[]) =>
  ({ id, type: 'if', condition: BELL, then, otherwise }) as ActionData
const gold = { id: 'gold', type: 'change-gold', amount: 1 } as ActionData
const gift = { id: 'gift', type: 'give-item', itemId: 'bell', qty: 1 } as ActionData

/** One, two, three, in the order of the game, then the first words; gold after all of it. */
const TALK = [
  when('one', [say('a')], [when('two', [say('b'), gift], [when('three', [say('c')], [say('hello'), say('please')])])]),
  gold,
]
const granny = (actions: ActionData[], ...others: object[]) =>
  ({
    id: 'granny',
    name: 'Granny',
    components: [...others, { type: 'actions', actions }],
  }) as unknown as EntityDefinition
const actionsOf = ({ components }: EntityDefinition) =>
  (components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]

/** What one who takes `id` out keeps, and granny after it; a talk that is alone becomes plain words. */
function takeOut(from: EntityDefinition, id: string, order = new TalkOrder()) {
  order.see(from.id, from.components)
  const taken = takenTalk(from.components, id, order.after(from.id, id))
  const actions = withoutCase(actionsOf(from), id)?.actions
  if (!taken || !actions) throw new Error(`no talk ${id}`)
  const plain = talkOf(actions) ? null : asPlainWords(actions)
  const words = plain ? [{ type: 'dialogue', ...plain.words }] : []
  const left = plain?.actions ?? actions
  const components = [...words, ...(left.length > 0 ? [{ type: 'actions', actions: left }] : [])]
  return { taken, now: { ...from, components: components as ComponentData[] } }
}

export default async () => {
  await describe('a talk that was taken out', async () => {
    await it('comes back in its place, whichever it was', async () => {
      for (const id of ['one', 'two', 'three']) {
        const { taken, now } = takeOut(granny(TALK), id)
        expect([isTalkMissing(granny(TALK), taken), isTalkMissing(now, taken)]).toStrictEqual([false, true])
        expect(withTalkBack(now, taken)).toStrictEqual(granny(TALK))
      }
    })

    await it('comes back beside one that a friend took out, in any order', async () => {
      for (const [mine, theirs] of [
        ['one', 'two'],
        ['two', 'one'],
        ['two', 'three'],
        ['three', 'one'],
      ]) {
        const [mia, ben] = [new TalkOrder(), new TalkOrder()]
        ben.see('granny', granny(TALK).components)
        const first = takeOut(granny(TALK), mine, mia)
        const second = takeOut(first.now, theirs, ben)
        // Each may take theirs back first.
        for (const [a, b] of [
          [first.taken, second.taken],
          [second.taken, first.taken],
        ]) {
          const half = withTalkBack(second.now, a)
          expect([isTalkMissing(half, a), isTalkMissing(half, b)]).toStrictEqual([false, true])
          expect(withTalkBack(half, b)).toStrictEqual(granny(TALK))
        }
      }
    })

    await it('comes back where the words became plain ones, and were written anew since', async () => {
      const alone = granny([when('one', [say('a')], [say('hello', 'Hello', { speaker: 'Granny' }), gift]), gold])
      const { taken, now } = takeOut(alone, 'one')
      expect(now.components[0]).toStrictEqual({ type: 'dialogue', lines: ['Hello'], speaker: 'Granny' } as never)
      expect(withTalkBack(now, taken)).toStrictEqual(alone)
      const written = { ...now, components: [{ ...now.components[0], lines: ['Hi'] }, ...now.components.slice(1)] }
      const back = actionsOf(withTalkBack(written, taken))
      expect(talkOf(back)?.first.map(({ text }) => text)).toStrictEqual(['Hi'])
      expect(back.map(({ id }) => id)).toStrictEqual(['one', 'gold'])
    })

    await it('leaves alone what was changed or added since', async () => {
      const { taken, now } = takeOut(granny(TALK), 'two')
      const added = withCase(withWords(actionsOf(now), 'hello', 'Good day'), BELL)
      const talk = talkOf(actionsOf(withTalkBack(granny(added?.actions ?? []), taken)))
      expect(talk?.first.map(({ text }) => text)).toStrictEqual(['Good day', 'please'])
      expect(talk?.cases.map(({ id }) => id)).toStrictEqual([added?.id, 'one', 'two', 'three'] as string[])
    })

    await it('keeps the emptied words of a thing on a map', async () => {
      const words = { type: 'dialogue', lines: [] as string[], range: 2 }
      const alone = granny([when('one', [say('a')], [say('hello')])], words)
      const taken = takenTalk(alone.components, 'one', new Set())
      const now = granny([], { ...words, lines: ['hello'] })
      expect(taken && withTalkBack(now, taken)).toStrictEqual(alone)
    })

    await it('still has a place where nothing is said any more, and none in a thing that is gone', async () => {
      const { taken } = takeOut(granny(TALK), 'two')
      const silent = { ...granny([]), components: [] }
      expect(isTalkMissing(null, taken)).toBe(false)
      expect(isTalkMissing(silent, taken)).toBe(true)
      expect(talkOf(actionsOf(withTalkBack(silent, taken)))?.cases.map(({ id }) => id)).toStrictEqual(['two'])
    })
  })
}
