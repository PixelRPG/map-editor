import { describe, expect, it } from '@gjsify/unit'

import type { ComponentData } from '../types/data/EntityDefinition.ts'
import { defaultComponentData, missingNeeds, withAbility, withoutAbility } from './abilities.ts'
import { withEnemyLevel } from './enemy-level.ts'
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

    await it('says nothing in a field that means nothing yet', async () => {
      expect(defaultComponentData(ALL.trigger)).toStrictEqual({ type: 'trigger', on: 'action-button' })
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

    await it('takes the hearts of an easy enemy too, unless somebody gave it others', async () => {
      const easy = withEnemyLevel(give([LOOK], 'hostile'), 'easy')
      expect(easy.at(-1)?.maxHp).toBe(2)
      expect(take(easy, 'hostile')).toStrictEqual([LOOK])
      const own = easy.map((c) => (c.type === 'stats' ? { ...c, maxHp: 4 } : c))
      expect(types(take(own, 'hostile'))).toStrictEqual(['visual', 'stats'])
    })

    await it('takes the hearts of an enemy that was made with its own list', async () => {
      const older = [LOOK, HEARTS, { type: 'hostile', behaviour: 'chase' }, { type: 'hurtbox' }]
      expect(types(take(older, 'hostile'))).toStrictEqual(['visual'])
    })
  })

  await describe('something to say or to do', async () => {
    const PERSON = [LOOK, { type: 'trigger', on: 'action-button' }]

    await it('brings what sets it off: the button, or the defeat of an enemy', async () => {
      for (const type of ['dialogue', 'actions', 'shop', 'inn']) {
        expect(give([LOOK], type).slice(2)).toStrictEqual([{ type: 'trigger', on: 'action-button' }])
      }
      expect(give([LOOK], 'item').at(-1)).toStrictEqual({ type: 'trigger', on: 'walk-onto' })
      expect(give(give([LOOK], 'hostile'), 'actions').at(-1)).toStrictEqual({ type: 'trigger', on: 'defeated' })
      const auto = { type: 'trigger', on: 'auto' }
      expect(give([LOOK, auto], 'dialogue').filter(({ type }) => type === 'trigger')).toStrictEqual([auto])
    })

    await it('takes it along when it goes, unless something else is set off by it', async () => {
      expect(take(give([LOOK], 'dialogue'), 'dialogue')).toStrictEqual([LOOK])
      expect(types(take(give(give(PERSON, 'dialogue'), 'actions'), 'dialogue'))).toStrictEqual([
        'visual',
        'trigger',
        'actions',
      ])
      expect(types(take(give(give(PERSON, 'shop'), 'dialogue'), 'dialogue'))).toStrictEqual([
        'visual',
        'trigger',
        'shop',
      ])
    })
  })

  await describe('what is missing', async () => {
    await it('is what a half enemy lacks, and nothing for a whole one', async () => {
      expect(types(missingNeeds([LOOK, { type: 'hostile' }], ALL))).toStrictEqual(['hurtbox', 'stats'])
      expect(missingNeeds(give([LOOK], 'hostile'), ALL)).toStrictEqual([])
      const talks = [{ type: 'hostile' }, { type: 'hurtbox' }, HEARTS, { type: 'dialogue', lines: ['Hey!'] }]
      expect(missingNeeds(talks, ALL, ['hostile'])).toStrictEqual([])
    })
  })
}
