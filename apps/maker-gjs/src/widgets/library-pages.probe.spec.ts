/** What the page of a person or a thing shows after the library changed. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a page of the Library', async () => {
    const probe = isGjs ? await import('./library-pages.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: taken by a friend and back, made into an enemy')
      return
    }

    await it('opens again when the friend who took it away brings it back', async () => {
      for (const page of probe.openLibrary()) {
        page.library('fairy', 'miller')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'fairy'])
        page.library('miller')
        // Not the miller: whoever was writing would go on in the wrong place.
        expect([page.name, page.open(), page.isEmpty()]).toStrictEqual([page.name, '', true])
        page.library('fairy', 'miller')
        expect([page.name, page.open(), page.isEmpty()]).toStrictEqual([page.name, 'fairy', false])
        page.close()
      }
    })

    await it('shows the first of another project, not an empty page', async () => {
      const [things, characters] = probe.openLibrary()
      for (const page of [things, characters]) {
        page.library('fairy', 'miller')
        page.library('miller')
        page.library()
        page.library('owl')
        expect([page.name, page.open()]).toStrictEqual([page.name, 'owl'])
        page.close()
      }
    })

    await it('has the row of somebody new chosen and in sight, far down a long list', async () => {
      const many = Array.from({ length: 40 }, (_unused, i) => `person ${i + 10}`)
      for (const page of probe.openLibrary()) {
        page.library(...many)
        const { isChosen, place } = page.show('person 40')
        expect([page.name, isChosen, place > 0, place < 1]).toStrictEqual([page.name, true, true, true])
        page.close()
      }
    })

    await it('says at once what somebody does who was made into an enemy, and keeps it with the next pick', async () => {
      const page = probe.openPerson()
      expect(page.does()).toBe('still')
      page.makeEnemy()
      expect(page.does()).toBe('chase')
      page.pick('patrol')
      expect(page.does()).toBe('patrol')
      expect(page.stored.at(-1)?.components.find(({ type }) => type === 'hostile')?.behaviour).toBe('patrol')
      page.close()
    })
  })
}
