import { describe, expect, it } from '@gjsify/unit'
import { enemyHearts, heartsPlace } from './enemy-hearts.ts'

export default async () => {
  await describe('the hearts over an enemy', async () => {
    await it('are as many as it has, and none for an enemy with one', async () => {
      expect(enemyHearts(2, 3)).toStrictEqual({ filled: 2, total: 3 })
      expect(enemyHearts(10, 10)).toStrictEqual({ filled: 10, total: 10 })
      expect([enemyHearts(1, 1), enemyHearts(0, 3)]).toStrictEqual([null, null])
    })

    await it('are ten for all of them where there are more, the last one until the end', async () => {
      expect(enemyHearts(40, 40)).toStrictEqual({ filled: 10, total: 10 })
      expect(enemyHearts(20, 40)).toStrictEqual({ filled: 5, total: 10 })
      expect(enemyHearts(1, 40)).toStrictEqual({ filled: 1, total: 10 })
    })

    await it('are over the middle of the enemy, below it at the upper edge, and stay on the screen', async () => {
      const hearts = { width: 30, height: 10 }
      const screen = { width: 200, height: 100 }
      expect(heartsPlace({ x: 50, y: 40, width: 20, height: 20 }, hearts, screen)).toStrictEqual({ x: 45, y: 30 })
      expect(heartsPlace({ x: 0, y: 4, width: 10, height: 20 }, hearts, screen)).toStrictEqual({ x: 0, y: 24 })
      expect(heartsPlace({ x: 195, y: 40, width: 20, height: 20 }, hearts, screen).x).toBe(170)
    })
  })
}
