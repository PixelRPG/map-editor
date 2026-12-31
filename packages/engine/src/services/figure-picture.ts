/**
 * Turns placed people and enemies and moves their feet.
 *
 * Whoever moves a figure says so here, and only when something changed: a
 * step begins, the figure stands, a scene turns it. So nobody who stands costs
 * anything per frame, and asking again for what is shown does nothing.
 */

import { type Actor, Animation, type Graphic, vec } from 'excalibur'
import { FigureComponent, type FigurePictures, type FigureSheet } from '../components/figure.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { type CharacterAnimation, type Facing, REQUIRED_ROLES } from '../types/data/index.ts'
import { buildFigureRoles, FACINGS, sidesOf } from '../utils/character.ts'
import { roleFromState } from '../utils/player-input.ts'
import { sunkAnimation } from './sunk-animation.ts'

/** What is authored about somebody's picture. */
type Look = Pick<SpriteRefComponent, 'spriteSetId' | 'spriteId' | 'animationId'>

/** `actor` walks toward `facing`. */
export function walkFigure(actor: Actor, mapResource: MapResource, facing: Facing): void {
  const figure = knownFigure(actor, mapResource)
  if (figure.moving && figure.facing === facing) return
  figure.moving = true
  figure.facing = facing
  show(actor, figure, false)
}

/** `actor` stands, and looks where it went. One that never walked keeps its picture. */
export function standFigure(actor: Actor): void {
  const figure = actor.get(FigureComponent)
  if (!figure?.moving) return
  figure.moving = false
  show(actor, figure, figure.pictures?.hasPose ?? false)
}

/** `actor` turns on the spot, because a scene says so: this goes before a pose of its own. */
export function turnFigure(actor: Actor, mapResource: MapResource, facing: Facing): void {
  const figure = knownFigure(actor, mapResource)
  figure.moving = false
  figure.facing = facing
  show(actor, figure, false)
}

/** Whether `actor` can look about: its sheet has pictures for more than one side, and it wears no pose of its own that a turn would end. */
export function canTurn(actor: Actor, mapResource: MapResource): boolean {
  const look = actor.get(SpriteRefComponent)
  const sheet = look && mapResource.getSpriteSetResource(look.spriteSetId)
  if (!look || !sheet || isPose(look, sheet)) return false
  return sidesOf(sheet.data?.characterAnimations ?? []).length > 1
}

/** The way `actor` looks now, also before they first walked or turned. `null` for a picture that is of no side. */
export function facingOf(actor: Actor, mapResource: MapResource): Facing | null {
  const turned = actor.get(FigureComponent)?.facing
  if (turned) return turned
  const look = actor.get(SpriteRefComponent)
  const sheet = (look && mapResource.getSpriteSetResource(look.spriteSetId)?.data?.characterAnimations) ?? []
  const made = actor.get(NpcRouteComponent)?.facing
  if (made && sidesOf(sheet).includes(made)) return made
  const isShown = ({ id, frames }: CharacterAnimation) =>
    look?.animationId ? id === look.animationId : frames.some(({ spriteId }) => spriteId === look?.spriteId)
  const shown = sheet.filter(({ id }) => (REQUIRED_ROLES as readonly string[]).includes(id)).find(isShown)
  return FACINGS.find((side) => shown?.id.endsWith(`-${side}`)) ?? null
}

/** `actor` was given another picture: what it walked with is gone, and it goes on the way it looked. */
export function renewFigure(actor: Actor, mapResource: MapResource): void {
  const before = actor.get(FigureComponent)
  if (!before) return
  actor.removeComponent(FigureComponent, true)
  if (!before.facing) return
  const figure = knownFigure(actor, mapResource)
  figure.facing = before.facing
  figure.moving = before.moving
  show(actor, figure, !figure.moving && (figure.pictures?.hasPose ?? false))
}

/**
 * How somebody made to face `facing` stands before they first walk or turn, as
 * a graphic of its own. `null` keeps the authored picture: a sheet that has no
 * picture for that side, or somebody with a pose, who is asleep whichever way
 * they lie.
 */
