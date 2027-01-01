/** Somebody alone plays, stops, builds and plays on, in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game several times, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('building alone in the window', async () => {
    const probe = isGjs ? await import('./build-alone.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: building alone in the window')
      return
    }

    await it(
      'goes on in one world over Stop, another page and another map, until a new game begins',
      async () => {
        const { held, anew, ...report } = await probe.buildAlone()
        expect(report).toStrictEqual({
          opened: ['village', false, true, false],
          stopped: ['village', true, true, true],
          back: ['village', true, true, true],
          elsewhere: ['inn', true, true, true],
          playedOn: ['inn', true, false, true],
          letGo: true,
          areFilesAsMade: true,
        })
        expect(anew.slice(1)).toStrictEqual([true, false, false])
        const [isHeld, isPressed, frames] = held
        expect([isHeld, isPressed]).toStrictEqual([true, true])
        // It looks four times a second whether anything changed, and a running world draws sixty.
        expect(frames <= 15).toBe(true)
      },
      PATIENT,
    )
  })
}
