/** When a text field stores, and what it shows then. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('project field', async () => {
    const probe = isGjs ? await import('./project-field.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: when a field stores')
      return
    }

    for (const how of ['leave', 'enter', 'finish', 'hide'] as const) {
      await it(`stores whole words, once (${how})`, async () => {
        const result = probe.typeAndLeave('Signpost', { isName: false, how })
        expect(result).toStrictEqual({ whileTyping: 0, stored: ['Signpost'], shown: 'Signpost' })
      })
    }

    await it('gives an emptied name its old words back, and trims one', async () => {
      const asName = (typed: string) => probe.typeAndLeave(typed, { isName: true, how: 'leave' })
      expect(asName('  ')).toStrictEqual({ whileTyping: 0, stored: [], shown: 'Sign' })
      expect(asName(' Post ')).toStrictEqual({ whileTyping: 0, stored: ['Post'], shown: 'Post' })
      expect(probe.typeAndLeave('', { isName: false, how: 'leave' }).stored).toStrictEqual([''])
    })

    await it('shows what counts once the words stored from it were written over', async () => {
      expect(probe.wordsFromOutside('Signpost')).toBe('Post')
      expect(probe.wordsFromOutside('Signpost', 's')).toBe('Signposts')
      expect(probe.wordsFromOutside(null)).toBe('Sign')
    })

    await it('says at the field that somebody else changed it, and hands out the other words', async () => {
      const told = { before: null, hasCursor: true, after: null }
      const theirs = 'Changed meanwhile: “Post”'
      const mine = 'Changed meanwhile. You wrote: “Mine”'
      const two = probe.wordsOfTwo
      expect(two('Mine', 'typing', false)).toStrictEqual({
        ...told,
        says: theirs,
        shown: 'Mine',
        stored: ['Mine'],
        over: [true],
      })
      expect(two('Mine', 'typing', true)).toStrictEqual({ ...told, says: theirs, shown: 'Post', stored: [], over: [] })
      expect(two('Mine', 'enter', false)).toStrictEqual({
        ...told,
        says: mine,
        shown: 'Post',
        stored: ['Mine'],
        over: [false],
      })
      expect(two('Mine', 'enter', true)).toStrictEqual({
        ...told,
        says: mine,
        shown: 'Mine',
        stored: ['Mine', 'Mine'],
        over: [false, true],
      })
      expect(two('Post', 'typing', false).says).toBe(null)
    })

    await it('says it in the row that takes the place of the old one too', async () => {
      expect(probe.noteInTheNewRow('typing')).toStrictEqual({ says: 'Changed meanwhile: “Post”', shown: 'Mine' })
      expect(probe.noteInTheNewRow('enter')).toStrictEqual({
        says: 'Changed meanwhile. You wrote: “Mine”',
        shown: 'Post',
      })
    })

    await it('may redraw the row the cursor goes to', async () => {
      expect(probe.leaveForARowThatGoes()).toBe(1)
    })

    await it('leaves a number alone while the cursor is in its row', async () => {
      expect(probe.numberFromOutside()).toStrictEqual([3, 7])
    })
  })
}
