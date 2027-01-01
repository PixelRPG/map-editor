/** Steps somebody draws for a picture of a real game, on the page. Needs GTK and a display, so it skips under headless runners. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the steps of a picture of the game, on the page', async () => {
    const rig = isGjs ? await import('./own-steps.probe.ts') : null
    if (!rig?.hasDisplay()) {
      await it.skip('needs GJS + a display: the steps of a picture of the game, on the page')
      return
    }

    await it('begin as it moved until now, are drawn on in the game, and go again with Undo', async () => {
      const seen = await rig.drawStepsOfTheSign()
      const { before, red } = seen
      const floats = [false, { way: 'bobs' }]
      expect([seen.ready, seen.begun, seen.back]).toStrictEqual([floats, ['as the picture', 'drawn'], floats])
      // The stroke is on the step alone.
      expect(seen.painted).toStrictEqual({ step: [null, red], picture: null, page: red })
      // What a friend did meanwhile stays.
      expect([seen.withFriend, seen.unpainted]).toStrictEqual([
        [red, '#12ab34'],
        [before, '#12ab34'],
      ])
    })
  })
}
