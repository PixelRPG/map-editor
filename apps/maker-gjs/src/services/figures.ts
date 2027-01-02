import { N_, type SpriteSetData } from '@pixelrpg/engine'

/**
 * What a new person or enemy can look like: the figures of the starter packs,
 * and which behaviour each was drawn for. A suggestion only: the behaviour never
 * changes a look somebody chose. Who may wear a figure says its pack, in
 * `pictures`.
 */
export interface Figure {
  /** Id of the starter pack that holds it. */
  readonly id: string
  /** Also the name of the pack, so its card and its toasts are translated from here. */
  readonly label: string
  /** Each a `hostile.behaviour` or a `npc-route.behavior`; the two share no word. */
  readonly suits: readonly string[]
}

// The first six of a kind are what somebody sees before they ask for more, so those are the ones to suggest.
export const FIGURES: readonly Figure[] = [
  { id: 'plum', label: N_('Plum'), suits: ['chase'] },
  { id: 'corn', label: N_('Corn'), suits: ['stationary'] },
  { id: 'beetle', label: N_('Beetle'), suits: ['patrol'] },
  { id: 'people-merchant', label: N_('Merchant'), suits: ['still'] },
  { id: 'people-granny', label: N_('Granny'), suits: ['route'] },
  { id: 'people-child', label: N_('Child'), suits: ['wander', 'follow'] },
  { id: 'people-child-curls', label: N_('Child with curls'), suits: [] },
  { id: 'people-mayor', label: N_('Mayor'), suits: [] },
  { id: 'people-baker', label: N_('Baker'), suits: [] },
  { id: 'people-innkeeper', label: N_('Innkeeper'), suits: [] },
  { id: 'people-flute-boy', label: N_('Boy with a flute'), suits: ['wander', 'follow'] },
  { id: 'owl', label: N_('Owl'), suits: [] },
  { id: 'mushroom', label: N_('Mushroom'), suits: [] },
  { id: 'carrot', label: N_('Carrot'), suits: [] },
  { id: 'pumpkin', label: N_('Pumpkin'), suits: [] },
  { id: 'cabbage-awake', label: N_('Cheerful cabbage'), suits: [] },
  { id: 'chilli-awake', label: N_('Cheerful chilli'), suits: [] },
  { id: 'onion-awake', label: N_('Cheerful onion'), suits: [] },
  { id: 'pea-awake', label: N_('Cheerful pea'), suits: [] },
  { id: 'potato-awake', label: N_('Cheerful potato'), suits: [] },
  { id: 'small-king', label: N_('The small King'), suits: [] },
  { id: 'small-king-crowned', label: N_('The small King with a paper crown'), suits: [] },
  { id: 'beetle-one-plank', label: N_('Beetle with one plank'), suits: [] },
  { id: 'beetle-two-planks', label: N_('Beetle with two planks'), suits: [] },
  { id: 'beetle-three-planks', label: N_('Beetle with three planks'), suits: [] },
  { id: 'cabbage', label: N_('Cabbage'), suits: [] },
  { id: 'chilli', label: N_('Chilli'), suits: [] },
  { id: 'onion', label: N_('Onion'), suits: [] },
  { id: 'pea', label: N_('Pea'), suits: [] },
  { id: 'potato', label: N_('Potato'), suits: [] },
  { id: 'big-king', label: N_('The biggest King of all'), suits: [] },
  { id: 'big-king-wobbly', label: N_('The wobbly King'), suits: [] },
]

/** The figure to suggest for `behaviour`: the first that suits it and is not what the hero wears. */
export function figureFor(behaviour: string, heroLook?: string | null): string | undefined {
  return FIGURES.find(({ id, suits }) => suits.includes(behaviour) && id !== heroLook)?.id
}

/** The other sheets that come with the app, and what they are called on screen: the name of the first tells a child nothing. */
const PLAIN_NAMES: readonly { id: string; name: string; author: string; label: string }[] = [
  { id: 'roguelike', name: 'Roguelike', author: 'Kenney', label: N_('Landscape') },
  { id: 'garden', name: 'Garden', author: 'PixelRPG', label: N_('Garden') },
  { id: 'village', name: 'Village', author: 'PixelRPG', label: N_('Village') },
  { id: 'forest', name: 'Forest', author: 'PixelRPG', label: N_('Forest') },
  { id: 'kitchen', name: 'Kitchen', author: 'PixelRPG', label: N_('Kitchen') },
  { id: 'glasshouse', name: 'Glasshouse', author: 'PixelRPG', label: N_('Glasshouse') },
  { id: 'hall', name: 'Hall and feast', author: 'PixelRPG', label: N_('Hall and feast') },
  { id: 'extras', name: 'Small extras', author: 'PixelRPG', label: N_('Small extras') },
  { id: 'sword', name: 'Sword', author: 'PixelRPG', label: N_('Sword') },
  { id: 'child-apron', name: "Child's apron", author: 'PixelRPG', label: N_('Apron of the child') },
  { id: 'granny-apron', name: "Granny's apron", author: 'PixelRPG', label: N_('Apron of Granny') },
]

/**
 * The ids of the sheets that come with the app. A pack is found in a game by its
 * id, so a picture of somebody's own called `forest` has to get another one, or
 * the forest that comes along could not be added any more.
 */
export const SHIPPED_SHEET_IDS: readonly string[] = [...FIGURES, ...PLAIN_NAMES].map(({ id }) => id).concat('gold-key')

/** The part of a sprite set that says what to call it. */
export type SpriteSetNaming = Partial<Pick<SpriteSetData, 'name' | 'properties'>>

let translate = (msgid: string): string => msgid

/** Hand over `gettext` at startup; importing it here would pull `gi` into the node test bundle. */
export function translateFigureNames(translator: (msgid: string) => string): void {
  translate = translator
}

/** What all that somebody drew is called, as long as they gave it no other name. */
export const ownDrawingsLabel = (): string => translate(N_('Own drawings'))

/**
 * What to call a sprite set on screen. Only what comes with the app is translated: a
 * set somebody named "Corn" themselves gets the same id, but not our author.
 */
export function spriteSetLabel(id: string, data?: SpriteSetNaming | null): string {
  const { name = id, properties } = data ?? {}
  const author = String(properties?.author ?? '')
  const isOurs = author === 'PixelRPG' && FIGURES.some((figure) => figure.id === id && figure.label === name)
  const plain = PLAIN_NAMES.find((sheet) => sheet.id === id && sheet.name === name && author.startsWith(sheet.author))
  return isOurs ? translate(name) : plain ? translate(plain.label) : name || id
}
