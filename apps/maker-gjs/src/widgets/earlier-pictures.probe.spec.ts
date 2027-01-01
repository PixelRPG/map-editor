/** How a picture used to be, in the open game. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe(
    'how a picture of the open game used to be',
    async () => {
      const probe = await import('./earlier-pictures.probe.ts')
      if (!probe.hasDisplay()) {
        await it.skip('needs a display: how a picture of the game used to be')
        return
      }

      await it(
        'is there after the first stroke, and comes back: one picture, and a figure with its steps',
        async () => {
          const { changed, ...seen } = await probe.takeBackTheBeginning()
          expect(seen).toStrictEqual({
            hadClock: false,
            hasClock: true,
            names: ['At first'],
            isOnlyShown: true,
            isBack: true,
            namesAfter: ['Just now'],
            isFigureBack: true,
            isUndone: true,
            isThereAgain: true,
          })
          // A stroke on the one that stands goes along into the steps.
          expect(changed > 1).toBe(true)
        },
        { timeout: 60_000 },
      )
    },
    { timeout: 90_000 },
  )
}
