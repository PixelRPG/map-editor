/**
 * What the Look section marks and what a tap on it sends, on real widgets.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Look section', async () => {
    const probe = isGjs ? await import('./look-section.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: marks and taps')
      return
    }
    const look = probe.openLook()

    await it('names every skin and colour, each with a place big enough for a finger', async () => {
      look.show(undefined)
      expect(look.names('skins')).toStrictEqual(['Plain', 'Paper', 'Wood', 'Night'])
      expect(look.names('tints')).toStrictEqual([
        'No colour',
        'Red',
        'Orange',
        'Yellow',
        'Green',
        'Turquoise',
        'Blue',
        'Purple',
        'Pink',
      ])
      expect(look.smallest() >= 44).toBe(true)
    })

    await it('sends what is tapped', async () => {
      look.tap('skins', 'Wood')
      look.tap('tints', 'Blue')
      look.tap('tints', 'No colour')
      expect(look.sent).toStrictEqual(['skin wood', 'tint #3584e4', 'tint '])
    })

    await it('marks one of each, and follows an edit from elsewhere', async () => {
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Plain'], ['No colour']])
      look.show({ base: 'night', tint: '#3584e4' })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Night'], ['Blue']])
    })

    await it('shows what it does not offer for as long as the project has it', async () => {
      look.show({ base: 'of-tomorrow', tint: '#123456' })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Unknown'], ['Own colour']])
      look.show({ base: 'paper', image: { id: 'sheet', path: 'ui/sheet.png', type: 'image' } })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Own picture'], ['No colour']])
      look.show({ base: 'paper' })
      expect(look.chosen('skins')).toStrictEqual(['Paper'])
      expect([look.names('skins').length, look.names('tints').length]).toStrictEqual([4, 9])
    })
    look.close()
  })
}
