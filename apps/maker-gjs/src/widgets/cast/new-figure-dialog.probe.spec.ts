/** "New character": the cards, and what Create hands over. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('"New character"', async () => {
    const probe = await import('./new-figure-dialog.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: making a pet')
      return
    }

    await it('makes a pet with the first look when nobody picks one', async () => {
      const made = probe.madeAtOnce('Pet', ['beetle', 'corn'])
      expect(made?.kind).toBe('pet')
      expect(made?.name).toBe('Pet')
      expect(made?.look).toBe('beetle')
    })

    await it('fits on a small phone with a long name on a card', async () => {
      expect(probe.gridNeeds(['Person', 'Noch eine Spielfigur']) <= 360).toBe(true)
    })
  })
}
