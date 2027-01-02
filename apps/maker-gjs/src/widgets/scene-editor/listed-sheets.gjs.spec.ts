import { describe, expect, it } from '@gjsify/unit'

import { withDrawnFirst } from './listed-sheets.ts'

const sheets = (...ids: string[]) => ids.map((id) => ({ id, name: `the ${id}` }))
const said = (chips: readonly { id: string; chip?: string }[]) =>
  chips.map(({ id, chip }) => (chip ? `${chip}: ${id}` : id))

export default async () => {
  await describe('the sheets of a map as chips', async () => {
    await it('begin with everything somebody drew, as one', async () => {
      expect(
        said(withDrawnFirst(sheets('forest', 'own-pieces', 'own-pieces-seat-2', 'own-drawings', 'own-grounds'))),
      ).toStrictEqual([
        'the own-drawings: own-drawings',
        'the own-drawings: own-pieces',
        'the own-drawings: own-pieces-seat-2',
        'forest',
        'own-grounds',
      ])
    })

    await it('call it the same where only large pictures were drawn, and change nothing without any', async () => {
      expect(said(withDrawnFirst(sheets('forest', 'own-pieces')))).toStrictEqual(['Own drawings: own-pieces', 'forest'])
      expect(said(withDrawnFirst(sheets('forest', 'garden')))).toStrictEqual(['forest', 'garden'])
    })
  })
}
