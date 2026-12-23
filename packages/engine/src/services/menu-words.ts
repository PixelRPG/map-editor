import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { SaveRefusal } from './save-refusal.ts'

/**
 * Every word of the game's own menus, in the languages the game speaks. Whole
 * phrases, because the order of the words is another one in each language.
 */
export const MENU_WORDS = {
  paused: { en: 'Paused', de: 'Pause' },
  continue: { en: 'Continue', de: 'Weiter' },
  save: { en: 'Save', de: 'Speichern' },
  quit: { en: 'Quit', de: 'Aufhören' },
  quitQuestion: { en: 'Stop playing?', de: 'Möchtest du aufhören?' },
  keepPlaying: { en: 'Keep playing', de: 'Weiterspielen' },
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
