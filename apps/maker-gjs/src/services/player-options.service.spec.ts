import { describe, expect, it } from '@gjsify/unit'

import GObject from '@girs/gobject-2.0'

/** GJS-only: the service is a GObject, which the node target stubs out. Loaded lazily so Node never evaluates it. */
const hasGObject = (): boolean => typeof GObject.Object === 'function'
const load = async () => (await import('./player-options.service.ts')).PlayerOptionsService

export default async () => {
  await describe('PlayerOptionsService (no schema)', async () => {
    await it('starts on the defaults', async () => {
      if (!hasGObject()) return
      const PlayerOptionsService = await load()
      const s = new PlayerOptionsService()
      expect(s.volumeMaster).toBe(0.8)
      expect(s.volumeMusic).toBe(0.6)
      expect(s.volumeEffects).toBe(0.8)
      expect(s.muted).toBe(false)
      expect(s.cueVisible).toBe(false)
    })

    await it('holds a written value, clamped, and tells listeners once per write', async () => {
      if (!hasGObject()) return
      const PlayerOptionsService = await load()
      const s = new PlayerOptionsService()
      let calls = 0
      s.onChanged(() => void calls++)
      s.volumeMusic = 4
      s.muted = true
      s.muted = true
      expect(s.volumeMusic).toBe(1)
      expect(s.muted).toBe(true)
      expect(calls).toBe(2)
    })

    await it('keeps the language and the hand, and tells of a change alone', async () => {
      if (!hasGObject()) return
      const PlayerOptionsService = await load()
      const s = new PlayerOptionsService()
      let calls = 0
      s.onChanged(() => void calls++)
      expect([s.gameLanguage, s.handed]).toStrictEqual(['', 'right'])
      s.set({ gameLanguage: 'de', handed: 'left', volumeMaster: 0.4 })
      s.set({ gameLanguage: 'de', handed: 'left', volumeMaster: 0.4 })
      expect([s.gameLanguage, s.handed, s.volumeMaster, calls]).toStrictEqual(['de', 'left', 0.4, 3])
    })

    await it('keeps that somebody can walk until the tips are to come again', async () => {
      if (!hasGObject()) return
      const PlayerOptionsService = await load()
      const s = new PlayerOptionsService()
      s.set({ walksByFinger: true, walksByKeys: true })
      expect([s.walksByFinger, s.walksByKeys]).toStrictEqual([true, true])
      s.forgetWalking()
      expect([s.walksByFinger, s.walksByKeys]).toStrictEqual([false, false])
    })
  })
}
