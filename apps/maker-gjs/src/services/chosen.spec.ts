import { describe, expect, it } from '@gjsify/unit'

import { Chosen } from './chosen.ts'

const LISTED = ['a', 'b', 'c', 'd', 'e']

export default async () => {
  await describe('Chosen', async () => {
    await it('takes a row in and out again', async () => {
      const chosen = new Chosen()
      for (const id of ['b', 'd', 'b']) chosen.toggle(id)
      expect(chosen.ids).toStrictEqual(['d'])
    })

    await it('reaches from the row tapped last, in either direction, also when it is moved', async () => {
      const chosen = new Chosen()
      chosen.toggle('c')
      chosen.reach('e', LISTED)
      expect(chosen.ids).toStrictEqual(['c', 'd', 'e'])
      chosen.reach('a', LISTED)
      expect([...chosen.ids].sort()).toStrictEqual(LISTED)
    })

    await it('begins at the open row, and at the one pressed where none is open', async () => {
      const chosen = new Chosen()
      chosen.reach('d', LISTED, 'b')
      expect(chosen.ids).toStrictEqual(['b', 'c', 'd'])
      chosen.clear()
      chosen.reach('d', LISTED, 'somebody a search hides')
      expect(chosen.ids).toStrictEqual(['d'])
    })

    await it('goes by the order one sees, and not by what a search hides', async () => {
      const chosen = new Chosen()
      chosen.toggle('e')
      chosen.reach('b', ['e', 'b', 'a'])
      expect(chosen.ids).toStrictEqual(['e', 'b'])
    })

    await it('lets go of what is gone', async () => {
      const chosen = new Chosen()
      chosen.add(LISTED)
      chosen.keepOnly((id) => id !== 'c')
      expect(chosen.ids).toStrictEqual(['a', 'b', 'd', 'e'])
    })
  })
}
