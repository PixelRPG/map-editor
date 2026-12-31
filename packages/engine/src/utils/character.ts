import { Animation, AnimationStrategy, type Graphic, type Sprite } from 'excalibur'
import type { CarryPictures } from '../components/player-actor.component.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { buildPlaceholderAnimations } from '../runtime/placeholder-character.ts'
import type {
  AnimationFrame,
  CarryAnimationId,
  CharacterAnimation,
  CharacterAnimationRole,
  CharacterDefinition,
  Facing,
} from '../types/data/index.ts'
import { REQUIRED_ROLES } from '../types/data/index.ts'
import { type AnimationName, drawnSide, hasSteps } from './drawn-side.ts'
import { isOnlyImported } from './mirrored-side.ts'
import { roleFromState } from './player-input.ts'
import { shownCellSize } from './sprite-set.utils.ts'

/**
 * Build a role → Excalibur {@link Animation} map for the player
 * actor. Walks the character's `animations` array, picks entries
 * whose id is a known {@link CharacterAnimationRole}, and resolves
 * each into a runtime `Animation` by cloning the matching sprites
 * out of the loaded {@link SpriteSetResource}.
 *
 * Missing required roles get filled in with the procedural
 * placeholder so the controller can always swap to *some* graphic
 * when the user transitions facing — better than freezing the
 * actor mid-walk if the cast editor hasn't filled in every role.
 *
 * Returns `null` when the sprite-set is `undefined` or carries no
 * sprites — callers fall back to the full placeholder set.
 */
export function buildCharacterAnimations(
  character: CharacterDefinition,
  spriteSet: SpriteSetResource | undefined,
): {
  animations: Partial<Record<CharacterAnimationRole, Animation>>
  carrying: CarryPictures
  spriteWidth?: number
  spriteHeight?: number
} | null {
  if (!spriteSet) return null
  // Animations are owned by the sheet now; fall back to the (deprecated)
  // per-character list for projects written before the move.
  const source = spriteSet.data?.characterAnimations ?? character.animations ?? []
  const animations = buildRoles(source, spriteSet.sprites)
  // Plug holes with the placeholder so role transitions never miss.
  const placeholder = buildPlaceholderAnimations()
  for (const role of REQUIRED_ROLES) {
    if (!animations[role]) animations[role] = placeholder[role]
  }
  const shown = spriteSet.data && shownCellSize(spriteSet.data)
  const carrying = buildCarryPictures(source, spriteSet.sprites, animations)
  return { animations, carrying, spriteWidth: shown?.width, spriteHeight: shown?.height }
}

const carryName: AnimationName = (facing, isWalking): CarryAnimationId =>
  isWalking ? `carry-walk-${facing}` : `carry-${facing}`

/**
 * How a figure looks with a thing over its head, by the role it has then. Empty for a sheet without such
 * pictures. Where only the standing one is drawn it does for the walk as well, once for each step of `walks`,
 * so that it can go up and down with them.
 */
export function buildCarryPictures(
  source: readonly CharacterAnimation[],
  sprites: Record<number, Sprite>,
  walks: Partial<Record<CharacterAnimationRole, Animation>>,
): CarryPictures {
  const byRole: Partial<Record<CharacterAnimationRole, Animation>> = {}
  const still = new Set<CharacterAnimationRole>()
  for (const facing of FACINGS) {
    for (const isWalking of [false, true]) {
      const drawn = drawnSide(source, facing, isWalking, carryName)
      if (!drawn) continue
      const role = roleFromState(facing, isWalking)
      const steps = isWalking && !hasSteps(drawn) ? walks[role]?.frames : undefined
      const frames = steps?.map(({ duration }) => ({ ...drawn[0], duration: duration ?? drawn[0].duration })) ?? drawn
      const built = buildCharacterAnimation({ id: carryName(facing, isWalking), frames: [...frames] }, sprites)
      if (!built) continue
      byRole[role] = built
      if (steps) still.add(role)
    }
  }
  return { byRole, still }
}

/** Every way somebody can look. */
export const FACINGS: readonly Facing[] = ['up', 'down', 'left', 'right']

/**
 * The pictures a placed person or enemy walks with, or `null` when the sheet
 * has none. Unlike the hero's they have no placeholder: a direction the sheet
 * does not know is absent, and the figure keeps its own picture there.
 *
 * With only one of a direction's two roles, that one does for both: somebody
 * who stands shows the first picture of the walk, without moving the feet.
 */
export function buildFigureRoles(
  spriteSet: SpriteSetResource,
): Partial<Record<CharacterAnimationRole, Graphic>> | null {
  const source = spriteSet.data?.characterAnimations ?? []
  const roles: Partial<Record<CharacterAnimationRole, Graphic>> = {}
  let any = false
  const built = buildRoles(source, spriteSet.sprites)
  for (const facing of FACINGS) {
    // Somebody who walks must not turn into the picture an import puts everywhere.
    if (isOnlyImported(source, facing)) continue
    const idle = built[roleFromState(facing, false)]
    const walk = built[roleFromState(facing, true)]
    const standing = idle ?? walk?.frames[0]?.graphic
    const walking = walk ?? idle
    if (!standing || !walking) continue
    roles[roleFromState(facing, false)] = standing
    roles[roleFromState(facing, true)] = walking
    any = true
  }
  return any ? roles : null
}

/** The sides a sheet has pictures of its own for. By its data, so it holds before an image has loaded and where none does. */
export function sidesOf(source: readonly CharacterAnimation[]): readonly Facing[] {
  const has = (role: string) => source.some(({ id, frames }) => id === role && frames.length > 0)
  return FACINGS.filter(
    (facing) =>
      !isOnlyImported(source, facing) && (has(roleFromState(facing, false)) || has(roleFromState(facing, true))),
  )
}

/** The roles `source` has pictures for; everything else in it is left out. */
function buildRoles(
  source: readonly CharacterAnimation[],
  sprites: Record<number, Sprite>,
): Partial<Record<CharacterAnimationRole, Animation>> {
  const roles: Partial<Record<CharacterAnimationRole, Animation>> = {}
  for (const anim of source) {
    if (!REQUIRED_ROLES.includes(anim.id as CharacterAnimationRole)) continue
    const built = buildCharacterAnimation(anim, sprites)
    if (built) roles[anim.id as CharacterAnimationRole] = built
  }
  return roles
}

/**
 * Build a single Excalibur {@link Animation} from a {@link CharacterAnimation}
 * (each frame carries its own sprite index + duration, loop by
 * default). Returns `null` when no frame resolves to a loaded sprite.
 *
 * Shared by the player path ({@link buildCharacterAnimations}) and the
 * placement-graphic path (`entity/visual-graphic.ts`), so a placed Cast
 * NPC animates exactly like the player would.
 */
export function buildCharacterAnimation(anim: CharacterAnimation, sprites: Record<number, Sprite>): Animation | null {
  const frames = anim.frames
    .filter(({ spriteId }) => sprites[spriteId] != null)
    .map((frame) => ({ graphic: frameGraphic(sprites[frame.spriteId], frame), duration: frame.duration }))
  if (frames.length === 0) return null
  return new Animation({
    frames,
    strategy: (anim.loop ?? true) ? AnimationStrategy.Loop : AnimationStrategy.End,
  })
}

/** A sprite of its own for one frame: the ones of the sheet belong to everybody. */
export function frameGraphic(sprite: Sprite, { mirrored }: Pick<AnimationFrame, 'mirrored'>): Sprite {
  const graphic = sprite.clone()
  if (mirrored) graphic.flipHorizontal = !graphic.flipHorizontal
  return graphic
}
