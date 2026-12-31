import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import { type DecodedOperation, decodeOperation } from '../sync/apply-operation.ts'
import { type MapCopy, mapCopyError } from '../sync/map-copy.ts'
import { mayChangeInRun } from './edit-in-run.ts'
import { type EditWord, WHOLE_MAP } from './messages.ts'

/**
 * What the leader of a run did to a map, to be done to the copy of it here; `null` =
 * nothing a leader may say. It comes from another device: a whole map is checked like
 * one of a friend who builds along, and of the single edits only the ground counts, so
 * a newer app that says more is told so by its version and not obeyed.
 */
export function ledEditIn({ kind, payload, direction, edit }: Omit<EditWord, 'mapId'>): DecodedOperation | null {
  if (kind === WHOLE_MAP) {
    return mapCopyError(payload) ? null : { command: new TakeOverMapCommand(payload as MapCopy), direction: 'apply' }
  }
  const decoded = decodeOperation({ kind, payload, direction, edit })
  // Not as the work of a friend: nobody builds here, so nothing has to be kept from an undo.
  return decoded && mayChangeInRun(decoded.command) ? { command: decoded.command, direction: decoded.direction } : null
}
