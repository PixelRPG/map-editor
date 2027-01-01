import { describe, expect, it } from '@gjsify/unit'

import { inTwoLines } from './two-lines.ts'

export default async () => {
  await describe('a name in two lines', async () => {
    await it('is cut where both lines are short, and only if it is long', async () => {
      expect(
        ['Teal rug', 'Giebelhaus', 'Market stall', 'White flower bed', 'Wall of the hall', 'Blumenbeetrand'].map(
          (name) => inTwoLines(name, 10),
        ),
      ).toStrictEqual([
        'Teal rug',
        'Giebelhaus',
        'Market\nstall',
        'White\nflower bed',
        'Wall of\nthe hall',
        'Blumenbeetrand',
      ])
    })
  })
}
