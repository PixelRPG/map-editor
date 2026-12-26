import { describe, expect, it } from '@gjsify/unit'

import { cleanNewFlagName, existingFlagId, flagDisplayName, flagPickerOptions } from './flag-picker.model.ts'

const labels = { own: (label: string) => `${label}, each on its own` }
const flags = [
  { value: 'has-key', label: 'Has Key' },
  { value: 'coins', label: 'Coins' },
]

export default async () => {
  await describe('flag-picker.model', async () => {
    await it('lists the flags by name, and what each door has for itself after them', async () => {
      const door = { value: 'door-open', label: 'Door is open', own: true }
      expect(flagPickerOptions([door, ...flags], labels)).toStrictEqual([
        { value: 'has-key', label: 'Has Key' },
        { value: 'coins', label: 'Coins' },
        { value: 'door-open', label: 'Door is open, each on its own' },
      ])
    })

    await it('names a lost flag "Not there any more", never its raw id', async () => {
      expect(flagDisplayName(flags, 'coins', 'Not there any more')).toBe('Coins')
      expect(flagDisplayName(flags, 'has-key-6c6e44d0', 'Not there any more')).toBe('Not there any more')
      expect(flagDisplayName([], 'coins', 'Not there any more')).toBe('Not there any more')
    })

    await it('trims a new name and refuses empty or duplicate ones', async () => {
      expect(cleanNewFlagName('  Met Mido ', flags)).toBe('Met Mido')
      expect(cleanNewFlagName('   ', flags)).toBe(null)
      expect(cleanNewFlagName('has key', flags)).toBe(null)
    })

    await it('finds a flag by name, case-blind', async () => {
      expect(existingFlagId('COINS', flags)).toBe('coins')
      expect(existingFlagId('nope', flags)).toBe(null)
    })
  })
}
