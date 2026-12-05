import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData } from '../types/index.ts'
import {
  BUILTIN_SOUND_ASSET_DIR,
  builtinSoundBank,
  builtinSoundFiles,
  builtinSoundId,
  resolveBuiltinSoundFile,
  unknownBuiltinSounds,
} from './builtin-sounds.ts'
import { soundBankErrors, soundFilesToCheck } from './sound-bank.ts'

const withSounds = (sounds: unknown) => ({ sounds }) as Pick<GameProjectData, 'sounds'>

export default async () => {
  await describe('builtin sounds', async () => {
    await it('resolves builtin:<id> to a file under the asset root', async () => {
      expect(resolveBuiltinSoundFile('builtin:step')).toBe(`${BUILTIN_SOUND_ASSET_DIR}/step.ogg`)
      expect(resolveBuiltinSoundFile('builtin:forest-ambience')).toBe(`${BUILTIN_SOUND_ASSET_DIR}/forest-ambience.ogg`)
      expect(resolveBuiltinSoundFile('builtin:nope')).toBeUndefined()
      expect(resolveBuiltinSoundFile('sounds/step.ogg')).toBeUndefined()
      expect(builtinSoundId('builtin:')).toBeUndefined()
      expect(builtinSoundId('builtin:hurt')).toBe('hurt')
    })

    await it('the starter bank is a valid bank whose paths all resolve', async () => {
      const bank = builtinSoundBank()
      expect(bank.length).toBe(builtinSoundFiles().length)
      expect(soundBankErrors(withSounds(bank))).toStrictEqual([])
      expect(unknownBuiltinSounds(withSounds(bank))).toStrictEqual([])
      expect(soundFilesToCheck(withSounds(bank))).toStrictEqual([])
      for (const sound of bank) expect(sound.license).toBe('CC0')
    })

    await it('names every sound in English and German, and loops only the ambience', async () => {
      for (const sound of builtinSoundBank()) {
        const name = sound.name as Record<string, string>
        expect(name.en.length > 0).toBe(true)
        expect(name.de.length > 0).toBe(true)
      }
      expect(
        builtinSoundBank()
          .filter((s) => s.loop)
          .map((s) => s.id),
      ).toStrictEqual(['forest-ambience'])
    })

    await it('reports a builtin path the bank does not have', async () => {
      const sounds = [{ id: 'x', name: 'X', path: 'builtin:nope', kind: 'sfx' }]
      expect(unknownBuiltinSounds(withSounds(sounds))).toStrictEqual(['builtin:nope'])
    })
  })
}
