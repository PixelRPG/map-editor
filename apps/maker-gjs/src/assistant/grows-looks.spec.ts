import { describe, expect, it } from '@gjsify/unit'

import { planOfPicture } from '../services/growing-picture.ts'
import { Asked } from './asked.ts'
import { sizesOf } from './grows.ts'
import { looksAsked } from './grows-looks.ts'

const COLOURS = { r: '#a8483a', w: '#c9b27c', d: '#3b2a1e', s: '#7a2f26' }
/** Three by two tiles of 2x2 pixels: a roof, and a wall with its door in the middle. */
const HUT = { rows: ['rrrrrr', 'srrrrs', 'wwddww', 'wwddww'], colours: COLOURS }
const SIZE = { columns: 3, rows: 2, above: 1 }
const PAPERS = new Map([
  ['pane', { rows: ['..', '.b'], colours: { b: '#223344' } }],
  ['big', { rows: ['...', '...'], colours: {} }],
])
const RAMPS = [{ name: 'blue' as const, colours: ['#000011', '#000022', '#000033', '#000044', '#000055'] }]

const GROWS = { wider: [0] }
const read = (looks: object, door?: { x: number; y: number }, paper = HUT) =>
  looksAsked(
    new Asked({ grows: { wider: 'column 0', ...looks } }, ['grows']),
    paper,
    SIZE,
    { ...GROWS, ...(door && { door }) },
    {
      paper: (name) => PAPERS.get(name),
      ramps: RAMPS,
    },
  )
const why = (looks: object, paper = HUT): string => {
  try {
    read(looks, undefined, paper)
    return 'taken'
  } catch (error) {
    return (error as Error).message
  }
}

export default async () => {
  await describe('windows and colours of a paper', async () => {
    await it('takes a window into a row, and leaves the door free', async () => {
      const { windows, more } = read({ windows: { paper: 'pane', row: 'row 0' } }, { x: 1, y: 1 })
      expect(windows).toStrictEqual({ tiles: [6], rows: [0] })
      expect(more.map(({ key, like }) => [key, like])).toStrictEqual([['window', null]])
      const door = { x: 1, y: 1 }
      expect(read({ windows: { paper: 'pane', row: 1 } }, door).windows?.among).toStrictEqual([0, 2])
      expect(read({ windows: { paper: 'pane', row: 1, column: '1-2' } }, door).windows?.among).toStrictEqual([2])
    })

    await it('makes the tiles of a part in each other colour, and knows what the drawn one is called', async () => {
      const { colours, more } = read({
        colours: { roof: { blue: { r: 'blue 2', s: 'blue 1' }, green: { r: '#00ff00' } } },
      })
      expect(colours).toStrictEqual([
        {
          ...{ id: 'roof', name: 'Roof', names: ['Red', 'Blue', 'Green'] },
          tiles: [
            [0, 1, 2],
            [6, 7, 8],
            [9, 10, 11],
          ],
        },
      ])
      expect(more.map(({ key }) => key).slice(0, 4)).toStrictEqual([
        ...['roof/blue/0', 'roof/blue/1', 'roof/blue/2', 'roof/green/0'],
      ])
      expect(more[0].drawing.rows).toStrictEqual(['rr', 'sr'])
      expect([more[0].drawing.colours.r, more[3].drawing.colours.s]).toStrictEqual(['#000022', COLOURS.s])
      expect(read({ colours: { roof: { rusty: {}, blue: { r: 'blue 2' } } } }).colours?.[0].names).toStrictEqual([
        ...['Rusty', 'Blue'],
      ])
      expect(read({ colours: { roof: { red: { r: '#ff0000' } } } }).colours?.[0].names).toStrictEqual(['Drawn', 'Red'])
    })

    await it('shows both sizes with windows, and the other colour', async () => {
      const looks = read(
        { windows: { paper: 'pane', row: 1 }, colours: { roof: { blue: { r: 'blue 2' } } } },
        { x: 1, y: 1 },
      )
      const plan = planOfPicture(SIZE, { ...GROWS, door: { x: 1, y: 1 }, ...looks })
      const { least, next, recoloured } = sizesOf(
        HUT,
        plan,
        looks.more.map(({ drawing }) => drawing),
      )
      expect([least.size, next.size]).toStrictEqual(['3x2', '4x2'])
      // Only two columns beside the door: too narrow for a window.
      expect(least.drawing.rows).toStrictEqual(HUT.rows)
      expect(next.drawing.rows).toStrictEqual(['rrrrrrrr', 'srsrrrrs', 'wwwwddww', 'wbwwddwb'])
      const letter = recoloured?.drawing.rows[0][0] ?? ''
      expect(recoloured?.drawing.colours[letter]).toBe('#000022')
    })

    await it('says what does not go, and the right form', async () => {
      expect(why({ windows: { paper: 'nope', row: 1 } })).toContain(
        'grows.windows.paper is "nope", and there is no such',
      )
      expect(why({ windows: { paper: 'big', row: 1 } })).toContain(
        'with 3x2. One window is one tile of 2x2, clear around',
      )
      expect(why({ windows: { paper: 'pane' } })).toBe('grows.windows.row is missing, as "row 2".')
      expect(why({ colours: {} })).toContain('grows.colours is empty. Write it as {"roof": {"blue": {"r": "blue 2"}}}')
      expect(why({ colours: { roof: { blue: {} } } })).toContain('grows.colours.roof needs a colour')
      expect(why({ colours: { roof: { blue: { r: 'bluish' } } } })).toContain('grows.colours.roof.blue.r is no colour')
      expect(why({ colours: { roof: { blue: { x: '#000000' } } } })).toContain(
        'changes "x", and the paper has no such letter',
      )
      expect(why({ colours: { 'big roof': { blue: { r: '#000000' } } } })).toContain('has to be one word')
      const both = { colours: { roof: { blue: { r: '#000011' } }, wall: { grey: { w: '#888888' } } } }
      expect(why(both)).toBe('taken')
      expect(why(both, { ...HUT, rows: ['rrrrrr', 'srrrww', 'wwddww', 'wwddww'] })).toContain(
        'has roof and wall on the tile at column 2 row 0. Let one end where the next tile begins',
      )
    })
  })
}
