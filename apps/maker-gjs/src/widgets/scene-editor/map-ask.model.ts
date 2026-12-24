import type { MapAsk } from '@pixelrpg/gjs'

/** What decides whether the map waits for a click. */
export interface MapAskInput {
  readonly tool: string
  /** The name of the thing that is ready to be placed. */
  readonly armedThing: string | null
  /** The next tap says where the hero arrives. */
  readonly isArrival: boolean
}

/** What the next click on the map is for, or `null` when the map waits for none. */
export function mapAskOf({ tool, armedThing, isArrival }: MapAskInput): MapAsk | null {
  if (isArrival) return { kind: 'arrival' }
  return tool === 'object' && armedThing !== null ? { kind: 'place', name: armedThing } : null
}
