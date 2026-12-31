/** The world must not be laid out from inside GTK's layout pass. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('world canvas', async () => {
    const probe = isGjs ? await import('./atlas-canvas.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the first fit waits for the layout pass to end')
      return
    }

    await it('fits after the layout pass that brought its size, not inside it', async () => {
      const { during, after } = probe.fitOnFirstSize()
      expect(during).toBe(1)
      expect(after !== 1).toBe(true)
    })

    await it('shows a whole world of 30 maps, each beside its neighbours', async () => {
      expect(probe.fitOfThirtyMaps()).toStrictEqual({ fits: true, keepsRows: true })
    })

    await it('tells each map what of it is seen', async () => {
      const { afar, closeUp } = probe.seenOfTwoMaps()
      expect(afar).toStrictEqual([1, 1])
      expect([(closeUp[0] ?? 1) < 1, closeUp[1]]).toStrictEqual([true, null])
    })

    await it('begins below the header where a world is too high for its window', async () => {
      expect(probe.topOfAHighWorld() >= 48).toBe(true)
    })

    await it('keeps every map in view when one of them is focused', async () => {
      const { focused, fitted } = probe.cameraAfterFocus(false)
      expect(focused).toBe(fitted)
    })

    await it('centres the focused map once somebody zoomed', async () => {
      const { focused, fitted } = probe.cameraAfterFocus(true)
      expect(focused < fitted).toBe(true)
    })

    await it('puts a new map where one looks, or beside the map it is for, on no other card', async () => {
      const good = { atOnce: true, isClear: true, isBeside: true }
      expect(probe.newMapInAWorld({ x: 400, y: 300 }, 1)).toStrictEqual(good)
      // Here the cards are drawn a little bigger than they are.
      expect(probe.newMapInAWorld({ x: 900, y: 500 }, 0.4)).toStrictEqual(good)
      // No room between the maps: it lies at the edge of them all.
      expect(probe.newMapInAWorld({ x: 160, y: 110 }, 1).isClear).toBe(true)
    })

    await it('lifts the lowest card above a bar, and does not move when that comes or goes', async () => {
      // More than the free edge around the world.
      expect(probe.lowestCardAndABar(240)).toStrictEqual({ comes: 0, goes: 0, free: 240, picked: 240 })
    })

    await it('shows which line was pressed while its menu is open', async () => {
      const [before, during, after] = probe.linesThatStandOut()
      expect(before).toStrictEqual([true, true, false])
      expect(during).toStrictEqual([false, true, false])
      expect(after).toStrictEqual(before)
    })

    await it('keeps the card somebody may be dragging when a friend changes a map', async () => {
      expect(probe.cardsAfterAFriendWorked()).toStrictEqual({ kept: [true, true], names: ['Den', 'a'] })
    })

    await it('shows the whole name above a small map', async () => {
      expect(probe.isLongNameCut()).toBe(false)
    })

    await it('opens a focused map with one press of Enter or Space', async () => {
      expect(probe.opensFromKeyboard()).toBe(1)
    })
  })
}
