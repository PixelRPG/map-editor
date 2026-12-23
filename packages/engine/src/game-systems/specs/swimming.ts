import { SwimSystem } from '../../systems/swim.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/** Marks a string for the catalogue; the maker translates it where it shows it. */
const N_ = (text: string): string => text

/**
 * `swimming` — on a tile with `surface: 'water'` the hero swims, at half
 * its walking speed.
 *
 * **Owns no component.** What is water is what the tile says
 * (`TileProperties.surface`), which every sprite set can already carry.
 * Water the hero can walk into is water it swims in; water that is a wall
 * stays a wall. A move route keeps its own pace, and a hit still throws the
 * hero as far as on land.
 *
 * Switchable and dormant when off: the hero walks over water as over any
 * other ground.
 */
export const swimmingGameSystem: GameSystemSpec = {
  id: 'swimming',
  editor: {
    label: N_('Swimming'),
    kidLabel: N_('The hero swims in water'),
    icon: 'swimming-symbolic',
  },
  components: [],
  runtime: (ctx) => [new SwimSystem(ctx.mapResource, ctx.events)],
}
