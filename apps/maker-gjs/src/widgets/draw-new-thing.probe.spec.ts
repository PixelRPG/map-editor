/** From "New thing" to the drawing page and into the game. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const LONG = { timeout: 60_000 }

export default async () => {
  await describe('the look of a new thing drawn by hand', async () => {
    const probe = await import('./draw-new-thing.probe.ts')
    if (!probe.hasDisplay()) {
      await it.skip('needs a display: drawing a door')
      return
    }

    const SEEN = {
      hasLook: true,
      isGuided: true,
      isPicked: true,
      isCalled: true,
      isHeld: true,
      last: 'This is what you drew last time.',
      isNamed: true,
      pixel: '#c03a40',
      isForgotten: true,
    }

    await it(
      'is held until "Create", and goes to the other drawings',
      async () => {
        const sheet = { id: 'own-drawings', kind: 'tileset', sprites: 1 }
        expect(await probe.drawThing('door')).toStrictEqual({ ...SEEN, sheet })
      },
      LONG,
    )

    await it(
      'is a figure that walks for somebody one meets',
      async () => {
        const { sheet, ...seen } = await probe.drawThing('npc')
        expect(seen).toStrictEqual(SEEN)
        expect([sheet.kind, sheet.sprites]).toStrictEqual(['character', 12])
      },
      LONG,
    )

    await it(
      'is on the page again after an Undo, and stays in the game where something shows it',
      async () => {
        expect(await probe.takeBack()).toStrictEqual({
          answers: [true, 2, true, 1],
          isBack: true,
          whileUsed: false,
          last: [true, 0],
          isOne: true,
        })
      },
      LONG,
    )

    await it(
      'does not come back over another that was begun since',
      async () => {
        for (const template of ['door', 'npc']) {
          expect([template, await probe.beginAnother(template)]).toStrictEqual([template, { isOut: true, rows: [9] }])
        }
      },
      LONG,
    )

    await it(
      'stays as tall in the game as it was begun, whatever look is picked later',
      async () => {
        expect(await probe.goOnOver({ first: 8 })).toStrictEqual([8, 8])
        expect(await probe.goOnOver({ second: 8 })).toStrictEqual([null, null])
      },
      LONG,
    )
  })
}
