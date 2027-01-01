/** Another ground for a map from its menu, in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('another ground for the open map', async () => {
    const probe = isGjs ? await import('./map-ground.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: another ground for the open map')
      return
    }

    await it(
      'is laid by a tap on its picture, goes with one undo, and comes in a run of one alone as well',
      async () => {
        const { offered, grounds, opensInPlay, isRunAlive } = await probe.chooseGrounds()
        console.log(`[map-ground] the list: ${offered.join(', ')}`)
        expect(offered.filter((name) => name === 'Cobbles').length).toBe(1)
        const [first, cobbles] = grounds
        expect(cobbles.startsWith('village#')).toBe(true)
        expect(grounds).toStrictEqual([first, cobbles, first, cobbles])
        expect([opensInPlay, isRunAlive]).toStrictEqual([false, true])
      },
      PATIENT,
    )
  })
}
