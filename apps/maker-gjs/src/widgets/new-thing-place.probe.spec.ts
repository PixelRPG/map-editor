/** "New thing" from the map: where one is after closing it, and after making one. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('"New thing" above the map', async () => {
    const probe = await import('./new-thing-place.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: closing "New thing" on the map')
      return
    }

    await it('leaves one on the map when it is closed, and goes to the Library with a thing', async () => {
      const { start, above, closed, made } = await probe.placesOfNewThing()
      expect(start).toBe('map')
      expect(above).toStrictEqual(['New thing', 'map'])
      expect(closed).toBe('map')
      expect(made).toBe('library')
    }, 60_000)
  })
}
