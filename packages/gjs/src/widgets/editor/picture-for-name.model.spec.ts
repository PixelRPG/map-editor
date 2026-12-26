import { describe, expect, it } from '@gjsify/unit'

import { carriedCellOf, carriedSprites, pictureForName, startSetOf } from './picture-for-name.model.ts'

const WORDS: Record<string, string> = {
  letter: 'Letter paper',
  granny: 'Granny woman',
  fruit: 'Fruit apple',
  crate: 'Crate box',
  gem: 'Gem jewel',
  wall: 'Wall',
  red: 'red',
  blue: 'blue',
}
const wordsOf = (tag: string) =>
  tag
    .split('-')
    .map((part) => WORDS[part] ?? '')
    .join(' ')
    .trim()

const sprite = (id: number, tags: string[], name?: string) => ({ id, col: id, row: 0, tags, name })
const SETS = [
  {
    id: 'sheet',
    data: {
      columns: 20,
      sprites: [
        sprite(0, ['wall']),
        sprite(1, ['fruit', 'crate']),
        sprite(2, ['fruit']),
        sprite(3, ['gem-red']),
        sprite(4, ['gem-blue']),
        sprite(5, ['letter']),
        sprite(6, ['granny']),
      ],
    },
  },
  { id: 'own', data: { columns: 20, sprites: [sprite(0, ['Glocke']), sprite(1, [], 'Shell')] } },
]
const find = (name: string) => {
  const found = pictureForName(SETS, name, wordsOf)
  return found && `${found.spriteSetId} ${found.spriteId}`
}

export default async () => {
  await describe('The picture for a name', async () => {
    await it('is the one with least besides it', async () => {
      expect(find('Apple')).toBe('sheet 2')
    })

    await it('knows a colour, and does not go by one alone', async () => {
      expect([find('Blue gem'), find('Gem'), find('Red sock')]).toStrictEqual(['sheet 4', 'sheet 3', null])
    })

    await it('goes by the first word it knows, and only by whole ones', async () => {
      expect([find('Letter to Granny'), find('Old jewel'), find('Gemini')]).toStrictEqual(['sheet 5', 'sheet 3', null])
    })

    await it('takes the first of two that are as good, whichever tag comes first', async () => {
      const sprites = [sprite(0, ['wall', 'gem-red', 'red']), sprite(1, ['Rubin']), sprite(2, ['gem-red'])]
      const sets = [{ id: 'sheet', data: { columns: 20, sprites } }]
      const words = (tag: string) => (tag === 'Rubin' ? '' : tag === 'gem-red' ? 'Gem Rubin' : wordsOf(tag))
      expect(pictureForName(sets, 'Rubin', words)).toStrictEqual({ spriteSetId: 'sheet', spriteId: 1 })
    })

    await it('looks at each tag of a big sheet once, however many pictures have it and words the name has', async () => {
      const tags = Object.keys(WORDS)
      const sprites = Array.from({ length: 2000 }, (_none, id) => sprite(id, [tags[id % tags.length]]))
      const asked: string[] = []
      const words = (tag: string) => {
        asked.push(tag)
        return wordsOf(tag)
      }
      expect(pictureForName([{ id: 'sheet', data: { columns: 50, sprites } }], 'My old grumpy uncle', words)).toBe(null)
      expect(asked.length <= 2 * tags.length).toBe(true)
    })

    await it('hears the word at the end of a longer one, where no whole word fits', async () => {
      const key = [{ id: 'sheet', data: { columns: 20, sprites: [sprite(0, ['wall']), sprite(1, ['key-gold'])] } }]
      const german = (tag: string) => (tag.startsWith('key') ? 'Schlüssel Tür' : wordsOf(tag))
      const called = (name: string) => pictureForName(key, name, german)?.spriteId ?? null
      expect([
        called('Goldschlüssel'),
        called('Goldschluessel'),
        called('Alter HAUSSCHLÜSSEL'),
        called('Schlüsselbund'),
      ]).toStrictEqual([1, 1, 1, null])
      // Three letters end too many words, and nobody carries a wall.
      expect([called('Kostür'), called('Stonewall')]).toStrictEqual([null, null])
    })

    await it('takes nothing one cannot carry', async () => {
      expect([find('Wall'), find('Granny'), find('')]).toStrictEqual([null, null, null])
    })

    await it('knows the words and names somebody gave to pictures of their own', async () => {
      expect([find('Glocke'), find('shell')]).toStrictEqual(['own 0', 'own 1'])
    })
  })

  await describe('What the pictures open with', async () => {
    const figure = {
      id: 'hero',
      data: { columns: 4, sprites: [sprite(0, [])], characterAnimations: [{ id: 'idle', frames: [] }] },
    }
    const ground = { id: 'meadow', data: { columns: 4, sprites: [sprite(0, ['wall'])] } }
    const start = (
      sets: Parameters<typeof startSetOf>[0],
      isFor: 'thing' | 'somebody',
      last: string | null,
      own = '',
    ) => sets[startSetOf(sets, { own, isFor, last })]?.id

    await it('is the set of the picture there is', async () => {
      expect(start([ground, figure, ...SETS], 'thing', 'meadow', 'hero')).toBe('hero')
    })

    await it('is the one with most to carry for a thing, and figures for somebody', async () => {
      expect(start([figure, ground, ...SETS], 'thing', 'meadow')).toBe('sheet')
      expect(start([ground, ...SETS, figure], 'somebody', 'meadow')).toBe('hero')
    })

    await it('is the last one used where nothing can be carried, and no figure', async () => {
      const other = { ...ground, id: 'other' }
      expect(start([figure, ground, other], 'thing', 'other')).toBe('other')
      expect(start([figure, ground, other], 'thing', 'hero')).toBe('meadow')
      expect(start([figure], 'thing', null)).toBe('hero')
    })

    await it('begins where the things to carry are close together', async () => {
      const at = (id: number, tag: string) => ({ id, col: id % 20, row: Math.floor(id / 20), tags: [tag] })
      const banners = [0, 1, 2, 3].map((id) => at(id, `banner-${id}`))
      const sprites = [...banners, at(4, 'wall'), at(170, 'coin'), at(171, 'gem-red'), at(172, 'egg')]
      expect(carriedCellOf({ columns: 20, sprites })).toBe(170)
      expect(carriedCellOf({ columns: 20, sprites: [at(1, 'wall')] })).toBe(null)
    })

    await it('shows what lies by itself, not its shelf nor a part of something larger, and one of every kind first', async () => {
      const sprites = [
        sprite(0, ['banner-red']),
        sprite(1, ['book', 'shelf']),
        sprite(2, ['book-red', 'book']),
        sprite(3, ['mirror']),
        sprite(4, ['wall']),
        sprite(5, ['book-teal', 'book']),
        sprite(6, ['gem-teal']),
      ]
      const pieces = [{ col: 3, row: 0, columns: 1, rows: 2 }]
      expect(carriedSprites({ columns: 20, sprites, pieces }).map(({ id }) => id)).toStrictEqual([2, 6, 5])
      expect(carriedSprites({ columns: 20, sprites: [sprite(0, [])] })).toStrictEqual([])
    })
  })
}
