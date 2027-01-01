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

    await it('gives a new item the picture its name says, until somebody chooses one', async () => {
      expect(await probe.pictureOfForm(true, {}, ['Fish', 'Zorp', 'Coin'])).toStrictEqual({
        shown: [1, 0, 2],
        picked: 2,
      })
      // Back from the map: the name's picture goes on following it, a chosen one does not.
      const town = { name: 'Fish', spriteSetId: 'town' }
      expect((await probe.pictureOfForm(true, { ...town, spriteId: 1 }, ['Coin'])).shown).toStrictEqual([2])
      expect((await probe.pictureOfForm(true, { ...town, spriteId: 2 }, ['Fish'])).shown).toStrictEqual([2])
    })

    await it('leaves the look of an item there is alone, and offers a few pictures if it has none', async () => {
      const old = { name: 'Net', spriteSetId: 'town', spriteId: 2 }
      expect(await probe.pictureOfForm(false, old, ['Fish'])).toStrictEqual({ shown: [2], picked: null })
      expect(await probe.pictureOfForm(false, { name: 'Net' }, ['Fish'])).toStrictEqual({ shown: [0], picked: 2 })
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

    await it('tells whoever draws on the picture whether the game has the item with it already', async () => {
      expect(await probe.pencilOnPicture(false)).toStrictEqual([true])
      // A new one has a few pictures to choose from as well.
      expect(await probe.pencilOnPicture(true)).toStrictEqual([false, false])
    })

    await it('shows clothes on a hero once somebody chose a picture, and on others only when told to', async () => {
      const { states, saved } = probe.dressingFigures()
      const owl = ['Owl', 'There are no clothes of this size in the game yet.', false]
      expect(states).toStrictEqual([
        { says: 'Nobody sees this yet.', rows: [['Nia', 'Choose a picture', true], owl] },
        // In the closed row nothing is made yet: a game may have a hundred figures.
        { says: '', rows: [['Nia', '', false], owl] },
        { says: '', rows: [['Nia', '', false], owl, ['Granny', '', true]] },
        { says: '', rows: [['Nia', '', false], owl, ['Granny', '', false]] },
      ])
      expect(saved).toStrictEqual([{ figure: 'granny', spriteSetId: 'apron' }])
    })

    await it('writes on an item what a player reads first, in every language, whatever else the item does', async () => {
      expect(probe.writingOnItem()).toStrictEqual({
        written: [{ type: 'show-text', text: 'Come at noon.' }],
        isOffered: true,
        drunk: [
          { type: 'show-text', text: { en: 'Drink me', de: 'Trink mich' } },
          { type: 'heal', amount: 1 },
        ],
      })
    })
  })
}
