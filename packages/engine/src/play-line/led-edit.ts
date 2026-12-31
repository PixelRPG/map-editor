import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import { validateEntityDefinitionDetailed } from '../entity/validate.ts'
import { type DecodedOperation, decodeOperation } from '../sync/apply-operation.ts'
import { type MapCopy, mapCopyError } from '../sync/map-copy.ts'
import { mayChangeInRun } from './edit-in-run.ts'
import { type EditWord, WHOLE_MAP } from './messages.ts'
import { isObjectPlacement } from '../types/data/ObjectPlacement.ts'

/**
 * What the leader of a run did to a map, to be done to the copy of it here; `null` =
 * nothing a leader may say. It comes from another device: a whole map is checked like
 * one of a friend who builds along, and of the single edits only the ground and the things count, so
 * a newer app that says more is told so by its version and not obeyed. A thing is checked as
 * a map checks the ones it has, since it is built here at once.
 */
export function ledEditIn({ kind, payload, direction, edit }: Omit<EditWord, 'mapId'>): DecodedOperation | null {
  if (kind === WHOLE_MAP) {
    return mapCopyError(payload) ? null : { command: new TakeOverMapCommand(payload as MapCopy), direction: 'apply' }
  }
  if (THING_KINDS.has(kind) && !isThingEdit(payload)) return null
  const decoded = decodeOperation({ kind, payload, direction, edit })
  // Not as the work of a friend: nobody builds here, so nothing has to be kept from an undo.
  return decoded && mayChangeInRun(decoded.command) ? { command: decoded.command, direction: decoded.direction } : null
}

const THING_KINDS: ReadonlySet<string> = new Set([PlaceObjectCommand.KIND, RemoveObjectCommand.KIND])

/** A thing that can be built: its shape, and no component this app does not know. */
function isThing(value: unknown): boolean {
  if (!isObjectPlacement(value)) return false
  return !value.inline || validateEntityDefinitionDetailed(value.inline).errors.length === 0
}

/** `payload` is what a thing placed or removed says (`ObjectPlacementPayload`). */
function isThingEdit(payload: unknown): boolean {
  if (payload == null || typeof payload !== 'object') return false
  const { placement, replaced, ifLike } = payload as Record<string, unknown>
  const isOld = replaced === undefined || isThing(replaced)
  return isThing(placement) && isOld && (ifLike === undefined || typeof ifLike === 'string')
}
