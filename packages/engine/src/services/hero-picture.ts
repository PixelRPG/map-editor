/**
 * Which picture a hero shows. The one place that says so, for whoever moves, puts or burdens a hero.
 *
 * The arms are up only while the hands are at a thing. Water, a hit, sitting out and a door each take the thing
 * out of the hands first, so none of them ever has to win against the arms.
 */

import { type Actor, Animation, vec } from 'excalibur'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { CharacterAnimationRole } from '../types/data/index.ts'
import { inkOf } from './picture-ink.ts'
import { type SunkAnimation, sunkAnimation } from './sunk-animation.ts'

/**
 * Show `hero` in `role`, as deep in the ground as they stand. Only swaps when something *changes*, so the
 * Animation's frame cursor is not restarted every tick.
 */
export function showHero(hero: Actor, role?: CharacterAnimationRole): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc) return
  const now = role ?? pc.currentRole
  const whole = wholePicture(pc, now)
  const sunkPx = hero.get(GroundEffectComponent)?.sunkPx ?? 0
  if (!whole || (whole === pc.currentWhole && now === pc.currentRole && sunkPx === pc.currentSunkPx)) return
  const { animation, cutPx } = sunkPx > 0 ? sunkPicture(pc, whole, sunkPx) : { animation: whole, cutPx: 0 }

  // The same step goes on across the waterline, and with a thing over the head.
  const shown = hero.graphics.current
  if (now === pc.currentRole && shown instanceof Animation && shown !== animation) {
    animation.goToFrame(shown.currentFrameIndex % animation.frames.length, shown.currentFrameTimeLeft)
  }
  // A picture hangs by its middle: half the cut higher, its upper edge stays where it was.
  hero.graphics.use(animation, { offset: vec(0, -cutPx / 2) })
  pc.currentWhole = whole
  pc.currentRole = now
  pc.currentSunkPx = sunkPx
}

/** `hero` stands on dry ground and looks that way: the first picture where they come in. */
export function standHero(hero: Actor, pc: PlayerActorComponent): void {
  const role: CharacterAnimationRole = `idle-${pc.facing}`
  const whole = wholePicture(pc, role)
  if (whole) hero.graphics.use(whole)
  pc.currentWhole = whole ?? null
  pc.currentRole = role
  pc.currentSunkPx = 0
}

/**
 * How far down the picture of `hero` belongs in this step, in px: somebody drew them standing with a thing,
 * but not walking, so that picture goes up and down with the head of the walk.
 */
export function carriedStep(hero: Actor): number {
  const pc = hero.get(PlayerActorComponent)
  const shown = hero.graphics.current
  if (!pc?.hasArmsUp || !pc.carrying.still.has(pc.currentRole) || !(shown instanceof Animation)) return 0
  const step = pc.animationsByRole[pc.currentRole]?.frames[shown.currentFrameIndex]?.graphic
  const stands = pc.animationsByRole[`idle-${pc.facing}`]?.frames[0]?.graphic
  return step && stands ? Math.round(inkOf(step).y * step.height - inkOf(stands).y * stands.height) : 0
}

const wholePicture = ({ hasArmsUp, carrying, animationsByRole }: PlayerActorComponent, role: CharacterAnimationRole) =>
  (hasArmsUp ? carrying.byRole[role] : undefined) ?? animationsByRole[role]

/** `whole` cut for `sunkPx`, made once per picture and depth. */
function sunkPicture(pc: PlayerActorComponent, whole: Animation, sunkPx: number): SunkAnimation {
  if (pc.sunkPictures?.sunkPx !== sunkPx) pc.sunkPictures = { sunkPx, of: new Map() }
  const pictures = pc.sunkPictures.of
  const known = pictures.get(whole)
  if (known) return known
  const made = sunkAnimation(whole, sunkPx)
  pictures.set(whole, made)
  return made
}
