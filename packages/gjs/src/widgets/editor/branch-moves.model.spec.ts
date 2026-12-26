import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { branchesBeside, fitsInto, moveIntoBranch, moveOut } from './branch-moves.model.ts'

const OWN = { depth: 0 }
const text = (id: string): ActionData => ({ id, type: 'show-text', text: id })
const ask = (id: string): ActionData => ({
  id,
  type: 'ask',
  prompt: 'Will you help me?',
  options: [
    { id: 'yes', label: 'Yes', actions: [text(`${id}-thanks`)] },
    { id: 'no', label: 'No', actions: [] },
  ],
})
const when = (id: string, then: ActionData[] = [], otherwise?: ActionData[]) =>
  ({ id, type: 'if', condition: { type: 'has-item', itemId: 'bell' }, then, otherwise }) as ActionData
const repeat = (id: string, actions: ActionData[] = []): ActionData => ({ id, type: 'repeat', times: 2, actions })
const ids = (list: readonly ActionData[] = []) => list.map(({ id }) => id)

export default async () => {
  await describe('A card in and out of a branch', async () => {
    await it('goes into the branches of the block right before and right after it, no others', async () => {
      const list = [repeat('far'), when('a'), text('card'), repeat('b')]
      const beside = branchesBeside(list, 2, OWN)
      expect(beside.map(({ block, body }) => [block.id, body])).toStrictEqual([
        ['a', 'then'],
        ['a', 'otherwise'],
        ['b', 'actions'],
      ])
      expect(branchesBeside([text('x'), text('y')], 0, OWN)).toStrictEqual([])
    })

    await it('takes a question into "Otherwise" and out of it again, in the order things happen', async () => {
      const list = [when('if', [], [text('old')]), ask('question'), when('next', [text('new')])]
      const [, otherwise, , last] = branchesBeside(list, 1, OWN)
      expect([otherwise.fits, last.body]).toStrictEqual([true, 'otherwise'])
      moveIntoBranch(list, 1, otherwise)
      expect(ids(list)).toStrictEqual(['if', 'next'])
      expect(ids((list[0] as { otherwise?: ActionData[] }).otherwise)).toStrictEqual(['old', 'question'])
      expect(list.every(isActionData)).toBe(true)

      moveOut(list, [{ action: 'if', body: 'otherwise' }], 1)
      expect(ids(list)).toStrictEqual(['if', 'question', 'next'])
      moveIntoBranch(list, 1, branchesBeside(list, 1, OWN)[2])
      expect(ids((list[1] as { then: ActionData[] }).then)).toStrictEqual(['question', 'new'])
    })

    await it('makes the "Otherwise" that is not there yet', async () => {
      const list = [when('if'), text('card')]
      moveIntoBranch(list, 1, branchesBeside(list, 1, OWN)[1])
      expect(ids((list[0] as { otherwise?: ActionData[] }).otherwise)).toStrictEqual(['card'])
    })

    await it('puts a question into an answer, and nothing too deep', async () => {
      const fits = (card: ActionData, place = OWN) =>
        branchesBeside([ask('q'), card], 1, place).map((branch) => branch.fits)
      expect(fits(text('t'))).toStrictEqual([true, true])
      expect(fits(ask('second'))).toStrictEqual([true, true])
      expect(fits(when('w', [ask('second')]))).toStrictEqual([true, true])
      expect(fits(ask('second'), { depth: 7 })).toStrictEqual([false, false])
      expect(fitsInto(repeat('r'), { depth: 7 })).toBe(true)
      expect(fitsInto(repeat('r', [repeat('s')]), { depth: 7 })).toBe(false)
    })
  })
}
