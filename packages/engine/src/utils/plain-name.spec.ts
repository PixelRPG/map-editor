import { describe, expect, it } from '@gjsify/unit'

import { MAX_NAME_LETTERS, plainName } from './plain-name.ts'

export default async () => {
  await describe('a name a stranger wrote', async () => {
    await it('stays as it is when it is an ordinary one', async () => {
      for (const name of ['Mia', 'Zoë Müller', 'Дарья', '美咲', 'Fox 🦊']) expect(plainName(name)).toBe(name)
    })

    await it('is one line without anything that is not seen', async () => {
      expect(plainName('  Mia\n\n\tand\u2028Ben ')).toBe('Mia and Ben')
      expect(plainName('Mi\u0000a\u0007\u001b[31m')).toBe('Mia[31m')
      // Turned round, "Yes" and "No" of the question would change places.
      expect(plainName('Mia\u202e oN\u2066 \u200bseY')).toBe('Mia oN seY')
    })

    await it('is short, and no letter of it is cut in two', async () => {
      const name = plainName('🦊'.repeat(500))
      expect([...(name ?? '')].length).toBe(MAX_NAME_LETTERS)
      expect(name?.isWellFormed()).toBe(true)
      expect(plainName(`${'a'.repeat(MAX_NAME_LETTERS - 1)} b`)).toBe('a'.repeat(MAX_NAME_LETTERS - 1))
    })

    await it('has no tower of marks on a letter', async () => {
      expect([...(plainName(`Mia${'\u0335'.repeat(40)}`) ?? '')].length).toBe(5)
      expect(plainName('Mia\u0335\u0336\u0337\u0338 B')).toBe('Mia\u0335\u0336 B')
    })

    await it('is none when nothing is left of it, or when it is no text', async () => {
      for (const name of ['', ' \n ', '\u200b\u202e', undefined, null, 7, { a: 1 }]) expect(plainName(name)).toBeNull()
    })
  })
}
