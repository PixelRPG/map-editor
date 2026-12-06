import { describe, expect, it } from '@gjsify/unit'
import {
  createFootstepVoice,
  DEFAULT_FOOTSTEP_SOUND,
  FOOTSTEP_JITTER_CENTS,
  footstepJitterCents,
  type NamedSurface,
  resolveFootstep,
  SURFACE_SOUNDS,
  SURFACE_TUNING,
} from './footstep-sound.ts'

const SURFACES = ['grass', 'water', 'stone', 'sand', 'wood', 'snow', 'dirt'] as const satisfies readonly NamedSurface[]

export default async () => {
  await describe('footstep sound table', async () => {
    await it('names every surface, each with a sound and a tuning', async () => {
      expect(Object.keys(SURFACE_SOUNDS).sort()).toStrictEqual([...SURFACES].sort())
      expect(Object.keys(SURFACE_TUNING).sort()).toStrictEqual([...SURFACES].sort())
    })

    await it('tells the surfaces apart by pitch while they share the one step', async () => {
      const voice = createFootstepVoice()
      const pitches = new Set<number>()
      for (const surface of SURFACES) {
        expect(resolveFootstep({ surface }, voice)).toBe(true)
        expect(voice.sound).toBe(DEFAULT_FOOTSTEP_SOUND)
        pitches.add(voice.cents)
      }
      expect(pitches.size).toBe(SURFACES.length)
    })

    await it('lets the tile name its own sound, untuned, over its surface', async () => {
      const voice = createFootstepVoice()
      expect(resolveFootstep({ surface: 'stone', footstepSound: 'bump' }, voice)).toBe(true)
      expect(voice).toStrictEqual({ sound: 'bump', cents: 0, gain: 1 })
    })

    await it('gives a surface the engine does not name the default step, never silence', async () => {
      const voice = createFootstepVoice()
      expect(resolveFootstep({ surface: 'magma' }, voice)).toBe(true)
      expect(voice).toStrictEqual({ sound: DEFAULT_FOOTSTEP_SOUND, cents: 0, gain: 1 })
      expect(resolveFootstep({ surface: 'constructor' }, voice)).toBe(true)
      expect(voice.sound).toBe(DEFAULT_FOOTSTEP_SOUND)
    })

    await it('is silent for a tile with neither override nor surface', async () => {
      const voice = createFootstepVoice()
      expect(resolveFootstep({ walkable: true }, voice)).toBe(false)
      expect(resolveFootstep({ surface: '', footstepSound: '' }, voice)).toBe(false)
      expect(resolveFootstep({ surface: 3, footstepSound: 7 }, voice)).toBe(false)
    })

    await it('jitters deterministically within ±80 cents and does not repeat back to back', async () => {
      for (let i = 0; i < 48; i++) {
        const cents = footstepJitterCents(i)
        expect(Math.abs(cents) <= FOOTSTEP_JITTER_CENTS).toBe(true)
        expect(cents === footstepJitterCents(i + 1)).toBe(false)
        expect(cents).toBe(footstepJitterCents(i))
      }
    })
  })
}
