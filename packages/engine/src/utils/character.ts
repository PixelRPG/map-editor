import { Animation, AnimationStrategy, type Graphic, type Sprite } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { buildPlaceholderAnimations } from '../runtime/placeholder-character.ts'
import type { CharacterAnimation, CharacterAnimationRole, CharacterDefinition, Facing } from '../types/data/index.ts'
import { REQUIRED_ROLES } from '../types/data/index.ts'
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
  spriteWidth?: number
  spriteHeight?: number
} | null {
  if (!spriteSet) return null
  // Animations are owned by the sheet now; fall back to the (deprecated)
  // per-character list for projects written before the move.
  const animations = buildRoles(spriteSet.data?.characterAnimations ?? character.animations ?? [], spriteSet.sprites)
  // Plug holes with the placeholder so role transitions never miss.
  const placeholder = buildPlaceholderAnimations()
  for (const role of REQUIRED_ROLES) {
    if (!animations[role]) animations[role] = placeholder[role]
  }
  const shown = spriteSet.data && shownCellSize(spriteSet.data)
  return { animations, spriteWidth: shown?.width, spriteHeight: shown?.height }
}

const FACINGS: readonly Facing[] = ['up', 'down', 'left', 'right']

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
    if (isUnfilled(source, facing)) continue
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

/**
 * Whether nobody chose pictures for `facing` yet. An imported sheet starts
 * with one and the same picture in all eight roles, and somebody who walks
 * must not turn into it.
 */
function isUnfilled(source: readonly CharacterAnimation[], facing: Facing): boolean {
  const own = spritesOf(source, facing)
  if (own.size !== 1) return own.size === 0
  const [only] = own
  return FACINGS.some((other) => other !== facing && spritesOf(source, other).has(only))
}

function spritesOf(source: readonly CharacterAnimation[], facing: Facing): Set<number> {
  const ids: readonly string[] = [roleFromState(facing, false), roleFromState(facing, true)]
  return new Set(source.filter(({ id }) => ids.includes(id)).flatMap(({ frames }) => frames.map((f) => f.spriteId)))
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
    .map((frame) => ({ sprite: sprites[frame.spriteId], duration: frame.duration }))
    .filter((f): f is { sprite: Sprite; duration: number } => f.sprite != null)
    .map(({ sprite, duration }) => ({ graphic: sprite.clone(), duration }))
  if (frames.length === 0) return null
  return new Animation({
    frames,
    strategy: (anim.loop ?? true) ? AnimationStrategy.Loop : AnimationStrategy.End,
  })
}
