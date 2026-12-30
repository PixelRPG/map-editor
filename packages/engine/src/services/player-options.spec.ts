import { describe, expect, it } from '@gjsify/unit'
import { chosenLocale, OPTION_STORAGE_KEYS, StoragePlayerOptions } from './player-options.ts'

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

export default async () => {
  await describe('StoragePlayerOptions', async () => {
    await it('answers the defaults from an empty store', async () => {
      const s = new StoragePlayerOptions(store())
      expect(String([s.volumeMaster, s.volumeMusic, s.volumeEffects, s.muted, s.cueVisible])).toBe(
        '0.8,0.6,0.8,false,false',
      )
    })

    await it('reads stored values and clamps a hand-edited one', async () => {
      const s = new StoragePlayerOptions(
        store({
          [OPTION_STORAGE_KEYS.volumeMaster]: '0.25',
          [OPTION_STORAGE_KEYS.volumeMusic]: '9',
          [OPTION_STORAGE_KEYS.volumeEffects]: 'loud',
          [OPTION_STORAGE_KEYS.muted]: 'true',
          [OPTION_STORAGE_KEYS.cueVisible]: 'yes',
        }),
      )
      expect(s.volumeMaster).toBe(0.25)
      expect(s.volumeMusic).toBe(1)
      expect(s.volumeEffects).toBe(0.8)
      expect(s.muted).toBe(true)
      expect(s.cueVisible).toBe(false)
    })

    await it('set writes, clamps and notifies once', async () => {
      const s = new StoragePlayerOptions(store())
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

    await it('keeps that somebody can walk, by finger and by keys', async () => {
      const kept = store()
      const s = new StoragePlayerOptions(kept)
      expect([s.walksByFinger, s.walksByKeys]).toStrictEqual([false, false])
      s.set({ walksByFinger: true })
      const next = new StoragePlayerOptions(kept)
      expect([next.walksByFinger, next.walksByKeys]).toStrictEqual([true, false])
    })

    await it('keeps the language and the hand, in memory where there is no store', async () => {
      const s = new StoragePlayerOptions()
      expect([s.gameLanguage, s.handed]).toStrictEqual(['', 'right'])
      s.set({ gameLanguage: 'de', handed: 'left' })
      expect([s.gameLanguage, s.handed]).toStrictEqual(['de', 'left'])
      expect(new StoragePlayerOptions().gameLanguage).toBe('')
      expect(new StoragePlayerOptions(store({ [OPTION_STORAGE_KEYS.handed]: 'both' })).handed).toBe('right')
    })

    await it('has large letters where the device wants them, until somebody has chosen', async () => {
      const kept = store()
      const onPhone = () => new StoragePlayerOptions(kept, [], { largeLetters: true })
      expect([onPhone().largeLetters, onPhone().muted]).toStrictEqual([true, false])
      onPhone().set({ largeLetters: false })
      expect(onPhone().largeLetters).toBe(false)
      expect(new StoragePlayerOptions(kept).largeLetters).toBe(false)
      onPhone().set({ largeLetters: true })
      expect(new StoragePlayerOptions(kept).largeLetters).toBe(true)
    })

    await it('says nothing when nothing is another value', async () => {
      const s = new StoragePlayerOptions()
      let calls = 0
      s.onChanged(() => void calls++)
      s.set({})
      s.set({ handed: 'right', volumeMaster: 0.8 })
      expect(calls).toBe(0)
    })
  })

  await describe('the language of a game', async () => {
    await it('is the chosen one where the game has it, else its default', async () => {
      const languages = { default: 'en', others: ['de'] }
      const of = (gameLanguage: string) => chosenLocale({ gameLanguage }, languages)
      expect([of('de'), of('en'), of('fr'), of('')]).toStrictEqual(['de', 'en', undefined, undefined])
      expect(chosenLocale({ gameLanguage: 'de' }, undefined)).toBe(undefined)
    })

    await it('is the first of the device that the game has, until one is chosen', async () => {
      const languages = { default: 'en', others: ['de', 'pt-BR'] }
      const of = (...deviceLanguages: string[]) => chosenLocale({ gameLanguage: '', deviceLanguages }, languages)
      expect([of('de-AT', 'en'), of('fr', 'de', 'en'), of('en-US', 'de')]).toStrictEqual(['de', 'de', 'en'])
      expect([of('pt-PT'), of('fr'), of()]).toStrictEqual(['pt-BR', undefined, undefined])
    })

    await it('stays the chosen one on a device in another language, also after a reload', async () => {
      const languages = { default: 'en', others: ['de'] }
      const kept = store()
      const s = new StoragePlayerOptions(kept, ['de-AT'])
      expect(chosenLocale(s, languages)).toBe('de')
      s.set({ gameLanguage: 'en' })
      expect(chosenLocale(new StoragePlayerOptions(kept, ['de-AT']), languages)).toBe('en')
    })
  })
}
