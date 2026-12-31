import type { ActionData } from '@pixelrpg/engine'

import { doesIn } from '../services/reach/can-be-finished.ts'
import { type GameFacts, thingsThere } from './game-facts.ts'
import { called } from './game-names.ts'

const isEnd = ({ type }: ActionData) => type === 'end-game'

/** Who ends the game, with their places. Whether one gets there is for `check` to say. */
export function endWords(facts: GameFacts): string {
  const game = { project: facts.data }
  const people = thingsThere(facts).flatMap(({ definition, name, map, x, y }) => {
    const parts = [definition, ...(definition.states ?? [])].flatMap(({ components }) => components)
    const ends = parts.some(
      ({ type, actions }) => type === 'actions' && doesIn(game, (actions ?? []) as ActionData[], isEnd),
    )
    return ends ? [`${name} at ${map.id} ${x},${y}`] : []
  })
  const items = (facts.data.items ?? []).flatMap((item) =>
    item.use && doesIn(game, item.use.actions, isEnd) ? [`the item ${called(item)}`] : [],
  )
  const enders = [...people, ...items]
  return enders.length > 0 ? `It ends with ${enders.join(' and ')}.` : 'Nobody ends it yet.'
}
