import type { MapAsk } from '@pixelrpg/gjs'

/** What decides whether the map waits for a click. */
export interface MapAskInput {
  readonly tool: string
  /** The name of the thing that is ready to be placed. */
  readonly armedThing: string | null
  /** What an action or a door asks for right now. */
  readonly question: 'arrival' | 'look' | 'way' | null
  /** Whether a house or a tree on the map has a frame. */
  readonly isMarked: boolean
}

/** What the next click on the map is for, or `null` when the map waits for none. */
export function mapAskOf({ tool, armedThing, question, isMarked }: MapAskInput): MapAsk | null {
  if (question) return { kind: question }
  if (tool === 'object' && armedThing !== null) return { kind: 'place', name: armedThing }
  return isMarked ? { kind: 'marked' } : null
}
