/**
 * Somebody builds while friends play on: layers from their rows and the size of the map by its edge change
 * at once. Needs GTK and a display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('building with friends in the window', async () => {
    const probe = isGjs ? await import('./build-with-friends.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: building with friends in the window')
      return
    }

    await it(
      'changes the layers and the size at once, and says so, and nothing else',
      async () => {
        const done = { said: [], isOnScreen: true, isAsBefore: false }
        expect(await probe.buildWithFriends()).toStrictEqual({
          added: { ...done, said: ['Added “Layer 6”'] },
          locked: done,
          deleted: { ...done, said: ['Deleted “Ground”'] },
          resized: { ...done, said: ['The map now has 36 × 26 tiles'] },
        })
      },
      PATIENT,
    )
  })
}
