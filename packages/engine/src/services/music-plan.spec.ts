import { describe, expect, it } from '@gjsify/unit'
import { MUSIC_CROSSFADE_MS, planMusic } from './music-plan.ts'

export default async () => {
  await describe('planMusic', async () => {
    await it('keeps the music when both maps name the same sound, whatever the volume', async () => {
      expect(planMusic({ soundId: 'forest-ambience' }, { soundId: 'forest-ambience' })).toBe('keep')
      expect(planMusic({ soundId: 'a', volume: 0.2 }, { soundId: 'a', volume: 0.9 })).toBe('keep')
    })

    await it('starts when only the next map has music', async () => {
      expect(planMusic(null, { soundId: 'a' })).toBe('start')
      expect(planMusic(undefined, { soundId: 'a' })).toBe('start')
    })

    await it('stops when only the current map has music', async () => {
      expect(planMusic({ soundId: 'a' }, null)).toBe('stop')
      expect(planMusic({ soundId: 'a' }, undefined)).toBe('stop')
    })

    await it('crossfades between two different sounds', async () => {
      expect(planMusic({ soundId: 'a' }, { soundId: 'b' })).toBe('crossfade')
    })

    await it('does nothing when neither side has music', async () => {
      expect(planMusic(null, null)).toBe('keep')
      expect(planMusic(undefined, undefined)).toBe('keep')
    })

    await it('fades over 600 ms', async () => {
      expect(MUSIC_CROSSFADE_MS).toBe(600)
    })
  })
}
