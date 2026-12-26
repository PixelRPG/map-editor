import { textPlaces } from '@pixelrpg/engine'

import { isNameOnly, wordsOf } from './find-in-game.model.ts'
import { isAnybodyCalled, type NamesStore, nameNow, type Renamed } from './same-name.ts'

/** `name` as a word of its own, also as in “Anna's” and “Annas”. */
const wordOf = (name: string): RegExp => {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?:['’]?s)?(?![\\p{L}\\p{N}])`, 'u')
}

/**
 * How many texts of the game still say the old name of `renamed`. 0 while
 * somebody else is called so, who may be the one they speak of, and where the
 * new name has the old one in it: then they are still true.
 */
export function textsWithOldName(store: NamesStore, { holder, before }: Renamed): number {
  const now = nameNow(store, holder)
  if (!store.data || !before.trim() || !now?.trim()) return 0
  if (now.toLowerCase().includes(before.trim().toLowerCase()) || isAnybodyCalled(store, before)) return 0
  const old = wordOf(before)
  return textPlaces(store.data, store.mapDatas()).filter(
    (place) => !isNameOnly(place) && wordsOf(place.text).some((text) => old.test(text)),
  ).length
}
