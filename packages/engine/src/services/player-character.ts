/**
 * Resolve the view models of the project's heroes.
 *
 * `MapScene` needs the flat {@link CharacterDefinition} that
 * `PlayerSystem` consumes, but the project persists the player as an
 * `EntityDefinition` in `entityLibrary` named by `playerActorId`. That
 * two-step lookup (find the entity, then map it) is the same on every
 * `loadMap`, and it must be tolerant at each step: a project can ship
 * without a `playerActorId`, with an id that no longer resolves, or
 * with an entity that carries no `visual.spriteSetId` — all three fall
 * back to the scene's procedural placeholder hero rather than failing
 * the map load.
 */

import { entityToCharacter } from '../entity/convert.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { CharacterDefinition, GameProjectData } from '../types/data/index.ts'

/** How a hero looks: the character, and the sheet with its pictures when it was found. */
export interface HeroFigure {
  readonly character?: CharacterDefinition
  readonly spriteSet?: SpriteSetResource
}

/**
 * The player's view model for `project`, or `null` when the project
 * declares no usable player entity.
 */
export function resolvePlayerCharacter(project: GameProjectData | null | undefined): CharacterDefinition | null {
  return characterOf(project, project?.playerActorId)
}

/** Those of the further players, the second player's first. `null` for one who looks like the first. */
export function resolveMoreCharacters(project: GameProjectData | null | undefined): (CharacterDefinition | null)[] {
  const ids = Array.isArray(project?.moreHeroes) ? project.moreHeroes : []
  return ids.map((id) => characterOf(project, id))
}

function characterOf(project: GameProjectData | null | undefined, id: string | undefined): CharacterDefinition | null {
  const entity = id ? project?.entityLibrary?.find((candidate) => candidate.id === id) : undefined
  return entity ? entityToCharacter(entity, project?.playerActorId) : null
}
