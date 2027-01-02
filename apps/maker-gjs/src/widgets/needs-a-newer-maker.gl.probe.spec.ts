/** What only a newer maker knows stays when its thing is changed on a map. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const TOMORROW = { type: 'of-tomorrow', n: 7, deep: { list: [1, 2] } }
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('somebody on a map who needs a newer maker', async () => {
    const probe = isGjs ? await import('./needs-a-newer-maker.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: somebody on a map who needs a newer maker')
      return
    }

    await it(
      'keeps all of it when something else is changed there, and nothing of it is written into the map',
      async () => {
        const at = await probe.openGameWith(TOMORROW)
        const before = at.inFile('garden-sign')
        await at.letPassOnMap('garden', 'p-sign')
        const own = () => at.onMap('garden', 'p-sign')?.overrides?.components
        await until(() => own() !== undefined)
        expect(own()).toStrictEqual([{ type: 'collision', blocking: false }])
        expect(at.inFile('garden-sign')).toStrictEqual(before)
        at.close()
      },
      PATIENT,
    )
  })
}
