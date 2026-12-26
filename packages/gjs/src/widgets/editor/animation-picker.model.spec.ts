import { describe, expect, it } from '@gjsify/unit'

import { animationChoices, animationsOf, asksForAnimation } from './animation-picker.model.ts'

const animation = (id: string, ...sprites: number[]) => ({
  id,
  frames: sprites.map((spriteId) => ({ spriteId, duration: 100 })),
})

export default async () => {
  await describe('the animations one can choose for a thing', async () => {
    await it('are those of its pictures, each once and none without a picture', async () => {
      const water = animation('water', 1, 2)
      const set = {
        animations: [water, animation('empty')],
        characterAnimations: [animation('idle-down', 3), animation('water', 9)],
      }
      expect(animationsOf(set).map(({ id }) => id)).toStrictEqual(['water', 'idle-down'])
      expect(animationsOf(set)[0]).toBe(water)
    })

    await it('begin with none, and keep the own name an older game has', async () => {
      const animations = [animation('water', 1)]
      expect(animationChoices(animations, 'water')).toStrictEqual(['', 'water'])
      expect(animationChoices(animations, 'flap')).toStrictEqual(['', 'water', 'flap'])
    })

    await it('are no question where the pictures have none, unless one is stored', async () => {
      expect(asksForAnimation(animationsOf(null), '')).toBe(false)
      expect(asksForAnimation(animationsOf({}), 'flap')).toBe(true)
      expect(asksForAnimation([animation('water', 1)], '')).toBe(true)
    })
  })
}
