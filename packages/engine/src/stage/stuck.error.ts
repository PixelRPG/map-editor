import { StageError } from './stage.error.ts'

/** Whoever plays on a stage wanted something the game does not let them do now. The run goes on from where it is. */
export class StuckError extends StageError {
  override readonly name = 'StuckError'
}
