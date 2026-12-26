import {
  type CreditEntry,
  isBuiltinSoundPath,
  resolveText,
  type SoundEntry,
  type SoundUsage,
  type TextLanguages,
  withLocaleText,
} from '@pixelrpg/engine'

import { restoreCredit } from './credits-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** The slice of the `ProjectStore` the sounds of a game are edited through. */
export interface SoundBankStore {
  sounds(): readonly SoundEntry[]
  setSounds(sounds: readonly SoundEntry[]): void
  credits(): readonly CreditEntry[]
  setCredits(credits: readonly CreditEntry[]): void
  soundUsages(): ReadonlyMap<string, readonly SoundUsage[]>
  languages(): TextLanguages
}

/** The window's side of removing a sound. */
export interface SoundRemoveHost {
  reportSoundRemoved(name: string, offer: UndoOffer): void
}

/** Somebody put it there; the others came with the app, and there is no file of them to take away. */
export const isOwnSound = (sound: Pick<SoundEntry, 'path'>): boolean => !isBuiltinSoundPath(sound.path)

/** Give a sound another name in `locale`, the language the lists show. Whatever plays it goes by its id. */
export function renameSound(store: SoundBankStore, id: string, name: string, locale: string): void {
  const label = name.trim()
  if (!label) return
  const languages = store.languages()
  store.setSounds(
    store.sounds().map((sound) => {
      if (sound.id !== id) return sound
      // A name in one wording is the same in all languages, and stays that.
      const next = typeof sound.name === 'string' ? label : withLocaleText(sound.name, locale, label, languages)
      return { ...sound, name: next }
    }),
  )
}

/**
 * Take a sound that nothing plays out of the bank and offer Undo; `false` when
 * it is in use or gone. Its file stays: Undo needs it, and a friend may have
 * chosen the sound a moment ago.
 */
export function removeSoundWithUndo(store: SoundBankStore, host: SoundRemoveHost, id: string, locale: string): boolean {
  const at = store.sounds().findIndex((sound) => sound.id === id)
  const sound = store.sounds()[at]
  if (!sound || store.soundUsages().get(id)?.length) return false
  const creditId = `sound-${id}`
  const creditAt = store.credits().findIndex((credit) => credit.id === creditId)
  const credit = store.credits()[creditAt]
  store.setSounds(store.sounds().filter((entry) => entry.id !== id))
  if (credit) store.setCredits(store.credits().filter((entry) => entry.id !== creditId))
  host.reportSoundRemoved(resolveText(sound.name, locale, id), {
    undo: () => {
      store.setSounds([...store.sounds().slice(0, at), sound, ...store.sounds().slice(at)])
      if (credit) store.setCredits(restoreCredit(store.credits(), credit, creditAt))
    },
    left: () => store.sounds().some((entry) => entry.id === id),
  })
  return true
}

/** The sounds that a list of somebody else no longer has, though something here plays them. */
export function soundsStillPlayed(
  before: readonly SoundEntry[],
  now: readonly SoundEntry[],
  usages: ReadonlyMap<string, unknown>,
): SoundEntry[] {
  const left = new Set(now.map(({ id }) => id))
  return before.filter(({ id }) => !left.has(id) && usages.has(id))
}
