/** From a game that does not open any more to how it was yesterday. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a game as it used to be', async () => {
    const probe = isGjs ? await import('./earlier-days.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a broken game opens as it was yesterday')
      return
    }

    const opens = async () => {
      expect(await probe.backToYesterday()).toStrictEqual({
        offered: 'How it used to be',
        rows: 1,
        maps: { broken: 2, copy: 1 },
        isOtherFolder: true,
      })
    }
    // Four times a game is read from disk, more slowly on a busy machine.
    await it('is offered when it does not open, and opens as a game of its own', opens, 30_000)

    const offersFresh = async () => {
      expect(await probe.freshAfter()).toStrictEqual({
        'Not now': 1,
        Escape: 1,
        'the list, closed': 1,
        'the list, a day opened': 0,
        'an own game': 0,
      })
    }
    await it('leaves "Start fresh" to a broken example when nobody wants an earlier day', offersFresh, 60_000)

    await it('calls a day as a child does', async () => {
      expect(probe.dayNames()).toStrictEqual(['Yesterday', 'Saturday', '19 December', '30 December 2025'])
    })
  })
}
