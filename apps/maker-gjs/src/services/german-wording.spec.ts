/** German wordings that one English message needs in two ways. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

export default async () => {
  await describe('the German catalogue', async () => {
    await it('says what somebody does and what an item does in different words', async () => {
      // The suites run in the folder of their package.
      const entries = readFileSync('../../packages/translations/de.po', 'utf8').split('\n\n')
      const said = (head: string) =>
        entries
          .map((entry) => entry.replace(/^#.*\n/gm, ''))
          .find((entry) => entry.startsWith(head))
          ?.slice(head.length)
      expect(said('msgid "What it does"\n')).toBe('msgstr "Was es macht"')
      expect(said('msgctxt "item"\nmsgid "What it does"\n')).toBe('msgstr "Was es bewirkt"')
    })
  })
}
