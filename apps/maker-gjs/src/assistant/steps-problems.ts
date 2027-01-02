import type { FigureOutcome } from '../services/figure-door.ts'
import { tilesOf } from '../services/picture-edits.ts'
import type { StepsStep } from '../services/steps-step.ts'

type Problem = Extract<FigureOutcome, { readonly problem: unknown }>['problem']

/** Why a picture did not get its steps, or kept them. `undo`: the name of the call to take back. `null` for what goes wrong with figures as well. */
export function stepsProblem({ kind }: Problem, { place }: StepsStep, undo?: string): string | null {
  const name = `${place.spriteSetId}#${tilesOf(place)[0]}`
  switch (kind) {
    case 'changed':
      return undo
        ? `How "${name}" moves was changed since "${undo}". Somebody worked on it, so it stays.`
        : `Just now somebody changed how "${name}" moves. Look at it again with look_at_pictures.`
    case 'gone':
      return `There is nothing to take back: "${name}" moves as it did before.`
    case 'no-figure':
      return `There is no whole picture "${name}" in the game any more.`
    case 'size':
      return 'The maker where the game is open is an older one and cannot do that. Ask for the game to be closed there, then call again.'
    default:
      return null
  }
}
