/** "How large in the game" on the page of a thing. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('how large in the game', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the size row')
      return
    }

    await it('shows the size that is, keeps the one somebody picks, and hides where it is no question', async () => {
      const { askedSizes } = await import('./drawing-size-row.probe.ts')
      expect(await askedSizes()).toStrictEqual({
        // Twice the hero; showing it is not choosing.
        shown: { visible: true, selected: 2, kept: 0 },
        kept: [['dragon', 60]],
        visibleForWalker: false,
      })
    })

    await it('shows a small picture as large as it will stand, not as large as the nearest size', async () => {
      const { smallPicture } = await import('./drawing-size-row.probe.ts')
      expect(smallPicture()).toStrictEqual({ shown: [0, 16], chosen: [2, 21] })
    })
  })
}
