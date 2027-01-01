/** Two people at one picture, on the drawing page of the app. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe(
    'friends at one picture, on the page',
    async () => {
      const probe = await import('./friends-at-picture.probe.ts')
      if (!probe.hasDisplay()) {
        await it.skip('needs a display: friends at one picture, on the page')
        return
      }

      await it(
        'are seen with their pen, and see ours, whatever hand it is',
        async () => {
          expect(await probe.meetAtPictures()).toStrictEqual({
            alone: null,
            here: ['Mia is drawing here, too'],
            drawing: ['Mia 3,2'],
            // The mouse, which leaves; a finger, which was lifted there; the keys.
            seen: ['5,1', '-1,-1', '6,2', '5,2'],
            left: [],
            isGone: true,
            // Of the pictures of a figure the friend is at one; the disc is there beside all of them.
            isOnOne: { pens: [1], isHere: true },
          })
        },
        { timeout: 60_000 },
      )

      await it(
        'are seen drawing before the hand goes up, on the canvas alone and below our own stroke',
        async () => {
          expect(await probe.watchAStroke()).toStrictEqual({
            during: { theirs: true, isOursOnTop: true, isInPicture: false, isInGame: false },
            below: true,
            after: { isBack: true, canUndo: false },
          })
        },
        { timeout: 60_000 },
      )

      await it(
        'are seen in the small view as well, while the picture moves there and our hand is down',
        async () => {
          expect(await probe.drawWhileItMoves()).toStrictEqual({ before: false, after: true, isMoving: true })
        },
        { timeout: 60_000 },
      )
    },
    { timeout: 90_000 },
  )
}
