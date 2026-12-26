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
      expect(found('gift')).toStrictEqual(['give-item'])
    })

    await it('finds other music and another mood by what one would say', async () => {
      for (const typed of ['music', 'song', 'silence']) expect(found(typed)).toContain('change-music')
      for (const typed of ['dark', 'night', 'light', 'fog', 'mood']) expect(found(typed)).toContain('change-mood')
    })

    await it('finds how somebody is gone from the map, and not the goodbye of a friend', async () => {
      for (const typed of ['away', 'gone', 'leave', 'disappear', 'fly', 'send away']) {
        expect(found(typed)).toContain('go-away')
        expect(found(typed)).not.toContain('friend-leave')
      }
      expect(found('goes home')).toStrictEqual(['friend-leave'])
    })
  })
}
