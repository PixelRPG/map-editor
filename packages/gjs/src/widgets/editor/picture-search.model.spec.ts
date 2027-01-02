import { describe, expect, it } from '@gjsify/unit'

import type { SearchedSheet } from './picture-picker.model.ts'
import { PictureSearch } from './picture-search.model.ts'

/** A set of one row, with a picture for each of `tags`. */
const sheet = (id: string, ...tags: string[]): SearchedSheet => ({
  id,
  label: id,
  data: { columns: tags.length, sprites: tags.map((tag, col) => ({ id: col, col, row: 0, tags: [tag] })) },
})

const search = (...sheets: (SearchedSheet | null)[]) => new PictureSearch(sheets, (tag) => tag)

export default async () => {
  await describe('the search of the picture dialog', async () => {
    await it('knows every tag, also beside a set that did not load', async () => {
      expect([...search(sheet('wood', 'tree', 'stone'), null, sheet('town', 'door', 'stone')).tags]).toStrictEqual([
        'tree',
        'stone',
        'door',
      ])
      expect(search(null).tags.size).toBe(0)
    })

    await it('finds the pictures of one set, and none without a word', async () => {
      const both = search(sheet('wood', 'stone', 'tree', 'tree'), null)
      expect([...both.foundIn(0, 'tree')]).toStrictEqual([1, 2])
      expect([...both.foundIn(0, '')]).toStrictEqual([])
      expect([...both.foundIn(1, 'tree')]).toStrictEqual([])
    })

    await it('stays at home where that has one, and goes to the first that has one else', async () => {
      const three = search(sheet('town', 'door'), sheet('wood', 'tree'), sheet('park', 'tree'))
      expect(three.setFor('tree', [2])).toBe(2)
      expect(three.setFor('tree', [0])).toBe(1)
      expect(three.setFor('dragon', [2])).toBe(2)
      expect(three.setFor('', [2])).toBe(2)
      // Home are two sets that are one entry.
      expect(three.setFor('tree', [0, 2])).toBe(2)
    })

    await it('goes to the set where something is called just so, away from a word that only begins like it', async () => {
      const two = search(sheet('home', 'doormat'), sheet('town', 'door'))
      expect(two.setFor('doorm', [1])).toBe(0)
      expect(two.setFor('door', [0])).toBe(1)
    })

    await it('takes a slip for what was meant, only where no set has the word itself', async () => {
      const two = search(sheet('wood', 'lantern'), sheet('town', 'door'))
      expect([...two.foundIn(0, 'lanten')]).toStrictEqual([0])
      expect(two.setFor('lanten', [1])).toBe(0)
      const exact = search(sheet('wood', 'lantern'), sheet('town', 'lanten'))
      expect([...exact.foundIn(0, 'lanten')]).toStrictEqual([])
    })

    await it('answers for the word of now, not for the one before', async () => {
      const one = search(sheet('wood', 'tree', 'stone'))
      expect([...one.foundIn(0, 'tree')]).toStrictEqual([0])
      expect([...one.foundIn(0, 'stone')]).toStrictEqual([1])
    })
  })
}
