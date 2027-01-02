/** An assistant builds while somebody has the game open in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const DONE = { step: null }

export default async () => {
  await describe('an assistant builds in the window', async () => {
    const probe = isGjs ? await import('./assistant-builds.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: an assistant builds in the window')
      return
    }

    await it(
      'says it in one message, takes nobody anywhere unasked, and is undone by the arrow as well',
      async () => {
        const built = (why: string) => [`An assistant built: ${why}`, 'Show me', 'Undo']
        expect(await probe.threeCalls()).toStrictEqual({
          outcomes: [DONE, DONE, DONE],
          calls: [built('beds')],
          stayed: ['map', 'village'],
          shown: ['map', 'garden'],
          next: [built('a fence')],
          afterArrow: [],
          said: [
            'Taken back: what the assistant built',
            'There again: what the assistant built',
            'Taken back: what the assistant built',
            'Taken back: what the assistant built',
          ],
          isAsBefore: true,
        })
      },
      PATIENT,
    )

    await it(
      'changes the ground while friends play, and no part of a call that has to wait for the end of the run',
      async () => {
        expect(await probe.besideFriendsInRun()).toStrictEqual({
          refused: { problem: { kind: 'run' } },
          isAsBefore: true,
          quiet: 0,
          built: DONE,
          calls: [['An assistant built: a path', 'Show me', 'Undo']],
          mayAddLayers: false,
          isUndone: true,
        })
      },
      PATIENT,
    )

    await it(
      'builds for a friend who builds along, and so does its Undo',
      async () => {
        expect(await probe.besideFriendWhoBuilds()).toStrictEqual({
          built: DONE,
          calls: [['An assistant built: more room', 'Show me', 'Undo']],
          isSame: true,
        })
      },
      PATIENT,
    )
  })
}
