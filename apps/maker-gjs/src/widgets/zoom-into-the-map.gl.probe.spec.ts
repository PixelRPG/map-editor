/**
 * Zooming from World into a map and out again, in the real window: where it
 * stops, what leads on, and that nothing one looks at moves. Needs GTK and a
 * display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 90_000 }

const isStill = (moved: readonly number[]) => moved.every((px) => Math.abs(px) <= 1) || moved

export default async () => {
  await describe('zooming into a map and out again', async () => {
    const probe = isGjs ? await import('./zoom-into-the-map.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: zooming into a map and out again')
      return
    }

    await it(
      'the wheel stops at the border, and the next turn goes over it (desk)',
      async () => {
        const game = await probe.zoomGame({ width: 1280, height: 800 }, 'garden')
        expect(game.isMapBelow).toBe(true)
        const { moved, isSameEngine, isDrawn, tookMs: _, ...way } = await game.wheelIn(true)
        expect(way).toStrictEqual({ zooms: [2, 3, 3, 3, 3], stoppedAt: ['world', true], ends: ['map', 3] })
        // World shows it until it is drawn, by the engine that was up by then.
        expect([isStill(moved), isSameEngine, isDrawn]).toStrictEqual([true, true, true])
        const out = await game.wheelOut()
        expect(out.stoppedAt).toStrictEqual(['map', true])
        expect([out.zooms[0], out.zooms.at(-1)]).toStrictEqual([3, 1])
        expect(out.listens).toStrictEqual([true, true])
        expect(out.ends).toStrictEqual(['world', 1])
        expect(isStill(out.moved)).toBe(true)
        // An engine that comes up with an old project would show an old map.
        for (const edit of ['name', 'picture', 'a friend builds there'] as const) {
          expect(await game.aheadOfAnEdit(edit)).toStrictEqual([true, false])
        }
        expect(await game.turnBack()).toBe('world')
        await game.close()
      },
      PATIENT,
    )

    await it(
      'nothing comes up again for a map one just left',
      async () => {
        const game = await probe.zoomGame({ width: 1280, height: 800 }, 'forest')
        expect((await game.wheelIn(true)).ends).toStrictEqual(['map', 2])
        const { ends, isAgain } = await game.wheelOut()
        expect([ends, isAgain]).toStrictEqual([['world', 1], false])
        await game.close()
      },
      PATIENT,
    )

    await it(
      'a game friends play on in goes on below World for whoever zooms out of it, and in again',
      async () => {
        const game = await probe.zoomGame({ width: 1280, height: 800 }, 'garden')
        await game.wheelIn(true)
        expect(await game.zoomOutOfARun()).toStrictEqual({ ends: 'world', isRunOn: true, isSameOnReturn: true })
        // After the run the way out is there again.
        expect((await game.wheelOut()).ends[0]).toBe('world')
        expect(await game.hiddenFromReaders()).toStrictEqual([true, false])
        await game.close()
      },
      PATIENT,
    )

    await it(
      'a map with nothing on it opens as fast as another',
      async () => {
        const game = await probe.zoomGame({ width: 1280, height: 800 }, 'garden', probe.emptyMap('garden'))
        const { ends, isDrawn, tookMs } = await game.wheelIn(true)
        // World gives up waiting after five seconds.
        expect([ends, isDrawn, tookMs < 4000 || tookMs]).toStrictEqual([['map', 3], true, true])
        await game.close()
      },
      PATIENT,
    )

    await it(
      'two fingers go through in one movement, and a key once it is pressed anew (phone)',
      async () => {
        const game = await probe.zoomGame({ width: 360, height: 640 }, 'garden')
        const { moved, isDrawn, ...way } = await game.wheelIn(false)
        expect([way.stoppedAt, way.ends]).toStrictEqual([
          ['world', true],
          ['map', 2],
        ])
        expect([isStill(moved), isDrawn]).toStrictEqual([true, true])
        const out = await game.wheelOut()
        expect([out.stoppedAt, out.ends[0], isStill(out.moved)]).toStrictEqual([['map', true], 'world', true])
        // All of the map is seen where one leaves it.
        expect(out.zooms.at(-1) === out.ends[1] && out.ends[1] < 1).toBe(true)

        expect(await game.key('zoom-in', 12)).toStrictEqual(['world', 'map'])
        expect(await game.key('zoom-out', 24)).toStrictEqual(['map', 'world'])

        await game.wheelIn(true)
        expect(await game.pinch(0.95)).toStrictEqual(['map', 2])
        expect(await game.pinch(0.2)).toStrictEqual(['world', Math.round((out.ends[1] / 1.25) * 100) / 100])
        expect(await game.pinch(10)).toStrictEqual(['map', 3])
        await game.close()
      },
      PATIENT,
    )
  })
}
