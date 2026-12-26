import type { UndoStackComponent } from '../components/undo-stack.component.ts'

/** Functions and not getters of {@link UndoStackComponent}: a component is plain data. */
export function canUndo(stack: UndoStackComponent): boolean {
  return stack.cursor > 0
}

export function canRedo(stack: UndoStackComponent): boolean {
  return stack.cursor < stack.commands.length
}
