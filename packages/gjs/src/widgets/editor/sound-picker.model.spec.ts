import { describe, expect, it } from '@gjsify/unit'
import type { SoundEntry } from '@pixelrpg/engine'
import {
  importedSound,
  importedSoundId,
  importedSoundName,
  importedSoundPath,
  soundChoices,
  soundDisplayName,
} from './sound-picker.model.ts'

const bank: SoundEntry[] = [
  { id: 'chest', name: { en: 'Chest', de: 'Truhe' }, path: 'builtin:chest', kind: 'sfx' },
  { id: 'forest', name: 'Forest', path: 'builtin:forest-ambience', kind: 'music' },
]

export default async () => {
  await describe('sound picker model', async () => {
    await it('lists only the sounds of the asked kind, named in the locale', async () => {
      expect(soundChoices(bank, 'sfx', 'de')).toStrictEqual([{ value: 'chest', label: 'Truhe', kind: 'sfx' }])
      expect(soundChoices(bank, 'music', 'en').map((c) => c.value)).toStrictEqual(['forest'])
    })

    await it('puts one’s own sounds first', async () => {
      const own = ['bark', 'meow'].map((id) => ({ id, name: id, path: `sounds/${id}.ogg`, kind: 'sfx' as const }))
      const step = { id: 'step', name: 'Step', path: 'builtin:step', kind: 'sfx' as const }
      const values = soundChoices([bank[0], own[0], step, own[1]], 'sfx', 'en').map(({ value }) => value)
      expect(values).toStrictEqual(['bark', 'meow', 'chest', 'step'])
    })

    await it('reads a lost id as missing, never as the raw id', async () => {
      const choices = soundChoices(bank, 'sfx', 'en')
      expect(soundDisplayName(choices, 'chest', 'Missing sound')).toBe('Chest')
      expect(soundDisplayName(choices, 'gone', 'Missing sound')).toBe('Missing sound')
      expect(soundDisplayName(choices, '', 'Missing sound')).toBe('')
    })

    await it('makes a unique slug id from a file name', async () => {
      expect(importedSoundId('Big Door Slam!.ogg', [])).toBe('big-door-slam')
      expect(importedSoundId('chest.ogg', ['chest'])).toBe('chest-2')
      expect(importedSoundId('???.wav', [])).toBe('sound')
      expect(importedSoundId('chest.ogg', [], 'k3f9x')).toBe('chest-k3f9x')
    })

    await it('names and places an imported file inside the project', async () => {
      expect(importedSoundName('big_door-slam.ogg')).toBe('big door slam')
      expect(importedSoundPath('door', 'a1b2', 'Door.OGG')).toBe('sounds/door-a1b2.ogg')
    })

    await it('builds the bank entry and a credits line', async () => {
      const { sound, credit } = importedSound('door.ogg', 'a1b2', 'sfx', ['chest'], ['sound-door'])
      expect(sound).toStrictEqual({ id: 'door', name: 'door', path: 'sounds/door-a1b2.ogg', kind: 'sfx' })
      expect(credit).toStrictEqual({ id: 'sound-door-2', role: 'sound', name: 'door' })
      expect(importedSound('song.ogg', 'a1b2', 'music', [], []).credit.role).toBe('music')
    })
  })
}
