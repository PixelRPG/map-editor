import { describe, expect, it } from '@gjsify/unit'

import { pictureForName } from './picture-for-name.model.ts'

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

    await it('takes nothing one cannot carry', async () => {
      expect([find('Wall'), find('Granny'), find('')]).toStrictEqual([null, null, null])
    })

    await it('knows the words and names somebody gave to pictures of their own', async () => {
      expect([find('Glocke'), find('shell')]).toStrictEqual(['own 0', 'own 1'])
    })
  })
}
