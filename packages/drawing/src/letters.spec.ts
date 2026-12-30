import { describe, expect, it } from '@gjsify/unit'

import { letterFor, nameOf } from './letters.ts'

export default async () => {
  await describe('letters', async () => {
    await it('calls the colours of a sheet by their plain names', async () => {
      const names = {
        '#321a28': 'black',
        '#ffffff': 'white',
        '#fff3dc': 'white',
        '#a3a9c2': 'grey',
        '#b32a45': 'red',
        '#5a1730': 'red',
        '#f08a2c': 'orange',
        '#8a4f32': 'brown',
        '#76443c': 'brown',
        '#4a2a26': 'brown',
        '#f8c832': 'yellow',
        '#4da843': 'green',
        '#7be4dc': 'turquoise',
        '#3b5fb0': 'blue',
        '#9468b8': 'violet',
        '#7a2f5c': 'violet',
        '#ee94b8': 'pink',
      }
      for (const [colour, name] of Object.entries(names))
        expect(`${colour} ${nameOf(colour)}`).toBe(`${colour} ${name}`)
    })

    await it('gives a letter that says the colour, and another one when that is taken', async () => {
      expect(letterFor('#4da843', {})).toBe('g')
      expect(letterFor('#4da843', { g: '#1d4a35' })).toBe('G')
      const taken = Object.fromEntries([...'gGlLfF'].map((letter) => [letter, '#1d4a35']))
      expect(letterFor('#4da843', taken)).toBe('a')
    })

    await it('has none left when all are taken', async () => {
      const all: Record<string, string> = {}
      for (let letter = letterFor('#4da843', all); letter; letter = letterFor('#4da843', all)) all[letter] = '#4da843'
      expect(Object.keys(all).length >= 80).toBe(true)
      expect(Object.keys(all).some((letter) => letter === '.' || letter === '|')).toBe(false)
    })
  })
}
