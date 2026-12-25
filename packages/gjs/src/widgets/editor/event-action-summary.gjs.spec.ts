/** The words a child types to find an action. GJS only: they come from gettext. */

import { describe, expect, it } from '@gjsify/unit'
import { ACTION_TYPES } from '@pixelrpg/engine'
import { actionLabel, actionSearchWords } from './event-action-summary.ts'

export default async () => {
  await describe('searching an action', async () => {
    const found = (typed: string) =>
      ACTION_TYPES.filter((type) => `${actionLabel(type)}\n${actionSearchWords(type)}`.toLowerCase().includes(typed))

    await it('finds what brings somebody along by the words of a child', async () => {
      for (const typed of ['come with', 'take along', 'follow', 'dog']) expect(found(typed)).toContain('friend-join')
      expect(found('send away')).toStrictEqual(['friend-leave'])
      expect(found('gift')).toStrictEqual(['give-item'])
    })
  })
}
