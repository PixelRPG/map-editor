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
import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'

/** One changed record of the project, in the words two people build together with. */
export type RecordEdit = Pick<RecordOp, 'kind' | 'payload'>

/** What became of an entry of the library. */
export type EntryChange = 'new' | 'changed' | 'gone'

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
 * has it: the people and things, and of items, flags and lists those that are new, which
 * somebody may speak of who was changed. Everything else waits for the next run.
 */
export function editsForRun(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  return [...entityEdits(run, now), ...newRecords(run, now)]
}

function newRecords(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const isNew = (list: readonly { readonly id: string }[] | undefined) => {
    const known = new Set(list?.map(({ id }) => id))
    return ({ id }: { readonly id: string }) => !known.has(id)
  }
  return [
    ...(now.items ?? []).filter(isNew(run.items)).map((item) => ({ kind: ITEM_UPSERT_KIND, payload: { item } })),
    ...(now.flags ?? []).filter(isNew(run.flags)).map((flag) => ({ kind: FLAG_UPSERT_KIND, payload: { flag } })),
    ...(now.routines ?? [])
      .filter(isNew(run.routines))
      .map((routine) => ({ kind: ROUTINE_UPSERT_KIND, payload: { routine } })),
  ] as RecordEdit[]
}

function entityEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const [before, after] = [byId(run.entityLibrary), byId(now.entityLibrary)]
  const heroes = heroIds(run)
  const changed = [...after.values()].flatMap((entity): RecordEdit[] => {
    const old = before.get(entity.id)
    const next = old && heroes.has(entity.id) ? withNewLook(old, entity) : entity
    return sameJsonValue(old, next) ? [] : [{ kind: ENTITY_UPSERT_KIND, payload: { entity: next } }]
  })
  const gone = [...before.keys()].filter((id) => !after.has(id) && !heroes.has(id))
  return [...changed, ...gone.map((entityId) => ({ kind: ENTITY_REMOVE_KIND, payload: { entityId } }) as RecordEdit)]
}

const byId = (library: readonly EntityDefinition[] = []) => new Map(library.map((entity) => [entity.id, entity]))

/** Somebody plays as `old`: they look and are called as in `now`, and can do what they could. */
function withNewLook(old: EntityDefinition, now: EntityDefinition): EntityDefinition {
  const look = now.components.filter(({ type }) => type === 'visual')
  const isOfLook = ({ type }: { readonly type: string }) => type === 'visual'
  const hadLook = old.components.some(isOfLook)
  // Where it was, or the same edit would be found again and again.
  const components = old.components.flatMap((one) => (isOfLook(one) ? look : [one]))
  return { ...now, components: hadLook ? components : [...components, ...look] }
}

/** Do them to the project of a run. Answers what became of the entries of the library. */
export function takeRecordEdits(run: GameProjectData, edits: readonly RecordEdit[]): ReadonlyMap<string, EntryChange> {
  const changes = new Map<string, EntryChange>()
  const isThere = (id: string) => run.entityLibrary?.some((entity) => entity.id === id) ?? false
  for (const edit of edits) {
    if (edit.kind === ENTITY_REMOVE_KIND) {
      const { entityId } = edit.payload as { entityId: string }
      if (isThere(entityId)) changes.set(entityId, 'gone')
      removeInPlace(run, entityId)
      continue
    }
    if (edit.kind === ENTITY_UPSERT_KIND) {
      const { id } = (edit.payload as { entity: EntityDefinition }).entity
      changes.set(id, isThere(id) ? 'changed' : 'new')
    }
    // The host goes on editing its own record.
    applyRecordOp(run, { ...structuredClone(edit), peerId: '', seq: 0 } as ProjectOp as RecordOp)
  }
  return changes
}

function removeInPlace(run: GameProjectData, entityId: string): void {
  const list = run.entityLibrary ?? []
  applyEntityRemove(run, entityId)
  list.splice(0, list.length, ...(run.entityLibrary ?? []))
  run.entityLibrary = list
}
