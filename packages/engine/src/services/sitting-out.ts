import type { Actor, Scene } from 'excalibur'
import type { HudPipRow } from '../components/hud-state.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { heroesIn, standingHeroes } from './heroes.ts'
import { heroesByNumber } from './whose-turn.ts'

/**
 * How it is to have no hearts while others play on. The rule is in
 * `docs/concepts/runtime-modes.md` § Hearts gone.
 */

/** So long a hero sits out: about as long as whoever is left can stand up to an enemy alone. */
export const SITS_OUT_MS = 8000
/** The share of their hearts they come back with, rounded up. All of them would make it better to fall than to have one left. */
export const HEARTS_BACK = 1 / 2

/** Their hearts fill up in so many steps each. */
const STEPS_PER_HEART = 4

/** How many of `maxHp` hearts somebody comes back with; one at least. */
export function heartsBack(maxHp: number): number {
  return Math.max(1, Math.ceil(maxHp * HEARTS_BACK))
}

/** Whether anybody in `scene` sits out now. */
export function somebodySitsOut(scene: Scene): boolean {
  return heroesIn(scene).some((hero) => hero.has(SitsOutComponent))
}

/** Beside whom the others come back: the first player, or of those who stand the one with the lowest number. */
export function whoLeadsOn(scene: Scene): Actor | null {
  const standing = standingHeroes(scene)
  if (standing.length < 2) return standing[0] ?? null
  return heroesByNumber(scene).find(({ hero }) => standing.includes(hero))?.hero ?? standing[0]
}

/** The hearts of `number` while they sit out: how many they come back with, and how full these are by now. */
export function restingRow(number: number, maxHp: number, { leftMs }: SitsOutComponent): HudPipRow {
  const rests = heartsBack(maxHp)
  const share = 1 - Math.min(1, Math.max(0, leftMs / SITS_OUT_MS))
  return { number, filled: Math.floor(share * rests * STEPS_PER_HEART) / STEPS_PER_HEART, total: maxHp, rests }
}
