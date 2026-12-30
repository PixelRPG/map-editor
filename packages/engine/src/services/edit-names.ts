/** The names of edits, by which every side knows the same one again. */

/** Two apps never give two edits one name. */
const OWN = `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}-`
let made = 0
const names = new WeakMap<object, string>()

/** The name of the edit a command stands for, the same on every side and after every undo. */
export function editNameOf(command: object): string {
  const name = names.get(command) ?? `${OWN}${(made++).toString(36)}`
  names.set(command, name)
  return name
}

/** What the undo of a new size lays on cells is an edit of its own. It is given up with the size. */
export function undoNameOf(edit: string): string {
  return `${edit}~`
}

/** `command` is a part or a copy of the edit called `name`. */
export function nameEdit(command: object, name: string): void {
  names.set(command, name)
}
