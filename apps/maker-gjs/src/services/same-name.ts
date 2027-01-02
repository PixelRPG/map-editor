import {
  type EntityDefinition,
  findItemUsages,
  type LocalizedText,
  type Named,
  nameText,
  renamedThing,
  resolveText,
  textLanguages,
  withLocaleText,
  withNameText,
} from '@pixelrpg/engine'

import type { TextsStore } from './text-places.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What has a name of its own: a thing of the library, an item of the bag, one thing on a map. */
export type NameHolder =
  | { readonly kind: 'thing' | 'item'; readonly id: string }
  | { readonly kind: 'placement'; readonly mapId: string; readonly id: string }

/** Something that somebody just gave another name. */
export interface Renamed {
  readonly holder: NameHolder
  /** The words of its own it had; `null` for a thing on a map that was called like its kind. */
  readonly own: LocalizedText | null
  /** What it was called until now. */
  readonly before: string
}

/** Told of a new name, for the window to ask about the others that had the old one. */
export interface RenameHost {
  reportRenamed(renamed: Renamed): void
}

/** {@link Renamed} for a thing of the library that was `previous` until now. */
export function renamedFrom(store: Pick<TextsStore, 'data'>, previous: EntityDefinition): Renamed {
  const own = nameText(previous, textLanguages(store.data))
  return { holder: { kind: 'thing', id: previous.id }, own, before: previous.name }
}

export type NamesStore = Pick<
  TextsStore,
  'data' | 'mapDatas' | 'findEntity' | 'upsertEntity' | 'items' | 'upsertItem' | 'changePlacement' | 'asOneStep'
>

const isSame = (a: NameHolder, b: NameHolder): boolean =>
  a.kind === b.kind && a.id === b.id && (a.kind !== 'placement' || b.kind !== 'placement' || a.mapId === b.mapId)

const hasName = (named: Named | undefined): named is Named => !!named?.name

/** The words `holder` has of its own. */
function wordsOf(store: NamesStore, holder: NameHolder): LocalizedText | null {
  const languages = textLanguages(store.data)
  if (holder.kind === 'item') return store.items().find(({ id }) => id === holder.id)?.name ?? null
  const map = holder.kind === 'placement' && store.mapDatas().find(({ id }) => id === holder.mapId)
  const thing = map ? map.objectPlacements?.find(({ id }) => id === holder.id) : null
  const named = holder.kind === 'thing' ? store.findEntity(holder.id) : (thing?.inline ?? thing?.overrides)
  return hasName(named ?? undefined) ? nameText(named as Named, languages) : null
}

/** Give `holder` these words. `null` for a thing on a map: from now on it is called like its kind. */
function setWords(store: NamesStore, holder: NameHolder, words: LocalizedText | null): void {
  const languages = textLanguages(store.data)
  // Whoever speaks under the old name speaks under the new one.
  const called = <T extends Named>(named: T, text: LocalizedText): T => {
    const speaking = renamedThing(
      { components: [], ...named } as unknown as EntityDefinition,
      resolveText(text, languages.default, languages.default),
    )
    const { components } = named as unknown as EntityDefinition
    return withNameText({ ...named, ...(components && { components: speaking.components }) }, text, languages)
  }
  if (holder.kind === 'placement') {
    store.changePlacement(holder.mapId, holder.id, (thing) => {
      if (thing.inline) return words === null ? null : { ...thing, inline: called(thing.inline, words) }
      const { name: _name, names: _names, ...rest } = thing.overrides ?? {}
      const overrides = words === null ? rest : called(thing.overrides ?? {}, words)
      const { overrides: _old, ...bare } = thing
      return Object.keys(overrides).length > 0 ? { ...bare, overrides } : bare
    })
    return
  }
  if (words === null) return
  if (holder.kind === 'thing') {
    const thing = store.findEntity(holder.id)
    if (thing) store.upsertEntity(called(thing, words), 'game')
  } else {
    const item = store.items().find(({ id }) => id === holder.id)
    if (item) store.upsertItem({ ...item, name: words })
  }
}

/**
 * What else goes by the old name of `renamed` and is the same for whoever plays:
 * a thing of the library, the item one gets from it, and its own copies on the maps.
 * One of several of a kind that gets a name on its map is meant alone.
 */
