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

export const FIGURES: readonly Figure[] = [
  { id: 'plum', label: N_('Plum'), suits: ['chase'] },
  { id: 'corn', label: N_('Corn'), suits: ['stationary'] },
  { id: 'beetle', label: N_('Beetle'), suits: ['patrol'] },
  { id: 'people-merchant', label: N_('Merchant'), suits: ['still'] },
  { id: 'people-granny', label: N_('Granny'), suits: ['route'] },
  { id: 'people-child', label: N_('Child'), suits: ['wander', 'follow'] },
]

/** The figure to suggest for `behaviour`. */
export function figureFor(behaviour: string): string | undefined {
  return FIGURES.find(({ suits }) => suits.includes(behaviour))?.id
}

/** The part of a sprite set that says what to call it. */
export type SpriteSetNaming = Partial<Pick<SpriteSetData, 'name' | 'properties'>>

let translate = (msgid: string): string => msgid

/** Hand over `gettext` at startup; importing it here would pull `gi` into the node test bundle. */
export function translateFigureNames(translator: (msgid: string) => string): void {
  translate = translator
}

/**
 * What to call a sprite set on screen. Only our own figures are translated: a
 * set somebody named "Corn" themselves gets the same id, but not our author.
 */
export function spriteSetLabel(id: string, data?: SpriteSetNaming | null): string {
  const { name = id, properties } = data ?? {}
  const isOurs =
    properties?.author === 'PixelRPG' && FIGURES.some((figure) => figure.id === id && figure.label === name)
  return isOurs ? translate(name) : name
}
