/** "Find" and "On maps" against real widgets. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Find', async () => {
    const probe = isGjs ? await import('./find-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: finding things in the game')
      return
    }

    await it('shows the map worked on last first, and what is on it', async () => {
      const find = probe.openFind()
      expect(find.rows()).toStrictEqual([
        'Island (Map)',
        'Tom (Island)',
        'Harbour (Map)',
        'Tree (Harbour · 2 times)',
        'Tom (Harbour)',
      ])
      find.close()
    })

    await it('leads to the first hit with Enter, and not without a word', async () => {
      const find = probe.openFind()
      find.enter()
      expect(find.gone).toStrictEqual([])
      find.type('tre')
      find.enter()
      expect(find.gone).toStrictEqual(['win.focus-placement harbour t1'])
      find.close()
    })

    await it('begins with the word from before', async () => {
      const find = probe.openFind('boat')
      expect(find.rows()).toStrictEqual(['Boat (On no map)'])
      find.close()
    })

    await it('says above the list that it was a guess', async () => {
      const find = probe.openFind()
      expect(find.says()).toBeNull()
      find.type('Harbuor')
      expect([find.says(), find.rows()]).toStrictEqual([
        'Nothing found for “Harbuor”. Did you mean this?',
        ['Harbour (Map)'],
      ])
      find.type('Harbour')
      expect(find.says()).toBeNull()
      find.close()
    })

    await it('marks that word for a finger too, when it taps the field', async () => {
      const find = probe.openFind('boat', { finger: true })
      expect(find.tapField()).toBe('boat')
      find.close()
    })

    await it('says so when a friend has just deleted what was tapped', async () => {
      const find = probe.openFind('tree')
      find.takeOff('t1')
      find.takeOff('t2')
      find.tap('Tree')
      expect([find.gone, find.toasts]).toStrictEqual([[], ['“Tree” is gone.']])
      // The thing itself is still in the library.
      expect(find.rows()).toStrictEqual(['Tree (On no map)'])
      find.close()
    })

    await it('keeps the row under the finger while a friend works', async () => {
      const find = probe.openFind('tree')
      const change = () => {
        find.takeOff('t2')
        find.refresh()
      }
      expect(find.isSameRow('Tree', change)).toBe(true)
      expect(find.rows()).toStrictEqual(['Tree (Harbour)'])
      find.close()
    })
  })

  await describe('where a thing stands', async () => {
    const probe = isGjs ? await import('./find-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the maps on the page of a thing')
      return
    }

    await it('names every map, and leads to the only one at once', async () => {
      expect(probe.whereItStands('boat').says()).toBeNull()
      const tom = probe.whereItStands('tom')
      expect(tom.says()).toBe('On maps: Harbour, Island')
      tom.takeOff('p2')
      expect(tom.says()).toBe('On a map: Harbour')
      tom.tap()
      expect(tom.led).toStrictEqual(['tom harbour'])
    })
  })
}
