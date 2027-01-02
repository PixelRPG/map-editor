import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

type InBoth = { readonly en: string; readonly de: string }

const pictures = (en: string, de: string): InBoth => ({
  en: `${en}, drawn for PixelRPG`,
  de: `${de}, gezeichnet für PixelRPG`,
})

const figure = (en: string, de: string): InBoth => pictures(`${en} figure`, `${de}-Figur`)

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
  'people-child-curls-figure': pictures('Child with curls figure', 'Figur „Kind mit Locken“'),
  'garden-pack': pictures('Garden pictures', 'Gartenbilder'),
  'village-pack': pictures('Village pictures', 'Dorfbilder'),
  'forest-pack': pictures('Forest pictures', 'Waldbilder'),
  'kitchen-pack': pictures('Kitchen pictures', 'Küchenbilder'),
  'glasshouse-pack': pictures('Glasshouse pictures', 'Glashausbilder'),
  'hall-pack': pictures('Hall and feast pictures', 'Bilder von Saal und Fest'),
  'extras-pack': pictures('Small extra pictures', 'Kleine Extra-Bilder'),
  'people-mayor-figure': figure('Mayor', 'Bürgermeister'),
  'people-baker-figure': figure('Baker', 'Bäcker'),
  'people-innkeeper-figure': figure('Innkeeper', 'Wirt'),
  'people-flute-boy-figure': pictures('Boy with a flute figure', 'Figur „Junge mit Flöte“'),
  'owl-figure': figure('Owl', 'Eulen'),
  'mushroom-figure': figure('Mushroom', 'Pilz'),
  'carrot-figure': figure('Carrot', 'Karotten'),
  'pumpkin-figure': figure('Pumpkin', 'Kürbis'),
  'cabbage-awake-figure': pictures('Cheerful cabbage figure', 'Figur „Fröhlicher Kohl“'),
  'chilli-awake-figure': pictures('Cheerful chilli figure', 'Figur „Fröhliche Chili“'),
  'onion-awake-figure': pictures('Cheerful onion figure', 'Figur „Fröhliche Zwiebel“'),
  'pea-awake-figure': pictures('Cheerful pea figure', 'Figur „Fröhliche Erbse“'),
  'potato-awake-figure': pictures('Cheerful potato figure', 'Figur „Fröhliche Kartoffel“'),
  'small-king-figure': pictures('The small King figure', 'Figur „Der kleine König“'),
  'small-king-crowned-figure': pictures(
    'The small King with a paper crown figure',
    'Figur „Der kleine König mit Papierkrone“',
  ),
  'beetle-one-plank-figure': pictures('Beetle with one plank figure', 'Figur „Käfer mit einem Brett“'),
  'beetle-two-planks-figure': pictures('Beetle with two planks figure', 'Figur „Käfer mit zwei Brettern“'),
  'beetle-three-planks-figure': pictures('Beetle with three planks figure', 'Figur „Käfer mit drei Brettern“'),
  'cabbage-figure': figure('Cabbage', 'Kohl'),
  'chilli-figure': figure('Chilli', 'Chili'),
  'onion-figure': figure('Onion', 'Zwiebel'),
  'pea-figure': figure('Pea', 'Erbsen'),
  'potato-figure': figure('Potato', 'Kartoffel'),
  'big-king-figure': pictures('The biggest King of all figure', 'Figur „Der größte König von allen“'),
  'big-king-wobbly-figure': pictures('The wobbly King figure', 'Figur „Der wackelige König“'),
  'harvest-pictures': { en: 'All pictures, drawn for PixelRPG', de: 'Alle Bilder, gezeichnet für PixelRPG' },
  'gold-key': { en: 'Gold key, drawn for PixelRPG', de: 'Goldener Schlüssel, gezeichnet für PixelRPG' },
  sword: { en: 'Sword, drawn for PixelRPG', de: 'Schwert, gezeichnet für PixelRPG' },
  'child-apron': { en: "Child's apron, drawn for PixelRPG", de: 'Schürze vom Kind, gezeichnet für PixelRPG' },
  'granny-apron': { en: "Granny's apron, drawn for PixelRPG", de: 'Schürze von Oma, gezeichnet für PixelRPG' },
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
  'angeloyazar-splash': {
    en: 'Object Dropping into Water by angeloyazar (splash)',
    de: 'Object Dropping into Water von angeloyazar (Platschen)',
  },
}

/** The line for pictures a language model drew for this very game. */
export const DRAWN_WITH_AI = {
  id: 'drawn-with-ai',
  words: { en: 'Pictures drawn with an AI', de: 'Bilder, gezeichnet mit einer KI' } satisfies InBoth,
} as const

const wordsOf = (id: string): InBoth | undefined => {
  if (id === DRAWN_WITH_AI.id) return DRAWN_WITH_AI.words
  return Object.hasOwn(SHIPPED_CREDITS, id) ? SHIPPED_CREDITS[id] : undefined
}

/**
 * The name of `entry` in every language there is. A game keeps the name in the
 * language it was made in, and whoever plays may read another one. Words
 * somebody wrote themselves stay as they are.
 */
export function creditName({ id, name }: Pick<CreditEntry, 'id' | 'name'>): LocalizedText {
  const words = wordsOf(id)
  return words && (words.en === name || words.de === name) ? { ...words } : name
}
