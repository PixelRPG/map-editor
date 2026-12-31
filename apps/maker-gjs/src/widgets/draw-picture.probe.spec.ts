/** Drawing a picture from the form of an item. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** The whole game is opened for each. */
const LIMIT = 40_000

export default async () => {
  await describe(
    'drawing a picture for an item',
    async () => {
      const probe = isGjs ? await import('./draw-picture.probe.ts') : null
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: drawing a picture for an item')
        return
      }

      await it(
        'gives the item that picture, and puts all of them on one sheet',
        async () => {
          const { looks, sheet } = await probe.drawTwice()
          expect(looks).toStrictEqual([
            { set: 'own-drawings', sprite: 0 },
            { set: 'own-drawings', sprite: 1 },
          ])
          expect(sheet).toStrictEqual({ name: 'Own drawings', sprites: 2, size: 16 })
        },
        LIMIT,
      )

      await it(
        'takes a size, a name and a place from whoever asks',
        async () => {
          expect(await probe.drawFor('Child')).toStrictEqual({
            isNamed: true,
            kept: ['16x32'],
            isThere: true,
            isNothingElseNew: true,
          })
        },
        LIMIT,
      )

      await it(
        'takes several pictures at once, and keeps each until it is finished',
        async () => {
          expect(await probe.dress()).toStrictEqual({
            isAsked: false,
            areBootsEmpty: true,
            kept: [['as it was', 'drawn', 'as it was']],
            isGone: true,
          })
        },
        LIMIT,
      )

      await it(
        'leaves nothing behind when nothing is drawn, and begins with what was not finished',
        async () => {
          expect(await probe.comeBack()).toStrictEqual({
            leftNothing: true,
            isBack: true,
            isEmptyBelow: true,
            isGone: true,
          })
        },
        LIMIT,
      )
    },
    4 * LIMIT,
  )
}
