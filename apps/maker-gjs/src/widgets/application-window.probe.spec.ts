/**
 * The window's calls to its own actions against a real window: it is a
 * `Gio.ActionGroup`, where `activate_action` finds no `win.` name.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('application window', async () => {
    const probe = isGjs ? await import('./application-window.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the window reaches its own actions')
      return
    }

    await it('undoes from the "Deleted" toast', async () => {
      expect(probe.undoFromToast({ later: false })).toStrictEqual(['undo'])
    })

    await it('does not undo a later step from it', async () => {
      expect(probe.undoFromToast({ later: true })).toStrictEqual([])
    })

    await it('offers the way back from Full view only while it is on', async () => {
      expect(probe.fullViewToast()).toStrictEqual([1, 0])
    })

    await it('shows a deleted zone’s name as typed, not as markup', async () => {
      const shown = probe.zoneDeletedToast('<Pond> & $& co')
      expect(shown.useMarkup).toBe(false)
      expect(shown.title.includes('<Pond> & $& co')).toBe(true)
    })

    await it('arms the object brush from "Place on map"', async () => {
      expect(probe.armFromPlace()).toStrictEqual(['set-object-brush hero', 'set-object-brush chest'])
    })

    await it('asks for the key once its gate is placed, and arms it from there', async () => {
      expect(probe.hideTheKey()).toStrictEqual(['place-thing key'])
    })

    await it('names the map’s music on a second opening', async () => {
      // The sound's own name, in the language of the machine.
      expect(['Forest ambience', 'Waldgeräusche']).toContain(await probe.musicOnSecondOpening())
    })

    await it('hides or shows the side panel of the page one is on with F9', async () => {
      const [map, mapAfter, world, worldAfter] = probe.sidePanelKey()
      expect([mapAfter[0] !== map[0], mapAfter[1] === map[1]]).toStrictEqual([true, true])
      expect([worldAfter[0] === world[0], worldAfter[1] !== world[1]]).toStrictEqual([true, true])
    })

    await it('forgets the gate when another project opens', async () => {
      expect(probe.gateOfAnotherProject()).toBe(0)
    })
  })
}
