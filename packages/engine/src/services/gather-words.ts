import type { LocalizedText } from '../types/data/LocalizedText.ts'

/** The HUD slot that says why somebody goes no further, or that they were brought. */
export const GATHER_SLOT = 'together'

/** The words about the one picture for all who play, by the number on the ring of whom they speak of. */
export const GATHER_WORDS = {
  /** To whoever pushes against the edge of the picture. */
  stayTogether: { en: 'Stay together!', de: 'Bleibt zusammen!' },
  /** To the same, while the one who holds them stands on something that works only under them. */
  holdsDown: (number: number): LocalizedText => ({
    en: `Player ${number} is holding something down`,
    de: `Nummer ${number} hält etwas gedrückt`,
  }),
  comesAlong: (number: number): LocalizedText => ({
    en: `Player ${number} comes along`,
    de: `Nummer ${number} kommt mit`,
  }),
} as const
