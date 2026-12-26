import { type ActionData, type AskedBy, askerOf, placementById } from '@pixelrpg/engine'

import type { ReachThing, ReachWorld } from './reach-world.ts'

type AskAction = Extract<ActionData, { type: 'ask' }>

const found = new WeakMap<ReachThing, Map<AskAction, AskedBy | null>>()

/** Whose question `ask` is when `thing` asks it; `null` when its answer is remembered nowhere. */
export function askerAt({ maps, project }: ReachWorld, thing: ReachThing, ask: AskAction): AskedBy | null {
  const asked = found.get(thing) ?? new Map<AskAction, AskedBy | null>()
  found.set(thing, asked)
  const known = asked.get(ask)
  if (known !== undefined) return known
  const { mapId, placementId } = thing.place
  if (mapId === null || placementId === null) return null
  const placement = placementById(maps.get(mapId)?.data, placementId) ?? undefined
  const askedBy = askerOf(ask, { placement, mapId, library: project.entityLibrary ?? [] })
  asked.set(ask, askedBy)
  return askedBy
}
