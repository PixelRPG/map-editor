import { describe, expect, it } from '@gjsify/unit'

import {
  cleanNewFlagName,
  existingFlagId,
  flagDisplayName,
  flagPickerOptions,
  isNewFlagChoice,
  NEW_FLAG_VALUE,
} from './flag-picker.model.ts'

const labels = {
  none: '(None)',
  create: 'New…',
  missing: 'Not there any more',
  own: (label: string) => `${label}, each on its own`,
}
const flags = [
  { value: 'has-key', label: 'Has Key' },
  { value: 'coins', label: 'Coins' },
]

export default async () => {
  await describe('flag-picker.model', async () => {
    await it('lists none, the flags by name, then New…', async () => {
      const rows = flagPickerOptions(flags, 'coins', labels)
      expect(rows.map((r) => r.label)).toStrictEqual(['(None)', 'Has Key', 'Coins', 'New…'])
      expect(rows[rows.length - 1].value).toBe(NEW_FLAG_VALUE)
    })

    await it('keeps a stored id the project lost visible', async () => {
      const rows = flagPickerOptions(flags, 'gone', labels)
      expect(rows.map((r) => r.value)).toStrictEqual(['', 'has-key', 'coins', 'gone', NEW_FLAG_VALUE])
      expect(rows[3].label).toBe('Not there any more')
    })

    await it('adds no missing row for an empty choice', async () => {
      expect(flagPickerOptions(flags, '', labels).length).toBe(4)
    })

    await it('puts what each door has for itself apart, behind "New…", and says so', async () => {
      const door = { value: 'door-open', label: 'Door is open', own: true }
      const rows = flagPickerOptions([door, ...flags], '', labels)
      expect(rows.slice(-2)).toStrictEqual([
        { value: NEW_FLAG_VALUE, label: 'New…' },
        { value: 'door-open', label: 'Door is open, each on its own' },
      ])
      expect(rows.filter(({ value }) => value === 'door-open').length).toBe(1)
    })

    await it('names a lost flag "Not there any more", never its raw id', async () => {
      expect(flagDisplayName(flags, 'coins', 'Not there any more')).toBe('Coins')
      expect(flagDisplayName(flags, 'has-key-6c6e44d0', 'Not there any more')).toBe('Not there any more')
      expect(flagDisplayName([], 'coins', 'Not there any more')).toBe('Not there any more')
    })

    await it('recognises the New… entry', async () => {
      expect(isNewFlagChoice(NEW_FLAG_VALUE)).toBe(true)
      expect(isNewFlagChoice('coins')).toBe(false)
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
