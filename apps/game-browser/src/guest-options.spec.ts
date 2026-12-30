import { describe, expect, it } from '@gjsify/unit'
import { type OptionStorage, StoragePlayerOptions } from '@pixelrpg/engine'
import { guestOptions } from './guest-options.ts'

function shelf() {
  const data = new Map<string, string>()
  const storage: OptionStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
  return { data, storage }
}

export default async () => {
  await describe('the options of somebody who plays along from a browser', async () => {
    await it('are there the next time where it is about large words and the sound', async () => {
      const { storage } = shelf()
      new StoragePlayerOptions(guestOptions(storage)).set({
        largeLetters: true,
        volumeMaster: 0.2,
        volumeMusic: 0.4,
        volumeEffects: 0.6,
        muted: true,
        cueVisible: true,
      })
      const { largeLetters, volumeMaster, volumeMusic, volumeEffects, muted, cueVisible } = new StoragePlayerOptions(
        guestOptions(storage),
      )
      expect([largeLetters, volumeMaster, volumeMusic, volumeEffects, muted, cueVisible]).toStrictEqual([
        true,
        0.2,
        0.4,
        0.6,
        true,
        true,
      ])
    })

    await it('last as long as the page in everything else, and nothing of that is written down', async () => {
      const { data, storage } = shelf()
      const options = new StoragePlayerOptions(guestOptions(storage))
      options.set({ gameLanguage: 'de', handed: 'left', walksByFinger: true, walksByKeys: true })
      expect([options.gameLanguage, options.handed, options.walksByFinger]).toStrictEqual(['de', 'left', true])
      expect(data.size).toBe(0)
      expect(new StoragePlayerOptions(guestOptions(storage)).gameLanguage).toBe('')
    })

    await it('last as long as the page where the browser keeps nothing', async () => {
      const options = new StoragePlayerOptions(guestOptions(undefined))
      options.set({ largeLetters: true })
      expect(options.largeLetters).toBe(true)
    })
  })
}
