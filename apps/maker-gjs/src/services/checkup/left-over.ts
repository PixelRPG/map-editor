import { LEFT_KINDS, type LeftKind, type LeftToDo } from '../left-to-do.ts'
import type { CheckupRow } from './row.ts'

export interface LeftOverInput {
  /** What nobody uses yet (`leftToDo`), and which of it is meant to be so. */
  readonly left?: readonly LeftToDo[]
  readonly isMeantSo?: (left: LeftToDo) => boolean
}

/** One row for each kind that is left, and one for all that was put away. */
export function leftOverRows({ left = [], isMeantSo = () => false }: LeftOverInput): CheckupRow[] {
  const rowOf = (what: LeftKind | 'meant-so', those: readonly LeftToDo[]): CheckupRow[] => {
    const fact = { kind: 'left-to-do', what, count: those.length } as const
    return those.length > 0 ? [{ id: `left:${what}`, fact, severity: 'note', link: null, left: those }] : []
  }
  const open = left.filter((one) => !isMeantSo(one))
  return [
    ...LEFT_KINDS.flatMap((kind) =>
      rowOf(
        kind,
        open.filter((one) => one.kind === kind),
      ),
    ),
    ...rowOf('meant-so', left.filter(isMeantSo)),
  ]
}
