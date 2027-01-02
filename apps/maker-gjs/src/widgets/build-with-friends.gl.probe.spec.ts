/**
 * Somebody builds while friends play on: layers from their rows and the size of the map by its edge change
 * at once, and so do the other maps. Needs GTK and a display with GL.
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

    await it(
      'goes on building on another map, and the friend plays on',
      async () => {
        const tools = { page: 'map', isBuilding: true }
        expect(await probe.buildElsewhere()).toStrictEqual({
          there: { ...tools, title: 'The inn', played: ['inn', 'village player-2'] },
          edits: [true, true],
          plays: { page: 'map', isBuilding: false, title: 'The inn', played: ['inn local', 'village player-2'] },
          back: { ...tools, title: 'Village square', played: ['village player-2'] },
          said: ['Your friends keep playing. You can paint and place things.'],
          isSameRun: true,
        })
      },
      PATIENT,
    )
  })
}
