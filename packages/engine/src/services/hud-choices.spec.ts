import { describe, expect, it } from '@gjsify/unit'

import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import type { ProjectUi, UiHud } from '../types/data/index.ts'
import { chosenHudSlots, uiHudErrors } from './hud-choices.ts'
import { projectUiWarnings } from './ui-skin.ts'

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }
const COINS: HudSlotSpec = { id: 'coins', kind: 'counter', icon: 'coin', anchor: 'top-left', order: 1 }
const DECLARED = [COINS, HEARTS]

export default async () => {
  await describe('chosenHudSlots', async () => {
    await it('is what the systems declare, in order, when the project says nothing', async () => {
      const silent: (UiHud | undefined)[] = [undefined, {}, { hearts: {} }, { stamina: { hidden: true } }]
      for (const hud of silent) {
        expect(chosenHudSlots(DECLARED, hud)).toStrictEqual([HEARTS, COINS])
      }
    })

    await it('leaves a hidden slot out and hangs a moved one elsewhere', async () => {
      expect(chosenHudSlots(DECLARED, { hearts: { hidden: true } })).toStrictEqual([COINS])
      expect(chosenHudSlots(DECLARED, { hearts: { hidden: false, anchor: 'bottom' } })).toStrictEqual([
        { ...HEARTS, anchor: 'bottom' },
        COINS,
      ])
      expect(HEARTS.anchor).toBe('top-left')
    })

    await it('takes an unusable choice from a hand-edited file for none', async () => {
      for (const hud of ['dark', null, ['hearts'], { hearts: 3 }, { hearts: { hidden: 'yes', anchor: 'center' } }]) {
        expect(chosenHudSlots(DECLARED, hud as never)).toStrictEqual([HEARTS, COINS])
      }
    })
  })

  await describe('uiHudErrors', async () => {
    await it('accepts slots and keys it does not know, and names what is malformed', async () => {
      expect(uiHudErrors({ stamina: { hidden: true, size: 2 }, hearts: { anchor: 'top' } })).toStrictEqual([])
      expect(uiHudErrors({ hearts: { hidden: 1, anchor: 'left' }, coins: true })).toHaveLength(3)
      expect(uiHudErrors(null)).toHaveLength(1)
    })

    await it('is part of what a load reports, beside the skin', async () => {
      const ui = { hud: { hearts: true }, skin: { base: 'plain', tint: 'red' } }
      expect(projectUiWarnings(ui as unknown as ProjectUi)).toHaveLength(2)
      expect(projectUiWarnings({ hud: { hearts: { hidden: true } } })).toStrictEqual([])
    })
  })
}
