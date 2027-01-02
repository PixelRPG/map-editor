/** Library, Game and World over a map whose world is alive, in the real window. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const FRIENDS = 'Your friends are still playing'

export default async () => {
  await describe('a page over the living map', async () => {
    const probe = isGjs ? await import('./pages-over-the-map.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: a page over the living map')
      return
    }

    await it(
      'lets friends play on below every page, and stands still when the last of them leaves',
      async () => {
        const { askedForStart, ...report } = await probe.friendsPlayOnBelow()
        expect(askedForStart[0]).toBe(FRIENDS)
        expect(report).toStrictEqual({
          undoOnMap: true,
          // The world goes on, nobody undoes what they do not see, and no tap reaches the map.
          pages: [
            ['library', true, true, false, false],
            ['game', true, true, false, false],
            ['world', true, true, false, false],
          ],
          refused: { said: ['Stop the game first.', 'Stop the game first.'], page: 'world', isSame: true },
          // To the button that stops it, and nothing else happens.
          led: { button: 'To the map', isSame: true, who: 'with-friends' },
          playsOn: ['map', true],
          alone: [true, 0],
        })
      },
      PATIENT,
    )

    await it(
      'asks before the game of friends ends, whichever way, and leaves it as it is for a No',
      async () => {
        const { stayed, began, left, ...asked } = await probe.askedBeforeTheEnd()
        expect(stayed).toStrictEqual([false, 'stayed', true, 'game', 0])
        expect(asked).toStrictEqual({
          closing: [FRIENDS, 'If you close now, the game ends for them.'],
          closingGame: [FRIENDS, 'If you close now, the game ends for them.'],
          opening: [FRIENDS, 'If you open another game now, this one ends for them.'],
          starting: [FRIENDS, 'If you play from the start now, it starts again for them too.'],
        })
        expect([began, left]).toStrictEqual([
          ['map', 1],
          [null, 2],
        ])
      },
      PATIENT,
    )

    await it(
      'keeps the world of somebody who builds alone as they left it, held or not',
      async () => {
        expect(await probe.worldWaitsForTheBuilder()).toStrictEqual({
          frames: 0,
          isAsLeft: true,
          back: [true, 'alone', false],
          stillHeld: [true, true],
          playsOn: ['map', true],
        })
      },
      PATIENT,
    )

    await it(
      'keeps the world when another map does not open, and opens it at the next try',
      async () => {
        expect(await probe.mapThatDoesNotOpen()).toStrictEqual({
          isThere: [true, true, 'village'],
          opened: [
            ['inn', true, true],
            ['village', true, true],
          ],
        })
      },
      PATIENT,
    )
  })
}
