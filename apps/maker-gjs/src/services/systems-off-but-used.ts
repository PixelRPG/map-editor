import { type GameSystemUsesInput, missedGameSystems } from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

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
  /** All of them, the first one included. */
  readonly users: readonly UsageOwnerRow[]
}

export type SystemsOffInput = UsageOwnersInput & {
  readonly project: Parameters<typeof missedGameSystems>[0]['project']
  readonly spriteSets?: GameSystemUsesInput['spriteSets']
}

/** Every system the project uses while it is off, each with the way to one of its users. */
export function systemsOffButUsed(input: SystemsOffInput): SystemOffButUsed[] {
  const ownerOf = usageOwnerLookup(input)
  return missedGameSystems(input).map(({ spec, uses }) => {
    // One that stands on a map shows best what is missing.
    const [onMap, elsewhere] = [uses.filter(isPlaced), uses.filter((use) => !isPlaced(use))]
    const byOwner = new Map<string, UsageOwnerRow>()
    for (const use of [...onMap, ...elsewhere]) {
      const key = `${use.owner.kind}:${use.owner.id}`
      if (!byOwner.has(key)) byOwner.set(key, ownerOf(use))
    }
    const users = [...byOwner.values()]
    const [first] = users
    return {
      systemId: spec.id,
      label: spec.editor.label,
      firstUser: first.ownerName,
      link: first.link,
      others: users.length - 1,
      users,
    }
  })
}

const isPlaced = ({ placementId }: { readonly placementId: string | null }): boolean => placementId !== null
