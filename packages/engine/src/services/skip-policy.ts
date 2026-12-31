import type { ActionData } from '../types/data/ActionData.ts'

/**
 * What skipping a running scene does to one kind of action.
 *
 * - `perceptual`: only something to see, hear or wait for. Its time passes
 *   without being shown; what it leaves behind (where somebody stands,
 *   where the camera points) is the same.
 * - `state`: changes the game or decides what runs next. Runs as always.
 * - `stops-skip`: the player has to choose. The skip ends there and the
 *   run goes on normally.
 *
 * The rule behind it: a skip may change WHEN things happen, never what the
 * game state is afterwards. See `docs/concepts/action-sequencer.md` § Skip.
 */
export type SkipPolicy = 'perceptual' | 'state' | 'stops-skip'

/** One entry per member of the {@link ActionData} union; a missing or a stale one does not compile. */
export const SKIP_POLICIES = {
  'show-text': 'perceptual',
  wait: 'perceptual',
  'move-route': 'perceptual',
  'camera-look-at': 'perceptual',
  'play-sfx': 'perceptual',
  'show-sign': 'perceptual',
  ask: 'stops-skip',
  'open-bag': 'stops-skip',
  teleport: 'state',
  'give-item': 'state',
  'take-item': 'state',
  'change-gold': 'state',
  'set-flag': 'state',
  'change-counter': 'state',
  'change-music': 'state',
  'change-mood': 'state',
  'leave-trace': 'state',
  heal: 'state',
  'save-game': 'state',
  equip: 'state',
  unequip: 'state',
  if: 'state',
  repeat: 'state',
  stop: 'state',
  'go-away': 'state',
  'friend-join': 'state',
  'friend-leave': 'state',
  'end-game': 'state',
  'call-routine': 'state',
} as const satisfies Record<ActionData['type'], SkipPolicy>

type PerceptualType = {
  [T in ActionData['type']]: (typeof SKIP_POLICIES)[T] extends 'perceptual' ? T : never
}[ActionData['type']]

/** An action a skip passes over. */
export type PerceptualAction = Extract<ActionData, { type: PerceptualType }>

export function skipPolicyOf(type: ActionData['type']): SkipPolicy {
  return SKIP_POLICIES[type]
}

export function isPerceptualAction(action: ActionData): action is PerceptualAction {
  return skipPolicyOf(action.type) === 'perceptual'
}
