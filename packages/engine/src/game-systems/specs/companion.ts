import { CompanionSystem } from '../../systems/companion.system.ts'
import { N_ } from '../../utils/i18n.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/**
 * `companion` — somebody the hero talks to comes along, also through doors,
 * and goes home again (the actions `friend-join` and `friend-leave`).
 *
 * **Owns no component.** Who may come along is anybody who can walk, and who
 * does is in the save record (`PlayerRecord.friend`).
 *
 * Switchable and dormant when off: the two actions do nothing, and a friend of
 * an earlier save stands at home. The save keeps them.
 */
export const companionGameSystem: GameSystemSpec = {
  id: 'companion',
  editor: {
    label: N_('Friends'),
    kidLabel: N_('Somebody comes along with the hero'),
    icon: 'system-users-symbolic',
  },
  components: [],
  reads: {
    actions: ['friend-join', 'friend-leave'],
    // They walk by themselves (`NpcMovementSystem`), but whoever made one has a friend.
    asWell: { component: (data) => data.type === 'npc-route' && data.behavior === 'follow' },
  },
  pausePages: ['team'],
  runtime: (ctx) => [new CompanionSystem(ctx)],
}
