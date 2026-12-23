import { gettext as _ } from 'gettext'

/**
 * Whole phrases, not a word for the action plus one for the direction:
 * other languages put them in another order.
 */
const ROLE_TITLES: Readonly<Record<string, () => string>> = {
  'walk-up': () => _('Walk up'),
  'walk-down': () => _('Walk down'),
  'walk-left': () => _('Walk left'),
  'walk-right': () => _('Walk right'),
  'idle-up': () => _('Idle up'),
  'idle-down': () => _('Idle down'),
  'idle-left': () => _('Idle left'),
  'idle-right': () => _('Idle right'),
}

/** What a person reads for an animation id; one they named themselves reads as named. */
export function animationTitle(id: string): string {
  return ROLE_TITLES[id]?.() ?? id
}
