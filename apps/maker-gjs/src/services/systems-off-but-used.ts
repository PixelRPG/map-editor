import { type GameSystemUsesInput, missedGameSystems } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** A game system that is switched off while something in the project uses it. */
export interface SystemOffButUsed {
  readonly systemId: string
  /** The system's name, an English msgid. */
  readonly label: string
  /** The one to go and look at, by its own name. */
  readonly firstUser: string
  readonly link: CheckupLink | null
  /** How many more use it: a thing counts once, however often it is placed. */
  readonly others: number
}

export type SystemsOffInput = UsageOwnersInput & {
  readonly project: Parameters<typeof missedGameSystems>[0]['project']
  readonly spriteSets?: GameSystemUsesInput['spriteSets']
}

/** Every system the project uses while it is off, each with the way to one of its users. */
export function systemsOffButUsed(input: SystemsOffInput): SystemOffButUsed[] {
  const ownerOf = usageOwnerLookup(input)
  return missedGameSystems(input).map(({ spec, uses }) => {
    const users = new Set(uses.map(({ owner }) => `${owner.kind}:${owner.id}`))
    // One that stands on a map shows best what is missing.
    const first = ownerOf(uses.find(({ placementId }) => placementId !== null) ?? uses[0])
    return {
      systemId: spec.id,
      label: spec.editor.label,
      firstUser: first.ownerName,
      link: first.link,
      others: users.size - 1,
    }
  })
}
