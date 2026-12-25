/** What stays in a list after somebody put it right there. */

import { describe, expect, it } from '@gjsify/unit'

import { type ShownRow, withSolved } from './solved-rows.ts'

const list = (words: string) => words.split(' ').map((id) => ({ id }))
const plain = (words: string): ShownRow<{ id: string }>[] => list(words).map((row) => ({ row, solved: false }))
const read = (rows: readonly ShownRow<{ id: string }>[]) =>
  rows.map(({ row, solved }) => (solved ? `(${row.id})` : row.id)).join(' ')

export default async () => {
  await describe('a list where things are put right', async () => {
    await it('keeps what was put right here in its place', async () => {
      expect(read(withSolved(plain('a b c'), list('a c'), new Set(['b'])))).toBe('a (b) c')
      expect(read(withSolved(plain('a b c'), list('b c'), new Set(['a'])))).toBe('(a) b c')
    })

    await it('keeps two in a row, in their order', async () => {
      const first = withSolved(plain('a b c'), list('a c'), new Set(['b']))
      expect(read(withSolved(first, list('a'), new Set(['b', 'c'])))).toBe('a (b) (c)')
    })

    await it('lets go what somebody else put right, and shows an undone one as open', async () => {
      expect(read(withSolved(plain('a b'), list('a'), new Set()))).toBe('a')
      const solved = withSolved(plain('a b'), list('a'), new Set(['b']))
      expect(read(withSolved(solved, list('a b'), new Set(['b'])))).toBe('a b')
    })
  })
}
