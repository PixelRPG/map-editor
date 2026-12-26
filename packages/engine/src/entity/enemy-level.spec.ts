import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_GAME_SYSTEMS } from '../game-systems/registry.ts'
import type { ComponentData } from '../types/data/index.ts'
import { defaultComponentData } from './abilities.ts'
import { ENEMY_LEVELS, enemyLevelOf, withEnemyLevel } from './enemy-level.ts'
import { hostileSpec } from './specs/hostile.ts'
import { movementSpec } from './specs/movement.ts'
import { statsSpec } from './specs/stats.ts'

const LOOK = { type: 'visual', spriteSetId: 'plum', spriteId: 3 }
const ENEMY: ComponentData[] = [LOOK, { type: 'movement', tilesPerSec: 2 }, { type: 'hostile' }, { type: 'stats' }]

export default async () => {
  await describe('how strong an enemy is', async () => {
    await it('is said by its numbers, those left out too', async () => {
      expect(enemyLevelOf(ENEMY)).toBe('normal')
      expect(enemyLevelOf([{ type: 'hostile' }])).toBe('normal')
      expect(enemyLevelOf([...ENEMY.slice(0, 3), { type: 'stats', maxHp: 9 }])).toBe(null)
      // Without a number of its own it walks at the pace of a person.
      expect(enemyLevelOf([{ type: 'movement' }, { type: 'hostile' }])).toBe(null)
    })

    await it('changes these numbers and nothing else', async () => {
      for (const level of ['easy', 'normal', 'hard'] as const)
        expect(enemyLevelOf(withEnemyLevel(ENEMY, level))).toBe(level)
      const [look, walks, foe, stats] = withEnemyLevel(
        [
          LOOK,
          { type: 'movement' },
          { type: 'hostile', behaviour: 'patrol', contactDamage: 4 },
          { type: 'stats', defense: 2 },
        ],
        'hard',
      )
      expect([look, walks, foe, stats]).toStrictEqual([
        LOOK,
        { type: 'movement', tilesPerSec: 3 },
        { type: 'hostile', behaviour: 'patrol', contactDamage: 4, attackEveryMs: 1500 },
        { type: 'stats', defense: 2, maxHp: 5, hp: 5 },
      ])
    })

    await it('is easy for a new enemy, and as before for those there are', async () => {
      const enemy = BUILT_IN_GAME_SYSTEMS['combat-action'].templates?.find(({ id }) => id === 'enemy')
      expect(enemyLevelOf(enemy?.components ?? [])).toBe('easy')
      const [hostile, stats] = [hostileSpec, statsSpec].map((spec) => defaultComponentData(spec))
      expect([hostile.attackEveryMs, stats.maxHp, stats.hp]).toStrictEqual([
        ENEMY_LEVELS.normal.attackEveryMs,
        ENEMY_LEVELS.normal.hearts,
        ENEMY_LEVELS.normal.hearts,
      ])
      expect(enemyLevelOf([defaultComponentData(movementSpec), { type: 'hostile' }])).toBe(
        enemyLevelOf([{ type: 'movement' }, { type: 'hostile' }]),
      )
    })
  })
}
