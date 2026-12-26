/** "New…" in the Item row of an item thing: the item that was made is chosen there. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Item row — "New…"', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./item-row-new.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the new item is chosen')
      return
    }

    await it('shows and stores the new item, once', async () => {
      const thing = probe.openItemThing()
      expect(thing.shown()).toBe('Not chosen yet')
      await thing.makeNew('Plum')
      expect(thing.shown()).toBe('Plum')
      expect(thing.stored).toStrictEqual(['plum'])
      expect(thing.isFocused()).toBe(true)
      thing.close()
    })

    await it('takes what one types as the name', async () => {
      const thing = probe.openItemThing()
      expect(await thing.asksForName()).toBe(true)
      thing.close()
    })

    await it('shows the picture of the chosen item, and of each one in the list', async () => {
      expect(await probe.itemPictures()).toStrictEqual({
        first: 'fruits 2',
        next: '',
        list: ['New…: ', 'Apple: fruits 2 ✓', 'Rope: '],
      })
    })

    await it('finds one of many by its name, with "New…" still there', async () => {
      expect(await probe.searchItems()).toStrictEqual({ all: 21, found: ['New…', 'Rope'], picked: ['i17'] })
    })
  })
}
