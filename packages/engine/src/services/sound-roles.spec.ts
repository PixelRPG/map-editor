import { describe, expect, it } from '@gjsify/unit'

import { builtinSoundBank } from './builtin-sounds.ts'
import {
  CARRYING_SOUND_ROLES,
  projectRoleSound,
  roleSound,
  SOUND_ROLES,
  soundRolesOf,
  standInFor,
} from './sound-roles.ts'

export default async () => {
  await describe('the sounds of a whole game', async () => {
    await it('are the shipped ones until somebody chooses', async () => {
      expect(SOUND_ROLES.map((role) => roleSound(undefined, role, builtinSoundBank()))).toStrictEqual([
        'hurt',
        'step',
        '',
        '',
        'step',
        'step',
        'bump',
        'splash',
        'hurt',
      ])
      expect(roleSound({ hit: 3 }, 'hit')).toBe('hurt')
    })

    await it('can be another one, or nothing', async () => {
      const gameSystems = { audio: { enabled: true, config: { hit: 'ouch', step: '', door: 'creak' } } }
      expect(
        SOUND_ROLES.map((role) => projectRoleSound({ gameSystems, sounds: builtinSoundBank() }, role)),
      ).toStrictEqual(['ouch', '', 'creak', '', 'step', 'step', 'bump', 'splash', 'hurt'])
    })

    await it('are a bent step for the splash in a game that is older than it', async () => {
      const before = { sounds: builtinSoundBank().filter(({ id }) => id !== 'splash') }
      expect(projectRoleSound(before, 'splash')).toBe('step')
      expect(standInFor('splash', 'step')?.isUnnamed).toBe(true)
      expect(standInFor('splash', 'splash')).toBeUndefined()
      // Somebody wants it silent there.
      const gameSystems = { audio: { enabled: true, config: { splash: '' } } }
      expect(projectRoleSound({ ...before, gameSystems }, 'splash')).toBe('')
    })

    await it('are those of carrying only where the game has it', async () => {
      const others = SOUND_ROLES.filter((role) => !CARRYING_SOUND_ROLES.some((own) => own === role))
      expect(soundRolesOf({})).toStrictEqual(others)
      expect(soundRolesOf({ gameSystems: { carrying: { enabled: false } } })).toStrictEqual(others)
      expect(soundRolesOf({ gameSystems: { carrying: { enabled: true } } })).toStrictEqual([...SOUND_ROLES])
    })
  })
}
