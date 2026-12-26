/** "New thing" from the map: where one is after closing it, after making one, and what is said. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('"New thing" above the map', async () => {
    const probe = await import('./new-thing-place.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: closing "New thing" on the map')
      return
    }

    await it('stays on the map with the thing in the hand, and then with the thing chosen', async () => {
      const { start, above, closed, made, down, order } = await probe.placesOfNewThing()
      expect(start).toBe('map')
      expect(above).toStrictEqual(['New thing', 'map'])
      expect(closed).toBe('map')
      expect(made).toStrictEqual(['map', 'object'])
      expect(down).toStrictEqual(['map', 'selected'])
      // The half-open sheet of a phone shows the first rows: not those that lead away.
      expect(order).toStrictEqual(['Dialogue', 'Edit in Library'])
    }, 60_000)

    await it('says what it changed and what to do in one message, and Undo empties the hand', async () => {
      const { enemy, undone, gate } = await probe.wordsOfNewThing()
      const putItThere = /\n(Click|Tap) the map to put it there\.$/
      expect(enemy.filter((words) => putItThere.test(words)).length).toBe(1)
      expect(undone).toStrictEqual([true, null])
      expect(gate.filter((words) => putItThere.test(words)).length).toBe(1)
    }, 60_000)

    await it('marks the thing blue only while a tap would put it down', async () => {
      const { seen, found } = await probe.markedWithEachTool()
      const [made, pencil, back] = seen
      expect(made).toStrictEqual([made[0], made[0]])
      expect(pencil).toStrictEqual(['Choose a thing'])
      expect(back).toStrictEqual(made)
      expect(found).toStrictEqual(['Bush 7', 'object', 'Bush 7', 'Bush 7'])
    }, 60_000)

    await it('speaks of a thing that was changed only when it is the chosen one', async () => {
      expect(await probe.shownAfterEdits()).toStrictEqual({ pointed: true, unchosen: null, chosen: true })
    }, 60_000)
  })
}
