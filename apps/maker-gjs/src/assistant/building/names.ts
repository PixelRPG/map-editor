import {
  type FlagData,
  type FlagKind,
  type FlagValue,
  flagKindOfValue,
  isPerson,
  type LocalizedText,
  type Named,
  newFlagId,
  nameText,
} from '@pixelrpg/engine'

import type { Draft } from './draft.ts'
import { refuse, shown } from './faults.ts'
import { meant, namesLike } from './near-words.ts'

/** What one can name, and how an answer calls all of a kind. */
const KINDS = {
  item: 'Items',
  person: 'People',
  thing: 'Things',
  task: 'Tasks',
  map: 'Maps',
  sound: 'Sounds',
  scene: 'Scenes',
  memory: 'The game remembers',
} as const
export type NamedKind = keyof typeof KINDS

interface Listed {
  readonly id: string
  readonly called: readonly string[]
}

const HOLDS: Readonly<Record<FlagKind, string>> = { 'yes-no': 'yes or no', number: 'a number', text: 'a word' }

const inWords = (text: LocalizedText): string[] => (typeof text === 'string' ? [text] : Object.values(text))
const byName = ({ id, name = '', names = {} }: Named & { id: string }): Listed => ({
  id,
  called: [...new Set([name, ...Object.values(names)])].filter((one) => one !== ''),
})
const byText = ({ id, text }: { id: string; text: LocalizedText }): Listed => ({ id, called: inWords(text) })
const plain = (words: string) => words.trim().toLowerCase()

/** Names in place of ids, both ways. One that is not clear is refused with what there is instead. */
export class Names {
  constructor(readonly draft: Draft) {}

  /** The id of what is called `name`, in any language and whatever the case. An id is a name as well. */
  find(kind: NamedKind, name: unknown): string | undefined {
    const [only, ...others] = this.allCalled(kind, name)
    return others.length === 0 ? only?.id : undefined
  }

  /** {@link find}, or refused. */
  get(kind: NamedKind, name: unknown, at: string): string {
    if (typeof name !== 'string') return refuse(at, `expected the name of a ${kind}, not ${shown(name)}`)
    const found = this.allCalled(kind, name)
    if (found.length === 1) return found[0].id
    if (found.length > 1) {
      return refuse(at, `${found.length} are called "${name}". Say which: ${found.map(({ id }) => id).join(', ')}`)
    }
    const known = this.listed(kind).map(({ id, called }) => called[0] ?? id)
    return refuse(at, `there is no ${kind} "${name}". ${KINDS[kind]}: ${namesLike(name, known)}`)
  }

  /** The name {@link get} finds `id` by, or the id where two share the name. */
  nameOf(kind: NamedKind, id: string): string {
    const name = this.listed(kind).find((one) => one.id === id)?.called[0]
    return name !== undefined && this.find(kind, name) === id ? name : id
  }

  /** What the person or thing `id` is called, in each language. */
  calledOf(id: string): LocalizedText {
    const entity = this.draft.data.entityLibrary?.find((one) => one.id === id)
    return nameText(entity ?? {}, this.draft.languages)
  }

  /** What the game remembers as `name`. Naming it makes it; whether it is a yes or a number follows from `value`. */
  memory(name: unknown, at: string, value: FlagValue = true): string {
    if (typeof name !== 'string' || name.trim() === '') return refuse(at, `expected a name, not ${shown(name)}`)
    const { data, mark, notes } = this.draft
    const flags = data.flags ?? []
    const kind = flagKindOfValue(value)
    const id = this.find('memory', name)
    const known = flags.find((flag) => flag.id === id)
    if (known) {
      return known.kind === kind ? known.id : refuse(at, `"${name}" holds ${HOLDS[known.kind]}, not ${shown(value)}`)
    }
    if (this.allCalled('memory', name).length > 1) return this.get('memory', name, at)
    const like = meant(
      name,
      flags.map((flag) => flag.name),
    )
    if (like) notes.push(`"${name}" is new, and the game remembers "${like}" already. Is it the same?`)
    const flag = newMemory(flags, name.trim(), kind, mark)
    data.flags = [...flags, flag]
    return flag.id
  }

  private allCalled(kind: NamedKind, name: unknown): Listed[] {
    if (typeof name !== 'string') return []
    const listed = this.listed(kind)
    const byId = listed.find(({ id }) => id === name)
    if (byId) return [byId]
    const exact = listed.filter(({ called }) => called.includes(name))
    return exact.length > 0 ? exact : listed.filter(({ called }) => called.some((one) => plain(one) === plain(name)))
  }

  private listed(kind: NamedKind): Listed[] {
    const { data } = this.draft
    const library = data.entityLibrary ?? []
    switch (kind) {
      case 'item':
        return (data.items ?? []).map(({ id, name }) => byText({ id, text: name }))
      case 'task':
        return (data.tasks ?? []).map(({ id, title }) => byText({ id, text: title }))
      case 'sound':
        return (data.sounds ?? []).map(({ id, name }) => byText({ id, text: name }))
      case 'memory':
        return (data.flags ?? []).map(byName)
      case 'scene':
        return (data.routines ?? []).map(byName)
      case 'map':
        return data.maps.map(byName)
      case 'person':
        return library.filter(isPerson).map(byName)
      case 'thing':
        return library.filter((one) => !isPerson(one)).map(byName)
    }
  }
}

function newMemory(flags: readonly FlagData[], name: string, kind: FlagKind, mark?: string): FlagData {
  const initial = { 'yes-no': false, number: 0, text: '' }[kind]
  return { id: newFlagId(flags, name, mark), name, kind, initial, scope: 'game' }
}
