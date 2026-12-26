/** The mood row and its list against real widgets. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { MAP_MOODS, MOOD_COLOURS } from '@pixelrpg/engine'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the mood row', async () => {
    const probe = isGjs ? await import('./mood-picker.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: what the row says, its list in German')
      return
    }

    await it('says what a zone has from its map, and full light as a choice of its own', async () => {
      expect(probe.rowSays({ ofZone: true, map: 'night' })).toBe('Same as the map: Night')
      expect(probe.rowSays({ ofZone: true })).toBe('Same as the map: Full light')
      expect(probe.rowSays({ ofZone: true, map: 'night', stored: 'clear' })).toBe('Full light')
      expect(probe.rowSays({ ofZone: false })).toBe('Full light')
    })

    await it('follows the mood of the map', async () => {
      expect(probe.followsTheMap()).toStrictEqual(['Same as the map: Full light', 'Same as the map: Fog'])
    })

    await it('keeps the mood while moods are off, and says so', async () => {
      expect(probe.rowSays({ ofZone: false, stored: 'cave', on: false })).toBe('Cave\nMoods are off in this game')
      expect(probe.rowSays({ ofZone: false, on: false })).toBe('Full light')
    })

    await it('lists the moods in German within 328 px, and stores the tapped one', async () => {
      const { entries, width, picked, title } = probe.openInGerman(1)
      expect(entries).toStrictEqual(['Wie die Karte: Nacht', 'Volles Licht', 'Abend', 'Nacht', 'Höhle', 'Nebel'])
      expect(title).toBe('Mood of “Wood”')
      // 12 px of the page on each side.
      expect(width <= 328 - 24).toBe(true)
      expect(picked).toStrictEqual(['clear'])
      expect(probe.openInGerman(0).picked).toStrictEqual([null])
    })

    await it('lays the colour of the run over the picture', async () => {
      for (const mood of MAP_MOODS) {
        const { r, g, b, a } = MOOD_COLOURS[mood]
        const drawn = probe.drawnOver(MOOD_COLOURS[mood])
        expect(drawn).toHaveLength(a > 0 ? 1 : 0)
        for (const { red, green, blue, alpha } of drawn) {
          const off = [red - r / 255, green - g / 255, blue - b / 255, alpha - a].map(Math.abs)
          expect(Math.max(...off) < 0.01).toBe(true)
        }
      }
    })

    await it('draws the map once for all pictures', async () => {
      expect(probe.bakesFor(6)).toBe(1)
    })
  })
}
