/** A page that shows nothing of what only a newer maker knows does not take it away. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData } from '@pixelrpg/engine'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const TOMORROW = { type: 'of-tomorrow', n: 7, deep: { list: [1, 2] } }

const part = (components: readonly ComponentData[] | undefined, wanted: string) =>
  components?.find(({ type }) => type === wanted)

export default async () => {
  await describe('the page of somebody who needs a newer maker', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./needs-a-newer-maker.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the page of somebody who needs a newer maker')
      return
    }

    await it('keeps all of it in the Library when something else is changed there', async () => {
      const at = await probe.openGameWith(TOMORROW)
      for (const [id, isPerson] of [
        ['granny', true],
        ['garden-sign', false],
      ] as const) {
        const before = at.inFile(id)
        await at.letPassInLibrary(id, isPerson)
        const after = at.inFile(id)
        expect(part(after?.components, 'collision')).toStrictEqual({ type: 'collision', blocking: false })
        expect(part(after?.components, TOMORROW.type)).toStrictEqual(TOMORROW)
        expect(after?.components.length).toBe(before?.components.length)
      }
      expect(at.said().filter((words) => words?.includes('newer Maker'))).toHaveLength(1)
      at.close()
    })
  })
}
