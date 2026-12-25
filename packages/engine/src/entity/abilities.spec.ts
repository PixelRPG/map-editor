import { describe, expect, it } from '@gjsify/unit'

import type { ComponentData } from '../types/data/EntityDefinition.ts'
import { defaultComponentData, missingNeeds, withAbility, withoutAbility } from './abilities.ts'
import { BUILT_IN_COMPONENT_SPECS as ALL } from './registry.ts'

const types = (components: readonly ComponentData[]) => components.map(({ type }) => type)
const give = (components: readonly ComponentData[], type: string) => withAbility(components, ALL[type], ALL)
const take = (components: readonly ComponentData[], type: string, kept: string[] = []) =>
  withoutAbility(components, types(components).indexOf(type), ALL, kept)

const LOOK = { type: 'visual', spriteSetId: 's', spriteId: 0 }
const ROUND = { type: 'npc-route', behavior: 'route', waypoints: [{ tileX: 1, tileY: 1 }] }
const HEARTS = { type: 'stats', maxHp: 3, hp: 3, attack: 0, defense: 0 }

export default async () => {
  await describe('what a component starts as', async () => {
    await it('is its type and every default of its fields, and nothing for a field without one', async () => {
      const fields = [
        { key: 'speed', label: '', input: 'int', default: 4 },
        { key: 'runs', label: '', input: 'bool', default: false },
        { key: 'map', label: '', input: 'map-ref' },
      ] as const
      expect(defaultComponentData({ type: 't', fields })).toStrictEqual({ type: 't', speed: 4, runs: false })
      expect(defaultComponentData({ type: 't', fields: [] })).toStrictEqual({ type: 't' })
    })

    await it('names needs that exist, and that are what they would start as or say it all', async () => {
      for (const { needs = [] } of Object.values(ALL)) {
        for (const need of needs) {
          const known = Object.keys(defaultComponentData(ALL[need.type]))
          expect(known.filter((key) => !(key in need) && !['level', 'exp', 'expToNext'].includes(key))).toStrictEqual(
            [],
          )
        }
      }
    })
  })

  await describe('an ability', async () => {
    await it('brings what it needs: an enemy can be hit and has hearts', async () => {
      expect(types(give([LOOK], 'hostile'))).toStrictEqual(['visual', 'hostile', 'hurtbox', 'stats'])
      expect(give([LOOK], 'hurtbox').slice(1)).toStrictEqual([{ type: 'hurtbox' }, HEARTS])
    })

    await it('leaves what is there as it is', async () => {
      const strong = { ...HEARTS, maxHp: 9, hp: 9 }
      const all = give([LOOK, strong], 'hostile')
      expect([types(all), all[1]]).toStrictEqual([['visual', 'stats', 'hostile', 'hurtbox'], strong])
    })

    await it('lets who walks a round go on walking it, and makes everybody else a chaser', async () => {
      const behaviourOf = (beside: ComponentData[]) => give(beside, 'hostile').find((c) => c.type === 'hostile')
      expect(behaviourOf([LOOK, ROUND])?.behaviour).toBe('patrol')
      expect(behaviourOf([LOOK, { ...ROUND, behavior: 'wander' }])?.behaviour).toBe('chase')
      expect(behaviourOf([LOOK])?.respawn).toBe(false)
    })

    await it('brings nothing of a game system that is switched off', async () => {
      const { stats: _off, ...registry } = ALL
      expect(types(withAbility([LOOK], ALL.hostile, registry))).toStrictEqual(['visual', 'hostile', 'hurtbox'])
    })

    await it('takes along what it brought when it goes', async () => {
      const before = [LOOK, ROUND]
      expect(take(give(before, 'hostile'), 'hostile')).toStrictEqual(before)
      expect(take(give(before, 'hurtbox'), 'hurtbox')).toStrictEqual(before)
    })

    await it('leaves what somebody changed, what another one needs, what was there before and what may not go', async () => {
      const enemy = give([LOOK], 'hostile')
      const changed = enemy.map((c) => (c.type === 'stats' ? { ...c, maxHp: 5 } : c))
      expect(types(take(changed, 'hostile'))).toStrictEqual(['visual', 'stats'])
      expect(types(take(enemy, 'hurtbox'))).toStrictEqual(['visual', 'hostile', 'stats'])
      expect(types(take(give(give([LOOK], 'hurtbox'), 'hostile'), 'hostile'))).toStrictEqual([
        'visual',
        'hurtbox',
        'stats',
      ])
      expect(types(take(enemy, 'hostile', ['hurtbox']))).toStrictEqual(['visual', 'hurtbox', 'stats'])
    })

    await it('takes the hearts of an enemy that was made with its own list', async () => {
      const older = [LOOK, HEARTS, { type: 'hostile', behaviour: 'chase' }, { type: 'hurtbox' }]
      expect(types(take(older, 'hostile'))).toStrictEqual(['visual'])
    })
  })

  await describe('what is missing', async () => {
    await it('is what a half enemy lacks, and nothing for a whole one', async () => {
      expect(types(missingNeeds([LOOK, { type: 'hostile' }], ALL))).toStrictEqual(['hurtbox', 'stats'])
      expect(missingNeeds(give([LOOK], 'hostile'), ALL)).toStrictEqual([])
    })
  })
}
