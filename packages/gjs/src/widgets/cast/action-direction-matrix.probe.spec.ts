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

    await it('counts pictures, and says in the full view how long they take', async () => {
      const words = (fullView: boolean) => probe.matrixWords(fullView).filter((word) => /\d/.test(word))
      expect([...new Set(words(false))]).toStrictEqual(['7 pictures are missing', '2 pictures'])
      expect([...new Set(words(true).map((word) => word.replace('\n', ' · ').replace(',', '.')))]).toStrictEqual([
        '7 pictures are missing',
        '2 pictures · 0.4 seconds',
      ])
    })

    // It went to the first row, and the page jumped there.
    await it('keeps the focus where it was when the pictures change', async () => {
      expect(probe.focusOverAnEdit()).toStrictEqual([true, true])
    })

    await it('takes the layout that fits, and then lets the screen rest', async () => {
      expect(probe.layoutsByWidth()).toStrictEqual(['grid grid', 'list list', 'grid grid'])
    })

    await it('has places for something in the hands, for whoever can carry', async () => {
      const usual = role('walk-down', 1)
      expect(probe.carryingPlaces([usual], false).isOffered).toBe(false)
      const { isOffered, cells, missing } = probe.carryingPlaces([usual], true)
      expect(isOffered).toBe(true)
      expect([...new Set(cells)]).toStrictEqual(['Empty'])
      // The game works without these.
      expect(missing).toBe('7 pictures are missing')
    })

    await it('says which side is the other one in a mirror, and never hides what is drawn', async () => {
      const drawn = [role('carry-down', 1), role('carry-left', 2), role('carry-walk-left', 2, 3), role('wave', 4)]
      const { isOffered, cells, custom } = probe.carryingPlaces(drawn, false)
      expect(isOffered).toBe(true)
      expect(cells).toStrictEqual([
        ...['Empty', '1 picture', '1 picture', 'The left side in a mirror'],
        ...['Empty', 'Empty', '2 pictures', 'The left side in a mirror'],
      ])
      expect(custom.filter((word) => /wave|carry/.test(word))).toStrictEqual(['wave'])
    })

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
