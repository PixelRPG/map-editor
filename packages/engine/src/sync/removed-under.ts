/** Edits of our own that are gone because the friend removed the thing before they had seen them. */

import { RemoveLayerCommand } from '../commands/layer-content.command.ts'
import { RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { layersOfEdit, TileCommand } from '../commands/paint-tile.command.ts'
import type { Operation } from '../commands/types.ts'
import { EditZoneCommand, PaintZoneCommand } from '../commands/zone.command.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { decodeOperation, type DecodedOperation } from './apply-operation.ts'
import {
  CREDITS_SET_KIND,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_REMOVE_KIND,
  FLAG_UPSERT_KIND,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  ROUTINE_REMOVE_KIND,
  ROUTINE_UPSERT_KIND,
  SOUNDS_SET_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
} from './project-operations.ts'
import type { RecordOp } from './project-record.ts'

/** What we did to something that is no longer there. */
export interface LostEdit {
  /** The thing as we left it. */
  readonly what: unknown
  /** Each value we changed, before and after; `before` is `null` for a new thing. */
  readonly changes: readonly { readonly before: unknown; readonly after: unknown }[]
}

/** So many edits may be on their way. An older app never says what it has seen, so none of them would go. */
const MAX_UNDERWAY = 200

/** What an edit says of ours that its sender had seen, see `ProjectOp`. */
type Seen = { readonly seen?: number; readonly knew?: number }

/** Where an edit came from that the host passed on, and its number there. */
export interface PassedOn {
  readonly line: string
  readonly seq: number
}

/** The last edits sent from here, to find those the friend had not seen when they sent theirs. */
export class EditsUnderway<T extends { readonly seq: number }> {
  private edits: { readonly edit: T; readonly from?: PassedOn }[] = []

  /** `from`: the host only passed it on. */
  sent(edit: T, from?: PassedOn): void {
    this.edits.push({ edit, from })
    if (this.edits.length > MAX_UNDERWAY) this.edits.shift()
  }

  /** Our own, oldest first. None when the friend's app does not say what it had seen. */
  unseenBy(op: Seen): readonly T[] {
    return this.unseen(op).flatMap(({ edit, from }) => (from ? [] : [edit]))
  }

  /** Whether `isAbout` was last true of an edit of our own, among those the sender of `op` had not seen; `null` for none. */
  isLastOurs(op: Seen, isAbout: (edit: T) => boolean): boolean | null {
    const last = this.unseen(op).findLast(({ edit }) => isAbout(edit))
    return last ? last.from === undefined : null
  }

  /** The number the first edit passed on from `line` had there, of those the sender of `op` had not seen. */
  firstUnseen(op: Seen, line: string): number | undefined {
    return this.unseen(op).find(({ from }) => from?.line === line)?.from?.seq
  }

  private unseen({ seen, knew = seen }: Seen) {
    return knew === undefined ? [] : this.edits.filter(({ edit }) => edit.seq >= knew)
  }

  clear(): void {
    this.edits = []
  }
}

type Entry = Record<string, unknown> & { id: string }
interface Place {
  /** The kind of record, or the list it is in. */
  readonly of: string
  readonly id: string
}
interface RecordEdit extends Place {
  /** `null` = new. */
  readonly before: Entry | null
  /** `null` = removed. */
  readonly after: Entry | null
}

const UPSERTS: Readonly<Record<string, string>> = {
  [ENTITY_UPSERT_KIND]: 'entity',
  [ITEM_UPSERT_KIND]: 'item',
  [FLAG_UPSERT_KIND]: 'flag',
  [ROUTINE_UPSERT_KIND]: 'routine',
  [TASK_UPSERT_KIND]: 'task',
}
const REMOVALS: Readonly<Record<string, string>> = {
  [ENTITY_REMOVE_KIND]: 'entity',
  [ITEM_REMOVE_KIND]: 'item',
  [FLAG_REMOVE_KIND]: 'flag',
  [ROUTINE_REMOVE_KIND]: 'routine',
  [TASK_REMOVE_KIND]: 'task',
}
const LISTS: Readonly<Record<string, string>> = { [CREDITS_SET_KIND]: 'credits', [SOUNDS_SET_KIND]: 'sounds' }

/** What `op`, an edit of the friend, took away of the records that `own` had changed. */
export function removedUnder(op: RecordOp, own: readonly RecordOp[]): LostEdit[] {
  if (own.length === 0) return []
  const mine = own.flatMap(recordEdits)
  return recordEdits(op).flatMap((theirs) => {
    if (theirs.after) return []
    const edits = mine.filter(({ of, id }) => of === theirs.of && id === theirs.id)
    const last = edits.at(-1)
    // Removed here as well, or put back since: nothing is lost.
    if (!last?.after || edits.some(({ before }) => before === null)) return []
    return [{ what: last.after, changes: [{ before: edits[0].before, after: last.after }] }]
  })
}

/** Whether two edits change the same record, or the same settings. */
export function isSameTarget(one: RecordOp, other: RecordOp): boolean {
  const [ours, theirs] = [recordEdits(one), recordEdits(other)]
  if (ours.length > 0 || theirs.length > 0) {
    return ours.some(({ of, id }) => theirs.some((edit) => edit.of === of && edit.id === id))
  }
  const sectionOf = ({ payload }: RecordOp) => (payload as { section?: string }).section
  return one.kind === other.kind && sectionOf(one) === sectionOf(other)
}

function recordEdits(op: RecordOp): RecordEdit[] {
  const payload = op.payload as Record<string, unknown>
  const upserted = UPSERTS[op.kind]
  if (upserted) {
    const after = entry(payload[upserted])
    return after ? [{ of: upserted, id: after.id, before: entry(payload.before), after }] : []
  }
  const removed = REMOVALS[op.kind]
  if (removed) return [{ of: removed, id: String(payload[`${removed}Id`]), before: null, after: null }]
  const list = LISTS[op.kind]
  return list ? listEdits(list, entries(payload.before), entries(payload[list])) : []
}

function listEdits(of: string, before: ReadonlyMap<string, Entry>, after: ReadonlyMap<string, Entry>): RecordEdit[] {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((id) => {
    const edit = { of, id, before: before.get(id) ?? null, after: after.get(id) ?? null }
    return sameJsonValue(edit.before, edit.after) ? [] : [edit]
  })
}

function entry(value: unknown): Entry | null {
  const isEntry = typeof value === 'object' && value !== null && typeof (value as Entry).id === 'string'
  return isEntry ? (value as Entry) : null
}

function entries(value: unknown): ReadonlyMap<string, Entry> {
  const list = Array.isArray(value) ? value.flatMap((one) => entry(one) ?? []) : []
  return new Map(list.map((one) => [one.id, one]))
}

/** {@link removedUnder} for an edit of a map: a thing, a zone, or a layer with all that is on it. */
export function removedUnderOnMap(op: Operation, own: readonly Operation[]): LostEdit | null {
  const theirs = REMOVING.has(op.kind) ? decodeOperation(op) : null
  const target = theirs && removalOf(theirs)
  if (!target) return null
  const mine = own.filter(({ mapId }) => mapId === op.mapId).flatMap((edit) => decodeOperation(edit) ?? [])
  if (mine.some((edit) => removalOf(edit)?.key === target.key)) return null
  const lost = mine.flatMap((edit) => (edit.direction === 'revert' ? [] : (editOn(edit, target.key) ?? [])))
  if (lost.length === 0) return null
  return {
    what: lost.findLast(({ what }) => what)?.what ?? target.what,
    changes: lost.flatMap(({ change }) => change ?? []),
  }
}

const REMOVING: ReadonlySet<string> = new Set([RemoveObjectCommand.KIND, RemoveLayerCommand.KIND, EditZoneCommand.KIND])

function removalOf({ command, direction }: DecodedOperation): { key: string; what: unknown } | null {
  // The undo of a new thing asks first whether somebody worked on it, see `services/friends-work.ts`.
  if (direction === 'revert') return null
  if (command instanceof RemoveObjectCommand) {
    return { key: `thing ${command.payload.placement.id}`, what: command.payload.placement }
  }
  if (command instanceof RemoveLayerCommand) {
    return { key: `layer ${command.payload.layer.id}`, what: command.payload.layer }
  }
  if (command instanceof EditZoneCommand && command.payload.before && !command.payload.after) {
    return { key: `zone ${command.payload.zoneId}`, what: command.payload.before }
  }
  return null
}

interface MapEdit {
  /** The removed thing itself, as this edit left it. */
  readonly what?: unknown
  readonly change?: { readonly before: unknown; readonly after: unknown }
}

/** What an edit did to the thing, zone or layer with this key; `null` when nothing. */
function editOn({ command }: DecodedOperation, key: string): MapEdit | null {
  if (command instanceof PlaceObjectCommand) {
    const { placement, replaced } = command.payload
    const change = { before: replaced ?? null, after: placement }
    if (key === `layer ${placement.layerId}`) return { change }
    return replaced && key === `thing ${placement.id}` ? { what: placement, change } : null
  }
  if (command instanceof TileCommand) return layersOfEdit(command).some((id) => key === `layer ${id}`) ? {} : null
  if (command instanceof RenameLayerCommand) {
    const { layerId, name, previousName } = command.payload
    const [before, after] = [{ name: previousName }, { name }]
    return key === `layer ${layerId}` ? { what: after, change: { before, after } } : null
  }
  if (command instanceof PaintZoneCommand) return key === `zone ${command.payload.zoneId}` ? {} : null
  if (command instanceof EditZoneCommand) {
    const { zoneId, before, after } = command.payload
    return before && after && key === `zone ${zoneId}` ? { what: after, change: { before, after } } : null
  }
  return null
}
