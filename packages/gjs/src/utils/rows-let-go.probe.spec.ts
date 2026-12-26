/** Rows that are drawn again after every edit must be free to go. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('rows that are drawn again', async () => {
    const probe = isGjs ? await import('./rows-let-go.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('lets go of the card of every action', async () => {
      expect(await probe.actionCardsThatStay()).toStrictEqual([])
    })

    await it('lets go of a list with any action in it', async () => {
      expect(await probe.actionListsThatStay()).toStrictEqual([])
    })

    await it('lets go of every kind of condition', async () => {
      expect(await probe.conditionsThatStay()).toStrictEqual([])
    })

    await it('lets go of a single card that is replaced', async () => {
      expect(await probe.replacedCardsAlive()).toBe(0)
    })

    await it('lets go of the steps of a walk', async () => {
      expect(await probe.stepRowsAlive()).toBe(0)
    })

    await it('lets go of the editor of every ability', async () => {
      expect(await probe.abilitiesThatStay()).toStrictEqual([])
    })

    await it('lets go of the groups that are more than one ability', async () => {
      expect(await probe.groupsThatStay()).toStrictEqual([])
    })
  })
}
