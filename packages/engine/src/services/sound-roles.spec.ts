import { describe, expect, it } from '@gjsify/unit'

import { projectRoleSound, roleSound, SOUND_ROLES } from './sound-roles.ts'

export default async () => {
  await describe('the sounds of a whole game', async () => {
    await it('are the shipped ones until somebody chooses', async () => {
      expect(SOUND_ROLES.map((role) => roleSound(undefined, role))).toStrictEqual(['hurt', 'step', '', ''])
      expect(roleSound({ hit: 3 }, 'hit')).toBe('hurt')
    })

    await it('can be another one, or nothing', async () => {
      const gameSystems = { audio: { enabled: true, config: { hit: 'ouch', step: '', door: 'creak' } } }
      expect(SOUND_ROLES.map((role) => projectRoleSound({ gameSystems }, role))).toStrictEqual([
        'ouch',
        '',
        'creak',
        '',
      ])
    })
  })
}
