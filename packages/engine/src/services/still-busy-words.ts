import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { playerName } from './play-along-words.ts'

/** What somebody does whom the others wait for. */
export type BusyWith = 'reads' | 'chooses'

/** To whoever presses and cannot make it go on. Without a name it is the number on the text box. */
export function stillBusy(what: BusyWith, number: number, name?: string): LocalizedText {
  const { en, de } = playerName(number)
  return what === 'reads'
    ? { en: `${name ?? en} is still reading.`, de: `${name ?? de} liest noch.` }
    : { en: `${name ?? en} is still choosing.`, de: `${name ?? de} sucht noch aus.` }
}
