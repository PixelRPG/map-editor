import type { RecordEdit } from '../engine/project-of-run.ts'
import { isOfNewerMaker, validateEntityDefinitionDetailed } from '../entity/validate.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { MAX_PICTURE_SIDE, receivedFile } from '../services/received-file.ts'
import {
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  ITEM_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  ROUTINE_UPSERT_KIND,
  SOUNDS_SET_KIND,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
} from '../sync/project-operations.ts'
import { assertProjectPaths, isPlainFilename } from '../sync/project-paths.ts'
import { sanitizeFlags } from '../types/data/FlagData.ts'
import {
  type GameProjectData,
  isEntityDefinition,
  isLocaleCode,
  languagesError,
  type SpriteSetData,
} from '../types/data/index.ts'
import { sanitizeItems } from '../types/data/items.ts'
import { sanitizeRoutines } from '../types/data/routines.ts'
import { sanitizeSounds } from '../types/data/SoundEntry.ts'
import { isStableId } from '../types/data/stable-id.ts'
import { sanitizeTasks } from '../types/data/TaskData.ts'
import { listIn, nameIn, type Raw, rawOf } from './read.ts'

/**
 * What the leader of a run says of the game while it goes on: what was changed of it since
 * (`edits`), or the whole of it, for whoever has another one.
 */
export type ProjectWord = { readonly edits: readonly RecordEdit[] } | { readonly whole: GameProjectData }

/** A sheet as the leader has it now. */
export interface SheetWord {
  readonly id: string
  /** Absent = somebody only drew on its picture, and the rest is as it was. */
  readonly data?: SpriteSetData
  /** Its picture, a PNG as base64; absent = the same as before, or the leader has none, or a larger one than a run waits for. */
  readonly picture?: string
}

/** A longer picture would hold up the run for whoever gets it: some seconds on a slow line. */
export const MAX_PICTURE_LENGTH = 4 * 1024 * 1024

const isOne = (sanitize: (list: readonly unknown[]) => readonly unknown[]) => (value: unknown) =>
  sanitize([value]).length === 1

/**
 * Somebody who can be built. A component this app does not know is left out of the body and stays in
 * the record: without it the two games would not be the same, and the run would never begin.
 */
const isBuildable = (value: unknown): boolean =>
  isOfNewerMaker(value) || (isEntityDefinition(value) && validateEntityDefinitionDetailed(value).errors.length === 0)

const isId = (value: unknown): boolean => nameIn(value) !== null

/** In a run an item may be gone, which the file of a game cannot say of one. */
const isGone = (item: unknown): boolean => rawOf(item)?.isGone === true
function withoutGone(item: unknown): unknown {
  const { isGone: _, ...others } = rawOf(item) ?? {}
  return others
}
const isItemOfRun = (value: unknown): boolean =>
  (isGone(value) || rawOf(value)?.isGone === undefined) && isOne(sanitizeItems)(withoutGone(value))

/** Of every edit: the fields of its payload, and whether what is in each can be used. */
export const EDITS: Readonly<Record<string, Readonly<Record<string, (value: unknown) => boolean>>>> = {
  [ENTITY_UPSERT_KIND]: { entity: isBuildable },
  [ENTITY_REMOVE_KIND]: { entityId: isId },
  [ITEM_UPSERT_KIND]: { item: isItemOfRun },
  [FLAG_UPSERT_KIND]: { flag: isOne(sanitizeFlags) },
  [ROUTINE_UPSERT_KIND]: { routine: isOne(sanitizeRoutines) },
  [TASK_UPSERT_KIND]: { task: isOne(sanitizeTasks) },
  [TASK_REMOVE_KIND]: { taskId: isId },
  [TASK_ORDER_KIND]: { taskIds: (value) => Array.isArray(value) && value.every(isStableId) },
  [LANGUAGES_SET_KIND]: {
    languages: (value) => languagesError(value) === null,
    plainTextLanguage: isLocaleCode,
  },
  // None twice, and every file inside the game.
  [SOUNDS_SET_KIND]: { sounds: (value) => Array.isArray(value) && sanitizeSounds(value).length === value.length },
}

function editIn(value: unknown): RecordEdit | null {
  const raw = rawOf(value)
  const kind = nameIn(raw?.kind)
  if (kind === null || !Object.hasOwn(EDITS, kind)) return null
  const said = rawOf(raw?.payload)
  const fields = Object.entries(EDITS[kind])
  if (!fields.every(([field, isGood]) => isGood(said?.[field]))) return null
  // Nothing beside them gets in, such as a `before`: the leader is right.
  const payload = Object.fromEntries(fields.map(([field]) => [field, said?.[field]]))
  return { kind, payload } as unknown as RecordEdit
}

/** Checked like the file of a game, or like what a friend who builds along sends; `null` = nothing a leader says. */
export function projectWordIn(value: unknown): ProjectWord | null {
  const raw = rawOf(value)
  if (!raw) return null
  if (raw.whole !== undefined) return wholeIn(raw)
  const edits = listIn(raw.edits, editIn)
  return edits && { edits }
}

function wholeIn({ whole }: Raw): ProjectWord | null {
  const said = rawOf(whole)
  const items = Array.isArray(said?.items) ? said.items : []
  const gone = new Set(items.filter(isGone).map((item) => rawOf(item)?.id))
  try {
    const project = GameProjectFormat.open(JSON.stringify({ ...said, items: items.map(withoutGone) }))
    assertProjectPaths(project)
    for (const item of project.items ?? []) if (gone.has(item.id)) item.isGone = true
    return { whole: project }
  } catch {
    return null
  }
}

/** More cells than the largest picture has in tiles of 16 pixels. */
const MAX_CELLS = (MAX_PICTURE_SIDE / 16) ** 2

/** Whether it takes no more to cut the pictures out than any sheet does: each cell becomes one. */
function isCuttable({ columns, rows, spriteWidth, spriteHeight, sprites, margin = 0, spacing = 0 }: SpriteSetData) {
  const isSize = (size: number) => Number.isFinite(size) && size >= 1 && size <= MAX_PICTURE_SIDE
  const isGap = (gap: number) => Number.isFinite(gap) && gap >= 0 && gap <= MAX_PICTURE_SIDE
  return (
    [columns, rows].every((count) => Number.isInteger(count) && isSize(count)) &&
    [spriteWidth, spriteHeight].every(isSize) &&
    [margin, spacing].every(isGap) &&
    Math.max(columns * rows, sprites.length) <= MAX_CELLS
  )
}

/**
 * Checked like a sheet that is brought with a game. Where its picture lies at the leader's nobody asks:
 * the one that came with it is taken, or the one that is here.
 */
export function sheetWordIn(value: unknown): SheetWord | null {
  const raw = rawOf(value)
  if (!raw || !isPlainFilename(raw.id)) return null
  const { id } = raw
  const isGood = receivedFile('sheet.png', 'picture', raw.picture) !== null
  const drawn = isGood && { picture: raw.picture as string }
  if (raw.data === undefined) return drawn ? { id, ...drawn } : null
  try {
    const sheet = SpriteSetFormat.open(JSON.stringify(raw.data))
    if (!isCuttable(sheet)) return null
    const data = sheet.image ? { ...sheet, image: { ...sheet.image, path: 'missing.png' } } : sheet
    return { id, data, ...drawn }
  } catch {
    return null
  }
}
