/**
 * Somebody builds while friends play on: layers from their rows, which change at once, and the size of the
 * map, which has to wait and says so. Needs GTK and a display with GL.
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
      'changes the layers at once, and says why the size stays as it is, and nothing else',
      async () => {
        const done = { said: [], isOnScreen: true, isAsBefore: false }
        expect(await probe.buildWithFriends()).toStrictEqual({
          added: { ...done, said: ['Added “Layer 6”'] },
          locked: done,
          deleted: { ...done, said: ['Deleted “Ground”'] },
          resized: { said: ['Stop the game first.'], isOnScreen: true, isAsBefore: true },
        })
      },
      PATIENT,
    )
  })
}
