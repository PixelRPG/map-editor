import type { Actor, Entity, Scene } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { HeroFightComponent } from '../components/hero-fight.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { HALF_BOX } from '../services/foot-step.ts'
import type { Facing } from '../types/data/index.ts'
import { pickFacing } from './player-input.ts'
import { SessionState } from './session-state.ts'

/**
 * Pure helpers shared by `combat-action`'s systems.
 *
 * Exported separately from the systems so the geometry can be unit-tested
 * without spinning up Excalibur — the same split `player-input.ts` makes
 * for `PlayerSystem`.
 */

/** The unit vector a facing points along, in screen coordinates (y grows down). */
export function facingVector(facing: Facing): { x: number; y: number } {
  switch (facing) {
    case 'up':
      return { x: 0, y: -1 }
    case 'down':
      return { x: 0, y: 1 }
    case 'left':
      return { x: -1, y: 0 }
    default:
      return { x: 1, y: 0 }
  }
}

/** The way `source` looks to have `target` in front of them, feet to feet. */
export function facingToward(source: Actor, target: Actor): Facing {
  const from = actorFoot(source)
  const to = actorFoot(target)
  return pickFacing(to.x - from.x, to.y - from.y, 'down')
}

/** Where one stands and looks, in world pixels. */
export interface Swing {
  from: Readonly<FootPoint>
  facing: Facing
  reachTiles: number
}

/**
 * Whether a swing hits somebody who stands at `at`.
 *
 * It sweeps from the attacker's feet along `facing`, ending `reachTiles` past
 * their edge, one tile wide. It starts at the feet and not at the edge: an
 * enemy that has run into the attacker would stand inside every swing. What is
 * *behind* them stays untouched either way.
 *
 * In front of the attacker's edge it is enough to touch the body, the box
 * everybody who walks freely is (`services/foot-step.ts`). An attacker who is
 * stopped by the tile of an enemy can stand most of a tile off its line, and
 * by its feet alone it could then be neither hit nor come closer to.
 */
export function isInSwing(
  { from, facing, reachTiles }: Swing,
  at: Readonly<FootPoint>,
  tileWidth: number,
  tileHeight: number,
): boolean {
  const { x, y } = facingVector(facing)
  const [depth, width] = x !== 0 ? [tileWidth, tileHeight] : [tileHeight, tileWidth]
  const along = (at.x - from.x) * x + (at.y - from.y) * y
  const aside = Math.abs((at.x - from.x) * y) + Math.abs((at.y - from.y) * x)
  const far = (0.5 + reachTiles) * depth
  if (along >= 0 && along <= far && aside <= width / 2) return true
  return along >= depth / 2 && along <= far + HALF_BOX * depth && aside < (0.5 + HALF_BOX) * width
}

/** What `actor` can swing right now: their weapon, unless it wants something in the hand and the hand is empty. */
export function weaponAtHand(actor: Entity | null | undefined): WeaponComponent | null {
  const weapon = actor?.get(WeaponComponent)
  return weapon && (!weapon.needsHeldItem || actor?.has(EquippedHandComponent)) ? weapon : null
}

/** How far `attacker` reaches past their edge, in tiles: what they hold decides, else the weapon. */
export function swingReach(attacker: Entity, weapon: WeaponComponent): number {
  return attacker.get(EquippedHandComponent)?.reachTiles ?? weapon.reachTiles
}

/** How long a swing of `attacker` takes, by the same rule. */
export function swingMs(attacker: Entity, weapon: WeaponComponent): number {
  return attacker.get(EquippedHandComponent)?.swingMs ?? weapon.swingMs
}

/**
 * The scene's combat session state, created on first use so every system
 * finds a record rather than having to distinguish "no combat yet" from
 * "no session at all" — the same up-front creation `FlagSystem` does for
 * the flag store.
 */
export function combatSession(scene: Scene): CombatSessionComponent {
  const existing = SessionState.get(scene, CombatSessionComponent)
  if (existing) return existing
  const created = new CombatSessionComponent()
  SessionState.set(scene, created)
  return created
}

/** How `hero` stands in the fight, from the first who asks on. */
export function heroFight(hero: Entity): HeroFightComponent {
  const known = hero.get(HeroFightComponent)
  if (known) return known
  const fight = new HeroFightComponent()
  hero.addComponent(fight)
  return fight
}

/** Breathing room for a hero who is back on their feet or goes on from a save, where an enemy may stand beside them. */
const GRACE_MS = 2000

/** Nothing hurts `hero` for a moment. `isShown` = they blink meanwhile. */
export function spareHero(scene: Scene, hero: Entity, isShown: boolean): void {
  const untilMs = combatSession(scene).nowMs + GRACE_MS
  const until = hero.get(InvulnerableUntilComponent)
  if (until) Object.assign(until, { untilMs, isShown })
  else hero.addComponent(new InvulnerableUntilComponent(untilMs, isShown))
}

/** True while the entity is inside its post-hit grace period. */
export function isInvulnerable(entity: Entity, nowMs: number): boolean {
  const until = entity.get(InvulnerableUntilComponent)
  return until !== undefined && until !== null && until.untilMs > nowMs
}
