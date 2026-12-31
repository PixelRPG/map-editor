import type { LocalizedText } from '@pixelrpg/engine'

/** What the page says when it asks, in the two languages the engine speaks. */
export const FULL_SCREEN_WORDS = {
  question: { en: 'Shall the game fill the whole screen?', de: 'Soll das Spiel den ganzen Bildschirm füllen?' },
  later: { en: 'You can change it at any time in the menu.', de: 'Du kannst es im Menü jederzeit ändern.' },
  /** A browser hears no gamepad here. */
  byHand: {
    en: 'Your browser needs a tap, a click or a key for that.',
    de: 'Dein Browser braucht dafür einen Fingertipp, einen Klick oder eine Taste.',
  },
  yes: { en: 'Yes, full screen', de: 'Ja, Vollbild' },
  no: { en: 'Play without it', de: 'Ohne Vollbild spielen' },
} as const satisfies Record<string, LocalizedText>
