/** How an edit of a record or a list is put into the project beside what somebody else changed. */

import { withSoundLists } from '../../types/data/action-list.ts'
import { editedById, editedLike, type OnOverruled } from '../../utils/json-edit.ts'

/**
 * A record as it is now and, for an edit, as it was `before`: a receiver takes
 * over what differs between the two and keeps what somebody else changed.
 * Without `before` the whole record is meant: a new one, or an edit by an
 * older app, which also reads only the whole record.
 */
export type Upsert<K extends string, T> = { [key in K]: T } & { before?: T }

/** The record with what it was before. However big they are: `PeerSession` sends a long op in parts. */
export function upsert<P extends object, T>(record: P, before: T | undefined): P & { before?: T } {
  return before === undefined ? record : { ...record, before }
}

/**
 * Put `sent` into `list` in place of the record with its id, or at the end.
 * With `before`, only what differs between the two is changed, and a record
 * that is gone stays gone: somebody removed it meanwhile. When the two edits
 * together make something the file does not take, the sent record counts whole.
 * Answers what is stored now, or `null` when nothing was.
 */
export function putRecord<T extends { id: string }>(
  list: T[],
  sent: unknown,
  before: unknown,
  valid: (value: unknown) => T | null,
  tell?: OnOverruled,
): T | null {
  const whole = valid(sent)
  if (!whole) return null
  const at = list.findIndex(({ id }) => id === whole.id)
  if (typeof before !== 'object' || before === null) {
    if (at < 0) list.push(whole)
    else list[at] = whole
    return whole
  }
  if (at < 0) return null
  const joined = valid({ ...editedLike<object>(list[at], before, whole, tell), id: whole.id })
  const stored = joined ? withSoundLists(joined, whole) : whole
  list[at] = stored
  return stored
}

/** A whole list, or with `before` only what differs between the two; whatever is no entry is dropped. */
export function putList<T extends { id: string }>(
  now: readonly T[] | undefined,
  sent: readonly unknown[],
  before: unknown,
  sanitize: (list: readonly unknown[]) => T[],
  tell?: OnOverruled,
): T[] {
  if (!Array.isArray(before)) return sanitize(sent)
  return sanitize(editedById(now ?? [], sanitize(before), sanitize(sent), tell))
}
