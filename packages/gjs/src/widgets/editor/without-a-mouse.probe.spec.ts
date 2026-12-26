/**
 * What a mouse drags or picks, done with keys. Needs GTK and a display, so it
 * skips (counted as ignored) without them.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('without a mouse', async () => {
    const display = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./without-a-mouse.probe.ts') : null
    if (!display?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: sheet, cards, layers, pictures')
      return
    }

    await it('goes over the sheet of tiles, says where one is, and picks a tile', async () => {
      const { picked, said } = probe.onTheSheet([['Right'], ['Down'], ['Return']])
      expect(said).toStrictEqual(['2, 1: Water, marked', '2, 2: marked'])
      expect(picked).toStrictEqual(['5'])
    })

    await it('marks several tiles with Shift, picked when it is let go', async () => {
      const { picked } = probe.onTheSheet([
        ['Right', 'Shift'],
        ['Right', 'Shift'],
        ['Down', 'Shift'],
      ])
      expect(picked).toStrictEqual(['0', '3 × 2'])
    })

    await it('picks a tall tree whole with Enter, and just one tile of it with the menu key', async () => {
      const way = [['Right'], ['Right'], ['Right'], ['Down']] as const
      expect(probe.onTheSheet([...way, ['Return'], ['Return']]).picked).toStrictEqual(['7', '1 × 2', '7', '1 × 2'])
      expect(probe.onTheSheet([...way, ['Return'], ['Menu']]).picked).toStrictEqual(['7', '1 × 2', '7'])
      expect(probe.onTheSheet([...way, ['F10', 'Shift']]).picked).toStrictEqual(['7'])
    })

    await it('paints a tile with Enter, once for a key held down, and a block with Shift', async () => {
      expect(probe.onTheSheet([['Right'], ['Return'], ['Return']], 'paint').picked).toStrictEqual(['1'])
      expect(
        probe.onTheSheet(
          [
            ['Right', 'Shift'],
            ['Down', 'Shift'],
          ],
          'paint',
        ).picked,
      ).toStrictEqual(['0+1+4+5'])
      expect(probe.onTheSheet([['Right', 'Shift'], ['Return']], 'one').picked).toStrictEqual(['1'])
    })

    await it('passes a grid of tiles with one Tab, and stops once at each card', async () => {
      expect(probe.stopsInPalette(40)).toBe(1)
      expect(probe.stopsOnCards(3)).toBe(3)
    })

    await it('stops at the handle of the sheet on a phone', async () => {
      expect(probe.stopsInPhoneSheet()).toStrictEqual(['handle', 'button'])
    })

    await it('moves a card and keeps the keyboard on it', async () => {
      expect(probe.moveCard('a', ['Right', 'Right'])).toStrictEqual({ order: 'bca', focus: 'a' })
      expect(probe.moveCard('c', ['Up'])).toStrictEqual({ order: 'acb', focus: 'c' })
      expect(probe.moveCard('a', ['Left'])).toStrictEqual({ order: 'abc', focus: 'a' })
      expect(probe.moveCard('a', ['Right'], false).order).toBe('abc')
    })

    await it('moves a layer and keeps the keyboard on it', async () => {
      const { asked, focus } = probe.moveLayer('b', ['Up', 'Up', 'Down'])
      // Upwards in the list is towards the end: the last layer lies on top.
      expect(asked).toStrictEqual(['b 2', 'b 1'])
      expect(focus).toBe('b')
    })

    await it('moves a picture of an animation', async () => {
      expect(probe.movePicture(1, 'Left')).toStrictEqual(['1 → 0'])
      expect(probe.movePicture(1, 'Right')).toStrictEqual(['1 → 3'])
      expect(probe.movePicture(0, 'Left')).toStrictEqual([])
    })
  })
}
