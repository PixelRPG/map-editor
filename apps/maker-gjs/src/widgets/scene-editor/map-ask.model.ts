import type { MapAsk } from '@pixelrpg/gjs'

/** What decides whether the map waits for a click. */
export interface MapAskInput {
  readonly tool: string
  /** The name of the thing that is ready to be placed. */
  readonly armedThing: string | null
  /** What an action or a door asks for right now. */
  readonly question: 'arrival' | 'look' | 'way' | null
}

/** What the next click on the map is for, or `null` when the map waits for none. */
export function mapAskOf({ tool, armedThing, question }: MapAskInput): MapAsk | null {
  if (question) return { kind: question }
  return tool === 'object' && armedThing !== null ? { kind: 'place', name: armedThing } : null
}
