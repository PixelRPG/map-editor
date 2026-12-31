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

    await it('shows the picture a new item gets by its name, says when none fits, and offers a few', async () => {
      const none = 'No picture has this name. Click to choose one.'
      probe.useMouse()
      expect(await probe.newWithPicture('item', ['Zorp', 'Net', '', 'Fish'])).toStrictEqual({
        heading: 'New item',
        said: [
          [none, true],
          ['Town', false],
          ['Not chosen yet', true],
          ['Town', true],
        ],
        made: [['Fish', 1, false]],
      })
      expect((await probe.newWithPicture('item', ['Fish'], true)).made).toStrictEqual([['Fish', 2, false]])
      expect((await probe.newWithPicture('item', ['Zorp'])).made).toStrictEqual([['Zorp', undefined, false]])
      // Such an item is there, so nothing is made.
      expect((await probe.newWithPicture('item', ['net'])).made).toStrictEqual([])
    })

    await it('makes a weapon on the page of a weapon, also one called like something else', async () => {
      const { heading, made } = await probe.newWithPicture('weapon', ['Net'])
      expect(heading).toBe('New weapon')
      expect(made).toStrictEqual([['Net', undefined, true]])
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

    await it('offers a person things for each place, and says what is missing or not seen on them', async () => {
      const [hand, head, charm] = [
        'In the hand: Not chosen yet',
        'On the head: Make something for the head first',
        'Lucky charm: Make a lucky charm first',
      ]
      const unseen = 'Clothes: Cape\nNobody sees it on this figure yet. Draw it for them.'
      expect(await probe.wearsAndHolds()).toStrictEqual({
        about: 'Only for the look: it makes nobody stronger, and nobody can take it away.',
        seen: [
          { said: [hand, head, 'Clothes: Apron', charm], leadsTo: null },
          { said: [hand, head, unseen, charm], leadsTo: 'cape' },
        ],
        forTheHand: ['New…', 'Spoon'],
      })
    })
  })
}
