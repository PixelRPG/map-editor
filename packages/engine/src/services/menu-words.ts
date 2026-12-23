import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { type HeroRefusal, SaveRefusal } from './save-refusal.ts'

/**
 * Every word of the game's own menus, in the languages the game speaks. Whole
 * phrases, because the order of the words is another one in each language.
 */
export const MENU_WORDS = {
  paused: { en: 'Paused', de: 'Pause' },
  continue: { en: 'Continue', de: 'Weiter' },
  bag: { en: 'Bag', de: 'Beutel' },
  team: { en: 'Team', de: 'Team' },
  save: { en: 'Save', de: 'Speichern' },
  quit: { en: 'Quit', de: 'Aufhören' },
  quitQuestion: { en: 'Stop playing?', de: 'Möchtest du aufhören?' },
  keepPlaying: { en: 'Keep playing', de: 'Weiterspielen' },
  back: { en: 'Back', de: 'Zurück' },
  yourBag: { en: 'Your bag', de: 'Dein Beutel' },
  bagEmpty: { en: 'Your bag is empty.', de: 'Dein Beutel ist leer.' },
  /** A hero whose project gives no name. */
  you: { en: 'You', de: 'Du' },
} as const satisfies Record<string, LocalizedText>

/** Why the game cannot be saved now, under the row that would. */
export const SAVE_REFUSED: Readonly<Record<SaveRefusal, LocalizedText>> = {
  [SaveRefusal.Busy]: {
    en: 'You can save when the talking is over',
    de: 'Speichern geht, wenn das Gespräch vorbei ist',
  },
  [SaveRefusal.Guest]: {
    en: 'Only the player who started the game can save',
    de: 'Nur wer das Spiel gestartet hat, kann speichern',
  },
  [SaveRefusal.Defeated]: {
    en: 'You can save when you are back on your feet',
    de: 'Speichern geht, wenn du wieder auf den Beinen bist',
  },
}

/** Why nothing in the bag can be used now. Short, because it stands under every row that would. */
export const USE_REFUSED: Readonly<Record<HeroRefusal, LocalizedText>> = {
  [SaveRefusal.Busy]: { en: 'After the talking', de: 'Erst nach dem Gespräch' },
  [SaveRefusal.Defeated]: { en: 'When you are back on your feet', de: 'Wenn du wieder auf den Beinen bist' },
}

/** A hero's hit points and level on one line, after a heart. */
export function healthAndLevel(hp: number, maxHp: number, level: number): LocalizedText {
  return { en: `${hp}/${maxHp}, Level ${level}`, de: `${hp}/${maxHp}, Stufe ${level}` }
}
