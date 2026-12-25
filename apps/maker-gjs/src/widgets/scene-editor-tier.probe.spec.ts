/** Simple and Full view reach the pages of the map editor. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Simple view in the map editor', async () => {
    const probe = isGjs ? await import('./scene-editor-tier.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the pages follow the view')
      return
    }

    await it('is what its pages start in, without a switch first', async () => {
      expect(probe.pagesInFullView()).toStrictEqual({ fresh: [false, false], switched: [true, true] })
    })

    await it('shows the things with the Thing tool, and knows when none is chosen', async () => {
      expect(probe.thingTool()).toStrictEqual([
        { page: 'things', lacks: true },
        { page: 'things', lacks: false },
        { page: 'tiles', lacks: false },
      ])
    })
  })
}
