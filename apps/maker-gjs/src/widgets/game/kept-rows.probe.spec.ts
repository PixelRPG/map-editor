/** The lists of the Game page keep the row under the finger. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the lists of the Game page', async () => {
    const probe = isGjs ? await import('./kept-rows.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: rows stay when a friend changes something')
      return
    }

    await it('tells a row what changed and makes only new ones', async () => {
      const list = probe.openList('a1 b1')
      list.show('a2 c1 b1')
      expect(list.titles()).toStrictEqual(['a2', 'c1', 'b1', '+'])
      expect(list.made()).toBe(3)
      list.show('')
      expect(list.titles()).toStrictEqual(['+'])
      list.close()
    })

    await it('moves one row when one row moved, up or down', async () => {
      expect(probe.moved('abcde', 'bcdea')).toStrictEqual(['a'])
      expect(probe.moved('abcde', 'eabcd')).toStrictEqual(['e'])
      expect(probe.moved('abcde', 'acbde').length).toBe(1)
      expect(probe.moved('abcde', 'abxcde')).toStrictEqual([])
      expect(probe.moved('abcde', 'edcba').length > 0).toBe(true)
    })

    await it('keeps the keyboard on the row, also one that moves, and beside one that goes', async () => {
      const list = probe.openList('a b c')
      list.focusOn('b')
      list.show('x a b2 c')
      expect(list.focused()).toBe('b2')
      list.show('b x a c')
      expect(list.focused()).toBe('b')
      list.show('x a c')
      expect(list.focused()).toBe('x')
      list.close()
    })

    await it('keeps a flag open, with its places, and renames what it is called now', async () => {
      const { open, inside, signStays, renamed } = probe.flagAcrossAFriendsEdit()
      expect(open).toBe(true)
      expect(inside).toStrictEqual(['Chest', 'Sign', 'Rename flag'])
      expect(signStays).toBe(true)
      expect(renamed).toStrictEqual(['New'])
    })

    await it('keeps a credit and the row that adds one', async () => {
      const { titles, stays } = probe.creditsAcrossAFriendsEdit()
      expect(titles).toStrictEqual(['Ben', 'Mira', 'Add someone'])
      expect(stays).toBe(true)
    })
  })
}
