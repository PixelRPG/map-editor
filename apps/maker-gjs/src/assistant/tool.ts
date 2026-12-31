import type { Picture } from '@pixelrpg/drawing'

import type { Workbench } from './workbench.ts'

/** Whether the model behind the assistant looks at pictures: not at all, small ones, or as large as they come. */
export const PICTURES = ['none', 'small', 'full'] as const
export type Pictures = (typeof PICTURES)[number]

/** What a tool says. The text is complete by itself; pictures only show the same. */
export interface Answer {
  readonly text: string
  readonly pictures?: readonly Picture[]
}

/** What the assistant may do with the open game. */
export interface Tool {
  readonly name: string
  /** Read at the start of every conversation: short, and without a word about pictures one can look at. */
  readonly description: string
  /** Whether it leaves the game as it is. */
  readonly isReading: boolean
  /** A call of a tool that changes the game which does not: it is answered while the game is open elsewhere. */
  onlyReads?(input: unknown): boolean
  /** A call that asks for the game itself, by {@link GameOnDisk.forFigure}, which can be done while it is open elsewhere. */
  isForFigure?(input: unknown): boolean
  /** JSON schema of what it takes. */
  readonly input: Readonly<Record<string, unknown>>
  run(input: unknown, bench: Workbench): Promise<Answer>
}

/** A call that was not done. Says where, what was expected and what is there; nothing was changed. */
export class Refusal extends Error {
  override readonly name = 'Refusal'
}
