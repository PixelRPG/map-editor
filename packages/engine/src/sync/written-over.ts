/** An edit that somebody made over words they had seen: what it wrote over, and the edit that puts it back. */

import type { Command, Operation } from '../commands/types.ts'
import { RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { EditZoneCommand } from '../commands/zone.command.ts'
import { differences, type Overruled } from '../utils/json-edit.ts'
import type { SheetMoves } from '../utils/picture-movement.ts'
import { editedThing } from '../utils/placement-edit.ts'
import { decodeOperation } from './apply-operation.ts'
import {
  MAP_RENAME_KIND,
  type MapName,
  mapRenamePayload,
  PROJECT_META_UPDATE_KIND,
  SPRITESET_MOVES_KIND,
} from './project-operations.ts'
import type { RecordOp } from './project-record.ts'
import type { ValueOp } from './project-values.ts'

export interface WrittenOver<T> {
  /** Each value that was another one before. */
  readonly changes: readonly Overruled[]
  /** Turns the edit around. Only what it changed goes back. */
  readonly back: T
}

/** Keys of a payload that say where the edit goes, not what it writes. */
const PLACES = ['before', 'mapId', 'spriteSetId', 'section', 'plainTextLanguage']

/** `null` where the edit does not say what was there: a new record, a removal, an older app. */
export function writtenOver<T extends RecordOp | ValueOp>(op: T): WrittenOver<T> | null {
  const payload = op.payload as Record<string, unknown>
  const { before, ...after } = payload
  if (before === undefined || before === null) return null
  if (op.kind === PROJECT_META_UPDATE_KIND) {
    return { changes: differences(before, after), back: { ...op, payload: { ...(before as object), before: after } } }
  }
  if (op.kind === MAP_RENAME_KIND) {
    const { name, names = {}, before: was, beforeNames = {} } = op.payload
    const [from, to] = [
      { name: was, names: beforeNames },
      { name, names },
    ]
    return { changes: differences(from, to), back: withPayloadValue(op, to, from) }
  }
  const key = valueKeyOf(op)
  if (!key) return null
  return {
    changes: differences({ [key]: before }, { [key]: payload[key] }),
    back: withPayloadValue(op, payload[key], before),
  }
}

function valueKeyOf(op: RecordOp | ValueOp): string | undefined {
  return Object.keys(op.payload).find((name) => !PLACES.includes(name))
}

/** The same edit with another value in it. */
export function withPayloadValue<T extends RecordOp | ValueOp>(op: T, before: unknown, next: unknown): T {
  if (op.kind === MAP_RENAME_KIND) {
    const { mapId } = op.payload
    return { ...op, payload: mapRenamePayload({ mapId, to: next as MapName, before: before as MapName }) }
  }
  if (op.kind === SPRITESET_MOVES_KIND) {
    const only = (all: unknown) =>
      Object.fromEntries(Object.keys(op.payload.moves).map((id) => [id, (all as SheetMoves)[id] ?? null]))
    return { ...op, payload: { ...op.payload, moves: only(next), before: only(before) } }
  }
  const key = valueKeyOf(op)
  return key ? { ...op, payload: { ...op.payload, [key]: next, before } } : op
}

/** {@link writtenOver} for an edit of a map. */
export function writtenOverOnMap(command: Command): WrittenOver<Command> | null {
  if (command instanceof RenameLayerCommand) {
    const { layerId, name, previousName } = command.payload
    return {
      changes: differences({ name: previousName }, { name }),
      back: new RenameLayerCommand({ layerId, name: previousName, previousName: name }),
    }
  }
  if (command instanceof PlaceObjectCommand) {
    const { placement, replaced } = command.payload
    if (!replaced) return null
    return {
      changes: differences(replaced, placement),
      back: new PlaceObjectCommand({ placement: replaced, replaced: placement }),
    }
  }
  if (command instanceof EditZoneCommand) {
    const { zoneId, before, after } = command.payload
    if (!before || !after) return null
    return {
      changes: differences(before, after),
      back: new EditZoneCommand({ zoneId, before: after, after: before }),
    }
  }
  return null
}

/**
 * What `op`, a friend's change of a thing on a map, wrote over of `own`: our
 * edits that its sender had not seen and that came before it in the host's order.
 */
export function overruledOnMap(op: Operation, own: readonly Operation[]): Overruled[] {
  const theirs = changeOf(op)
  if (!theirs) return []
  const mine = own.flatMap((edit) => (edit.mapId === op.mapId ? (changeOf(edit) ?? []) : []))
  const ours = mine
    .filter(({ placement }) => placement.id === theirs.placement.id)
    .reduce((now, { replaced, placement }) => editedThing(now, replaced, placement), theirs.replaced)
  const lost: Overruled[] = []
  editedThing(ours, theirs.replaced, theirs.placement, (one) => lost.push(one))
  return lost
}

function changeOf(op: Operation) {
  if (op.kind !== PlaceObjectCommand.KIND) return null
  const edit = decodeOperation(op)
  if (!edit || edit.direction === 'revert' || !(edit.command instanceof PlaceObjectCommand)) return null
  const { placement, replaced } = edit.command.payload
  return replaced ? { placement, replaced } : null
}
