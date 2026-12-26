import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, BLOCK_MAX_DEPTH, type Condition } from '@pixelrpg/engine'

import {
  mayAskMore,
  talkOf,
  withCase,
  withCondition,
  withLineAfter,
  withoutCase,
  withoutLine,
  withWords,
} from './talk.model.ts'

const BELL: Condition = { type: 'has-item', itemId: 'bell' }
const MET: Condition = { type: 'talked-to', entityId: 'granny' }
const say = (id: string, text = id, more: object = {}) => ({ id, type: 'show-text', text, ...more }) as ActionData
const when = (id: string, condition: Condition, then: ActionData[], otherwise?: ActionData[]) =>
  // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
  ({ id, type: 'if', condition, then, ...(otherwise && { otherwise }) }) as ActionData
const take = { id: 'take', type: 'take-item', itemId: 'bell' } as ActionData
const gold = { id: 'gold', type: 'change-gold', amount: 1 } as ActionData

/** What the talk says, by the ids of its texts: first the words one hears first. */
const heard = (actions: readonly ActionData[]) => {
  const talk = talkOf(actions)
  const ids = (texts: readonly { id: string }[]) => texts.map(({ id }) => id).join(' ')
  return talk && [ids(talk.first), ...talk.cases.map((held) => `${held.id}: ${ids(held.texts)}`)]
}

const TALK = [
  when('has', BELL, [take, say('thanks'), gold], [when('met', MET, [say('again')], [say('hello'), say('please')])]),
  gold,
]

export default async () => {
  await describe('What a thing says, read out of its actions', async () => {
    await it('finds the first words behind every question, and the others with theirs', async () => {
      expect(heard(TALK)).toStrictEqual(['hello please', 'has: thanks', 'met: again'])
    })

    await it('leaves every other list alone', async () => {
      const others: ActionData[][] = [
        [],
        [say('hello')],
        [gold, ...TALK],
        [when('has', BELL, [say('thanks')])],
        [when('has', BELL, [], [say('hello')])],
        [when('has', BELL, [gold, say('thanks')], [say('hello')])],
        [when('has', BELL, [say('thanks')], [gold])],
        [when('has', BELL, [say('thanks')], [say('hello', 'hello', { once: true })])],
        [when('has', BELL, [say('thanks')], [when('met', MET, [gold], [say('hello')])])],
      ]
      expect(others.map((list) => talkOf(list))).toStrictEqual(others.map(() => null))
    })

    await it('knows what is asked after the words, and where that stands', async () => {
      const ask = (id: string) => ({ id, type: 'ask', prompt: id, options: [] }) as unknown as ActionData
      const talk = talkOf([
        when(
          'has',
          BELL,
          [take, say('thanks'), gold, ask('more')],
          [when('met', MET, [say('again')], [say('hello'), ask('help')])],
        ),
      ])
      const OUT = { action: 'has', body: 'otherwise' }
      expect(talk?.firstAsks?.place).toStrictEqual({
        path: [OUT, { action: 'met', body: 'otherwise' }],
        action: 'help',
      })
      expect(talk?.cases.map(({ asks }) => asks?.place)).toStrictEqual([
        { path: [{ action: 'has', body: 'then' }], action: 'more' },
        undefined,
      ])
    })

    await it('changes one text, and nothing else in the list', async () => {
      const written = withWords(TALK, 'please', { en: 'Please!' })
      const expected = JSON.stringify(TALK).replace('"text":"please"', '"text":{"en":"Please!"}')
      expect(JSON.stringify(written)).toBe(expected)
      expect(withWords(TALK, 'gone', 'x')).toStrictEqual(TALK)
    })

    await it('adds a line behind another, said by the same one, and takes one out', async () => {
      const named = withWords([when('has', BELL, [say('a', 'a', { speaker: 'Granny' })], [say('b')])], 'a', 'Oh')
      const made = withLineAfter(named, 'a')
      const line = talkOf(made.actions)?.cases[0].texts[1]
      expect(line).toStrictEqual({ id: made.id, type: 'show-text', text: '', speaker: 'Granny' })
      expect(withoutLine(made.actions, made.id)).toStrictEqual(named)
    })

    await it('asks for another item, and takes that one', async () => {
      const [block] = withCondition(TALK, 'has', { type: 'has-item', itemId: 'cake' }, []) as { then?: ActionData[] }[]
      expect(block.then?.[0]).toStrictEqual({ ...take, itemId: 'cake' } as ActionData)
      expect(talkOf(withCondition(TALK, 'met', BELL, []))?.cases[1].condition).toStrictEqual(BELL)
    })

    await it('asks one more question before the others, while blocks may nest deeper', async () => {
      const made = withCase(TALK, MET)
      expect(heard(made?.actions ?? [])?.slice(2)).toStrictEqual(['has: thanks', 'met: again'])
      expect(talkOf(made?.actions ?? [])?.cases[0].id).toBe(made?.id)
      expect(made?.actions.at(-1)).toStrictEqual(gold)
      let deep: readonly ActionData[] = TALK
      let count = 2
      for (let next = withCase(deep, MET); next; next = withCase(deep, MET)) {
        deep = next.actions
        count++
      }
      expect([count, mayAskMore(deep), withCase([say('a')], MET)]).toStrictEqual([BLOCK_MAX_DEPTH, false, null])
    })

    await it('takes one case out of anywhere, and tells what else goes with it', async () => {
      const top = withoutCase(TALK, 'has')
      expect(heard(top?.actions ?? [])).toStrictEqual(['hello please', 'met: again'])
      expect([top?.others, top?.texts]).toStrictEqual([[take, gold], [say('thanks')]])
      expect(top?.actions.at(-1)).toStrictEqual(gold)
      const inner = withoutCase(TALK, 'met')
      expect(heard(inner?.actions ?? [])).toStrictEqual(['hello please', 'has: thanks'])
      expect(inner?.others).toStrictEqual([])
      const last = withoutCase(inner?.actions ?? [], 'has')
      expect(last?.actions).toStrictEqual([say('hello'), say('please'), gold])
    })

    await it('takes nothing out that is no case', async () => {
      expect([withoutCase(TALK, 'gone'), withoutCase([gold], 'gold')]).toStrictEqual([null, null])
      expect(withoutCase([when('has', BELL, [gold], [say('hello')])], 'has')).toBe(null)
    })
  })
}
