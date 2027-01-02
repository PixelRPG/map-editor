import { itemPicture } from '../services/item-picture.ts'
import { heroIds } from '../services/hero-ids.ts'
import {
  applyEntityRemove,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  ITEM_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  type ProjectOp,
  ROUTINE_UPSERT_KIND,
  SOUNDS_SET_KIND,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
} from '../sync/project-operations.ts'
import { applyRecordOp, type RecordOp } from '../sync/project-record.ts'
import {
  type EntityDefinition,
  effectiveLanguages,
  type GameProjectData,
  type ItemDefinition,
  type SoundEntry,
  textLanguages,
} from '../types/data/index.ts'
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
  readonly hasOtherLanguages: boolean
  readonly hasOtherSounds: boolean
}

/** Every system of a run holds these lists themselves, so they stay the same lists as long as it lasts. */
const LISTS = ['entityLibrary', 'items', 'flags', 'routines', 'tasks', 'sounds'] as const

/** The project as a run takes it: a copy of its own, which the host may go on building without. */
export function projectOfRun(project: GameProjectData): GameProjectData {
  const taken = structuredClone(project)
  for (const list of LISTS) taken[list] ??= []
  // Held by the systems as well.
  taken.languages = effectiveLanguages(taken.languages)
  return taken
}

/**
 * What has to be done to the project of a run so that what counts at once in it is as `now`
 * has it: the sounds, the people and things, the items, the flags and lists, the tasks and the languages.
 * Everything else waits for the next run. A deleted flag or list stays in the run: nothing names
 * it any more, and a talk that is not over may.
 */
export function editsForRun(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  return [
    ...soundEdits(run, now),
    ...entityEdits(run, now),
    ...itemEdits(run, now),
    ...changedOf(run.flags, now.flags).map((flag) => editOf(FLAG_UPSERT_KIND, { flag })),
    ...changedOf(run.routines, now.routines).map((routine) => editOf(ROUTINE_UPSERT_KIND, { routine })),
    ...taskEdits(run, now),
    ...languageEdits(run, now),
  ]
}

const editOf = (kind: RecordEdit['kind'], payload: object) => ({ kind, payload }) as RecordEdit

/** Those of `now` that are new or others than in `run`. */
function changedOf<T extends { readonly id: string }>(run: readonly T[] | undefined, now: readonly T[] = []): T[] {
  const before = byId(run)
  return now.filter((one) => !sameJsonValue(before.get(one.id), one))
}

function soundEdits(run: GameProjectData, { sounds = [] }: GameProjectData): RecordEdit[] {
  return sameJsonValue(run.sounds ?? [], sounds) ? [] : [editOf(SOUNDS_SET_KIND, { sounds })]
}

function languageEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const { plain, ...languages } = textLanguages(now)
  if (sameJsonValue(textLanguages(run), { ...languages, plain })) return []
  return [editOf(LANGUAGES_SET_KIND, { languages, plainTextLanguage: plain })]
}

/** They are shown in the order of their author. */
function taskEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const idsOf = (list: readonly { readonly id: string }[] = []) => list.map(({ id }) => id)
  const [before, after] = [idsOf(run.tasks), idsOf(now.tasks)]
  const order = [...before.filter((id) => after.includes(id)), ...after.filter((id) => !before.includes(id))]
  return [
    ...before.filter((id) => !after.includes(id)).map((taskId) => editOf(TASK_REMOVE_KIND, { taskId })),
    ...changedOf(run.tasks, now.tasks).map((task) => editOf(TASK_UPSERT_KIND, { task })),
    ...(sameJsonValue(order, after) ? [] : [editOf(TASK_ORDER_KIND, { taskIds: after })]),
  ]
}

/** A deleted one is remembered as gone, or nobody could say what somebody still has in the bag. */
function itemEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const [before, after] = [byId(run.items), byId(now.items)]
  const gone = [...before.values()].filter(({ id, isGone }) => !isGone && !after.has(id))
  const remembered = gone.map((item): ItemDefinition => {
    // The thing one picked it up as may go as well.
    const icon = itemPicture(item, run.entityLibrary)
    return { ...item, ...(icon && { icon }), isGone: true }
  })
  return [...changedOf(run.items, now.items), ...remembered].map((item) => editOf(ITEM_UPSERT_KIND, { item }))
}

function entityEdits(run: GameProjectData, now: GameProjectData): RecordEdit[] {
  const [before, after] = [byId(run.entityLibrary), byId(now.entityLibrary)]
  const heroes = heroIds(run)
  // Somebody plays them.
  const gone = [...before.keys()].filter((id) => !after.has(id) && !heroes.has(id))
  return [
    ...changedOf(run.entityLibrary, now.entityLibrary).map((entity) => editOf(ENTITY_UPSERT_KIND, { entity })),
    ...gone.map((entityId) => editOf(ENTITY_REMOVE_KIND, { entityId })),
  ]
}

const byId = <T extends { readonly id: string }>(list: readonly T[] = []) => new Map(list.map((one) => [one.id, one]))

/** Do them to the project of a run. Answers what is another one in it now. */
export function takeRecordEdits(run: GameProjectData, edits: readonly RecordEdit[]): RunChanges {
  const entries = new Map<string, EntryChange>()
  const items = new Set<string>()
  const { languages } = run
  let hasOtherSounds = false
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
    // The host goes on editing its own record.
    const own = structuredClone(edit)
    if (edit.kind === ITEM_UPSERT_KIND) {
      const { item } = own.payload as { item: ItemDefinition }
      items.add(item.id)
      putItem(run, item)
      continue
    }
    if (edit.kind === SOUNDS_SET_KIND) {
      const { sounds } = own.payload as { sounds: SoundEntry[] }
      run.sounds ??= []
      run.sounds.splice(0, run.sounds.length, ...sounds)
      hasOtherSounds = true
      continue
    }
    applyRecordOp(run, { ...own, peerId: '', seq: 0 } as ProjectOp as RecordOp)
  }
  return { entries, items, hasOtherLanguages: keepLanguages(run, languages), hasOtherSounds }
}

/** Not as an edit of two who build together: those know no item that is gone ({@link ItemDefinition.isGone}). */
function putItem(run: GameProjectData, item: ItemDefinition): void {
  run.items ??= []
  const at = run.items.findIndex(({ id }) => id === item.id)
  if (at < 0) run.items.push(item)
  else run.items[at] = item
}

/** An edit makes new ones, and the systems hold `held`. Answers whether they are others now. */
function keepLanguages(run: GameProjectData, held: GameProjectData['languages']): boolean {
  if (!held || run.languages === held) return false
  Object.assign(held, run.languages)
  run.languages = held
  return true
}

function removeInPlace(run: GameProjectData, entityId: string): void {
  const list = run.entityLibrary ?? []
  applyEntityRemove(run, entityId)
  list.splice(0, list.length, ...(run.entityLibrary ?? []))
  run.entityLibrary = list
}
