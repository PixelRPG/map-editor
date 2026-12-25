/** A row as the page shows it; `solved` = it was put right here and has left the list since. */
export interface ShownRow<T> {
  readonly row: T
  readonly solved: boolean
}

/**
 * The rows to show when the list is `next` now and `shown` was on the page before.
 *
 * What somebody put right with a button on the page (`pressed`) stays in its
 * place until they leave it: else everything below moves up, and their next click
 * hits something else.
 */
export function withSolved<T extends { readonly id: string }>(
  shown: readonly ShownRow<T>[],
  next: readonly T[],
  pressed: ReadonlySet<string>,
): ShownRow<T>[] {
  const open = new Set(next.map(({ id }) => id))
  const rows: ShownRow<T>[] = next.map((row) => ({ row, solved: false }))
  for (const [i, { row }] of shown.entries()) {
    if (open.has(row.id) || !pressed.has(row.id)) continue
    const above = i > 0 ? rows.findIndex((other) => other.row.id === shown[i - 1].row.id) : -1
    rows.splice(above + 1, 0, { row, solved: true })
  }
  return rows
}
