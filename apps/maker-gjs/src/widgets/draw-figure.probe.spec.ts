/** The pencil on a figure that somebody else looks like, too. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('drawing on a figure', async () => {
    const probe = await import('./draw-figure.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: drawing on a second hero')
      return
    }

    await it(
      'asks where two look the same, and gives one a look of its own that keeps its clothes',
      async () => {
        expect(await probe.drawTwin()).toStrictEqual({
          why: 'Seen on: Child, Robin',
          notices: [],
          afterCancel: true,
          both: {
            dots: [
              [true, false],
              [true, false],
            ],
            isShared: true,
          },
          alone: {
            dots: [
              [true, false],
              [true, true],
            ],
            isShared: false,
            hero: true,
          },
          name: 'Robin',
          clothes: true,
          isAskedAgain: false,
        })
      },
      { timeout: 60_000 },
    )
  })
}
