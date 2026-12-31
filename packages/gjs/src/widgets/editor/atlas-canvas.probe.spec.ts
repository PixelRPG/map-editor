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

    await it('leaves a map where the finger lets go of it, and all others where they are', async () => {
      for (const id of ['4', 'aside', '0']) {
        for (const zoom of [1, 3]) {
          const { off, others, saved } = probe.dragInAWindow(id, [800, 500], [-200 * zoom, 12 * zoom], zoom)
          expect(saved.length).toBe(2)
          expect([id, zoom, off < 1.5]).toStrictEqual([id, zoom, true])
          expect([id, zoom, others < 1.5]).toStrictEqual([id, zoom, true])
        }
      }
    })

    await it('saves the same place from every window', async () => {
      const wide = probe.dragInAWindow('4', [1000, 700], [-400, 30], 2).saved
      expect(probe.dragInAWindow('4', [360, 600], [-400, 30], 2).saved).toStrictEqual(wide)
    })

    await it('does not move what one sees when a friend adds or moves a map', async () => {
      const moved = probe.viewWhileAFriendWorks()
      expect(moved.map((px) => px < 1.5)).toStrictEqual([true, true, true])
    })

    await it('keeps what is under the fingers there in every step of a pinch', async () => {
      expect(probe.driftOfAPinch() < 1.5).toBe(true)
    })

    await it('shows the same place again in a window of another size', async () => {
      // The names of the first window reached a little further.
      expect(probe.cameraInAnotherWindow() < 12).toBe(true)
    })

    await it('stays at the start until somebody scrolls, and then where they are, in every window', async () => {
      const { framed, kept } = probe.framedUntilSomebodyScrolls()
      expect(framed).toStrictEqual([true, true, false])
      expect(kept < 1.5).toBe(true)
    })

    await it('says when somebody moves the view, and not when it moves by itself', async () => {
      const said = { itself: false, tap: false, pan: true, held: true, rest: true }
      expect(probe.movesSaid()).toStrictEqual(said)
    })

    await it('comes to rest at whole px after a pinch beyond the own size of the maps', async () => {
      const { during, after, below } = probe.zoomAfterAPinch()
      expect([during, after, below].map((zoom) => Math.round(zoom * 100))).toStrictEqual([170, 200, 70])
    })

    await it('goes by whole steps of the wheel beyond the own size, and stops there both ways', async () => {
      const zooms = probe.zoomByTheWheel().map((zoom) => Math.round(zoom * 100))
      expect(zooms).toStrictEqual([100, 100, 100, 200, 200, 100, 91])
    })

    await it('shows a map and no empty ground in its own size', async () => {
      expect(probe.mapInItsOwnSize()).toStrictEqual({ zoom: 1, seen: [false, true] })
    })

    await it('says at which spot a map is opened: what was tapped, or what one sees', async () => {
      // A map of 40 by 30 tiles.
      expect(probe.spotsOfOpening()).toStrictEqual({
        tap: { x: 10, y: 15, zoom: 2 },
        key: { x: 20, y: 15, zoom: 2 },
        whole: null,
      })
    })

    await it('shows all maps above the buttons', async () => {
      expect(probe.fitAboveButtons(90) >= 0).toBe(true)
    })

    await it('keeps the names of lines out from under the header and the buttons', async () => {
      const { names, chips, hidden } = probe.namesUnderTheHeader()
      expect([names > 10, chips > 10]).toStrictEqual([true, true])
      expect(hidden).toStrictEqual([])
    })

    await it('opens at its start also when it is hidden and shown again meanwhile', async () => {
      const { zoom, ready, isFramed } = probe.startOfAWorldHiddenAtOnce()
      expect(zoom === 1).toBe(false)
      expect({ ready, isFramed }).toStrictEqual({ ready: [false, true], isFramed: true })
    })

    await it('leaves out a name that has no room, and says it otherwise', async () => {
      const { hidden, answer, named, near } = probe.mapWithoutRoomForItsName()
      expect(hidden > 0 && named > 0 && near).toBe(true)
      expect(answer).toStrictEqual(answer.map(() => ({ above: 0, says: true })))
    })

    await it('names the far end of a line at the edge only for the map that is chosen', async () => {
      expect(probe.chipsAtTheEdge()).toStrictEqual([false, true])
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
