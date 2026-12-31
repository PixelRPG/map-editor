import type { LocalizedText } from '../types/data/LocalizedText.ts'

/** Every word of the options page and its list of languages. */
export const OPTION_WORDS = {
  options: { en: 'Options', de: 'Einstellungen' },
  language: { en: 'Language', de: 'Sprache' },
  chosen: { en: 'Chosen', de: 'Gewählt' },
  ownLanguage: { en: 'Language of the game', de: 'Sprache des Spiels' },
  fullScreen: { en: 'Full screen', de: 'Vollbild' },
  letters: { en: 'Large letters', de: 'Große Schrift' },
  sound: { en: 'Sound', de: 'Ton' },
  volume: { en: 'Volume', de: 'Lautstärke' },
  music: { en: 'Music', de: 'Musik' },
  effects: { en: 'Noises', de: 'Geräusche' },
  captions: { en: 'Show noises as words', de: 'Geräusche als Wörter zeigen' },
  on: { en: 'On', de: 'An' },
  off: { en: 'Off', de: 'Aus' },
  buttons: { en: 'Buttons', de: 'Knöpfe' },
  onTheRight: { en: 'On the right', de: 'Rechts' },
  onTheLeft: { en: 'On the left', de: 'Links' },
} as const satisfies Record<string, LocalizedText>
