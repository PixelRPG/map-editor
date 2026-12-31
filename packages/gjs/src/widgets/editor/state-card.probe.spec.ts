/** What a thing looks like in a state, on its page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityState } from '@pixelrpg/engine'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the picture of a state', async () => {
    const probe = isGjs ? await import('./state-card.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the cards')
      return
    }
    const { openThing, picture } = probe
    const when = { flag: 'opened', equals: true }
    const free: ComponentData = { type: 'collision', blocking: false }
    const states = (...open: ComponentData[]): EntityState[] => [
      { id: 'burnt', components: [free] },
      { id: 'open', when, components: open },
    ]

    await it('is as usual until somebody chooses one, and again after one tap', async () => {
      const page = openThing([picture(0, { depth: 'behind' })], states(free))
      const seen = [page.row('open')]
      await page.choose('open', 2)
      seen.push(page.row('open'))
      // Where it is drawn stays as it was, and the other state too.
      expect(page.states()).toStrictEqual(states(picture(2, { depth: 'behind' }), free))
      const keepsFocus = page.lookAsUsual('open')
      seen.push(page.row('open'))
      expect(seen).toStrictEqual([
        { says: 'As usual', canGoBack: false, canChoose: true },
        { says: 'Garden · number 2', canGoBack: true, canChoose: true },
        { says: 'As usual', canGoBack: false, canChoose: true },
      ])
      expect(page.states()).toStrictEqual(states(free))
      expect([keepsFocus, page.changes()]).toStrictEqual([true, 2])
      page.close()
    })

    await it('stays as usual when somebody chooses the usual one', async () => {
      const page = openThing([picture(1)], states(free))
      await page.choose('open', 1)
      expect([page.states(), page.changes()]).toStrictEqual([states(free), 0])
      page.close()
    })

    await it('can be the only picture there is', async () => {
      const page = openThing([], states())
      await page.choose('burnt', 3)
      expect(page.states()?.[0].components).toStrictEqual([picture(3), free])
      page.close()
    })

    await it('is only shown on the map, for something of the Library', async () => {
      const page = openThing([picture(0)], states(picture(2)), true)
      await page.saysNumber('open')
      expect(page.row('open')).toStrictEqual({ says: 'Garden · number 2', canGoBack: false, canChoose: false })
      expect(page.canChangeWhen('open')).toBe(false)
      expect(page.words().some((words) => words.endsWith('You can choose something else in the Library.'))).toBe(true)
      page.close()
    })
  })
}
