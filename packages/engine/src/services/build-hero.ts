import {
  Actor,
  type Animation,
  Colliders,
  CollisionType,
  type Component,
  type ComponentCtor,
  Logger,
  vec,
} from 'excalibur'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import {
  type CarryPictures,
  FOOT_COLLIDER_MAX_WIDTH,
  PlayerActorComponent,
  PlayerComponent,
} from '../components/player-actor.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlaneTileMap } from '../resource/plane-tile-map.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { buildPlaceholderAnimations } from '../runtime/placeholder-character.ts'
import type {
  CharacterAnimationRole,
  CharacterDefinition,
  EntityDefinition,
  Facing,
  SheetPoints,
} from '../types/data/index.ts'
import { buildCharacterAnimations } from '../utils/character.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { applyActorDepth } from './actor-depth.ts'
import { actorSpawnPosition, FOOT_COLLIDER_HEIGHT, footOffsetY, type TileCoord } from './actor-tile.ts'
import { showHero } from './hero-picture.ts'
import type { HeroStart } from './hero-start.ts'
import { depthMap } from './tile-cover.ts'

const DEFAULT_FACING: Facing = 'down'
const DEFAULT_SPEED_TILES_PER_SEC = 6

/** What a hero is made of. */
export interface HeroSource {
  readonly mapResource: MapResource
  readonly character?: CharacterDefinition
  /** Where the character's pictures are, when not on this map. */
  readonly spriteSet?: SpriteSetResource
  readonly library: readonly EntityDefinition[]
  readonly registry?: ComponentSpecRegistry
}

/** The hero of `playerId`, hidden, with their feet on `at`. Whoever calls adds them to the scene. */
export function buildHero(playerId: string, at: HeroStart, from: HeroSource): Actor {
  const { mapResource, character } = from
  const tw = mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const th = mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const initialFacing: Facing = at.facing ?? DEFAULT_FACING

  const look = lookOf(from)
  const speedPxPerSec = tilesPerSec(character) * tw
  const initialRole: CharacterAnimationRole = `idle-${initialFacing}`

  const pos = actorSpawnPosition(at.tileX, at.tileY, footOffsetY(look.height), tw, th)
  const actor = new Actor({
    name: 'player',
    x: pos.x,
    y: pos.y,
    width: look.width,
    height: look.height,
    // `Active` actors get pushed back by static tilemap colliders
    // (the ones flagged `tile.solid = true`). Default `Passive`
    // would walk through walls.
    collisionType: CollisionType.Active,
  })

  actor.addComponent(new PlayerComponent(playerId))
  const pc = new PlayerActorComponent(look.animations, initialFacing, speedPxPerSec, initialRole)
  wear(actor, pc, look)
  pc.lastTileX = at.tileX
  pc.lastTileY = at.tileY
  actor.addComponent(pc)
  actor.addComponent(new InputSourceComponent())
  actor.addComponent(new GroupStepComponent())
  const initialGraphic = look.animations[initialRole]
  if (initialGraphic) actor.graphics.use(initialGraphic)
  actor.graphics.isVisible = false
  attachDefinition(actor, pc, from, at)
  // MovementComponent is what DepthSortSystem looks for; the speed is
  // read from the view model, so this one is only the marker.
  actor.addComponent(new MovementComponent(speedPxPerSec / tw))
  sortByFoot(actor, mapResource, look)

  actor.on('precollision', ({ other, contact }) => {
    // Heroes walk through each other: nobody shuts another one in.
    if ((pc.isInWall && other.owner instanceof PlaneTileMap) || other.owner?.has(PlayerComponent)) contact.cancel()
  })
  return actor
}

/** A hero who is on the map already looks like `from` from now on. Their feet stay where they are, and so does all they can do. */
export function changeLook(hero: Actor, from: HeroSource): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc) return
  const before = pc.footOffsetY
  const look = lookOf(from)
  wear(hero, pc, look)
  hero.pos.y += before - pc.footOffsetY
  pc.sunkPictures = null
  sortByFoot(hero, from.mapResource, look)
  showHero(hero)
}

/** Whether `hero` can do something else than their entry in `library` and the rules of the game say by now. */
export function isOutdated(
  hero: Actor,
  library: readonly EntityDefinition[],
  registry: ComponentSpecRegistry,
): boolean {
  const pc = hero.get(PlayerActorComponent)
  const was = pc?.madeOf?.definition
  if (!pc?.madeOf || !was) return false
  const { types } = pc.madeOf
  if (was.components.some(({ type }) => type in registry !== types.has(type))) return true
  const now = library.find(({ id }) => id === was.id)
  if (!now || now === was) return false
  if (!sameJsonValue(abilitiesOf(was), abilitiesOf(now))) return true
  // Only another look or name: not to be compared again in each frame.
  pc.madeOf = { ...pc.madeOf, definition: now }
  return false
}

