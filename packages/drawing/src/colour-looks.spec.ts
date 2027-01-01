import { describe, expect, it } from '@gjsify/unit'

import { looksOf } from './colour-looks.ts'

export default async () => {
  await describe('how a colour looks', async () => {
    await it('says how light it is, and what is in a grey or a white', async () => {
      const seen = ['#d6dbe6', '#c5cbd9', '#e6dabf', '#cccccc', '#c58f5c', '#c66527', '#1d4a35', '#4a90e0', '#dbdbdb']
      expect(seen.map(looksOf)).toStrictEqual([
        'nearly white, a little blue',
        'light grey, a little blue',
        'nearly white, a little yellow',
        'light grey',
        'light brown',
        'orange',
        'dark green',
        'blue',
        'nearly white',
      ])
    })

    await it('has words for the ends', async () => {
      expect(['#ffffff', '#000000', '#1c1c28'].map(looksOf)).toStrictEqual(['white', 'black', 'black'])
    })
  })
}
