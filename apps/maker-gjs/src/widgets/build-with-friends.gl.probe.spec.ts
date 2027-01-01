/**
 * Somebody builds while friends play on, and tries what has to wait: from the menu of a layer, through the
 * engine that refuses it, to the words on the screen. Needs GTK and a display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const WHY = 'Your friends are still playing. Stop the game to change this.'

export default async () => {
  await describe('building with friends in the window', async () => {
    const probe = isGjs ? await import('./build-with-friends.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: building with friends in the window')
      return
    }

    await it(
      'says why a layer stays as it is or does not come, and nothing else',
      async () => {
        const waits = { said: [WHY], isOnScreen: true, isAsBefore: true }
        expect(await probe.buildWithFriends()).toStrictEqual({ deleted: waits, locked: waits, added: waits })
      },
      PATIENT,
    )
  })
}
