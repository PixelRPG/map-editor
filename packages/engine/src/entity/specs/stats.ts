import { StatsComponent, StatsRuntimeComponent } from '../../components/index.ts'
import { restoredStats } from '../../services/stats-block.ts'
import { sitsOut } from '../../services/heroes.ts'
import { heartsBack } from '../../services/sitting-out.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * Stats — hit points and the numbers that modify them.
 *
 * Held back from the base layer until something read it (see
 * `docs/concepts/game-systems.md`); it ships in the same commit as
 * `combat-action`, which is the reader. Every field below has one:
 * `maxHp` draws the heart row and caps healing, `hp` seeds the live
 * block, `attack` is added to a swing of the hero (an enemy has
 * `hostile.contactDamage` and nothing else), `defense` is subtracted
 * from incoming damage, and `level` / `exp` / `expToNext` are the fold
 * `StatsSystem` runs when a defeated hostile pays out.
 *
 * **`speed` is deliberately absent**, though the design lists it. Its
 * only reader is `combat-turn`'s speed-sorted `TurnOrderSystem`, which is
 * deferred — in realtime combat a character's movement rate is
 * `movement.tilesPerSec`, and a second speed field would be the
 * duplication this component's siblings are written to avoid. Shipping it
 * here would reproduce, one field down, exactly the "declared but nobody
 * reads it" shape that kept `stats` out of the previous milestone. It
 * arrives with its reader; see the reach table.
 */
export interface StatsData extends ComponentData {
  type: 'stats'
  maxHp: number
  hp?: number
  attack?: number
  defense?: number
  level?: number
  exp?: number
  expToNext?: number
}

/** Default experience needed for the first level-up. */
const DEFAULT_EXP_TO_NEXT = 10

/**
 * Map authored stat data onto its runtime component, filling the same
 * defaults the field descriptors advertise.
 *
 * Exported because `PlayerSystem` composes the hero from its definition
 * through the registry, but a caller holding only `StatsData` (a test, a
 * runtime-spawned actor) should not have to go through a registry lookup
 * to get the identical mapping.
 */
export function buildStatsComponent(data: StatsData): StatsComponent {
  const maxHp = Math.max(1, Math.floor(data.maxHp ?? 1))
  return new StatsComponent(
    maxHp,
    Math.max(0, Math.floor(data.hp ?? maxHp)),
    Math.max(0, Math.floor(data.attack ?? 0)),
    Math.max(0, Math.floor(data.defense ?? 0)),
    Math.max(1, Math.floor(data.level ?? 1)),
    Math.max(0, Math.floor(data.exp ?? 0)),
    Math.max(1, Math.floor(data.expToNext ?? DEFAULT_EXP_TO_NEXT)),
  )
}

export const statsSpec: ComponentSpec = {
  type: 'stats',
  system: 'stats',
  editor: { label: N_('Stats'), icon: 'emote-love-symbolic', markerColor: '#ff6688', basic: true },
  fields: [
    {
      key: 'maxHp',
      label: N_('Most hearts'),
      input: 'int',
      unit: 'count',
      required: true,
      basic: true,
      default: 3,
      min: 1,
      max: 99,
      // Who gives the king ten hearts means that he begins with ten.
      partner: 'hp',
    },
    {
      key: 'hp',
      label: N_('Hearts at the start'),
      input: 'int',
      unit: 'count',
      basic: true,
      default: 3,
      min: 0,
      max: 99,
    },
    // The four numbers a child knows from any RPG are Simple view; the
    // progression internals below stay Full view.
    // An enemy hurts by its "Touch damage".
    {
      key: 'attack',
      label: N_('Attack'),
      input: 'int',
      unit: 'count',
      basic: true,
      default: 1,
      min: 0,
      unusedBeside: 'hostile',
    },
    { key: 'defense', label: N_('Defense'), input: 'int', unit: 'count', basic: true, default: 0, min: 0 },
    { key: 'level', label: N_('Level'), input: 'int', unit: 'count', default: 1, min: 1 },
    { key: 'exp', label: N_('Experience'), input: 'int', unit: 'count', default: 0, min: 0 },
    {
      key: 'expToNext',
      label: N_('Experience to next level'),
      input: 'int',
      unit: 'count',
      default: DEFAULT_EXP_TO_NEXT,
      min: 1,
    },
  ],
  build: (data) => buildStatsComponent(data as StatsData),
  saved: 'player',
  save: {
    read: (entity) => {
      const live = entity.get(StatsRuntimeComponent)
      if (!live) return undefined
      // Nobody goes on from a save, or behind a door, without hearts: they are back there.
      const hp = sitsOut(entity) ? heartsBack(live.maxHp) : live.hp
      return { hp, outOf: live.maxHp, level: live.level, exp: live.exp }
    },
    apply: (entity, data) => {
      const authored = entity.get(StatsComponent)
      if (!authored) return
      const live = restoredStats(authored, data)
      // Replaced, not written into: that is what `StatsSystem` hears.
      entity.removeComponent(StatsRuntimeComponent, true)
      entity.addComponent(live)
    },
  },
}
