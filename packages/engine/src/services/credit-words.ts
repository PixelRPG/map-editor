import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

type InBoth = { readonly en: string; readonly de: string }

const figure = (en: string, de: string): InBoth => ({
  en: `${en} figure, drawn for PixelRPG`,
  de: `${de}-Figur, gezeichnet für PixelRPG`,
})

/**
 * What the credits say about the pictures and sounds that come with the app, by
 * the id of the entry. Titles of works and names of people are the same in
 * every language, only the words around them change.
 */
export const SHIPPED_CREDITS: Readonly<Record<string, InBoth>> = {
  'plum-figure': figure('Plum', 'Pflaumen'),
  'corn-figure': figure('Corn', 'Mais'),
  'beetle-figure': figure('Beetle', 'Käfer'),
  'people-merchant-figure': figure('Merchant', 'Händler'),
  'people-granny-figure': figure('Granny', 'Oma'),
  'people-child-figure': figure('Child', 'Kinder'),
  'harvest-pictures': { en: 'All pictures, drawn for PixelRPG', de: 'Alle Bilder, gezeichnet für PixelRPG' },
  'gold-key': { en: 'Gold key, drawn for PixelRPG', de: 'Goldener Schlüssel, gezeichnet für PixelRPG' },
  sword: { en: 'Sword, drawn for PixelRPG', de: 'Schwert, gezeichnet für PixelRPG' },
  'roguelike-pack': { en: 'Roguelike/RPG pack by Kenney', de: 'Roguelike/RPG pack von Kenney' },
  'kenney-impact-sounds': {
    en: 'Impact Sounds by Kenney (footstep, bump, hurt)',
    de: 'Impact Sounds von Kenney (Schritt, Stoß, Treffer)',
  },
  'kenney-rpg-audio': {
    en: 'RPG Audio by Kenney (door, chest, pick up)',
    de: 'RPG Audio von Kenney (Tür, Truhe, Aufheben)',
  },
  'kenney-interface-sounds': {
    en: 'Interface Sounds by Kenney (confirm, cancel)',
    de: 'Interface Sounds von Kenney (Ja, Nein)',
  },
  'tinyworlds-forest-ambience': {
    en: 'Forest Ambience by TinyWorlds (Ludum Dare 29 entry)',
    de: 'Forest Ambience von TinyWorlds (Beitrag zu Ludum Dare 29)',
  },
}

/**
 * The name of `entry` in every language there is. A game keeps the name in the
 * language it was made in, and whoever plays may read another one. Words
 * somebody wrote themselves stay as they are.
 */
export function creditName({ id, name }: Pick<CreditEntry, 'id' | 'name'>): LocalizedText {
  const words = Object.hasOwn(SHIPPED_CREDITS, id) ? SHIPPED_CREDITS[id] : undefined
  return words && (words.en === name || words.de === name) ? { ...words } : name
}
