import { WeaponComponent } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Weapon — what the entity swings, and how far. */
export interface WeaponData extends ComponentData {
  type: 'weapon'
  damage?: number
  reachTiles?: number
  swingMs?: number
  knockbackTiles?: number
  animation?: string
  sound?: string
  /** Swings only while something is in the hand: before a sword is found there is no button and no line about it. */
  needsHeldItem?: boolean
}

const DEFAULTS = { damage: 1, reachTiles: 1, swingMs: 250, knockbackTiles: 0.5 } as const

/** Map authored weapon data onto its runtime component. */
export function buildWeaponComponent(data: WeaponData): WeaponComponent {
  return new WeaponComponent(
    Math.max(0, Math.floor(data.damage ?? DEFAULTS.damage)),
    Math.min(3, Math.max(1, Math.floor(data.reachTiles ?? DEFAULTS.reachTiles))),
    Math.max(0, Math.floor(data.swingMs ?? DEFAULTS.swingMs)),
    Math.min(2, Math.max(0, data.knockbackTiles ?? DEFAULTS.knockbackTiles)),
    data.animation,
    data.sound,
    data.needsHeldItem === true,
  )
}

export const weaponSpec: ComponentSpec = {
  type: 'weapon',
  system: 'combat-action',
  editor: { label: N_('Weapon'), icon: 'sword-symbolic', markerColor: '#ff9955', basic: true },
  fields: [
    {
      key: 'damage',
      label: N_('Damage'),
      input: 'int',
      unit: 'count',
      basic: true,
      default: DEFAULTS.damage,
      min: 0,
      max: 99,
    },
    {
      key: 'reachTiles',
      label: N_('Reach (tiles)'),
      input: 'int',
      unit: 'tiles',
      basic: true,
      default: DEFAULTS.reachTiles,
      min: 1,
      max: 3,
    },
    {
      key: 'swingMs',
      label: N_('Swing time'),
      input: 'int',
      unit: 'milliseconds',
      default: DEFAULTS.swingMs,
      min: 0,
      max: 5000,
      step: 50,
    },
    {
      key: 'knockbackTiles',
      label: N_('Knockback (tiles)'),
      input: 'float',
      unit: 'tiles',
      default: DEFAULTS.knockbackTiles,
      min: 0,
      max: 2,
      step: 0.1,
    },
    {
      key: 'needsHeldItem',
      label: N_('Only with something in the hand'),
      input: 'bool',
      default: false,
    },
    { key: 'animation', label: N_('Swing animation'), input: 'text' },
    { key: 'sound', label: N_('Swing sound'), input: 'sound' },
  ],
  build: (data) => buildWeaponComponent(data as WeaponData),
}
