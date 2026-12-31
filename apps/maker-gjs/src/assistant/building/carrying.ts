import { type ComponentData, type EntityDefinition, withGameSystemEnabled } from '@pixelrpg/engine'

import {
  CARRYING,
  carryingRegistry,
  doesCarry,
  holeFor,
  isCarried,
  isLiftedLater,
  whyItStays,
  withCarrying,
  withoutCarrying,
} from '../../services/carried-things.ts'
import { kindsIn, tagsIn } from '../../services/picture-kinds.ts'
import { WHY_NOT } from '../../widgets/carried-words.ts'
import { refuse } from './faults.ts'
import type { Traits } from './traits.ts'

const isCarriable = ({ type }: ComponentData): boolean => type === 'carriable'

/** What the list "What can be carried" of the app says of a thing, by the rules of that list. */
export const CARRYING_TRAITS: Traits<EntityDefinition> = {
  carried: {
    about: 'true: the hero can lift it, carry it, put it down and throw it; false: it stays where it is',
    make(entity, asked, { names: { draft }, sheets }) {
      const registry = carryingRegistry(draft.data)
      if (!asked.flag('carried')) return withoutCarrying(entity, registry)
      const game = { spriteSets: sheets }
      const why = whyItStays(entity, registry, kindsIn(game))
      if (why) return refuse(asked.nameOf('carried'), `cannot be: ${WHY_NOT[why]()}`)
      if (!doesCarry(draft.data)) {
        draft.data.gameSystems = withGameSystemEnabled(draft.data.gameSystems, CARRYING, true)
      }
      if (isCarried(entity, registry)) return entity
      const hole = holeFor(entity, tagsIn(game))
      if (hole && !asked.has('leaves_hole')) {
        draft.notes.push(`"${entity.name}" leaves a hole where it was lifted; "leaves_hole": false changes that.`)
      }
      if (isLiftedLater(entity, registry)) {
        draft.notes.push(`"${entity.name}" can be lifted only once the button has nothing else to do there.`)
      }
      return withCarrying(entity, registry, hole)
    },
  },
  leaves_hole: {
    about: 'true or false, for what is carried; without it what grows and signs do',
    make(entity, asked) {
      if (!entity.components.some(isCarriable)) {
        return refuse(asked.nameOf('leaves_hole'), 'is for what can be carried: add "carried": true')
      }
      const isHole = asked.flag('leaves_hole')
      const components = entity.components.map((one) =>
        isCarriable(one) && (one.leaves === 'hole') !== isHole ? { ...one, leaves: isHole ? 'hole' : 'nothing' } : one,
      )
      return { ...entity, components }
    },
  },
}
