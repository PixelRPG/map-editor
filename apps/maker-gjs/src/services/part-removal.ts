import {
  type ComponentSpecRegistry,
  editedLike,
  type EntityDefinition,
  isLocalizedText,
  type ItemDefinition,
  type LocalizedText,
  resolveText,
  type TextLanguages,
} from '@pixelrpg/engine'
import { clip } from '@pixelrpg/gjs/action-crumbs'
import type { EditToUndo } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { EntityLibraryChangeSource } from './project-store-events.ts'
import type { ProjectStore } from './project-store.ts'
import { CONDITIONS, isObject, isStillGone, type Json, type RemovedPart, removedParts } from './removed-parts.ts'
import { changedStateLook, isStillLook } from './state-look-changed.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * "Remove" on a page of the Library: a line somebody says, an answer, an action,
 * a condition, a step of a walk, a whole ability, the item or the sound picked
 * for something. On a map the arrow brings it
 * back, here a message has to. The editors only hand over the thing as it is
 * now, so what was removed is read from the two versions: a new list with
 * "Remove" gets its Undo without a word about it. So does another picture for a state.
 */

/** More words of it do not fit on two lines of a phone. */
const NAME_LENGTH = 30

/** What the words of a message are made from. */
export interface PartNames {
  readonly registry: ComponentSpecRegistry
  readonly items: readonly ItemDefinition[]
  readonly sounds: readonly Named[]
  readonly routines: readonly Named[]
  readonly people: readonly Named[]
  readonly languages: TextLanguages
}

interface Named {
  readonly id: string
  readonly name: LocalizedText
}

/** What a message says about it: its own words where it has some. */
export function removedWords(parts: readonly RemovedPart[], names: PartNames): string {
  const { path, gone, isPick } = parts[0]
  const name = isPick
    ? nameOfPick(path.at(-1) ?? '', String(gone[0]), names)
    : gone.length === 1 || path.at(-1) === 'components'
      ? nameOf(gone, names)
      : ''
  if (name.trim()) return _('Removed “%s”').replace('%s', () => clip(name, NAME_LENGTH))
  if (gone.length > 1) return _('Removed')
  switch (path.at(-1)) {
    case 'lines':
      return _('Line removed')
    case 'options':
      return _('Answer removed')
    case CONDITIONS:
      return _('Condition removed')
    case 'steps':
      return _('Step removed')
    default:
      return _('Removed')
  }
}

/** The name of what a field held the id of; the field says what it is. */
function nameOfPick(field: string, id: string, { languages, ...names }: PartNames): string {
  const kinds: readonly (readonly [RegExp, readonly Named[]])[] = [
    [/item(Id)?$/i, names.items],
    [/sound(Id)?$/i, names.sounds],
    [/routineId$/i, names.routines],
    [/entityId$/i, names.people],
  ]
  const named = kinds.find(([kind]) => kind.test(field))?.[1].find((one) => one.id === id)
  return named ? resolveText(named.name, languages.default, languages.plain) : ''
}

function nameOf(gone: readonly unknown[], { registry, items, languages }: PartNames): string {
  const say = (text: LocalizedText) => resolveText(text, languages.default, languages.plain)
  const [first] = gone
  if (isLocalizedText(first) && !isObject(first)) return say(first)
  // What it had brought along went with it, and is not what somebody removed.
  const part = gone.find(
    (one) =>
      !gone.some((other) =>
        registry[String((other as Json).type)]?.needs?.some(({ type }) => type === (one as Json).type),
      ),
  ) as Json | undefined
  if (!part) return ''
  if (typeof part.type === 'string' && registry[part.type] && part.id === undefined)
    return _(registry[part.type].editor.label)
  for (const words of [part.label, part.text, part.prompt]) if (isLocalizedText(words)) return say(words)
  const item = items.find(({ id }) => id === part.itemId)
  if (item) return say(item.name)
  return isLocalizedText(part) ? say(part) : ''
}

/** The window's side: a message with an Undo. After it the one before is offered, as long as it is of the same thing. */
export interface PartRemovalHost {
  reportPartRemoved(message: string, offer: UndoOffer, entityId: string): void
}

/**
 * Offer the way back when `before` lost something, or looks different in one of its states. The Undo puts in what is
 * missing and leaves alone what was written since.
 */
export function offerRemovedPart(
  store: ProjectStore,
  host: PartRemovalHost,
  source: EntityLibraryChangeSource,
  before: EntityDefinition,
  restored: () => void,
): void {
  const { id } = before
  const after = store.findEntity(id)
  if (!after) return
  const undo = () => {
    const now = store.findEntity(id)
    if (now) store.upsertEntity(editedLike(now, after, before), source, now)
    restored()
  }
  const changed = changedStateLook(before, after)
  if (changed) {
    const words = changed.look ? _('Picture changed') : _('Looks as usual again')
    host.reportPartRemoved(words, { undo, left: () => isStillLook(store.findEntity(id), changed) }, id)
    return
  }
  const parts = removedParts(before, after)
  if (parts.length === 0) return
  const names: PartNames = {
    registry: store.componentRegistry(),
    items: store.items(),
    sounds: store.sounds(),
    routines: store.routines(),
    people: store.entities(),
    languages: store.languages(),
  }
  host.reportPartRemoved(
    removedWords(parts, names),
    { undo, left: () => parts.every((part) => isStillGone(store.findEntity(id), before, part)) },
    id,
  )
}

/** The same for an edit that the editor itself undoes in what the thing is by then. */
export function offerEditBack(
  store: ProjectStore,
  host: PartRemovalHost,
  source: EntityLibraryChangeSource,
  { words, of, canUndo, undo: back }: EditToUndo,
  restored: () => void,
): void {
  const undo = () => {
    const now = store.findEntity(of)
    if (now) store.upsertEntity(back(now), source, now)
    restored()
  }
  host.reportPartRemoved(words, { undo, left: () => canUndo(store.findEntity(of)) }, of)
}
