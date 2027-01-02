/** The picture dialog offers no see-through cells. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Picture dialog', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./picture-picker.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: an empty cell cannot be chosen')
      return
    }

    await it('takes no empty cell, and stays open', async () => {
      const picker = await probe.openPicker()
      picker.press(1)
      expect(picker.picked).toStrictEqual([])
      picker.press(3)
      expect(picker.picked).toStrictEqual([3])
      picker.close()
    })

    await it('takes a picture of your own, also into a project without any', async () => {
      expect(await probe.bringOwnPicture(1)).toStrictEqual(['dragon'])
      expect(await probe.bringOwnPicture(0)).toStrictEqual(['dragon'])
    })

    await it('takes one that was drawn just now in the same way', async () => {
      expect(await probe.bringOwnPicture(1, 'Draw it yourself')).toStrictEqual(['teapot'])
      expect(await probe.bringOwnPicture(0, 'Draw it yourself')).toStrictEqual(['teapot'])
    })

    await it('goes to the set that has what was searched for, says when none has, and comes back', async () => {
      const seen = await probe.searchFor('tree', 'dragon', '', 'people')
      expect(seen).toStrictEqual([
        [1, 'sheet'],
        [0, 'nothing'],
        [0, 'sheet'],
        [0, 'sheet'],
      ])
    })

    await it('says how many there are, and goes from one to the next with Enter', async () => {
      const { seen, picked } = await probe.stepThroughTrees(3)
      expect(seen).toStrictEqual(['2 pictures', ['1 of 2', 1, 0], ['2 of 2', 3, 0], ['1 of 2', 1, 0]])
      expect(picked).toStrictEqual([])
    })

    await it('counts a picture of several tiles once, and marks a tile of it that one can take', async () => {
      const { seen } = await probe.stepThroughTrees(4, probe.largeTrees)
      expect(seen).toStrictEqual(['3 pictures', ['1 of 3', 1, 0], ['2 of 3', 3, 1], ['3 of 3', 5, 0], ['1 of 3', 1, 0]])
    })

    await it('finds a figure on a sheet of its own by what its set is called', async () => {
      expect(await probe.searchFor('person')).toStrictEqual([[0, 'sheet']])
    })

    await it('opens with things to carry for a thing, and with figures for somebody', async () => {
      expect(await probe.opensWith('thing')).toBe(2)
      expect(await probe.opensWith('somebody')).toBe(0)
      expect(await probe.opensWith('thing', 'meadow')).toBe(1)
    })

    await it('goes from picture to picture with the arrow keys', async () => {
      const picker = await probe.openPicker()
      picker.right()
      picker.enter()
      expect(picker.picked).toStrictEqual([3])
      picker.close()
    })

    await it('begins with what one can carry, for something in a bag only', async () => {
      expect(await probe.carriedOffers(true)).toStrictEqual({ count: 2, picked: [3] })
      expect(await probe.carriedOffers(false)).toStrictEqual({ count: 0, picked: [] })
    })

    await it('offers sets that belong together as one, drawn below each other', async () => {
      const picker = await probe.openGrouped('large')
      expect(picker.entries).toStrictEqual(['My things', 'Town'])
      expect([picker.shown(), picker.marks()]).toStrictEqual([
        [0, 2],
        [null, [0, 5]],
      ])
      expect(await picker.isMarkSeen()).toBe(true)
      picker.open(1)
      expect([picker.shown(), picker.marks()]).toStrictEqual([[1, 1], [null]])
      picker.open(0)
      picker.tap(1, 6)
      expect(picker.picked).toStrictEqual(['large 6'])
      picker.close()
    })

    await it('goes with Enter from what it finds on one of them to the next', async () => {
      const picker = await probe.openGrouped('town')
      picker.search('tree')
      expect(picker.shown()).toStrictEqual([0, 2])
      picker.enter()
      expect(picker.marks()).toStrictEqual([[1, 0], null])
      expect(await picker.isMarkSeen()).toBe(true)
      picker.enter()
      expect(picker.marks()).toStrictEqual([null, [3, 11]])
      expect(await picker.isMarkSeen()).toBe(true)
      // The word goes, and the person is where they were.
      picker.search('')
      expect(picker.shown()).toStrictEqual([1, 1])
      picker.close()
    })

    for (const phone of ['on its side', 'upright'] as const) {
      await it(`shows the search and what it finds above the keyboard of a phone ${phone}`, async () => {
        const { low, high } = await probe.lookWithKeyboard(phone)
        expect(low).toStrictEqual({
          isFieldSeen: true,
          isFoundSeen: true,
          own: { isInHeader: true, says: 'Draw it yourself' },
        })
        expect(high).toStrictEqual({ isInHeader: false, says: 'Draw it yourself' })
      })
    }
  })
}