export function othersCalled(store: NamesStore, { holder, before }: Renamed): NameHolder[] {
  const { data } = store
  if (!data || !before.trim()) return []
  const languages = textLanguages(data)
  const isCalledSo = (one: NameHolder) => {
    const words = wordsOf(store, one)
    return words !== null && resolveText(words, languages.default, languages.default) === before
  }
  const placed = store
    .mapDatas()
    .flatMap(({ id: mapId, objectPlacements = [] }) =>
      objectPlacements.map(({ id, defId }) => ({ kind: 'placement' as const, mapId, id, defId })),
    )
  const given = [...findItemUsages(data, store.mapDatas()).values()]
    .flat()
    .filter(({ via, owner }) => owner.kind === 'thing' && (via === 'item-component' || via === 'give-item'))

  const kinds = new Set<string>()
  if (holder.kind === 'thing') kinds.add(holder.id)
  else if (holder.kind === 'item') {
    for (const { itemId, owner } of given) if (itemId === holder.id) kinds.add(owner.id)
  } else {
    const defId = placed.find((one) => isSame(one, holder))?.defId
    if (!defId || placed.filter((one) => one.defId === defId).length > 1) return []
    kinds.add(defId)
  }
  const things = [...kinds].filter((id) => isCalledSo({ kind: 'thing', id }))
  const items = new Set(given.filter(({ owner }) => kinds.has(owner.id)).map(({ itemId }) => itemId))
  const found: NameHolder[] = [
    ...things.map((id) => ({ kind: 'thing' as const, id })),
    ...[...items].map((id) => ({ kind: 'item' as const, id })).filter(isCalledSo),
    ...placed
      .filter(({ defId }) => defId && kinds.has(defId))
      .map(({ kind, mapId, id }) => ({ kind, mapId, id }))
      .filter(isCalledSo),
  ]
  return found.filter((one) => !isSame(one, holder))
}

/** Whether `renamed` is still there under another name than before, and something else still has the old one. */
export function isWorthTaking(store: NamesStore, renamed: Renamed): boolean {
  const name = nameNow(store, renamed.holder)
  return !!name && name !== renamed.before && othersCalled(store, renamed).length > 0
}

/** What `holder` is called now by a name of its own. */
export function nameNow(store: NamesStore, holder: NameHolder): string | null {
  const { default: locale } = textLanguages(store.data)
  const words = wordsOf(store, holder)
  return words && resolveText(words, locale, locale)
}

/** Whether anything in the game goes by `name`. */
export function isAnybodyCalled(store: NamesStore, name: string): boolean {
  const holders: NameHolder[] = [
    ...(store.data?.entityLibrary ?? []).map(({ id }) => ({ kind: 'thing' as const, id })),
    ...store.items().map(({ id }) => ({ kind: 'item' as const, id })),
    ...store
      .mapDatas()
      .flatMap(({ id: mapId, objectPlacements = [] }) =>
        objectPlacements.map(({ id }) => ({ kind: 'placement' as const, mapId, id })),
      ),
  ]
  return holders.some((holder) => nameNow(store, holder) === name)
}

/** Give `others` the new name of `renamed` too. The way back takes everything back, the first new name as well. */
export function takeAlong(store: NamesStore, renamed: Renamed, others: readonly NameHolder[]): UndoOffer | null {
  const languages = textLanguages(store.data)
  const { holder, own } = renamed
  const map = holder.kind === 'placement' && store.mapDatas().find(({ id }) => id === holder.mapId)
  const thing = map ? map.objectPlacements?.find(({ id }) => id === holder.id) : null
  const words = wordsOf(store, holder)
  const name = words && resolveText(words, languages.default, languages.default)
  if (!name) return null
  const before = [{ holder, words: own }, ...others.map((one) => ({ holder: one, words: wordsOf(store, one) }))]
  store.asOneStep(() => {
    for (const one of others) {
      setWords(store, one, withLocaleText(wordsOf(store, one) ?? undefined, languages.default, name, languages))
    }
    // Called like its kind again, it follows with the next name by itself.
    const isKindNamed = others.some(({ kind, id }) => kind === 'thing' && id === thing?.defId)
    if (isKindNamed) setWords(store, holder, null)
  })
  return {
    undo: () =>
      store.asOneStep(() => {
        for (const { holder: one, words: old } of before) setWords(store, one, old)
      }),
    left: () => JSON.stringify(before.map(({ holder: one }) => wordsOf(store, one))),
  }
}
