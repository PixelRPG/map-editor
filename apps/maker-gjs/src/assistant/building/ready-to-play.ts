import { type EntityDefinition, sameJsonValue } from '@pixelrpg/engine'

import { ENTITY_TEMPLATES } from '../../services/entity-templates.ts'
import { kitSpecs } from '../../services/hero-kit.ts'

const personMovement = ENTITY_TEMPLATES.find(({ id }) => id === 'npc')?.components.find(
  ({ type }) => type === 'movement',
)

/**
 * `figure` as somebody one can play, after the hero `was`: nobody would guess
 * that a person of the game walks slower than a hero and has nothing to fight
 * with. What somebody gave them stays.
 */
export function readyToPlay(figure: EntityDefinition, was: EntityDefinition | undefined): EntityDefinition {
  const types = ['movement', ...kitSpecs().map(({ type }) => type)]
  const has = (type: string) => figure.components.find((one) => one.type === type)
  const given = new Map(
    was?.components
      .filter(({ type }) => types.includes(type) && (!has(type) || sameJsonValue(has(type), personMovement)))
      .map((one) => [one.type, structuredClone(one)]),
  )
  const kept = figure.components.map((one) => given.get(one.type) ?? one)
  return { ...figure, components: [...kept, ...[...given.values()].filter(({ type }) => !has(type))] }
}
