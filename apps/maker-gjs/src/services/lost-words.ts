import {
  effectiveLanguages,
  resolveText,
  type GameProjectData,
  type Overruled,
  differences,
  type LostEdit,
  type ObjectPlacement,
  type LocalizedText,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { isAboutWords } from './recent-words.ts'
import type { ProjectStoreNotice } from './project-store-events.ts'

/**
 * What a person is told when a friend's edit and theirs met and theirs lost.
 *
 * Only what somebody typed can be told by its words; of anything else it is
 * said that it changed. A thing is called what its page calls it, and a thing
 * on a map has the words of its kind as well as its own.
 */

/** The friend's edit counts more than all of ours in `all`. `null` when nothing was lost. */
export function overruledNotice(all: readonly Overruled[]): ProjectStoreNotice | null {
  if (all.length === 0) return null
  const { was = '', next = '' } = all.find(isAboutWords) ?? {}
  return { kind: 'overruled', words: String(was), theirs: String(next) }
}

/** Collects what an edit of the friend wrote over, to say it in one message. */
export function collectLost(emit: (notice: ProjectStoreNotice) => void) {
  const all: Overruled[] = []
  return {
    tell: (one: Overruled) => void all.push(one),
    say(): boolean {
      const notice = overruledNotice(all)
      if (notice) emit(notice)
      return notice !== null
    },
  }
}

/** The friend saw words and wrote over them. `null` when none of them are ours. */
export function writtenOverNotice(
  changes: readonly Overruled[],
  isOurs: (words: string) => boolean,
  takeMine: () => void,
): ProjectStoreNotice | null {
  const lost = changes.find((change) => isAboutWords(change) && isOurs(String(change.was)))
  if (!lost) return null
  const { was, next = '' } = lost
  return { kind: 'overruled', words: String(was), theirs: String(next), takeMine }
}

/** The friend removed what was changed here before they could see it. */
export function removedNotice({ what, changes }: LostEdit, data: GameProjectData | null): ProjectStoreNotice {
  // The other way round, `was` is what was written here.
  const words = changes
    .flatMap(({ before, after }) => differences(asSeen(after, data), asSeen(before ?? withoutOwnWords(after), data)))
    .filter(isAboutWords)
    .map(({ was }) => String(was))
  return {
    kind: 'removed-under',
    name: nameOf(what, data),
    words: [...new Set(words)].join('\n'),
  }
}

/** A thing of a map as its page shows it: what it has of its own, over what its kind says. */
function asSeen(what: unknown, data: GameProjectData | null): unknown {
  return isPlacement(what) ? (resolvePlacementDefinition(what, data?.entityLibrary ?? []) ?? what) : what
}

/** What a person calls a record, or a thing, zone or layer of a map. */
function nameOf(what: unknown, data: GameProjectData | null): string {
  const { name, title } = asSeen(what, data) as { name?: LocalizedText; title?: LocalizedText }
  const { default: locale } = effectiveLanguages(data?.languages)
  return resolveText(name ?? title, locale, locale)
}

function isPlacement(what: unknown): what is ObjectPlacement {
  return typeof what === 'object' && what !== null && 'layerId' in what && 'tileX' in what
}

/** A thing just put there says what its kind says. */
function withoutOwnWords(what: unknown): unknown {
  return isPlacement(what) ? { ...what, overrides: undefined } : {}
}
