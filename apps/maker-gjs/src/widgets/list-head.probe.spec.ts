/** The search and the order of the long lists. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the head of a long list', async () => {
    const probe = isGjs ? await import('./list-head.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: maps, people and things stand as somebody chose')
      return
    }

    await it('puts maps, people and things in the order chosen, and finds a word in it', async () => {
      for (const { list, ...shown } of probe.longLists(15)) {
        expect([list, shown]).toStrictEqual([
          list,
          {
            hasHead: true,
            made: 'Pond, Cave, Alley',
            byName: 'Alley, Cave, Pond',
            used: 'Cave, Pond, Alley',
            found: 'Alley',
          },
        ])
      }
    })

    await it('is not there above a short list, which stands as it was made whatever was chosen', async () => {
      for (const { list, hasHead, made, byName, used } of probe.longLists(5)) {
        expect([list, hasHead, made, byName, used]).toStrictEqual([list, false, made, made, made])
        expect(made).toBe('Pond, Cave, Alley')
      }
    })
  })
}
