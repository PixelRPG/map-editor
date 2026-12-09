import { describe, expect, it } from '@gjsify/unit'
import { AUDIO_STORAGE_KEYS, StorageAudioSettings } from './audio-settings.ts'

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

export default async () => {
  await describe('StorageAudioSettings', async () => {
    await it('answers the defaults from an empty store', async () => {
      const s = new StorageAudioSettings(store())
      expect([s.volumeMaster, s.volumeMusic, s.volumeEffects, s.muted, s.cueVisible]).toEqual([
        0.8,
        0.6,
        0.8,
        false,
        false,
      ])
    })

    await it('reads stored values and clamps a hand-edited one', async () => {
      const s = new StorageAudioSettings(
        store({
          [AUDIO_STORAGE_KEYS.volumeMaster]: '0.25',
          [AUDIO_STORAGE_KEYS.volumeMusic]: '9',
          [AUDIO_STORAGE_KEYS.volumeEffects]: 'loud',
          [AUDIO_STORAGE_KEYS.muted]: 'true',
          [AUDIO_STORAGE_KEYS.cueVisible]: 'yes',
        }),
      )
      expect(s.volumeMaster).toBe(0.25)
      expect(s.volumeMusic).toBe(1)
      expect(s.volumeEffects).toBe(0.8)
      expect(s.muted).toBe(true)
      expect(s.cueVisible).toBe(false)
    })

    await it('set writes, clamps and notifies once', async () => {
      const s = new StorageAudioSettings(store())
      let calls = 0
      const off = s.onChanged(() => void calls++)
      s.set({ volumeMusic: 3, muted: true })
      expect(s.volumeMusic).toBe(1)
      expect(s.muted).toBe(true)
      expect(calls).toBe(1)
      off()
      s.set({ cueVisible: true })
      expect(calls).toBe(1)
      expect(s.cueVisible).toBe(true)
    })
  })
}
