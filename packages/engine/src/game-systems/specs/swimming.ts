import { GroundEffectComponent } from '../../components/ground-effect.component.ts'
import { SwimSystem } from '../../systems/swim.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `swimming` — on a tile with `surface: 'water'` the hero swims, at half
 * its walking speed.
 *
 * **Owns no component.** What is water is what the tile says
 * (`TileProperties.surface`), which every sprite set can already carry.
 * Water the hero can walk into is water it swims in; water that is a wall
 * stays a wall, unless its tile says `swimmable`: that one is a wall only
 * while nobody can swim. A move route keeps its own pace, and a hit still throws the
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
  // Water that stays a wall is the same with it and without.
  reads: {
    tile: ({ solid, tileProperties }) =>
      tileProperties?.surface === 'water' && !solid && tileProperties.swimmable !== true,
    // Without it this is a wall, which many an author wants.
    asWell: { tile: ({ tileProperties }) => tileProperties?.swimmable === true },
  },
  // Whoever is out there would stand in a wall.
  isInUse: ({ world }) => world.entities.some((one) => one.has(GroundEffectComponent)),
  runtime: (ctx) => [new SwimSystem(ctx.mapResource, ctx.events)],
}
