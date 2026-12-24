import { describe, expect, it } from '@gjsify/unit'

import { textAt, withTextAt } from './write-text.ts'

const holder = {
  id: 'h',
  components: [{ type: 'a' }, { type: 'dialogue', lines: ['one', { en: 'two', de: 'zwei' }] }],
}
const second = ['components', 1, 'lines', 1] as const

export default async () => {
  await describe('one text inside an object', async () => {
    await it('is read by its path', async () => {
      expect(textAt(holder, ['components', 1, 'lines', 0])).toBe('one')
      expect(textAt(holder, second)).toStrictEqual({ en: 'two', de: 'zwei' })
      for (const path of [['components', 7, 'lines', 0], ['components', 1, 'lines'], ['id', 'length'], ['toString']]) {
        expect(textAt(holder, path)).toBe(undefined)
      }
    })

    await it('is written there alone', async () => {
      const before = JSON.stringify(holder)
      const next = withTextAt(holder, second, 'due')
      expect(next?.components[1]).toStrictEqual({ type: 'dialogue', lines: ['one', 'due'] })
      expect(next?.components[0]).toBe(holder.components[0])
      expect(JSON.stringify(holder)).toBe(before)
    })

    await it('is not made up where none stands', async () => {
      expect(withTextAt(holder, ['components', 1, 'lines', 2], 'x')).toBe(null)
      expect(withTextAt(holder, [], 'x')).toBe(null)
    })
  })
}
