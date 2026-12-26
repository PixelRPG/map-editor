/**
 * What the item form does when somebody else removes the item while it is
 * open. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('item form — the item is gone', async () => {
    const probe = isGjs ? await import('./item-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: saving an item somebody removed')
      return
    }

    await it('stays open and says so, and saves again once the item is back', async () => {
      const [open, gone, pressedAgain, back, saved] = probe.savingAGoneItem()
      expect(open).toStrictEqual({ told: false, maySave: true, asked: 0, closed: false })
      expect(gone).toStrictEqual({ told: true, maySave: false, asked: 1, closed: false })
      expect(pressedAgain).toStrictEqual(gone)
      expect(back).toStrictEqual({ told: false, maySave: true, asked: 1, closed: false })
      expect(saved.asked).toBe(2)
    })

    await it('starts in the name of a new item, and not in that of an old one', async () => {
      expect(probe.firstLetterGoesTo('')).toBe('Name')
      expect(probe.firstLetterGoesTo('Key')).toBe(null)
    })

    await it('names an item in every language, with one switch for all its texts', async () => {
      expect(probe.namingItem()).toStrictEqual({
        isRefused: true,
        maySave: true,
        shown: '',
        saved: { name: 'Key', otherNames: { de: 'Schlüssel' } },
      })
    })

    await it('shows which picture the item has, and takes it away again', async () => {
      expect(await probe.pictureOfItem()).toStrictEqual({
        before: { says: 'Sword pictures', canTakeAway: true, asksForANumber: false },
        after: { says: 'Not chosen yet', canTakeAway: false, asksForANumber: false },
        saved: { spriteSetId: '', spriteId: 0 },
      })
    })

    await it('writes on an item what a player reads first, in every language, whatever else the item does', async () => {
      expect(probe.writingOnItem()).toStrictEqual({
        written: [{ id: 'show-text-1', type: 'show-text', text: 'Come at noon.' }],
        isOffered: true,
        drunk: [
          { id: 'show-text-1', type: 'show-text', text: { en: 'Drink me', de: 'Trink mich' } },
          { id: 'heal', type: 'heal', amount: 1 },
        ],
      })
    })
  })
}
