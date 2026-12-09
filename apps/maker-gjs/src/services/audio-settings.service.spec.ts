import { describe, expect, it } from '@gjsify/unit'

import GObject from '@girs/gobject-2.0'

/** GJS-only: the service is a GObject, which the node target stubs out. Loaded lazily so Node never evaluates it. */
const hasGObject = (): boolean => typeof GObject.Object === 'function'
const load = async () => (await import('./audio-settings.service.ts')).AudioSettingsService

export default async () => {
  await describe('AudioSettingsService (no schema)', async () => {
    await it('starts on the defaults', async () => {
      if (!hasGObject()) return
      const AudioSettingsService = await load()
      const s = new AudioSettingsService()
      expect(s.volumeMaster).toBe(0.8)
      expect(s.volumeMusic).toBe(0.6)
      expect(s.volumeEffects).toBe(0.8)
      expect(s.muted).toBe(false)
      expect(s.cueVisible).toBe(false)
    })

    await it('holds a written value, clamped, and tells listeners once per write', async () => {
      if (!hasGObject()) return
      const AudioSettingsService = await load()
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
