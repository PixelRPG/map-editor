import { WontTalkComponent } from '../../components/wont-talk.component.ts'
import { SightComponent } from '../../components/sight.component.ts'
import { ThrowTargetComponent } from '../../components/throw-target.component.ts'
import { HostileComponent, type HostileBehaviour } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { walksRound } from '../round.ts'
import { N_ } from '../../utils/i18n.ts'

/** Hostile — an entity that fights the player. */
export interface HostileData extends ComponentData {
  type: 'hostile'
  behaviour?: HostileBehaviour
  aggroTiles?: number
  contactDamage?: number
  attackEveryMs?: number
  dropItemId?: string
  dropChance?: number
  respawn?: boolean
  expReward?: number
}

const DEFAULTS = {
  behaviour: 'chase',
  aggroTiles: 4,
  contactDamage: 1,
  // Time to find the button between two hits, for somebody's first fight: three hearts last five seconds.
  attackEveryMs: 2500,
  dropChance: 0.5,
  respawn: true,
  expReward: 1,
} as const

const BEHAVIOURS: readonly HostileBehaviour[] = ['stationary', 'patrol', 'chase']

/** Map authored hostile data onto its runtime component. */
export function buildHostileComponent(data: HostileData): HostileComponent {
  const behaviour = BEHAVIOURS.includes(data.behaviour as HostileBehaviour)
    ? (data.behaviour as HostileBehaviour)
    : DEFAULTS.behaviour
  return new HostileComponent(
    behaviour,
    Math.max(0, Math.floor(data.aggroTiles ?? DEFAULTS.aggroTiles)),
    Math.max(0, Math.floor(data.contactDamage ?? DEFAULTS.contactDamage)),
    Math.max(0, Math.floor(data.attackEveryMs ?? DEFAULTS.attackEveryMs)),
    Math.min(1, Math.max(0, data.dropChance ?? DEFAULTS.dropChance)),
    data.respawn ?? DEFAULTS.respawn,
    Math.max(0, Math.floor(data.expReward ?? DEFAULTS.expReward)),
    data.dropItemId || undefined,
  )
}

export const hostileSpec: ComponentSpec = {
  type: 'hostile',
  system: 'combat-action',
  moves: true,
  editor: { label: N_('Enemy'), icon: 'face-angry-symbolic', markerColor: '#dd4444', basic: true },
  // One that cannot be hit is never beaten.
  needs: [{ type: 'hurtbox' }],
  startsAs: (beside) => ({
    // Made for somebody's first fight: beaten is beaten.
    respawn: false,
    // Who walks a round goes on walking it.
    ...(walksRound(beside) && { behaviour: 'patrol' }),
  }),
  fields: [
    {
      key: 'behaviour',
      label: N_('Behaviour'),
      input: 'select',
      basic: true,
      default: DEFAULTS.behaviour,
      options: [
        { value: 'stationary', label: N_('Stays put') },
        { value: 'patrol', label: N_('Walks its round') },
        { value: 'chase', label: N_('Chases the hero') },
      ],
    },
    {
      key: 'aggroTiles',
      label: N_('Notices within (tiles)'),
      input: 'int',
      unit: 'tiles',
      basic: true,
      default: DEFAULTS.aggroTiles,
      min: 0,
      max: 32,
    },
    {
      key: 'contactDamage',
      label: N_('Touch damage'),
      input: 'int',
      unit: 'count',
      basic: true,
      default: DEFAULTS.contactDamage,
      min: 0,
      max: 99,
    },
    {
      key: 'attackEveryMs',
      label: N_('Time between attacks'),
      input: 'int',
      unit: 'milliseconds',
      // What "How strong it is" sets is not hidden.
      basic: true,
      default: DEFAULTS.attackEveryMs,
      min: 0,
      max: 10000,
      step: 100,
    },
    // The id of a project item, picked by name like `item.itemId`.
    { key: 'dropItemId', label: N_('Drops item'), input: 'item' },
    {
      key: 'dropChance',
      label: N_('Drop chance'),
      input: 'float',
      unit: 'share',
      default: DEFAULTS.dropChance,
      min: 0,
      max: 1,
      step: 0.05,
    },
    { key: 'respawn', label: N_('Comes back'), input: 'bool', basic: true, default: DEFAULTS.respawn },
    {
      key: 'expReward',
      label: N_('Experience reward'),
      input: 'int',
      unit: 'count',
      default: DEFAULTS.expReward,
      min: 0,
      max: 999,
    },
  ],
  sight: (data) => buildHostileComponent(data as HostileData).sightTiles,
  build: (data) => {
    const hostile = buildHostileComponent(data as HostileData)
    return hostile.behaviour === 'chase'
      ? [hostile, new ThrowTargetComponent(), new WontTalkComponent(), new SightComponent(hostile.sightTiles)]
      : [hostile, new ThrowTargetComponent()]
  },
}
