import { describe, expect, it } from '@gjsify/unit'

import { clearDrawing, drawing } from './drawing.ts'
import { withRows } from './edits.ts'
import { refusalOf } from './refusal.fixture.ts'
import { legendLines, withRulers } from './rulers.ts'

const colours = { o: '#27305e', g: '#4da843' }

export default async () => {
  await describe('rulers', async () => {
    await it('puts numbers at rows and columns', async () => {
      expect(withRulers(drawing(['og.', '.go'], colours))).toBe(['   012', '0| og.', '1| .go'].join('\n'))
    })

    await it('says the tens and keeps groups of eight under their numbers', async () => {
      const lines = withRulers(
        withRows(clearDrawing({ width: 12, height: 11 }, colours), { 10: '........ooog' }),
      ).split('\n')
      expect(lines[0]).toBe('    0          1')
      expect(lines[1]).toBe('    01234567 8901')
      expect(lines[2]).toBe(' 0| ........ ....')
      expect(lines.at(-1)).toBe('10| ........ ooog')
    })

    await it('gives rows that can be sent back as they are', async () => {
      const picture = drawing(['oooooooooo', 'gggggggggg'], colours)
      const rows = withRulers(picture)
        .split('\n')
        .filter((line) => line.includes('|'))
        .map((line) => line.slice(line.indexOf('|') + 1))
      expect(drawing(rows, colours)).toStrictEqual(picture)
    })

    await it('shows what lies underneath beside it, and where it shows through', async () => {
      const under = drawing(['gg.', '.g.'], colours)
      expect(withRulers(drawing(['o..', '...'], colours), under)).toBe(
        ['   012   012', '0| o,.   gg.', '1| .,.   .g.'].join('\n'),
      )
      expect(refusalOf(() => withRulers(under, drawing(['g'], colours)))?.message).toBe(
        'One picture is 3x2, the other one 1x1.',
      )
    })

    await it('says what each letter is and how much there is of it', async () => {
      expect(legendLines(drawing(['oo.'], colours))).toStrictEqual(['o #27305e blue 2', 'g #4da843 green 0'])
    })
  })
}