export function standingPicture(look: Look, facing: Facing, mapResource: MapResource): Graphic | null {
  const spriteSet = mapResource.getSpriteSetResource(look.spriteSetId)
  if (!spriteSet || isPose(look, spriteSet)) return null
  return buildFigureRoles(spriteSet)?.[roleFromState(facing, false)]?.clone() ?? null
}

/** The ground under `actor` changed: show the same picture as deep in it as it stands now. */
export function refreshFigure(actor: Actor): void {
  const figure = actor.get(FigureComponent)
  if (figure) show(actor, figure, !figure.moving && (figure.pictures?.hasPose ?? false))
}

function show(actor: Actor, figure: FigureComponent, asAuthored: boolean): void {
  const { pictures, facing, moving } = figure
  if (!pictures || !facing) return
  const whole = (asAuthored ? undefined : pictures.byRole[roleFromState(facing, moving)]) ?? pictures.authored
  const sunkPx = actor.get(GroundEffectComponent)?.sunkPx ?? 0
  const { picture, cutPx } = sunkPx > 0 ? sunkPicture(figure, whole, sunkPx) : { picture: whole, cutPx: 0 }
  if (actor.graphics.current === picture) return
  // Higher by the part of the cut that is above where the picture is held: its upper edge stays where it was.
  actor.graphics.use(picture, { offset: vec(0, -cutPx * actor.graphics.anchor.y) })
}

/** `whole` cut at the waterline. A still picture is made one of a single frame, so there is one way to cut. */
function sunkPicture(figure: FigureComponent, whole: Graphic, sunkPx: number): { picture: Graphic; cutPx: number } {
  if (figure.sunkPx !== sunkPx) {
    figure.sunkPx = sunkPx
    figure.sunk.clear()
  }
  let sunk = figure.sunk.get(whole)
  if (!sunk) {
    const moving = whole instanceof Animation ? whole : new Animation({ frames: [{ graphic: whole, duration: 1000 }] })
    sunk = sunkAnimation(moving, sunkPx)
    figure.sunk.set(whole, sunk)
  }
  return { picture: sunk.animation, cutPx: sunk.cutPx }
}

/** What is known of `actor` as a figure; the first who asks writes it down. It changes nothing one sees. */
export function knownFigure(actor: Actor, mapResource: MapResource): FigureComponent {
  const known = actor.get(FigureComponent)
  if (known) return known
  const figure = new FigureComponent(picturesOf(actor, mapResource), sheetOf(actor, mapResource))
  actor.addComponent(figure)
  return figure
}

function sheetOf(actor: Actor, mapResource: MapResource): FigureSheet | null {
  const { spriteSetId } = actor.get(SpriteRefComponent) ?? {}
  if (spriteSetId === undefined) return null
  const points = mapResource.getSpriteSetResource(spriteSetId)?.data?.points
  return { sheetId: spriteSetId, points, authoredFacing: facingOf(actor, mapResource) }
}

function picturesOf(actor: Actor, mapResource: MapResource): FigurePictures | null {
  const look = actor.get(SpriteRefComponent)
  const authored = actor.graphics.current
  const spriteSet = look && mapResource.getSpriteSetResource(look.spriteSetId)
  const byRole = spriteSet && buildFigureRoles(spriteSet)
  if (!look || !authored || !byRole) return null
  return { byRole, authored: authored as Graphic, hasPose: isPose(look, spriteSet) }
}

/**
 * Whether the authored look is none of the walking pictures. An animation that
 * is one of the eight roles only says how the figure stood at first, and so
 * does a single picture out of one of them.
 */
function isPose({ animationId, spriteId }: Look, { data, animations }: SpriteSetResource): boolean {
  const own = data?.characterAnimations ?? []
  if (animationId) {
    if ((REQUIRED_ROLES as readonly string[]).includes(animationId)) return false
    if (animations[animationId] || own.some(({ id }) => id === animationId)) return true
  }
  return !own.some(
    ({ id, frames }) =>
      (REQUIRED_ROLES as readonly string[]).includes(id) && frames.some((frame) => frame.spriteId === spriteId),
  )
}
