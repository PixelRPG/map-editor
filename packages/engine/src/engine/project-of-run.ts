import { itemPicture } from '../services/item-picture.ts'
import { heroIds } from '../services/hero-ids.ts'
import {
  applyEntityRemove,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  ITEM_UPSERT_KIND,
  type ProjectOp,
  ROUTINE_UPSERT_KIND,
} from '../sync/project-operations.ts'
import { applyRecordOp, type RecordOp } from '../sync/project-record.ts'
import type { EntityDefinition, GameProjectData, ItemDefinition } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'

/** One changed record of the project, in the words two people build together with. */
export type RecordEdit = Pick<RecordOp, 'kind' | 'payload'>

/** What became of an entry of the library. */
export type EntryChange = 'new' | 'changed' | 'gone'

/** What is another one in a run than before. */
export interface RunChanges {
  /** By the ids of the library. */
  readonly entries: ReadonlyMap<string, EntryChange>
  readonly items: ReadonlySet<string>
}

/** Every system of a run holds these lists themselves, so they stay the same lists as long as it lasts. */
const LISTS = ['entityLibrary', 'items', 'flags', 'routines'] as const

/** The project as a run takes it: a copy of its own, which the host may go on building without. */
export function projectOfRun(project: GameProjectData): GameProjectData {
  const taken = structuredClone(project)
  for (const list of LISTS) taken[list] ??= []
  return taken
}

/**
 * What has to be done to the project of a run so that what counts at once in it is as `now`
 * has it: the people and things, the items, and of flags and lists those that are new, which
 * somebody may speak of who was changed. Everything else waits for the next run.
 */
export function editsForRun(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  return [...entityEdits(run, now), ...itemEdits(run, now), ...newRecords(run, now)]
}

function newRecords(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const isNew = (list: readonly { readonly id: string }[] | undefined) => {
    const known = new Set(list?.map(({ id }) => id))
    return ({ id }: { readonly id: string }) => !known.has(id)
  }
  return [
    ...(now.flags ?? []).filter(isNew(run.flags)).map((flag) => ({ kind: FLAG_UPSERT_KIND, payload: { flag } })),
    ...(now.routines ?? [])
      .filter(isNew(run.routines))
      .map((routine) => ({ kind: ROUTINE_UPSERT_KIND, payload: { routine } })),
  ] as RecordEdit[]
}

/** A deleted one is remembered as gone, or nobody could say what somebody still has in the bag. */
function itemEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const [before, after] = [byId(run.items), byId(now.items)]
  const changed = [...after.values()].filter((item) => !sameJsonValue(before.get(item.id), item))
  const gone = [...before.values()].filter(({ id, isGone }) => !isGone && !after.has(id))
  const remembered = gone.map((item): ItemDefinition => {
    // The thing one picked it up as may go as well.
    const icon = itemPicture(item, run.entityLibrary)
    return { ...item, ...(icon && { icon }), isGone: true }
  })
  return [...changed, ...remembered].map((item) => ({ kind: ITEM_UPSERT_KIND, payload: { item } }) as RecordEdit)
}

function entityEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const [before, after] = [byId(run.entityLibrary), byId(now.entityLibrary)]
  const heroes = heroIds(run)
  const changed = [...after.values()].flatMap((entity): RecordEdit[] => {
    return sameJsonValue(before.get(entity.id), entity) ? [] : [{ kind: ENTITY_UPSERT_KIND, payload: { entity } }]
  })
  // Somebody plays them.
  const gone = [...before.keys()].filter((id) => !after.has(id) && !heroes.has(id))
  return [...changed, ...gone.map((entityId) => ({ kind: ENTITY_REMOVE_KIND, payload: { entityId } }) as RecordEdit)]
}

const byId = <T extends { readonly id: string }>(list: readonly T[] = []) => new Map(list.map((one) => [one.id, one]))

/** Do them to the project of a run. Answers what is another one in it now. */
export function takeRecordEdits(run: GameProjectData, edits: readonly RecordEdit[]): RunChanges {
  const entries = new Map<string, EntryChange>()
  const items = new Set<string>()
  const isThere = (id: string) => run.entityLibrary?.some((entity) => entity.id === id) ?? false
  for (const edit of edits) {
    if (edit.kind === ENTITY_REMOVE_KIND) {
      const { entityId } = edit.payload as { entityId: string }
      if (isThere(entityId)) entries.set(entityId, 'gone')
      removeInPlace(run, entityId)
      continue
    }
    if (edit.kind === ENTITY_UPSERT_KIND) {
      const { id } = (edit.payload as { entity: EntityDefinition }).entity
      entries.set(id, isThere(id) ? 'changed' : 'new')
    }
    if (edit.kind === ITEM_UPSERT_KIND) items.add((edit.payload as { item: ItemDefinition }).item.id)
    // The host goes on editing its own record.
    applyRecordOp(run, { ...structuredClone(edit), peerId: '', seq: 0 } as ProjectOp as RecordOp)
  }
  return { entries, items }
}

function removeInPlace(run: GameProjectData, entityId: string): void {
  const list = run.entityLibrary ?? []
  applyEntityRemove(run, entityId)
  list.splice(0, list.length, ...(run.entityLibrary ?? []))
  run.entityLibrary = list
}
