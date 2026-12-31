import {
  type GameProjectData,
  isLocalizedText,
  listedLocales,
  type LocalizedText,
  type MapData,
  newText,
  type TextLanguages,
  textLanguages,
} from '@pixelrpg/engine'

import type { GameFacts } from '../game-facts.ts'
import { refuse, shown } from './faults.ts'

/** A copy of the game that one call is worked out on. The game itself is not touched before all of it fits. */
export class Draft implements GameFacts {
  readonly data: GameProjectData
  readonly maps: readonly MapData[]
  readonly languages: TextLanguages
  /** What whoever called should hear, though nothing is wrong. */
  readonly notes: string[] = []

  constructor(
    { data, maps }: GameFacts,
    /** What a new id gets behind its name in a shared game, see `newIdMark`. */
    readonly mark?: string,
  ) {
    this.data = structuredClone(data)
    this.maps = structuredClone(maps)
    this.languages = textLanguages(this.data)
  }

  /** What somebody reads in the game: plain words are in its first language. */
  words(value: unknown, at: string): LocalizedText {
    if (typeof value === 'string' && value.trim() !== '') return newText(value, this.languages)
    if (typeof value !== 'object' || value === null || !isLocalizedText(value) || Object.keys(value).length === 0) {
      return refuse(at, `expected words, or {"${this.languages.default}": "…"}, not ${shown(value)}`)
    }
    const known = listedLocales(this.languages)
    const other = Object.keys(value).find((code) => !known.includes(code))
    return other === undefined ? value : refuse(at, `the game is not in "${other}". Its languages: ${known.join(', ')}`)
  }
}
