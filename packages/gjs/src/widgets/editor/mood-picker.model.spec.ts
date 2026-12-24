import { describe, expect, it } from '@gjsify/unit'
import { MAP_MOODS } from '@pixelrpg/engine'
import { moodChoice, moodChoices, moodSeen, moodsOn } from './mood-picker.model.ts'

export default async () => {
  await describe('the mood picker', async () => {
    await it('offers every mood, and full light once for a map', async () => {
      expect(moodChoices(false)).toStrictEqual(['', ...MAP_MOODS.filter((mood) => mood !== 'clear')])
      expect(moodChoices(true)).toStrictEqual(['', ...MAP_MOODS])
    })

    await it('reads full light as "none" on a map and as a choice of its own on a zone', async () => {
      expect(moodChoice('clear', false)).toBe('')
      expect(moodChoice('clear', true)).toBe('clear')
      expect(moodChoice('night', false)).toBe('night')
    })

    await it('reads a mood it does not know as none', async () => {
      expect(moodChoice('aurora', true)).toBe('')
      expect(moodChoice(undefined, true)).toBe('')
      expect(moodSeen('', 'aurora')).toBe('clear')
    })

    await it('sees the mood of the map in a zone that names none', async () => {
      expect(moodSeen('', 'night')).toBe('night')
      expect(moodSeen('clear', 'night')).toBe('clear')
      expect(moodSeen('', undefined)).toBe('clear')
    })

    await it('knows whether the game shows moods', async () => {
      expect(moodsOn(null)).toBe(false)
      expect(moodsOn({})).toBe(false)
      expect(moodsOn({ gameSystems: { atmosphere: { enabled: true } } })).toBe(true)
    })
  })
}
