import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { clearDrawing, drawing, type Drawing } from './drawing.ts'
import { type Material, materialOf, SHADOW, withBody, withClumps, withDots, withShadow } from './material.ts'
import { refusalOf } from './refusal.fixture.ts'
import { placesOf } from './shape-words.ts'

const LEAF = materialOf(['#1d4a35', '#2f7d3f', '#4da843', '#8fd05a', '#c8ee9a'])

/** The rows with o, d, m and l for the four shades, whatever letters they got. */
function shadesOf({ rows, colours }: Drawing, { outline, dark, middle, light }: Material = LEAF): string[] {
  const names: Record<string, string> = { [outline]: 'o', [dark]: 'd', [middle]: 'm', [light]: 'l' }
  return rows.map((row) => [...row].map((letter) => names[colours[letter]] ?? '.').join(''))
}

export default async () => {
  await describe('materials', async () => {
    await it('takes the first four of a ramp, and no shorter one', async () => {
      expect(LEAF).toStrictEqual({ outline: '#1d4a35', dark: '#2f7d3f', middle: '#4da843', light: '#8fd05a' })
      expect(refusalOf(() => materialOf(['#1d4a35']))?.problem).toBe(DrawingProblem.Colour)
    })

    await it('lights a body from the upper left and outlines it, as in the pictures of our games', async () => {
      const body = withBody(clearDrawing({ width: 9, height: 9 }), placesOf('oval row 0-8 column 0-8'), LEAF)
      // What `solid` of `scripts/draw-garden.py` draws for the same circle.
      expect(shadesOf(body)).toStrictEqual([
        '...ooo...',
        '.oollloo.',
        '.olllmlo.',
        'ollmmmmdo',
        'ollmmmddo',
        'oddmmdddo',
        '.odddddo.',
        '.oodddoo.',
        '...ooo...',
      ])
    })

    await it('leaves the shade out of a flat one', async () => {
      const board = withBody(clearDrawing({ width: 5, height: 5 }), placesOf('box row 0-4 column 0-4'), LEAF, true)
      expect(shadesOf(board)).toStrictEqual(['ooooo', 'olllo', 'olmmo', 'olmmo', 'ooooo'])
    })

    await it('goes on over the edge of the picture without an outline', async () => {
      const rail = withBody(clearDrawing({ width: 4, height: 4 }), placesOf('box row 0-3 column -3-7'), LEAF, true)
      expect(shadesOf(rail)).toStrictEqual(['oooo', 'llll', 'mmmm', 'oooo'])
    })

    await it('outlines clumps only around all of them', async () => {
      const shapes = [placesOf('oval row 0-6 column 0-6'), placesOf('oval row 0-6 column 4-10')]
      const both = shadesOf(withClumps(clearDrawing({ width: 11, height: 7 }), shapes, LEAF))
      // The second one begins in the middle of the first: its edge there is a shade and no outline.
      expect(both[2]).toBe('ollldlllmdo')
      const lump = shadesOf(withBody(clearDrawing({ width: 11, height: 7 }), shapes.flat(), LEAF))
      expect(lump[2]).toBe('olllmlmlmdo')
    })

    await it('keeps the letters of the picture and shares those of the same colour', async () => {
      const paper = drawing(['g..'], { g: LEAF.outline, o: '#f08a2c' })
      const dotted = withDots(paper, placesOf('dots row 0 column 2'), LEAF.outline)
      expect(dotted).toStrictEqual({ rows: ['g.g'], colours: paper.colours })
    })

    await it('refuses a single pixel outside', async () => {
      const refusal = refusalOf(() => withDots(clearDrawing({ width: 2, height: 2 }), [{ row: 2, column: 0 }], SHADOW))
      expect(refusal?.problem).toBe(DrawingProblem.Outside)
    })

    await it('puts a shadow under a thing, never on it', async () => {
      const thing = drawing(['.r.', 'rtr'], { r: '#e0484f', t: '#ffffff80' })
      const shaded = withShadow(thing, placesOf('box row 1 column -1-2'))
      expect(shaded.rows[0]).toBe('.r.')
      expect([...shaded.rows[1]].map((letter) => shaded.colours[letter] === '#e0484f')).toStrictEqual([
        true,
        false,
        true,
      ])
      expect(shaded.colours[shaded.rows[1][1]] === '#ffffff80').toBe(false)
      const beside = withShadow(thing, placesOf('box row 0 column 0-1'))
      expect(beside.colours[beside.rows[0][0]]).toBe(SHADOW)
      expect(beside.rows[0][1]).toBe('r')
    })
  })
}
