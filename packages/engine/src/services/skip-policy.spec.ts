import { describe, expect, it } from '@gjsify/unit'

import { ACTION_TYPES, type ActionData } from '../types/data/ActionData.ts'
import { SKIP_POLICIES, type SkipPolicy, skipPolicyOf } from './skip-policy.ts'

export default async () => {
  await describe('skip policy', async () => {
    const typesWith = (policy: SkipPolicy) =>
      (Object.keys(SKIP_POLICIES) as ActionData['type'][]).filter((type) => skipPolicyOf(type) === policy).sort()

    await it('passes over what is only to see, hear or wait for', async () => {
      expect(typesWith('perceptual')).toStrictEqual([
        'camera-look-at',
        'move-route',
        'play-sfx',
        'show-sign',
        'show-text',
        'wait',
      ])
    })

    await it('stops where the player has to choose', async () => {
      expect(typesWith('stops-skip')).toStrictEqual(['ask', 'open-bag'])
    })

    await it('answers for every action the chooser offers', async () => {
      expect(ACTION_TYPES.filter((type) => skipPolicyOf(type) === undefined)).toStrictEqual([])
    })
  })
}
