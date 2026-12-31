import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { KEYS_PAGE, withWayBack } from './menu-build.ts'
import { MENU_WORDS } from './menu-words.ts'
import type { KeyboardPart } from '../utils/seats.ts'
import type { TouchVerb } from './touch-layout.ts'

/**
 * The key the game names for a button, one of those `isActionPressed` and
 * `isAttackPressed` take: the largest, and the one beside the arrow keys' hand.
 */
export const KEY_OF_VERB: Readonly<Record<TouchVerb, LocalizedText>> = {
  action: { en: 'Space', de: 'Leertaste' },
  attack: { en: 'X', de: 'X' },
}

/** The same for each part of the keyboard; the keys are those of `KEYS_OF_PART`. */
export const KEYS_BY_PART: Readonly<Record<KeyboardPart, Readonly<Record<TouchVerb, LocalizedText>>>> = {
  whole: KEY_OF_VERB,
  left: { action: { en: 'F', de: 'F' }, attack: { en: 'R', de: 'R' } },
  right: { action: { en: 'Enter', de: 'Eingabetaste' }, attack: { en: 'L', de: 'L' } },
}

/** The attack button of a gamepad, by its place: every maker gives it another name. */
export const PAD_BUTTON: LocalizedText = { en: 'Left button', de: 'Linker Knopf' }

export const KEY_WORDS = {
  walk: { en: 'Walk', de: 'Gehen' },
  walkKeys: { en: 'Arrow keys or W A S D', de: 'Pfeiltasten oder W A S D' },
  action: { en: 'Talk, open, take', de: 'Reden, öffnen, nehmen' },
  actionKeys: { en: 'Space or Enter', de: 'Leertaste oder Eingabetaste' },
  attack: { en: 'Hit', de: 'Zuschlagen' },
  attackKeys: { en: 'X or J', de: 'X oder J' },
  pause: { en: 'Pause', de: 'Pause' },
  pauseKeys: { en: 'P', de: 'P' },
  walkLeft: { en: 'On the left: W A S D', de: 'Wer links sitzt: W A S D' },
  walkRight: { en: 'On the right: Arrow keys', de: 'Wer rechts sitzt: Pfeiltasten' },
  actionLeft: { en: 'On the left: F', de: 'Wer links sitzt: F' },
  actionRight: { en: 'On the right: Enter', de: 'Wer rechts sitzt: Eingabetaste' },
  attackLeft: { en: 'On the left: R', de: 'Wer links sitzt: R' },
  attackRight: { en: 'On the right: L', de: 'Wer rechts sitzt: L' },
} as const satisfies Record<string, LocalizedText>

const DETAILS = { whole: 'Keys', left: 'Left', right: 'Right' } as const satisfies Record<KeyboardPart, string>

/** Which key does what, for the buttons this game has and the `parts` of the keyboard that are played with. */
export function keysPage(verbs: readonly TouchVerb[], parts: readonly KeyboardPart[] = ['whole']): MenuPage {
  const row = (id: 'walk' | 'action' | 'attack' | 'pause'): MenuRow => ({
    id,
    label: KEY_WORDS[id],
    kind: 'text',
    details:
      id === 'pause'
        ? [{ text: KEY_WORDS.pauseKeys }]
        : [...parts].sort().map((part) => ({ text: KEY_WORDS[`${id}${DETAILS[part]}`] })),
  })
  const buttons = (['action', 'attack'] as const).filter((verb) => verbs.includes(verb))
  return withWayBack(KEYS_PAGE, MENU_WORDS.keys, [row('walk'), ...buttons.map(row), row('pause')])
}
