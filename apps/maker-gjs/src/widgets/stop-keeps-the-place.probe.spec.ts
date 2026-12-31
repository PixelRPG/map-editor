/**
 * Stop in the real window: the map, the middle and the zoom of the last moment
 * of the game, with the tools for that map around it. Needs GTK and a display
 * with GL. Every case of the camera alone is in the engine's `stop-keeps-the-place.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const DESK = { width: 1000, height: 640 }
const PHONE = { width: 360, height: 640 }

export default async () => {
  await describe('stop in the window', async () => {
    const probe = isGjs ? await import('./stop-keeps-the-place.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: stop in the window')
      return
    }
    const expectStill = ([last, ...after]: readonly unknown[]) => expect(after).toStrictEqual([last, last])

    await it(
      'shows the map behind the door, with nothing chosen on it, on a phone too',
      async () => {
        for (const size of [DESK, PHONE]) {
          const { views, around, tool, selection, nearer } = await probe.stopAfter([['inn', 5, 6]], size)
          expectStill(views)
          expect(around).toStrictEqual(['map', 'The inn', 'inn'])
          expect([tool, selection]).toStrictEqual(['eraser', []])
          const [, view] = views[0] as [string, { zoom: number }]
          expect(nearer).toBe(Math.round((view.zoom + 0.2) * 10) / 10)
        }
      },
      PATIENT,
    )

    await it(
      'has the same thing chosen and its page open after a door and back',
      async () => {
        const doors = [
          ['inn', 5, 6],
          ['village', 16, 20],
        ] as const
        const { views, around, selection, pane } = await probe.stopAfter(doors, DESK)
        expectStill(views)
        expect(around).toStrictEqual(['map', 'Village square', 'village'])
        expect([selection, pane]).toStrictEqual([['p-mayor'], 'selected'])
      },
      PATIENT,
    )

    await it(
      'stays on the start map when the run began on the World page',
      async () => {
        const { views, around, selection } = await probe.stopAfter([], DESK, 'world')
        expectStill(views)
        expect([around, selection]).toStrictEqual([['map', 'Garden', 'garden'], []])
      },
      PATIENT,
    )
  })
}
