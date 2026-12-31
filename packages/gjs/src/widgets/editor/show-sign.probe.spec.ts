/** The card "Show something over a head". Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('"Show something over a head"', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./show-sign.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the card of a sign')
      return
    }

    await it('shows the sign that is chosen, and asks for a picture where it is one of the game', async () => {
      const card = probe.openSign({ target: 'this', sign: 'heart' })
      expect([card.showsPicture('What one sees'), card.has('Picture'), card.has('Thing')]).toStrictEqual([
        true,
        false,
        false,
      ])
      await card.choose('What one sees', 'Another picture')
      expect(card.stored()).toStrictEqual({ id: 'a', type: 'show-sign', target: 'this', sign: 'own' })
      expect(card.has('Picture')).toBe(true)
      expect(await card.opensPictures('Picture')).toBe('Picture')
      card.close()
    })

    await it('has a card for a trace, too: a picture, and for how many tiles', async () => {
      const card = probe.openSign({ type: 'leave-trace', tiles: 8 })
      expect([card.has('Picture'), card.has('For how many tiles'), card.has('Over whom')]).toStrictEqual([
        true,
        true,
        false,
      ])
      await card.count('For how many tiles', 5)
      expect(card.stored()).toStrictEqual({ id: 'a', type: 'leave-trace', tiles: 5 })
      expect(await card.opensPictures('Picture')).toBe('Picture')
      card.close()
    })

    await it('asks for the thing where it is over another one', async () => {
      const card = probe.openSign({ target: 'this', sign: 'note' })
      await card.choose('Over whom', 'Another thing')
      expect([card.has('Thing'), card.stored()]).toStrictEqual([
        true,
        { id: 'a', type: 'show-sign', sign: 'note', target: 'placement', targetPlacementId: '' },
      ])
      card.close()
    })
  })
}
