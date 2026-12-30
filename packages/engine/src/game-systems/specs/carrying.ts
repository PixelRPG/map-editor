import { carriableSpec } from '../../entity/specs/carriable.ts'
import { CarriedLookSystem } from '../../systems/carried-look.system.ts'
import { CarrySystem } from '../../systems/carry.system.ts'
import { N_ } from '../../utils/i18n.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/**
 * `carrying` — a hero lifts a thing, carries it over the head and puts it down.
 *
 * Nothing is ever lost: a thing is put only where somebody can get to it, it never leaves
 * its map, and the save record always says where it is (`docs/concepts/game-systems.md`).
 *
 * Switchable and dormant when off: the things stand where the map has them, and block the way.
 */
export const carryingGameSystem: GameSystemSpec = {
  id: 'carrying',
  editor: {
    label: N_('Carrying'),
    kidLabel: N_('Your hero lifts things and carries them'),
    icon: 'go-up-symbolic',
    // Somebody who plays over a line does not see yet what is carried.
    isNotOffered: true,
  },
  components: [carriableSpec],
  reads: {},
  runtime: (ctx) => [new CarrySystem(ctx.mapResource, ctx.events), new CarriedLookSystem(ctx.reducedMotion)],
}
