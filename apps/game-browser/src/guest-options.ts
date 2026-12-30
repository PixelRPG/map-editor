import { OPTION_STORAGE_KEYS, type OptionStorage } from '@pixelrpg/engine'

const { largeLetters, volumeMaster, volumeMusic, volumeEffects, muted, cueVisible } = OPTION_STORAGE_KEYS
const KEPT: readonly string[] = [largeLetters, volumeMaster, volumeMusic, volumeEffects, muted, cueVisible]

/**
 * The options of somebody who plays along: how large the words are and what they hear stays
 * on `shelf` for the next time, everything else is gone with the page.
 */
export function guestOptions(shelf: OptionStorage | undefined): OptionStorage {
  const page = new Map<string, string>()
  const shelfOf = (key: string) => (KEPT.includes(key) ? shelf : undefined)
  return {
    getItem: (key) => page.get(key) ?? shelfOf(key)?.getItem(key) ?? null,
    setItem(key, value) {
      const kept = shelfOf(key)
      if (kept) kept.setItem(key, value)
      else page.set(key, value)
    },
  }
}
