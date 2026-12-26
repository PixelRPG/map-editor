import { describe, expect, it } from '@gjsify/unit'

import { mapsApart } from './maps-apart.ts'

/** Ways as `a>b`, there and back as `a=b`, and `>b` for one from anywhere; `s` is the start. */
function apart(maps: string, ways: string): string {
  const all = ways
    .split(' ')
    .filter(Boolean)
    .flatMap((way) => {
      const [from, to] = way.split(/[>=]/)
      const there = { from: from || null, to }
      return way.includes('=') ? [there, { from: to, to: from }] : [there]
    })
  return mapsApart([...maps], all, 's')
    .map((group) => group.join(''))
    .join(' ')
}

export default async () => {
  await describe('maps that only lead to each other', async () => {
    await it('are named together, each group once', async () => {
      expect(apart('sabc', 'a=b b=c')).toBe('abc')
      expect(apart('sabcd', 'c=d a=b')).toBe('ab cd')
      expect(apart('sabc', 'a>b b>c c>a')).toBe('abc')
    })

    await it('are not there once one way leads in, from the start or from anywhere', async () => {
      expect(apart('sabc', 's>a a=b b=c')).toBe('')
      expect(apart('sabc', '>c a=b b=c')).toBe('')
      expect(apart('sabc', 's=a a=b b=c')).toBe('')
    })

    await it('leave out a map nothing leads to, and what lies only behind it', async () => {
      expect(apart('sabc', '')).toBe('')
      expect(apart('sabc', 'a>b b>c')).toBe('')
      // The dungeon of three rooms, with a last one that only leads back.
      expect(apart('sabct', 'a=b b=c t>c')).toBe('abc')
      // A staircase inside one map is no way in.
      expect(apart('sa', 'a>a')).toBe('')
    })

    await it('may lead to the start themselves', async () => {
      expect(apart('sab', 'a=b b>s')).toBe('ab')
    })
  })
}
