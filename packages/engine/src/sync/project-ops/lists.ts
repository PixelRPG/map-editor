/** Project ops of the lists of a game: flags, items, routines and tasks. */

import { type FlagData, sanitizeFlags } from '../../types/data/FlagData.ts'
import { sanitizeTasks, type TaskData } from '../../types/data/TaskData.ts'
import { type ItemDefinition, sanitizeItems } from '../../types/data/items.ts'
import { type RoutineDefinition, sanitizeRoutines } from '../../types/data/routines.ts'
import { isStableId } from '../../types/data/stable-id.ts'
import type { GameProjectData } from '../../types/index.ts'
import type { OnOverruled } from '../../utils/json-edit.ts'
import { putRecord, type Upsert, upsert } from './edits.ts'
import {
  FLAG_REMOVE_KIND,
  FLAG_UPSERT_KIND,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  ROUTINE_REMOVE_KIND,
  ROUTINE_UPSERT_KIND,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
} from './kinds.ts'

/**
 * Peer → peers: a flag was created or edited; replace it by id. The
 * receiver validates it ({@link applyFlagUpsert}) and ignores a malformed
 * one.
 */
export interface FlagUpsertOp {
  kind: typeof FLAG_UPSERT_KIND
  payload: Upsert<'flag', FlagData>
  peerId: string
  seq: number
}

/**
 * Peer → peers: a flag was removed. Carries just the id. The sender
 * refuses a flag that is still used; the receiver applies it as sent.
 */
