/** A message over the map is in nobody's way. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('A message over the map', async () => {
    const probe = isGjs ? await import('./map-messages.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a stroke goes through a message')
      return
    }

    await it('lets a stroke through and turns pale under it', async () => {
      const map = probe.openMap()
      const message = map.say('Saved')
      expect(message.letsThrough()).toBe(true)
      const [x, y] = message.middle()
      expect(map.stroke([20, y - 200], [x, y])).toBe(false)
      expect(message.isPale()).toBe(true)
      expect(map.heard).toStrictEqual([])
      map.close()
    })

    await it('keeps its button, which the map does not hear', async () => {
      const map = probe.openMap()
      const message = map.say('Deleted')
      // Somebody thought better of it.
      expect(map.stroke(message.button(), [20, 20])).toBe(true)
      expect(map.heard).toStrictEqual([])
      expect(map.stroke(message.button())).toBe(true)
      expect(map.heard).toStrictEqual(['Deleted'])
      map.close()
    })

    await it('is at the top after a stroke at the bottom of this map', async () => {
      const map = probe.openMap()
      map.stroke([20, map.height() - 20])
      map.goTo('shop')
      map.stroke([20, 20])
      map.goTo('village')
      expect(map.say('The door leads to the shop').isAtTop).toBe(true)
      map.stroke([20, 20])
      expect(map.say('Another one').isAtTop).toBe(false)
      map.close()
    })

    await it('leaves the tabs of the sheet alone, wherever they are', async () => {
      const map = probe.openMap()
      const isAtTop = (['half', 'full', 'peek'] as const).map((sheet) => {
        map.place.sheet = sheet
        return map.say(sheet).isAtTop
      })
      expect(isAtTop).toStrictEqual([true, false, false])
      map.close()
    })

    await it('tells of a stroke at the bottom, but not of a press on a button there', async () => {
      const map = probe.openMap()
      const message = map.say('You were on “Village”.')
      map.stroke([20, 20])
      map.stroke(message.button())
      expect(map.painted.low).toBe(0)
      map.stroke([20, map.height() - 20])
      expect(map.painted.low).toBe(1)
      map.close()
    })

    await it('takes the pointer as ever on other pages', async () => {
      const map = probe.openMap()
      map.stroke([20, map.height() - 20])
      map.goTo(null)
      const message = map.say('Saved')
      expect(message.isAtTop).toBe(false)
      expect(message.letsThrough()).toBe(false)
      map.close()
    })
  })
}
