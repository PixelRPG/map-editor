import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { actionSummary, defaultAction } from './event-action-model.ts'
import { setSign, setSignPicture, setSignTarget, type ShowSignAction, showsNoSign } from './show-sign.model.ts'

const own: ShowSignAction = { id: 'a', type: 'show-sign', target: 'this', sign: 'heart' }
const over = (targetPlacementId: string): ShowSignAction => ({ ...own, target: 'placement', targetPlacementId })
const BELL = { spriteSetId: 'bells', spriteId: 3 }

export default async () => {
  await describe('the "Show something over a head" step', async () => {
    await it('begins as a heart over whoever has the list, and somebody else can be picked', async () => {
      expect(defaultAction('show-sign', 'a')).toStrictEqual(own)
      expect(isActionData(own)).toBe(true)
      expect(setSignTarget(own, 'this')).toBe(own)
      expect(setSignTarget(own, 'placement')).toStrictEqual(over(''))
      expect(setSignTarget(over('owl'), 'player')).toStrictEqual({ ...own, target: 'player' })
    })

    await it('has a picture of the game only as long as it shows one', async () => {
      const bell = setSignPicture(setSign(own, 'own'), BELL)
      expect(bell).toStrictEqual({ ...own, sign: 'own', ...BELL })
      expect(setSign(bell, 'own')).toBe(bell)
      expect(setSign(bell, 'note')).toStrictEqual({ ...own, sign: 'note' })
    })

    await it('is named by what one sees and over whom', async () => {
      const title = (action: ActionData) =>
        actionSummary(action, String, String, undefined, String, String, String, (id) => (id === 'owl' ? 'Owl' : null))
      const newer = { ...own, sign: 'fireworks' } as never
      expect([own, setSignTarget(own, 'player'), over('owl'), over('gone'), over(''), newer].map(title)).toStrictEqual([
        'heart over this thing',
        'heart over the player',
        'heart over Owl',
        'heart over a thing that was removed',
        'heart over …',
        'From a newer version',
      ])
    })

    await it('says when the game would show nothing', async () => {
      const cases = [own, setSign(own, 'own'), setSignPicture(own, BELL), { ...own, sign: 'fireworks' } as never]
      expect(cases.map(showsNoSign)).toStrictEqual([false, true, false, true])
    })
  })
}
