import { isDraftCondition } from '../../types/data/Condition.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * Presence — "Only there when …": the thing is in the world of a run while
 * `when` holds, and not there at all while it does not. Data only:
 * `services/presence.ts` reads it, `PresenceSystem` acts on it.
 *
 * Without a `when`, or while a part of it is still to be picked, the thing is
 * there. So a placement can take back what its library entry says.
 */
export const presenceSpec: ComponentSpec = {
  type: 'presence',
  system: 'core',
  editor: { label: N_('Only there when …'), icon: 'view-reveal-symbolic', basic: true },
  fields: [{ key: 'when', label: N_('Only there when …'), input: 'json', basic: true }],
  warn: ({ when }) =>
    when === undefined || isDraftCondition(when)
      ? null
      : '"when" is a condition this version does not know; the thing is always there',
  build: () => null,
}
