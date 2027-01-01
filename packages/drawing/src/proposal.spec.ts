import { describe, expect, it } from '@gjsify/unit'

import { changeBetween, withChange } from './change.ts'
import { drawing } from './drawing.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { leftToTake, ProposalInHand, ProposalState } from './proposal.ts'

const COLOURS = { r: '#d2504f', b: '#3a6fb0' }
const picture = (...rows: string[]) => pictureOf(drawing(rows, COLOURS))
const letters = (of: Picture) =>
  Array.from({ length: of.height }, (_, y) =>
    Array.from({ length: of.width }, (_x, x) => {
      const colour = colourAt(of, x, y)
      return Object.entries(COLOURS).find(([, one]) => one === colour)?.[0] ?? '.'
    }).join(''),
  )
const BASE = picture('r...', '....')
const PROPOSED = picture('.bb.', '..b.')
const CHANGE = changeBetween(BASE, PROPOSED)

export default async () => {
  await describe('what somebody proposes for a picture', async () => {
    await it('is only what they changed: one stroke of our own elsewhere stays', async () => {
      const now = picture('r..r', '....')
      expect(letters(withChange(now, leftToTake(CHANGE, now)))).toStrictEqual(['.bbr', '..b.'])
    })

    await it('is taken in the marked part alone, which may hang over the edge', async () => {
      const part = { row: 0, column: 2, width: 9, height: 9 }
      const some = withChange(BASE, leftToTake(CHANGE, BASE, part))
      expect(letters(some)).toStrictEqual(['r.b.', '..b.'])
      expect(leftToTake(CHANGE, some, part).cells.length).toBe(0)
      expect(leftToTake(CHANGE, some).cells.length).toBe(2)
    })

    await it('is taken in two parts, and an undo of each of them asks again', async () => {
      const hand = new ProposalInHand(CHANGE)
      const some = withChange(BASE, leftToTake(CHANGE, BASE, { row: 0, column: 2, width: 2, height: 2 }))
      hand.took(BASE, some)
      expect([hand.state, hand.isOpen(some)]).toStrictEqual([ProposalState.Part, true])
      hand.took(some, PROPOSED)
      expect([hand.state, hand.isOpen(PROPOSED)]).toStrictEqual([ProposalState.Taken, false])
      expect([hand.stepped(some), hand.state]).toStrictEqual([true, ProposalState.Part])
      expect([hand.stepped(BASE), hand.state]).toStrictEqual([true, ProposalState.Open])
      expect([hand.stepped(some), hand.stepped(PROPOSED), hand.state]).toStrictEqual([true, true, ProposalState.Taken])
    })

    await it('stays taken whatever is drawn on it then', async () => {
      const hand = new ProposalInHand(CHANGE)
      hand.took(BASE, PROPOSED)
      const over = picture('.br.', '..b.')
      expect([hand.stepped(over), hand.isOpen(over), hand.state]).toStrictEqual([false, false, ProposalState.Taken])
    })

    await it('is asked again after a no', async () => {
      const hand = new ProposalInHand(CHANGE)
      hand.turnDown()
      expect(hand.isOpen(BASE)).toBe(false)
      hand.askAgain()
      expect([hand.state, hand.isOpen(BASE)]).toStrictEqual([ProposalState.Open, true])
    })
  })
}
