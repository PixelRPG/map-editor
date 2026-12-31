/** From "New character" to the drawing page and into the game. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const RED = '#c03a40'

export default async () => {
  await describe('a new figure drawn by hand', async () => {
    const probe = await import('./draw-new-figure.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: drawing a person')
      return
    }

    await it(
      'is drawn over the look that is picked, comes back until it is made, and walks in the game',
      async () => {
        expect(await probe.drawPerson()).toStrictEqual({
          isGuided: true,
          empty: 'Just start drawing.',
          paleBefore: [
            [true, true, true],
            [true, true, true],
          ],
          paleAfter: [
            [false, true, true],
            [false, false, false],
          ],
          cut: 'The steps have no room up there.',
          // It went up by one, and the page does not ask to begin there.
          onStep: [RED, null],
          isPicked: true,
          isCalled: true,
          last: 'This is what you drew last time.',
          ownStep: RED,
          sheet: { name: true, kind: 'character', sprites: 12 },
          pixels: [RED, RED, RED],
          isForgotten: true,
        })
      },
      { timeout: 60_000 },
    )

    await it('leads back to the look from before when nothing is drawn', async () => {
      expect(await probe.wipeIt()).toStrictEqual({
        hasLook: true,
        afterNothing: true,
        isPicked: true,
        afterWiping: true,
      })
    })
  })
}
