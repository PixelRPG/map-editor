/** Where the follow banner lies, measured by GTK. Needs GTK and a display, like `phone-chrome.probe.spec.ts`. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the follow banner', async () => {
    const probe = isGjs ? await import('./follow-banner.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: nothing lies under the follow banner')
      return
    }

    await it('has a place of its own on a phone', async () => {
      expect(probe.followBannerCovers('phone', 360, 640)).toStrictEqual([])
    })

    await it('comes onto a sheet that covers the map, and goes back with it', async () => {
      expect(probe.stopOnSheet()).toStrictEqual([false, true, false, true, false])
    })

    await it('says where the friend is when nobody can go along, and nothing in a run of one’s own', async () => {
      expect(probe.followWords()).toStrictEqual([
        'Following Rabbit',
        'Rabbit is playing now',
        'Rabbit is somewhere else',
        'Rabbit is in “Library”',
        'Following Rabbit',
        null,
        'Following Rabbit',
      ])
    })

    await it('keeps off the pages of the sheet', async () => {
      expect(probe.gapOnSheet()).toBe(12)
    })

    await it('has a place of its own on a wide window', async () => {
      expect(probe.followBannerCovers('wide', 1280, 720)).toStrictEqual([])
    })
  })
}
