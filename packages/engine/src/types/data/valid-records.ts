/**
 * The records of `list` that are valid, first occurrence of each id wins: what
 * a peer sends must not make the project unsaveable. A valid one is copied
 * whole. Its fields that this version does not know belong to a newer one, and
 * whoever changes a name here must not take them away there.
 */
export function validRecords<T extends { id: string }>(
  list: readonly unknown[],
  isValid: (value: unknown) => value is T,
): T[] {
  const records = new Map<string, T>()
  for (const value of list) {
    if (isValid(value) && !records.has(value.id)) records.set(value.id, JSON.parse(JSON.stringify(value)) as T)
  }
  return [...records.values()]
}
