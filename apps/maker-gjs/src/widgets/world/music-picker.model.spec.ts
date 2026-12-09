import { describe, expect, it } from '@gjsify/unit'
import { musicChoiceIndex, musicChoices } from './music-picker.model.ts'

const labels = { none: 'No music', missing: 'Missing sound' }
const bank = [
  { id: 'step', label: 'Step', isMusic: false },
  { id: 'forest', label: 'Forest', isMusic: true },
]

export default async () => {
  await describe('musicChoices', async () => {
    await it('lists "No music" first and only music sounds', async () => {
      const c = musicChoices(bank, null, labels)
      expect(c.map((x) => x.value)).toStrictEqual(['', 'forest'])
      expect(c[0]?.label).toBe('No music')
    })

    await it('keeps a row for a sound the bank lost', async () => {
      const c = musicChoices(bank, 'gone', labels)
      expect(c[2]).toStrictEqual({ value: 'gone', label: 'Missing sound' })
      expect(musicChoiceIndex(c, 'gone')).toBe(2)
    })

    await it('finds the current index, "No music" for none or unknown', async () => {
      const c = musicChoices(bank, null, labels)
      expect(musicChoiceIndex(c, 'forest')).toBe(1)
      expect(musicChoiceIndex(c, null)).toBe(0)
      expect(musicChoiceIndex(c, 'zzz')).toBe(0)
    })
  })
}
