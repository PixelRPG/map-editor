/** The keys on a grid of tiles. Needs GTK and a display, so it skips (counted as ignored) without them. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a grid of tiles with the keys', async () => {
    const display = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./tile-palette.probe.ts') : null
    if (!display?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: only a window has a focus')
      return
    }

    await it('picks the tile, with Enter and with Space', async () => {
      expect(probe.keysOnSecondTile(['Return', 'up', 'space'])).toStrictEqual(['picked 6', 'picked 6'])
    })
  })
}
