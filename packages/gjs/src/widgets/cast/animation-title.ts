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
  'carry-up': () => _('Carry up'),
  'carry-down': () => _('Carry down'),
  'carry-left': () => _('Carry left'),
  'carry-right': () => _('Carry right'),
  'carry-walk-up': () => _('Walk and carry up'),
  'carry-walk-down': () => _('Walk and carry down'),
  'carry-walk-left': () => _('Walk and carry left'),
  'carry-walk-right': () => _('Walk and carry right'),
}

/** What a person reads for an animation id; one they named themselves reads as named. */
export function animationTitle(id: string): string {
  return ROLE_TITLES[id]?.() ?? id
}
