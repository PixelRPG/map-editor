/** The row of the ground brushes with those somebody made. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the row of the ground brushes', async () => {
    const probe = isGjs ? await import('./ground-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row of the ground brushes')
      return
    }
    const { openRow, OF_SHEET, OWN } = probe
    const names = (places: readonly { readonly name: string }[]) => places.map(({ name }) => name)

    for (const isSmall of [false, true]) {
      const where = isSmall ? 'on a phone' : 'beside a map'
      await it(`has one's own behind all others ${where}, and moves none of these`, async () => {
        const row = await openRow(isSmall)
        await row.show(OF_SHEET)
        const before = row.places(OF_SHEET)
        await row.show([...OF_SHEET, ...OWN])
        const after = row.places([...OF_SHEET, ...OWN])
        expect(after.slice(0, before.length)).toStrictEqual(before)
        const ofSheet = ['Path', 'Pond', 'Tilled soil', 'Fence']
        const own = ['Red carpet', 'Moss', 'Lava']
        expect(names(after)).toStrictEqual(['+', ...ofSheet, ...own])
        expect(await row.bringIntoSight('Lava')).toBe(true)
        row.close()
      })
    }

    await it('has the way to draw first in the row above, and no bar across the words on a phone', async () => {
      for (const isSmall of [false, true]) {
        const row = await openRow(isSmall)
        await row.show(OF_SHEET)
        expect(row.above()).toStrictEqual({
          begins: 'win.draw-tiles',
          isWhole: true,
          hasWalls: !isSmall,
          hasBars: [!isSmall, !isSmall],
        })
        row.close()
      }
    })

    await it('keeps the button for a new one in its place, whatever comes into the hand', async () => {
      const row = await openRow(true)
      await row.show(OF_SHEET)
      const [before] = row.places(OF_SHEET)
      await row.holdLarge()
      expect(row.places(OF_SHEET)[0]).toStrictEqual(before)
      row.close()
    })

    await it('is as it was without any, and has room for its bar with some', async () => {
      const row = await openRow(false)
      await row.show(OF_SHEET)
      const [height, room] = [row.height(), row.roomForBar()]
      await row.show([...OF_SHEET, ...OWN])
      expect(row.roomForBar() >= 12).toBe(true)
      await row.show(OF_SHEET)
      expect([row.height(), row.roomForBar()]).toStrictEqual([height, room])
      row.close()
    })

    await it('has one brush in the hand, whichever of the two it is from', async () => {
      const row = await openRow(false)
      await row.show([...OF_SHEET, ...OWN])
      row.tap('Moss')
      expect(row.heard).toStrictEqual(['Moss'])
      row.arm('Pond')
      expect(row.active()).toStrictEqual(['Pond', null])
      row.arm('Moss')
      expect(row.active()).toStrictEqual([null, 'Moss'])
      row.arm(null)
      expect([row.active(), row.heard]).toStrictEqual([[null, null], ['Moss']])
      row.close()
    })
  })
}
