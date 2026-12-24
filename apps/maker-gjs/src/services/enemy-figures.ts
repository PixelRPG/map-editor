import { N_, type SpriteSetData } from '@pixelrpg/engine'

/**
 * What a new enemy can look like: the figures of the starter packs, and which
 * behaviour each was drawn for. A suggestion only: the behaviour never changes
 * a look somebody chose.
 */
export interface EnemyFigure {
  /** Id of the starter pack that holds it. */
  readonly id: string
  /** Also the name of the pack, so its card and its toasts are translated from here. */
  readonly label: string
  /** A `hostile.behaviour`. */
  readonly suits: string
}

export const ENEMY_FIGURES: readonly EnemyFigure[] = [
  { id: 'plum', label: N_('Plum'), suits: 'chase' },
  { id: 'corn', label: N_('Corn'), suits: 'stationary' },
  { id: 'beetle', label: N_('Beetle'), suits: 'patrol' },
]

/** The figure to suggest for `behaviour`. */
export function figureFor(behaviour: string): string | undefined {
  return ENEMY_FIGURES.find(({ suits }) => suits === behaviour)?.id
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
    properties?.author === 'PixelRPG' && ENEMY_FIGURES.some((figure) => figure.id === id && figure.label === name)
  return isOurs ? translate(name) : name
}
