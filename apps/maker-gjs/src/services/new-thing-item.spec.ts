import { describe, expect, it } from '@gjsify/unit'

import { NewThingItem, type NewThingItemStart } from './new-thing-item.ts'

const FISH = { spriteSetId: 'town', spriteId: 7 }
const NET = { spriteSetId: 'town', spriteId: 4 }
const MINE = { spriteSetId: 'own', spriteId: 0 }

const items = [
  { value: 'net', label: 'Net', picture: NET },
  { value: 'bell', label: 'Bell' },
]

const thing = (start: Partial<NewThingItemStart> = {}) =>
  new NewThingItem({
    items,
    itemId: '',
    suggestion: 'Item',
    pictureForName: (name) => (name === 'Fish' ? FISH : null),
    ...start,
  })

export default async () => {
  await describe('the item and the picture of a new thing', async () => {
    await it('is the item that has the name, however it is written', async () => {
      const made = thing()
      expect([' net', 'NET', 'Nets', ''].map((name) => made.seenAs(name).known?.value)).toStrictEqual([
        'net',
        'net',
        undefined,
        undefined,
      ])
    })

    await it('is the chosen item, whatever the name becomes', async () => {
      const made = thing()
      made.choose('bell')
      expect(made.seenAs('Net').known?.value).toBe('bell')
      made.choose('')
      expect(made.seenAs('Net').known?.value).toBe('net')
    })

    await it('takes the name of the chosen item until somebody types one', async () => {
      const made = thing()
      made.choose('net')
      expect(made.nameToFill('Item')).toBe('Net')
      made.choose('bell')
      expect(made.nameToFill('Net')).toBe('Bell')
      made.choose('')
      expect(made.nameToFill('Bell')).toBe('Item')
      made.choose('net')
      expect(made.nameToFill('My own')).toBe(null)
    })

    await it('looks like its name, until somebody picks a picture', async () => {
      const made = thing()
      expect(made.pictureOf('Fish')).toStrictEqual(FISH)
      made.pick(MINE)
      expect(['Fish', 'Net', 'Zorp'].map((name) => made.pictureOf(name))).toStrictEqual([MINE, MINE, MINE])
    })

    await it('shows the picture of an item there is, and does not make the thing with it', async () => {
      const made = thing()
      expect(made.seenAs('Net').picture).toStrictEqual(NET)
      expect(made.pictureOf('Net')).toBe(null)
      // One without a picture gets none that fits its name.
      expect(thing({ pictureForName: () => FISH }).seenAs('Bell').picture).toBe(null)
    })

    await it('says that no picture has the name, only of one somebody typed', async () => {
      const made = thing()
      const said = ['Zorp', ' Item ', ' ', 'Fish', 'Bell'].map((name) => made.seenAs(name).isUnknown)
      expect(said).toStrictEqual([true, false, false, false, false])
      made.pick(MINE)
      expect(made.seenAs('Zorp').isUnknown).toBe(false)
    })

    await it('knows no picture by a name where nobody is asked about one', async () => {
      expect(thing({ pictureForName: undefined }).pictureOf('Fish')).toBe(null)
    })
  })
}
