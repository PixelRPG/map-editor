import { describe, expect, it } from '@gjsify/unit'
import type { CreditEntry, SoundEntry, SoundUsage, TextLanguages } from '@pixelrpg/engine'

import { isOwnSound, removeSoundWithUndo, renameSound, type SoundBankStore } from './sound-bank-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

const BARK: SoundEntry = { id: 'bark', name: 'Bark', path: 'sounds/bark-1.mp3', kind: 'sfx' }
const STEP: SoundEntry = { id: 'step', name: { en: 'Step', de: 'Schritt' }, path: 'builtin:step', kind: 'sfx' }
const LINE: CreditEntry = { id: 'sound-bark', role: 'sound', name: 'Bark' }

function bank(used: string[] = [], credits: CreditEntry[] = [LINE]) {
  const state = { sounds: [STEP, BARK] as readonly SoundEntry[], credits: credits as readonly CreditEntry[] }
  const store: SoundBankStore = {
    sounds: () => state.sounds,
    setSounds: (sounds) => {
      state.sounds = sounds
    },
    credits: () => state.credits,
    setCredits: (next) => {
      state.credits = next
    },
    soundUsages: () => new Map(used.map((id) => [id, [{} as SoundUsage]])),
    languages: () => ({ default: 'en', others: ['de'], plain: 'en' }) as TextLanguages,
  }
  const offers: [string, UndoOffer][] = []
  return {
    state,
    store,
    offers,
    host: { reportSoundRemoved: (name: string, o: UndoOffer) => void offers.push([name, o]) },
  }
}

export default async () => {
  await describe('the sounds somebody put into a game', async () => {
    await it('are the ones with a file in the project', async () => {
      expect([BARK, STEP].map(isOwnSound)).toStrictEqual([true, false])
    })

    await it('get another name: one for all languages, or the one that is shown', async () => {
      const { state, store } = bank()
      renameSound(store, 'bark', ' Bello ', 'de')
      renameSound(store, 'step', 'Tapp', 'de')
      renameSound(store, 'bark', '  ', 'de')
      expect(state.sounds.map(({ name }) => name)).toStrictEqual([{ en: 'Step', de: 'Tapp' }, 'Bello'])
    })

    await it('go with their line in the credits, and Undo brings both back to their place', async () => {
      const { state, store, offers, host } = bank()
      expect(removeSoundWithUndo(store, host, 'bark', 'en')).toBe(true)
      expect([state.sounds, state.credits]).toStrictEqual([[STEP], []])
      const [[name, offer]] = offers
      expect(name).toBe('Bark')
      expect(offer.left()).toBe(false)
      offer.undo()
      expect([state.sounds, state.credits]).toStrictEqual([[STEP, BARK], [LINE]])
    })

    await it('stay while something plays them', async () => {
      const { state, store, offers, host } = bank(['bark'])
      expect(removeSoundWithUndo(store, host, 'bark', 'en')).toBe(false)
      expect(removeSoundWithUndo(store, host, 'gone', 'en')).toBe(false)
      expect([state.sounds.length, offers.length]).toStrictEqual([2, 0])
    })
  })
}
