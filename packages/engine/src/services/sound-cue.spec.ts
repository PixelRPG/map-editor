import { describe, expect, it } from '@gjsify/unit'
import { CUE_FADE_MS, CUE_HOLD_MS, CUE_MAX, cueAlpha, SoundCueTracker } from './sound-cue.ts'

export default async () => {
  await describe('cueAlpha', async () => {
    const table: Array<[number, boolean, number]> = [
      [0, false, 1],
      [CUE_HOLD_MS - 1, false, 1],
      [CUE_HOLD_MS, false, 1],
      [CUE_HOLD_MS + CUE_FADE_MS / 2, false, 0.5],
      [CUE_HOLD_MS + CUE_FADE_MS, false, 0],
      [CUE_HOLD_MS + 10_000, false, 0],
      [CUE_HOLD_MS - 1, true, 1],
      [CUE_HOLD_MS, true, 1],
      [CUE_HOLD_MS + 1, true, 0],
    ]
    for (const [age, reduced, expected] of table) {
      await it(`age ${age}${reduced ? ' reduced' : ''} -> ${expected}`, async () => {
        expect(cueAlpha(age, reduced)).toBe(expected)
      })
    }
  })

  await describe('SoundCueTracker', async () => {
    await it('twenty plays of one sound are one caption, refreshed in place', async () => {
      const t = new SoundCueTracker()
      for (let i = 0; i < 20; i++) {
        t.show('step', 'Step')
        t.tick(100, false)
      }
      expect(t.items.length).toBe(1)
      expect(t.items[0].age).toBe(100)
    })

    await it('different sounds take their own slots, the oldest leaves past the maximum', async () => {
      const t = new SoundCueTracker()
      for (const id of ['a', 'b', 'c', 'd']) t.show(id, id)
      expect(t.items.map((i) => i.id).join(',')).toBe(['b', 'c', 'd'].slice(-CUE_MAX).join(','))
    })

    await it('a refreshed caption keeps its slot', async () => {
      const t = new SoundCueTracker()
      t.show('a', 'A')
      t.show('b', 'B')
      t.show('a', 'A2')
      expect(t.items.map((i) => i.text).join(',')).toBe('A2,B')
    })

    await it('expires after hold + fade, or after hold alone under reduced motion', async () => {
      const t = new SoundCueTracker()
      t.show('a', 'A')
      expect(t.tick(CUE_HOLD_MS + CUE_FADE_MS - 1, false)).toBe(false)
      expect(t.tick(1, false)).toBe(true)
      expect(t.items.length).toBe(0)
      t.show('b', 'B')
      expect(t.tick(CUE_HOLD_MS, true)).toBe(false)
      expect(t.tick(1, true)).toBe(true)
    })
  })
}
