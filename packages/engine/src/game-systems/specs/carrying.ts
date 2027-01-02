import { CarriesComponent, FliesComponent } from '../../components/index.ts'
import { carriableSpec } from '../../entity/specs/carriable.ts'
import { OTHER_PROMPT_SLOT } from '../../systems/action-prompt.system.ts'
import { BrokenLookSystem } from '../../systems/broken-look.system.ts'
import { CarriedLookSystem } from '../../systems/carried-look.system.ts'
import { CarrySystem } from '../../systems/carry.system.ts'
import { LeftBehindSystem } from '../../systems/left-behind.system.ts'
import { N_ } from '../../utils/i18n.ts'
import { MAX_SEATS } from '../../utils/seats.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/**
 * `carrying` — a hero lifts a thing, carries it over the head, and throws it or puts it down.
 *
 * Nothing is ever lost: a thing is put only where somebody can get to it, it never leaves
 * its map, and the save record always says where it is (`docs/concepts/game-systems.md`). One that
 * breaks is whole again on the next visit, until somebody has taken what was in it.
 *
 * Switchable and dormant when off: the things stand where the map has them, and block the way.
 */
export const carryingGameSystem: GameSystemSpec = {
  id: 'carrying',
  editor: {
    label: N_('Carrying'),
    kidLabel: N_('Your hero lifts things, carries and throws them'),
    icon: 'go-up-symbolic',
  },
  components: [carriableSpec],
  reads: {},
  // Written by the prompt of `core`, which knows what is in reach. Only here is there anything to say in it.
  hud: [
    {
      id: OTHER_PROMPT_SLOT,
      kind: 'prompt',
      icon: 'action',
      anchor: 'bottom',
      order: 3,
      near: true,
      copies: MAX_SEATS,
    },
  ],
  templates: [
    {
      id: 'carriable',
      label: N_('Something to carry'),
      icon: 'go-up-symbolic',
      description: N_('Your hero lifts it, carries it and throws it.'),
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'carriable' },
      ],
    },
    {
      id: 'breakable',
      label: N_('Something to break'),
      icon: 'go-up-symbolic',
      description: N_('Your hero throws it, and it breaks. Something can be in it.'),
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'carriable', breaks: true },
      ],
    },
  ],
  isInUse: ({ world }) => world.entities.some((one) => one.has(CarriesComponent) || one.has(FliesComponent)),
  runtime: (ctx) => [
    new CarrySystem(ctx),
    new CarriedLookSystem(ctx.mapResource, ctx.events, ctx.reducedMotion),
    new BrokenLookSystem(ctx.events, ctx.reducedMotion),
    new LeftBehindSystem(ctx),
  ],
}
