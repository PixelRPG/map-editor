import { describe, expect, it } from '@gjsify/unit'

import { AudioSettingsService } from './audio-settings.service.ts'

export default async () => {
  await describe('AudioSettingsService (no schema)', async () => {
    await it('starts on the defaults', async () => {
      const s = new AudioSettingsService()
      expect(s.volumeMaster).toBe(0.8)
      expect(s.volumeMusic).toBe(0.6)
      expect(s.volumeEffects).toBe(0.8)
      expect(s.muted).toBe(false)
      expect(s.cueVisible).toBe(false)
    })

    await it('holds a written value, clamped, and tells listeners once per write', async () => {
      const s = new AudioSettingsService()
      let calls = 0
      s.onChanged(() => void calls++)
      s.volumeMusic = 4
      s.muted = true
      s.muted = true
      expect(s.volumeMusic).toBe(1)
      expect(s.muted).toBe(true)
      expect(calls).toBe(2)
    })
  })
}