/** `hero` can from now on what `from` says, and nothing of what they could before. How they look is {@link changeLook}. */
export function changeAbilities(hero: Actor, from: HeroSource): void {
  const pc = hero.get(PlayerActorComponent)
  if (!pc) return
  // The live hearts belong to the block that goes.
  for (const part of [...(pc.madeOf?.parts ?? []), hero.get(StatsRuntimeComponent)]) {
    if (part) hero.removeComponent(part.constructor as ComponentCtor, true)
  }
  const speed = tilesPerSec(from.character)
  pc.speedPxPerSec = speed * (from.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE)
  hero.addComponent(new MovementComponent(speed), true)
  attachDefinition(hero, pc, from, { tileX: pc.lastTileX ?? 0, tileY: pc.lastTileY ?? 0 })
}

const abilitiesOf = ({ components }: EntityDefinition) => components.filter(({ type }) => type !== 'visual')

const tilesPerSec = (character?: CharacterDefinition) => character?.speedTilesPerSec ?? DEFAULT_SPEED_TILES_PER_SEC

function wear(hero: Actor, pc: PlayerActorComponent, look: HeroLook): void {
  // Foot-sized collider so the sprite-set's `head` half of a
  // 16×32 sprite doesn't bump tiles directly above the player's
  // standing tile. Anchor stays centered (so spawn math is
  // unchanged); the offset pushes the collider down to where the
  // feet are.
  const footWidth = Math.min(FOOT_COLLIDER_MAX_WIDTH, look.width - 2)
  pc.footOffsetY = footOffsetY(look.height)
  pc.footHalfX = footWidth / 2
  hero.collider.use(Colliders.Box(footWidth, FOOT_COLLIDER_HEIGHT, vec(0.5, 0.5), vec(0, pc.footOffsetY)))
  pc.animationsByRole = look.animations
  pc.carrying = look.carrying ?? { byRole: {}, still: new Set() }
  pc.sheetId = look.sheetId
  pc.points = look.points ?? null
}

/** The foot is the bottom of the sprite, not of the 8 px foot collider that replaced the actor's box. */
function sortByFoot(hero: Actor, mapResource: MapResource, { height }: HeroLook): void {
  applyActorDepth(hero, 'hero', depthMap(mapResource), 0, height / 2)
}

/**
 * Give the hero the rest of its own definition.
 *
 * The player is persisted as an ordinary `EntityDefinition` in
 * `entityLibrary`, but this is handed the flat
 * {@link CharacterDefinition} view model, which carries only a look and
 * a speed. Everything else the author put on the hero — a stat block, a
 * weapon, a hurtbox — would otherwise be silently dropped, and a
 * project could set the hero's Max HP to 10 with nothing reading it.
 *
 * Built through the **effective** registry, so a component whose game
 * system is switched off stays dormant on the hero exactly as it does
 * on a placement: one rule, not two. `visual` and `movement` are
 * skipped because the view model already supplied both and the actor
 * is built from them.
 */
function attachDefinition(
  actor: Actor,
  pc: PlayerActorComponent,
  { character, library, registry, mapResource }: HeroSource,
  { tileX, tileY }: TileCoord,
): void {
  const definition = character ? library.find((candidate) => candidate.id === character.id) : undefined
  if (!registry || !definition) return

  const { tileWidth = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE, tileHeight = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE } =
    mapResource.mapData ?? {}
  const ctx = { placementId: definition.id, tileX, tileY, tileWidth, tileHeight }
  const parts: Component[] = []
  for (const data of definition.components) {
    if (data.type === 'visual' || data.type === 'movement') continue
    const spec = registry[data.type]
    if (!spec) continue // dormant (system off) or unknown — same skip the spawn pipeline makes
    const built = spec.build(data, ctx)
    if (!built) continue
    parts.push(...(Array.isArray(built) ? built : [built]))
  }
  for (const part of parts) actor.addComponent(part)
  const types = new Set(definition.components.map(({ type }) => type).filter((type) => type in registry))
  pc.madeOf = { definition, types, parts }
}

interface HeroLook {
  readonly animations: Partial<Record<CharacterAnimationRole, Animation>>
  readonly points?: SheetPoints
  readonly carrying?: CarryPictures
  readonly sheetId: string | null
  /** Of one picture, in px. */
  readonly width: number
  readonly height: number
}

/**
 * Resolve the player's animation map. Prefers the configured
 * character; falls back to the procedural placeholder if no
 * character is bound or its sprite-set isn't loaded.
 */
function lookOf({ mapResource, character, spriteSet: chosen }: HeroSource): HeroLook {
  const size = {
    width: mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    height: mapResource.mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
  }
  const sheetId = character?.spriteSetId ?? null
  if (!character) return { animations: buildPlaceholderAnimations(), sheetId, ...size }

  // Sprite-set priority: the one named for the hero first (engine
  // injects this for characters whose sprite-set lives on the
  // project but not on the active map), then map-level lookup.
  const spriteSet = chosen ?? mapResource.getSpriteSetResource(character.spriteSetId)
  const built = buildCharacterAnimations(character, spriteSet)
  if (!built) {
    Logger.getInstance().warn(
      `[PlayerSystem] character ${character.id} references unknown spriteSetId "${character.spriteSetId}" — placeholder`,
    )
    return { animations: buildPlaceholderAnimations(), sheetId, ...size }
  }
  const { animations, carrying, spriteWidth: width = size.width, spriteHeight: height = size.height } = built
  return { animations, carrying, points: spriteSet?.data?.points, sheetId, width, height }
}
