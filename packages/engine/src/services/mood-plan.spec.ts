import { describe, expect, it } from '@gjsify/unit'
import type { MapData, MapMood } from '../types/data/index.ts'
import { MAP_MOODS } from '../types/data/index.ts'
import { MOOD_COLOURS, mixMoods, moodAt, NO_MOOD } from './mood-plan.ts'

const unknown = 'aurora' as MapMood

type Rgb = readonly [number, number, number]

/** The starter game: its meadow, and the main colours of what one can use on it. */
const MEADOW: Rgb = [141, 196, 53]
const TO_USE: Readonly<Record<string, Rgb>> = {
  'door and sign': [185, 139, 94],
  'their edges': [143, 103, 63],
  chest: [168, 182, 183],
  key: [198, 153, 0],
  potion: [163, 84, 34],
}

/** CIELAB (D65), where a distance is about how different two colours look. */
function lab(colour: Rgb): Rgb {
  const [r, g, b] = colour.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

const contrast = (one: Rgb, other: Rgb): number => {
  const [a, b] = [lab(one), lab(other)]
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

const under = (mood: MapMood, [r, g, b]: Rgb): Rgb => {
  const over = MOOD_COLOURS[mood]
  const mix = (below: number, above: number) => below * (1 - over.a) + above * over.a
  return [mix(r, over.r), mix(g, over.g), mix(b, over.b)]
}

export default async () => {
  await describe('moodAt', async () => {
    const map: Pick<MapData, 'mood' | 'zones'> = {
      mood: 'evening',
      zones: [
        { id: 'cave', name: 'Cave', mood: 'cave', cells: [[0, 0, 0]] },
        { id: 'lawn', name: 'Lawn', mood: 'clear', cells: [[1, 0, 0]] },
        { id: 'pond', name: 'Pond', cells: [[2, 0, 0]] },
        { id: 'odd', name: 'Odd', mood: unknown, cells: [[3, 0, 0]] },
      ],
    }
    const row = (tileY: number) => ({ tileX: 0, tileY })

    await it('is the mood of the zone, else the one of the map', async () => {
      expect(moodAt(map, row(0))).toBe('cave')
      expect(moodAt(map, row(1))).toBe('clear')
      expect(moodAt(map, row(2))).toBe('evening')
      expect(moodAt(map, row(5))).toBe('evening')
      expect(moodAt(map, null)).toBe('evening')
    })

    await it('passes over one this build does not know', async () => {
      expect(moodAt(map, row(3))).toBe('evening')
      expect(moodAt({ mood: unknown }, row(3))).toBe(null)
      expect(moodAt({}, row(0))).toBe(null)
    })
  })

  await describe('the colours of the moods', async () => {
    await it('leave what one can use at least 70 % of its contrast to the ground', async () => {
      const faint: string[] = []
      for (const mood of MAP_MOODS) {
        for (const [name, colour] of Object.entries(TO_USE)) {
          const kept = contrast(under(mood, colour), under(mood, MEADOW)) / contrast(colour, MEADOW)
          if (kept < 0.7) faint.push(`${mood}: ${name} ${kept.toFixed(2)}`)
        }
      }
      expect(faint).toStrictEqual([])
    })

    await it('make the night dark blue, not black', async () => {
      const { r, g, b } = MOOD_COLOURS.night
      expect(b > 64 && b > 2 * r && b > 2 * g).toBe(true)
    })

    await it('fade in and out in their own colour', async () => {
      const { r, g, b, a } = MOOD_COLOURS.fog
      expect(mixMoods(NO_MOOD, MOOD_COLOURS.fog, 0.5)).toStrictEqual({ r, g, b, a: a / 2 })
      expect(mixMoods(MOOD_COLOURS.fog, NO_MOOD, 0.5)).toStrictEqual({ r, g, b, a: a / 2 })
    })

    await it('begin and end at exactly the two they mix', async () => {
      const { evening, night } = MOOD_COLOURS
      expect(mixMoods(evening, night, 0).a).toBe(evening.a)
      expect(Math.abs(mixMoods(evening, night, 0).r - evening.r) < 1e-9).toBe(true)
      expect(mixMoods(evening, night, 1)).toBe(night)
      expect(mixMoods(NO_MOOD, NO_MOOD, 0.5)).toBe(NO_MOOD)
    })
  })
}
