import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('more tiles for a map', async () => {
    const probe = isGjs ? await import('./add-graphics-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the sheets of the game to choose from')
      return
    }

    await it('offers the sheets of the game, and a pack that is on the map already to paint with', async () => {
      expect(probe.tapsForMap(['castle', 'boat'])).toStrictEqual({
        isShelfShown: true,
        asked: ['sheet castle', 'sheet boat', 'pack pack'],
      })
    })

    await it('has no empty shelf when every sheet is on the map', async () => {
      expect(probe.tapsForMap([])).toStrictEqual({ isShelfShown: false, asked: ['pack pack'] })
    })
  })
}