export interface FlagRemoveOp {
  kind: typeof FLAG_REMOVE_KIND
  payload: { flagId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: an item was created or edited; replace it by id. The
 * receiver validates it ({@link applyItemUpsert}) and ignores a malformed
 * one.
 */
export interface ItemUpsertOp {
  kind: typeof ITEM_UPSERT_KIND
  payload: Upsert<'item', ItemDefinition>
  peerId: string
  seq: number
}

/**
 * Peer → peers: an item was removed. Carries just the id. The sender
 * refuses an item that is still used; the receiver applies it as sent.
 */
export interface ItemRemoveOp {
  kind: typeof ITEM_REMOVE_KIND
  payload: { itemId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a routine was created or edited; replace it by id. The
 * receiver validates it ({@link applyRoutineUpsert}) and ignores a
 * malformed one.
 */
export interface RoutineUpsertOp {
  kind: typeof ROUTINE_UPSERT_KIND
  payload: Upsert<'routine', RoutineDefinition>
  peerId: string
  seq: number
}

/** Peer → peers: a routine was removed. Carries just the id. */
export interface RoutineRemoveOp {
  kind: typeof ROUTINE_REMOVE_KIND
  payload: { routineId: string }
  peerId: string
  seq: number
}

/**
 * Peer → peers: a task was created or edited; replace it by id. The
 * receiver validates it ({@link applyTaskUpsert}) and ignores a malformed
 * one.
 */
export interface TaskUpsertOp {
  kind: typeof TASK_UPSERT_KIND
  payload: Upsert<'task', TaskData>
  peerId: string
  seq: number
}

/** Peer → peers: a task was removed. Carries just the id. */
export interface TaskRemoveOp {
  kind: typeof TASK_REMOVE_KIND
  payload: { taskId: string }
  peerId: string
  seq: number
}

/** Peer → peers: the author moved a task. Carries the ids in their new order. */
export interface TaskOrderOp {
  kind: typeof TASK_ORDER_KIND
  payload: { taskIds: string[] }
  peerId: string
  seq: number
}

/** Build a flag-upsert envelope. */
export function createFlagUpsertOp(args: {
  peerId: string
  seq: number
  flag: FlagData
  before?: FlagData
}): FlagUpsertOp {
  return {
    kind: FLAG_UPSERT_KIND,
    payload: upsert({ flag: args.flag }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a flag-remove envelope. */
export function createFlagRemoveOp(args: { peerId: string; seq: number; flagId: string }): FlagRemoveOp {
  return { kind: FLAG_REMOVE_KIND, payload: { flagId: args.flagId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the flag with the same id IN PLACE. Idempotent. A
 * malformed flag (bad id, empty name, unknown kind, an `initial` that does
 * not fit the kind) is rejected: nothing changes and `null` is returned;
 * otherwise the stored copy.
 */
export function applyFlagUpsert(
  data: GameProjectData,
  flag: unknown,
  before?: unknown,
  tell?: OnOverruled,
): FlagData | null {
  const flags = data.flags ?? []
  const stored = putRecord(flags, flag, before, (value) => sanitizeFlags([value])[0] ?? null, tell)
  if (stored) data.flags = flags
  return stored
}

/**
 * Drop the flag with this id IN PLACE. Idempotent; `false` when there was
 * none. References are NOT checked here — the editing side refuses a used
 * flag (`findFlagUsages`) before it sends the op.
 */
export function applyFlagRemove(data: GameProjectData, flagId: string): boolean {
  const at = (data.flags ?? []).findIndex((f) => f.id === flagId)
  if (at < 0 || !data.flags) return false
  data.flags.splice(at, 1)
  return true
}

/** Build an item-upsert envelope. */
export function createItemUpsertOp(args: {
  peerId: string
  seq: number
  item: ItemDefinition
  before?: ItemDefinition
}): ItemUpsertOp {
  return {
    kind: ITEM_UPSERT_KIND,
    payload: upsert({ item: args.item }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build an item-remove envelope. */
export function createItemRemoveOp(args: { peerId: string; seq: number; itemId: string }): ItemRemoveOp {
  return { kind: ITEM_REMOVE_KIND, payload: { itemId: args.itemId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the item with the same id IN PLACE. Idempotent. A
 * malformed item (bad id, empty name, unknown kind, a negative price …)
 * is ignored and `null` returned, so a peer cannot make the project
 * unsaveable. Returns the stored (sanitised) item.
 */
export function applyItemUpsert(
  data: GameProjectData,
  item: unknown,
  before?: unknown,
  tell?: OnOverruled,
): ItemDefinition | null {
  const items = data.items ?? []
  const stored = putRecord(items, item, before, (value) => sanitizeItems([value])[0] ?? null, tell)
  if (stored) data.items = items
  return stored
}

/**
 * Drop the item with this id IN PLACE. Idempotent; `false` when there was
 * nothing to drop. The SENDER checks usages (`findItemUsages`) before it
 * sends the op.
 */
export function applyItemRemove(data: GameProjectData, itemId: string): boolean {
  const at = (data.items ?? []).findIndex((i) => i.id === itemId)
  if (at < 0 || !data.items) return false
  data.items.splice(at, 1)
  return true
}

/** Build a routine-upsert envelope. */
export function createRoutineUpsertOp(args: {
  peerId: string
  seq: number
  routine: RoutineDefinition
  before?: RoutineDefinition
}): RoutineUpsertOp {
  return {
    kind: ROUTINE_UPSERT_KIND,
    payload: upsert({ routine: args.routine }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a routine-remove envelope. */
export function createRoutineRemoveOp(args: { peerId: string; seq: number; routineId: string }): RoutineRemoveOp {
  return { kind: ROUTINE_REMOVE_KIND, payload: { routineId: args.routineId }, peerId: args.peerId, seq: args.seq }
}

/**
 * Create or replace the routine with the same id IN PLACE. Idempotent. A
 * malformed routine is ignored and `null` returned, so a peer cannot make
 * the project unsaveable. Returns the stored (sanitised) routine.
 */
export function applyRoutineUpsert(
  data: GameProjectData,
  routine: unknown,
  before?: unknown,
  tell?: OnOverruled,
): RoutineDefinition | null {
  const routines = data.routines ?? []
  const stored = putRecord(routines, routine, before, (value) => sanitizeRoutines([value])[0] ?? null, tell)
  if (stored) data.routines = routines
  return stored
}

/** Drop the routine with this id IN PLACE. Idempotent; `false` when there was nothing to drop. */
export function applyRoutineRemove(data: GameProjectData, routineId: string): boolean {
  const at = (data.routines ?? []).findIndex((r) => r.id === routineId)
  if (at < 0 || !data.routines) return false
  data.routines.splice(at, 1)
  return true
}

/** Build a task-upsert envelope. */
export function createTaskUpsertOp(args: {
  peerId: string
  seq: number
  task: TaskData
  before?: TaskData
}): TaskUpsertOp {
  return {
    kind: TASK_UPSERT_KIND,
    payload: upsert({ task: args.task }, args.before),
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a task-remove envelope. */
export function createTaskRemoveOp(args: { peerId: string; seq: number; taskId: string }): TaskRemoveOp {
  return { kind: TASK_REMOVE_KIND, payload: { taskId: args.taskId }, peerId: args.peerId, seq: args.seq }
}

/** Build a task-order envelope. */
export function createTaskOrderOp(args: { peerId: string; seq: number; taskIds: string[] }): TaskOrderOp {
  return { kind: TASK_ORDER_KIND, payload: { taskIds: args.taskIds }, peerId: args.peerId, seq: args.seq }
}

/**
 * Put the tasks in the order of `taskIds` IN PLACE. Ids nobody has are
 * skipped, and a task the list does not name (another person just made it)
 * stays behind the named ones. Anything that is no list of ids is ignored.
 * `false` when nothing moved.
 */
export function applyTaskOrder(data: GameProjectData, taskIds: unknown): boolean {
  const tasks = data.tasks
  if (!tasks || !Array.isArray(taskIds) || !taskIds.every(isStableId)) return false
  const rank = new Map(taskIds.map((id, at) => [id, at]))
  const next = [...tasks].sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size))
  if (next.every((task, at) => task === tasks[at])) return false
  tasks.splice(0, tasks.length, ...next)
  return true
}

/**
 * Create or replace the task with the same id IN PLACE. Idempotent. A
 * malformed task is ignored and `null` returned, so a peer cannot make the
 * project unsaveable. Returns the stored (sanitised) task.
 */
export function applyTaskUpsert(
  data: GameProjectData,
  task: unknown,
  before?: unknown,
  tell?: OnOverruled,
): TaskData | null {
  const tasks = data.tasks ?? []
  const stored = putRecord(tasks, task, before, (value) => sanitizeTasks([value])[0] ?? null, tell)
  if (stored) data.tasks = tasks
  return stored
}

/** Drop the task with this id IN PLACE. Idempotent; `false` when there was nothing to drop. */
export function applyTaskRemove(data: GameProjectData, taskId: string): boolean {
  const at = (data.tasks ?? []).findIndex((t) => t.id === taskId)
  if (at < 0 || !data.tasks) return false
  data.tasks.splice(at, 1)
  return true
}
