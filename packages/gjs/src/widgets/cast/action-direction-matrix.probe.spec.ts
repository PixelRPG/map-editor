import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const role = (id: string, ...sprites: number[]) => ({
  id,
  frames: sprites.map((spriteId) => ({ spriteId, duration: 100 })),
})

export default async () => {
  await describe('page of the animations', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./action-direction-matrix.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the matrix')
      return
    }

    await it('offers one tap for the side nobody drew', async () => {
      const { labels, asked } = probe.mirrorOffers([role('walk-right', 1, 2)])
      expect(labels).toStrictEqual(['Make left from right'])
      expect(asked).toStrictEqual(['left'])
    })

    await it('lets one drawing look either way, and leaves drawn sides alone', async () => {
      expect(probe.mirrorOffers([role('walk-left', 0), role('walk-right', 0)]).asked).toStrictEqual(['left', 'right'])
      expect(probe.mirrorOffers([role('walk-left', 3), role('walk-right', 1)]).labels).toStrictEqual([])
    })
  })
}
