import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { KEYS_PAGE, withWayBack } from './menu-build.ts'
import { MENU_WORDS } from './menu-words.ts'
import type { TouchVerb } from './touch-layout.ts'

/**
 * The key the game names for a button, one of those `isActionPressed` and
 * `isAttackPressed` take: the largest, and the one beside the arrow keys' hand.
 */
export const KEY_OF_VERB: Readonly<Record<TouchVerb, LocalizedText>> = {
  action: { en: 'Space', de: 'Leertaste' },
  attack: { en: 'X', de: 'X' },
}

export const KEY_WORDS = {
  walk: { en: 'Walk', de: 'Gehen' },
  walkKeys: { en: 'Arrow keys or W A S D', de: 'Pfeiltasten oder W A S D' },
  action: { en: 'Talk, open, take', de: 'Reden, öffnen, nehmen' },
  actionKeys: { en: 'Space or Enter', de: 'Leertaste oder Eingabetaste' },
  attack: { en: 'Hit', de: 'Zuschlagen' },
  attackKeys: { en: 'X or J', de: 'X oder J' },
  pause: { en: 'Pause', de: 'Pause' },
  pauseKeys: { en: 'P', de: 'P' },
} as const satisfies Record<string, LocalizedText>

/** Which key does what, for the buttons this game has. */
export function keysPage(verbs: readonly TouchVerb[]): MenuPage {
  const row = (id: 'walk' | 'action' | 'attack' | 'pause'): MenuRow => ({
    id,
    label: KEY_WORDS[id],
    kind: 'text',
    details: [{ text: KEY_WORDS[`${id}Keys`] }],
  })
  const buttons = (['action', 'attack'] as const).filter((verb) => verbs.includes(verb))
  return withWayBack(KEYS_PAGE, MENU_WORDS.keys, [row('walk'), ...buttons.map(row), row('pause')])
}
